/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

import { expect } from 'chai';
import { request } from '../../helpers/request';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { DataSource } from 'typeorm';
import sinon from 'sinon';
import Stripe from 'stripe';
import TokenHandler from '../../../src/authentication/token-handler';
import TerminalPaymentController from '../../../src/controller/terminal-payment-controller';
import { StripePaymentTerminal } from '../../../src/service/stripe-service';
import TerminalPaymentService from '../../../src/service/terminal-payment-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import Database from '../../../src/database/database';
import TerminalPayment, { TerminalPaymentState } from '../../../src/entity/transactions/terminal/terminal-payment';
import TmpTransaction from '../../../src/entity/transactions/terminal/tmp-transaction';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import TerminalReaderClaim from '../../../src/entity/transactions/terminal/terminal-reader-claim';
import User, { UserType } from '../../../src/entity/user/user';
import { getTerminalPaymentRelation } from '../../../src/service/websocket/terminal-payment-relation-helper';
import Config from '../../../src/config';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import RoleManager from '../../../src/rbac/role-manager';
import Swagger from '../../../src/start/swagger';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { stubStripeClient } from '../../helpers/stripe-helpers';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import TerminalPaymentSeeder from '../../seed/ledger/terminal-payment-seeder';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import { InvalidStateTransitionError, NotFoundError } from '../../../src/errors';

const FAKE_PAYMENT_INTENT = 'fake_payment_intent_for_testing_do_not_use';
const FAKE_READER_ID = 'fake_reader_id_do_not_use';
const FAKE_UNAVAILABLE_READER_ID = 'fake_unavailable_reader_id_do_not_use';

// Fake Stripe terminal readers backing the stubbed `terminal.readers.list` call.
// They include an available reader and one mid-action, so both the success and
// the "terminal unavailable" (HTTP 409) branches can be exercised.
const FAKE_READERS: Stripe.Terminal.Reader[] = [
  {
    id: FAKE_READER_ID,
    label: 'Available test terminal',
    last_seen_at: new Date().getTime(),
    action: null,
  } as any,
  {
    id: FAKE_UNAVAILABLE_READER_ID,
    label: 'In-use test terminal',
    last_seen_at: new Date().getTime(),
    action: { status: 'in_progress' },
  } as any,
];

describe('TerminalPaymentController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: TerminalPaymentController,
    adminUser: User,
    localUser: User,
    posUser: User,
    adminToken: String,
    token: String,
    posToken: String,
    barPosToken: String,
    selfServiceToken: String,
    tokenHandler: TokenHandler,
    owner: User,
    selfServicePos: { id: number, revision: number, userId: number },
    terminalPayments: TerminalPayment[],
    posTerminalPayment: TerminalPayment,
    terminals: StripePaymentTerminal[],
    validTransactionRequest: TransactionRequest,
  };

  const stubs: sinon.SinonStub[] = [];
  let originalStripeKey: string | undefined;
  let paymentIntentsCreateStub: sinon.SinonStub;
  let paymentIntentsCancelStub: sinon.SinonStub;
  let readersProcessIntentStub: sinon.SinonStub;

  beforeAll(async () => {
    originalStripeKey = process.env.STRIPE_PRIVATE_KEY;
    process.env.STRIPE_PRIVATE_KEY = process.env.STRIPE_PRIVATE_KEY || 'sk_test_dummy';
    Config.reset();

    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const adminUser = {
      id: 1,
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: false,
    } as User;

    const localUser = {
      id: 2,
      firstName: 'User',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: false,
    } as User;

    const posUser = {
      id: 3,
      firstName: 'Bar',
      type: UserType.POINT_OF_SALE,
      active: true,
      tosRequired: false,
    } as User;

    await User.save([adminUser, localUser, posUser]);

    // The TerminalPaymentSeeder seeds the full catalogue (categories, VAT
    // groups, products, containers, point of sale) and a set of transactions
    // internally when no points of sale or transactions are supplied, and
    // returns them so the requests below can be built against the same entities.
    const { terminalPayments, catalogue } = await new TerminalPaymentSeeder().seed([adminUser]);
    const { products, containers, pointOfSale } = catalogue!;

    // A terminal payment created by the POS user for the local user: the POS
    // user is the creator (createdBy) while the local user is the buyer (from).
    // POS users have the get-own permission, so this exercises the "own" relation.
    const { terminalPayment: posTerminalPayment } = await new TerminalPaymentSeeder()
      .init(posUser, pointOfSale.barRevision, localUser);

    // Terminal payments are the guest card-reader exception for staffed tills,
    // booked on the POS's own dedicated account. Make the bar staffed and add a
    // self-service POS so both modes can be exercised.
    const staffedRevision = await new PointOfSaleService().updatePointOfSale({
      id: pointOfSale.bar.id,
      name: pointOfSale.barRevision.name,
      containers: [containers.alcoholic.id, containers.nonAlcoholic.id],
      useAuthentication: false,
      revision: pointOfSale.bar.currentRevision,
    }, adminUser);
    const selfServiceRevision = await new PointOfSaleService().createPointOfSale({
      ownerId: catalogue!.owner.id,
      name: 'Self-service POS',
      containers: [containers.alcoholic.id],
      useAuthentication: true,
    }, adminUser);
    const selfServicePos = await new PointOfSaleService()
      .getSinglePointOfSaleWithUser(selfServiceRevision.pointOfSaleId);

    const product = products.grimbergenRevision;
    const productPrice = product.priceInclVat.toObject();
    const validTransactionRequest: TransactionRequest = {
      from: pointOfSale.barPosUser.id,
      createdBy: pointOfSale.barPosUser.id,
      pointOfSale: {
        id: pointOfSale.bar.id,
        revision: staffedRevision.revision,
      },
      subTransactions: [
        {
          to: containers.alcoholic.owner.id,
          container: {
            id: containers.alcoholic.id,
            revision: containers.alcoholicRevision.revision,
          },
          subTransactionRows: [
            {
              product: {
                id: product.product.id,
                revision: product.revision,
              },
              amount: 1,
              totalPriceInclVat: productPrice,
            },
          ],
          totalPriceInclVat: productPrice,
        },
      ],
      totalPriceInclVat: productPrice,
    };

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, tokenHandler);
    const posToken = await signTokenFor(posUser, tokenHandler);
    const barPosToken = await signTokenFor(pointOfSale.barPosUser, tokenHandler);
    const selfServiceToken = await signTokenFor(selfServicePos!.user, tokenHandler);

    const controller = new TerminalPaymentController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/terminal-payments', controller.getRouter());

    // The terminals as the StripeService exposes them, derived from the fake
    // readers that back the stubbed `terminal.readers.list` call.
    const terminals: StripePaymentTerminal[] = FAKE_READERS.map((t) => ({
      id: t.id,
      name: t.label,
      lastSeenAt: new Date(t.last_seen_at),
      available: t.action?.status !== 'in_progress',
    }));

    ctx = {
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      posUser,
      adminToken,
      token,
      posToken,
      barPosToken,
      selfServiceToken,
      tokenHandler,
      owner: catalogue!.owner,
      selfServicePos: {
        id: selfServicePos!.id,
        revision: selfServicePos!.currentRevision,
        userId: selfServicePos!.user.id,
      },
      terminalPayments,
      posTerminalPayment,
      terminals,
      validTransactionRequest,
    };
  });

  afterAll(async () => {
    // Node.js stringifies `process.env.X = undefined` as the truthy string
    // "undefined" instead of unsetting it, which then defeats the
    // `|| 'sk_test_dummy'` fallback the next suite that reads this key relies
    // on. Delete the key when it was originally unset instead.
    if (originalStripeKey === undefined) {
      delete process.env.STRIPE_PRIVATE_KEY;
    } else {
      process.env.STRIPE_PRIVATE_KEY = originalStripeKey;
    }
    Config.reset();
    await finishTestDB(ctx.connection);
  });

  beforeEach(() => {
    const stripe = stubStripeClient();
    paymentIntentsCreateStub = stripe.paymentIntentsCreate
      .resolves({ id: FAKE_PAYMENT_INTENT, client_secret: 'cs_fake' } as any);
    paymentIntentsCancelStub = stripe.paymentIntentsCancel
      .resolves({ id: FAKE_PAYMENT_INTENT, status: 'canceled' } as any);
    readersProcessIntentStub = stripe.readersProcessPaymentIntent
      .resolves({ id: FAKE_READER_ID } as any);
    stripe.readersCancelAction
      .resolves({ id: FAKE_READER_ID } as any);
    stripe.readersList
      .resolves({ data: FAKE_READERS } as any);
    stubs.push(stripe.factory);
  });

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  async function cleanupTerminalPayment(id: number): Promise<void> {
    const created = await ctx.connection.getRepository(TerminalPayment).findOne({
      where: { id },
      relations: { temporaryTransaction: true, stripePaymentIntent: true },
    });
    await ctx.connection.getRepository(TerminalPayment).remove(created);
    await ctx.connection.getRepository(TmpTransaction).remove(created.temporaryTransaction);
    await ctx.connection.getRepository(StripePaymentIntent).remove(created.stripePaymentIntent);
  }

  describe('POST /terminal-payments', () => {
    it('should create a new terminal payment and return HTTP 200 if admin', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ transaction: ctx.validTransactionRequest });

      expect(res.status).to.equal(201);
      const validation = ctx.specification.validateModel('TerminalPaymentResponse', res.body, false, true);
      expect(validation.valid).to.be.true;
      expect(res.body.state).to.equal(TerminalPaymentState.CREATED);

      expect(await TerminalPayment.count()).to.equal(countBefore + 1);
      expect(paymentIntentsCreateStub).to.be.calledOnce;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_CREATE, entityId: String(res.body.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(res.body.id));
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.systemActor).to.be.null;
      expect(entry.changes).to.deep.equal({
        fromId: ctx.validTransactionRequest.from,
        pointOfSaleId: ctx.validTransactionRequest.pointOfSale.id,
        amount: res.body.amount,
      });

      await cleanupTerminalPayment(res.body.id);
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should create a new terminal payment for the POS account at a staffed till', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.barPosToken}`)
        .send({ transaction: ctx.validTransactionRequest });

      expect(res.status).to.equal(201);
      expect(res.body.state).to.equal(TerminalPaymentState.CREATED);
      expect(paymentIntentsCreateStub).to.be.calledOnce;

      await cleanupTerminalPayment(res.body.id);
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 400 if the request body is invalid', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ foo: 'bar' });

      expect(res.status).to.equal(400);
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 400 if the terminal payment request cannot be validated', async () => {
      const countBefore = await TerminalPayment.count();
      // Structurally valid request, but the transaction references a non-existing user
      const invalidRequest = {
        transaction: {
          ...ctx.validTransactionRequest,
          createdBy: 100000,
        },
      };

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidRequest);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_TERMINAL_PAYMENT',
        message: 'Could not validate terminalPayment.',
      });
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 400 if transaction fromUser is of wrong type', async () => {
      // Terminal payments are guest payments and may only use a POINT_OF_SALE account.
      const allowedTypes = [UserType.POINT_OF_SALE];
      const allTypes: UserType[] = Object.keys(UserType) as UserType[];
      const typesToTest = allTypes.filter((t) => !allowedTypes.includes(t));
      expect(typesToTest.length).to.be.greaterThan(0);

      const countBefore = await TerminalPayment.count();

      for (const type of typesToTest) {
        let u = {
          firstName: `userType-${type}`,
          type,
          active: true,
          tosRequired: false,
        } as User;
        u = await User.save(u);

        const req = { transaction: { ...ctx.validTransactionRequest } };
        req.transaction.from = u.id;

        const res = await request(ctx.app)
          .post('/terminal-payments')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(req);

        expect(res.status).to.equal(400);
        // Already blocked by transaction validator.
        if (type === UserType.ORGAN || type === UserType.INTEGRATION || type === UserType.API_KEY) {
          expect(res.body).to.deep.equal({
            code: 'INVALID_TERMINAL_PAYMENT',
            message: 'Could not validate terminalPayment.',
          });
        } else {
          expect(res.body).to.deep.equal({
            code: 'UNSUPPORTED_USER_TYPE',
            message: `Could not create terminalPayment for user "${u.firstName} (SudoSOS ID: ${u.id})", because their account type is "${u.type}"`,
          });
        }
        expect(paymentIntentsCreateStub).to.not.be.called;
        expect(await TerminalPayment.count()).to.equal(countBefore);

        await User.delete(u.id);
      }
    });

    it('should return HTTP 400 if the payer is another point of sale\'s POINT_OF_SALE account', async () => {
      const countBefore = await TerminalPayment.count();
      const req = {
        transaction: {
          ...ctx.validTransactionRequest,
          from: ctx.selfServicePos.userId,
          createdBy: ctx.selfServicePos.userId,
        },
      };

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.barPosToken}`)
        .send(req);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_TERMINAL_PAYMENT',
        message: 'Terminal payments must be booked on the point of sale\'s own POINT_OF_SALE account.',
      });
      expect(paymentIntentsCreateStub).to.not.be.called;
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 403 for a self-service point of sale', async () => {
      const countBefore = await TerminalPayment.count();
      const req = {
        transaction: {
          ...ctx.validTransactionRequest,
          from: ctx.selfServicePos.userId,
          createdBy: ctx.selfServicePos.userId,
          pointOfSale: {
            id: ctx.selfServicePos.id,
            revision: ctx.selfServicePos.revision,
          },
        },
      };

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.selfServiceToken}`)
        .send(req);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'POS_REQUIRES_AUTHENTICATION',
        message: 'This point of sale requires authentication at the point of sale.',
      });
      expect(paymentIntentsCreateStub).to.not.be.called;
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 403 if the caller is not an authorised cashier for the point of sale', async () => {
      const countBefore = await TerminalPayment.count();
      const stranger = await User.save({
        firstName: 'Stranger',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User);
      const strangerToken = await ctx.tokenHandler.signToken(
        { user: stranger, roles: ['Point of Sale'] }, 'not-cashier',
      );

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${strangerToken}`)
        .send({ transaction: ctx.validTransactionRequest });

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'NOT_POS_CASHIER',
        message: 'Not authorized to create transactions for other users on this point of sale.',
      });
      expect(paymentIntentsCreateStub).to.not.be.called;
      expect(await TerminalPayment.count()).to.equal(countBefore);

      await User.delete(stranger.id);
    });

    it('should allow an authorised cashier on a staffed point of sale', async () => {
      const countBefore = await TerminalPayment.count();
      const cashier = await User.save({
        firstName: 'Cashier',
        type: UserType.MEMBER,
        active: true,
        tosRequired: false,
      } as User);
      const membership = await OrganMembership.save({
        user: cashier,
        organ: ctx.owner,
        index: 0,
      } as OrganMembership);
      const cashierToken = await ctx.tokenHandler.signToken(
        { user: cashier, roles: ['Point of Sale'] }, 'cashier',
      );

      try {
        const res = await request(ctx.app)
          .post('/terminal-payments')
          .set('Authorization', `Bearer ${cashierToken}`)
          .send({
            transaction: {
              ...ctx.validTransactionRequest,
              createdBy: cashier.id,
            },
          });

        expect(res.status).to.equal(201);
        expect(res.body.state).to.equal(TerminalPaymentState.CREATED);
        await cleanupTerminalPayment(res.body.id);
        expect(await TerminalPayment.count()).to.equal(countBefore);
      } finally {
        await OrganMembership.remove(membership);
        await User.delete(cashier.id);
      }
    });

    it('should allow a LOCAL_ADMIN as createdBy on a staffed point of sale', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          transaction: {
            ...ctx.validTransactionRequest,
            createdBy: ctx.adminUser.id,
          },
        });

      expect(res.status).to.equal(201);
      expect(res.body.state).to.equal(TerminalPaymentState.CREATED);
      await cleanupTerminalPayment(res.body.id);
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 400 UNSUPPORTED_USER_TYPE even when createdBy is a LOCAL_ADMIN', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          transaction: {
            ...ctx.validTransactionRequest,
            from: ctx.localUser.id,
            createdBy: ctx.adminUser.id,
          },
        });

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('UNSUPPORTED_USER_TYPE');
      expect(paymentIntentsCreateStub).to.not.be.called;
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 403 NOT_POS_CASHIER when createdBy is not authorised for the POS', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          transaction: {
            ...ctx.validTransactionRequest,
            createdBy: ctx.localUser.id,
          },
        });

      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('NOT_POS_CASHIER');
      expect(paymentIntentsCreateStub).to.not.be.called;
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 403 POS_REQUIRES_AUTHENTICATION even for an admin on a self-service POS', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          transaction: {
            ...ctx.validTransactionRequest,
            from: ctx.selfServicePos.userId,
            createdBy: ctx.selfServicePos.userId,
            pointOfSale: {
              id: ctx.selfServicePos.id,
              revision: ctx.selfServicePos.revision,
            },
          },
        });

      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('POS_REQUIRES_AUTHENTICATION');
      expect(paymentIntentsCreateStub).to.not.be.called;
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 403 if the user is not allowed to create a terminal payment', async () => {
      const countBefore = await TerminalPayment.count();

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ transaction: ctx.validTransactionRequest });

      expect(res.status).to.equal(403);
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });

    it('should return HTTP 500 if the terminal payment could not be created', async () => {
      const countBefore = await TerminalPayment.count();
      const createStub = sinon
        .stub(TerminalPaymentService.prototype, 'createTerminalPayment')
        .rejects(new Error('Something went wrong'));
      stubs.push(createStub);

      const res = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ transaction: ctx.validTransactionRequest });

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
      // Transaction should have rolled back, leaving no new terminal payment
      expect(await TerminalPayment.count()).to.equal(countBefore);
    });
  });

  describe('GET /terminal-payments/:id', () => {
    it('should return the terminal payment with the given id and HTTP 200', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment, 'Precondition failed: no CREATED terminal payment seeded').to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/terminal-payments/${terminalPayment!.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel('TerminalPaymentResponse', res.body, false, true);
      expect(validation.valid).to.be.true;
      expect(res.body.id).to.equal(terminalPayment!.id);
      expect(res.body.state).to.equal(TerminalPaymentState.CREATED);
    });

    it('should return HTTP 200 if the user views their own terminal payment', async () => {
      // The POS user owns this terminal payment and has the get-own permission.
      const res = await request(ctx.app)
        .get(`/terminal-payments/${ctx.posTerminalPayment.id}`)
        .set('Authorization', `Bearer ${ctx.posToken}`);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel('TerminalPaymentResponse', res.body, false, true);
      expect(validation.valid).to.be.true;
      expect(res.body.id).to.equal(ctx.posTerminalPayment.id);
    });

    it('should return HTTP 404 if the terminal payment does not exist', async () => {
      const id = ctx.terminalPayments.length + 1000;

      const res = await request(ctx.app)
        .get(`/terminal-payments/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_NOT_FOUND',
        message: `Terminal Payment with ID "${id}" not found.`,
      });
    });

    it('should return HTTP 403 if the user is not allowed to view the terminal payment', async () => {
      // The local user is not the owner of any terminal payment and lacks the
      // permission to view terminal payments belonging to others.
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/terminal-payments/${terminalPayment!.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });

    it('should return HTTP 500 if the terminal payment could not be retrieved', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const responseStub = sinon
        .stub(TerminalPaymentService, 'asTerminalPaymentResponse')
        .throws(new Error('Something went wrong'));
      stubs.push(responseStub);

      const res = await request(ctx.app)
        .get(`/terminal-payments/${terminalPayment!.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });

  describe('POST /terminal-payments/:id/start', () => {
    it('should start the terminal payment and return HTTP 204 if admin', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: FAKE_READER_ID });

      expect(res.status).to.equal(204);
      // The payment intent was forwarded to the requested Stripe terminal
      expect(readersProcessIntentStub).to.be.calledOnceWith(FAKE_READER_ID, {
        payment_intent: terminalPayment!.stripePaymentIntent.stripeId,
      });
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(0);
      expect((await new TerminalPaymentService().getTerminalPayment(terminalPayment!.id))!.getState())
        .to.equal(TerminalPaymentState.PROCESSING);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_START, entityId: String(terminalPayment!.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(terminalPayment!.id));
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.systemActor).to.be.null;
      expect(entry.changes).to.deep.equal({ stripeTerminalId: FAKE_READER_ID });

      // Clear the reader so this shared seeded payment is CREATED again for
      // the tests below.
      await ctx.connection.getRepository(TerminalPayment)
        .update(terminalPayment!.id, { processedByTerminal: null });
    });

    it('should return HTTP 400 if the request body is invalid', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({});

      expect(res.status).to.equal(400);
      expect(readersProcessIntentStub).to.not.be.called;
    });

    it('should return HTTP 404 if the terminal payment does not exist', async () => {
      const id = ctx.terminalPayments.length + 1000;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: FAKE_READER_ID });

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_NOT_FOUND',
        message: `Terminal Payment with ID "${id}" not found.`,
      });
      expect(readersProcessIntentStub).to.not.be.called;
    });

    it('should return HTTP 404 if the Stripe terminal does not exist', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: 'non-existing-terminal' });

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_NOT_FOUND',
        message: 'Stripe terminal with ID "non-existing-terminal" not found.',
      });
      expect(readersProcessIntentStub).to.not.be.called;
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: 'non-existing-terminal' })).to.equal(0);
    });

    it('should return HTTP 409 if the TerminalPayment is already paid', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PAID,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: FAKE_UNAVAILABLE_READER_ID });

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_ALREADY_PAID',
        message: 'TerminalPayment already paid.',
      });
      expect(readersProcessIntentStub).to.not.be.called;
    });

    it('should return HTTP 409 if the TerminalPayment is cancelled', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CANCELLED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: FAKE_READER_ID });

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_CANCELLED',
        message: 'TerminalPayment is cancelled.',
      });
      expect(readersProcessIntentStub).to.not.be.called;
    });

    it('should send a declined terminal payment to the reader again with the same intent', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: FAKE_READER_ID });

      expect(res.status).to.equal(204);
      expect(readersProcessIntentStub).to.be.calledOnceWith(FAKE_READER_ID, {
        payment_intent: terminalPayment!.stripePaymentIntent.stripeId,
      });
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(0);
      expect((await new TerminalPaymentService().getTerminalPayment(terminalPayment!.id))!.getState())
        .to.equal(TerminalPaymentState.PROCESSING);

      // Cleanup: revert to DECLINED
      await ctx.connection.getRepository(TerminalPayment)
        .update(terminalPayment!.id, { processedByTerminal: null });
    });

    it('should return HTTP 409 if the Stripe terminal is unavailable', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: FAKE_UNAVAILABLE_READER_ID });

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_UNAVAILABLE',
        message: 'Terminal unavailable (is it in use?)',
      });
      expect(readersProcessIntentStub).to.not.be.called;
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_UNAVAILABLE_READER_ID })).to.equal(0);
    });

    it('should return HTTP 409 if another start holds the reader claim', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      await ctx.connection.getRepository(TerminalReaderClaim).save(Object.assign(
        new TerminalReaderClaim(),
        {
          stripeTerminalId: FAKE_READER_ID,
          token: 'held-claim-token',
          expiresAt: new Date(Date.now() + 60_000),
        },
      ));
      try {
        const res = await request(ctx.app)
          .post(`/terminal-payments/${terminalPayment!.id}/start`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ stripeTerminalId: FAKE_READER_ID });

        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'TERMINAL_UNAVAILABLE',
          message: 'Terminal unavailable (is it in use?)',
        });
        expect(readersProcessIntentStub).to.not.be.called;
        expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(1);
      } finally {
        await ctx.connection.getRepository(TerminalReaderClaim)
          .delete({ stripeTerminalId: FAKE_READER_ID });
      }
    });

    it('should return HTTP 403 if the user is not allowed to start the terminal payment', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ stripeTerminalId: FAKE_READER_ID });

      expect(res.status).to.equal(403);
      expect(readersProcessIntentStub).to.not.be.called;
    });

    it('should return HTTP 500 if the terminal payment could not be started', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const startStub = sinon
        .stub(TerminalPaymentService.prototype, 'startTerminalPayment')
        .rejects(new Error('Something went wrong'));
      stubs.push(startStub);

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ stripeTerminalId: FAKE_READER_ID });

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });

  describe('POST /terminal-payments/:id/cancel', () => {
    it('should return HTTP 404 if the terminal payment does not exist', async () => {
      const id = ctx.terminalPayments.length + 1000;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_NOT_FOUND',
        message: `Terminal Payment with ID "${id}" not found.`,
      });
      expect(paymentIntentsCancelStub).to.not.be.called;
    });

    it('should return HTTP 409 if the terminal payment is not created/processing/declined', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PAID,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_NOT_CANCELLABLE',
        message: `Terminal Payment cannot be cancelled, because it has state "${TerminalPaymentState.PAID}"`,
      });
      expect(paymentIntentsCancelStub).to.not.be.called;
    });

    it('should return HTTP 403 if the user is not allowed to cancel the terminal payment', async () => {
      // The local user neither owns this terminal payment nor has the cancel
      // permission for terminal payments belonging to others.
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
      expect(paymentIntentsCancelStub).to.not.be.called;
    });

    it('should return HTTP 500 if the terminal payment could not be cancelled', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const cancelStub = sinon
        .stub(TerminalPaymentService.prototype, 'cancelTerminalPayment')
        .rejects(new Error('Something went wrong'));
      stubs.push(cancelStub);

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });

    it('should return HTTP 404 if the terminal payment vanished before cancellation', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const cancelStub = sinon
        .stub(TerminalPaymentService.prototype, 'cancelTerminalPayment')
        .rejects(new NotFoundError(`TerminalPayment with ID "${terminalPayment!.id}" not found`));
      stubs.push(cancelStub);

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_NOT_FOUND',
        message: `Terminal Payment with ID "${terminalPayment!.id}" not found.`,
      });
    });

    it('should return HTTP 409 if cancellation is refused with InvalidStateTransitionError', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const error = new InvalidStateTransitionError('Terminal Payment cannot be cancelled, because its payment intent at Stripe has status "succeeded".');
      const cancelStub = sinon
        .stub(TerminalPaymentService.prototype, 'cancelTerminalPayment')
        .rejects(error);
      stubs.push(cancelStub);

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAYMENT_NOT_CANCELLABLE',
        message: error.message,
      });
    });

    // Destructive tests: run last so the cancelled state does not affect the
    // other cases that rely on a CREATED terminal payment being present.
    it('should cancel the terminal payment and return HTTP 200 if admin', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment, 'Precondition failed: no CREATED terminal payment seeded').to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel('TerminalPaymentResponse', res.body, false, true);
      expect(validation.valid).to.be.true;
      expect(res.body.id).to.equal(terminalPayment!.id);
      expect(res.body.state).to.equal(TerminalPaymentState.CANCELLED);

      expect(paymentIntentsCancelStub).to.be.calledOnceWith(
        terminalPayment!.stripePaymentIntent.stripeId,
      );

      const dbTerminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment!.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.CANCELLED);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(terminalPayment!.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(terminalPayment!.id));
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.systemActor).to.be.null;
    });

    it('should cancel a declined terminal payment and return HTTP 200', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(terminalPayment, 'Precondition failed: no DECLINED terminal payment seeded').to.not.be.undefined;

      const res = await request(ctx.app)
        .post(`/terminal-payments/${terminalPayment!.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.state).to.equal(TerminalPaymentState.CANCELLED);
      // The declined intent is still open at Stripe, so it is cancelled there too
      expect(paymentIntentsCancelStub).to.be.calledOnceWith(
        terminalPayment!.stripePaymentIntent.stripeId,
      );
    });

    it('should keep the till related to a payment of a cashier after it is cancelled', async () => {
      const tillUserId = ctx.validTransactionRequest.from;
      const createRes = await request(ctx.app)
        .post('/terminal-payments')
        .set('Authorization', `Bearer ${ctx.barPosToken}`)
        .send({ transaction: { ...ctx.validTransactionRequest, createdBy: ctx.adminUser.id } });
      expect(createRes.status).to.equal(201);
      const { id } = createRes.body;
      expect(createRes.body.createdBy.id).to.equal(ctx.adminUser.id);

      const cancelRes = await request(ctx.app)
        .post(`/terminal-payments/${id}/cancel`)
        .set('Authorization', `Bearer ${ctx.barPosToken}`);
      expect(cancelRes.status).to.equal(200);

      const getRes = await request(ctx.app)
        .get(`/terminal-payments/${id}`)
        .set('Authorization', `Bearer ${ctx.barPosToken}`);
      expect(getRes.status).to.equal(200);
      expect(getRes.body.state).to.equal(TerminalPaymentState.CANCELLED);
      // The WebSocket room checks the relation again before it delivers the cancelled event.
      expect(await getTerminalPaymentRelation(tillUserId, id)).to.equal('own');

      const otherTillRes = await request(ctx.app)
        .get(`/terminal-payments/${id}`)
        .set('Authorization', `Bearer ${ctx.selfServiceToken}`);
      expect(otherTillRes.status).to.equal(403);
      expect(await getTerminalPaymentRelation(ctx.selfServicePos.userId, id)).to.equal('all');

      const { stripePaymentIntent } = await TerminalPayment.findOneByOrFail({ id });
      await TerminalPayment.delete(id);
      await StripePaymentIntent.delete(stripePaymentIntent.id);
    });

    it('should return HTTP 200 if the POS user cancels their own terminal payment', async () => {
      // The POS user is the creator of this terminal payment and has the
      // cancel-own permission on TerminalPayment.
      const res = await request(ctx.app)
        .post(`/terminal-payments/${ctx.posTerminalPayment.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.posToken}`);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel('TerminalPaymentResponse', res.body, false, true);
      expect(validation.valid).to.be.true;
      expect(res.body.id).to.equal(ctx.posTerminalPayment.id);
      expect(res.body.state).to.equal(TerminalPaymentState.CANCELLED);
      expect(paymentIntentsCancelStub).to.be.calledOnceWith(
        ctx.posTerminalPayment.stripePaymentIntent.stripeId,
      );

      const dbTerminalPayment = await new TerminalPaymentService().getTerminalPayment(ctx.posTerminalPayment.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.CANCELLED);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(ctx.posTerminalPayment.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(ctx.posTerminalPayment.id));
      expect(entry.actor.id).to.equal(ctx.posUser.id);
      expect(entry.systemActor).to.be.null;
    });
  });
});
