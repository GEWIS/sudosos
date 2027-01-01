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

import { DataSource, QueryFailedError } from 'typeorm';
import sinon from 'sinon';
import { expect } from 'chai';
import TerminalPaymentService from '../../../src/service/terminal-payment-service';
import {
  InvalidStateTransitionError,
  NotFoundError,
  TerminalNotFoundError,
  TerminalUnavailableError,
} from '../../../src/errors';
import { stubStripeClient } from '../../helpers/stripe-helpers';
import TerminalPayment, {
  TerminalPaymentState,
} from '../../../src/entity/transactions/terminal/terminal-payment';
import User, {
  UserType,
} from '../../../src/entity/user/user';
import Config from '../../../src/config';
import { defaultBefore, finishTestDB } from '../../helpers/test-helpers';
import TerminalPaymentSeeder from '../../seed/ledger/terminal-payment-seeder';
import { DepositSeeder } from '../../seed';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import TransactionService from '../../../src/service/transaction-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import Product from '../../../src/entity/product/product';
import Container from '../../../src/entity/container/container';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import { CreateTerminalPaymentRequest } from '../../../src/controller/request/terminal-payment-request';
import Transaction from '../../../src/entity/transactions/transaction';
import TmpTransaction from '../../../src/entity/transactions/terminal/tmp-transaction';
import Transfer from '../../../src/entity/transactions/transfer';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import TerminalReaderClaim from '../../../src/entity/transactions/terminal/terminal-reader-claim';

const FAKE_PAYMENT_INTENT = 'fake_payment_intent_for_testing_do_not_use';
const FAKE_READER_ID = 'fake_reader_id_do_not_use';
const FAKE_READER_NAME = 'fake_reader_name_do_not_use';

describe('TerminalPaymentService', () => {
  let ctx: {
    connection: DataSource;
    service: TerminalPaymentService;
    users: User[];
    products: Product[];
    terminalPayments: TerminalPayment[];
    validTransactionRequest: TransactionRequest;
  };

  const stubs: sinon.SinonStub[] = [];
  let originalStripeKey: string | undefined;
  let paymentIntentsCreateStub: sinon.SinonStub;
  let paymentIntentsCancelStub: sinon.SinonStub;
  let readersListStub: sinon.SinonStub;
  let readersProcessIntentStub: sinon.SinonStub;
  let readersCancelActionStub: sinon.SinonStub;

  beforeAll(async () => {
    originalStripeKey = process.env.STRIPE_PRIVATE_KEY;
    process.env.STRIPE_PRIVATE_KEY =
      process.env.STRIPE_PRIVATE_KEY || 'sk_test_dummy';
    Config.reset();

    ctx = {
      ...(await defaultBefore()),
    } as any;

    const adminUser = {
      id: 1,
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: false,
    } as User;
    const organUser = {
      id: 2,
      firstName: 'Bar',
      type: UserType.ORGAN,
      active: true,
      tosRequired: false,
    } as User;

    await User.save([adminUser, organUser]);

    // The TerminalPaymentSeeder seeds the full catalogue (categories, VAT
    // groups, products, containers, point of sale) and a set of transactions
    // internally when no points of sale or transactions are supplied, and
    // returns them so the request below can be built against the same entities.
    const { terminalPayments, catalogue } = await new TerminalPaymentSeeder().seed([adminUser]);
    const { products, containers, pointOfSale } = catalogue!;

    // Terminal payments are only allowed at staffed points of sale, booked on
    // the point of sale's own dedicated POINT_OF_SALE account.
    const staffedRevision = await new PointOfSaleService().updatePointOfSale({
      id: pointOfSale.bar.id,
      name: pointOfSale.barRevision.name,
      containers: [containers.alcoholic.id, containers.nonAlcoholic.id],
      useAuthentication: false,
      revision: pointOfSale.bar.currentRevision,
    }, adminUser);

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

    ctx.users = [adminUser, organUser];
    ctx.terminalPayments = terminalPayments;
    ctx.validTransactionRequest = validTransactionRequest;
    ctx.service = new TerminalPaymentService();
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
    readersListStub = stripe.readersList
      .resolves({ data: [{ id: FAKE_READER_ID, name: FAKE_READER_NAME, lastSeenAt: new Date(), available: true }] });
    readersProcessIntentStub = stripe.readersProcessPaymentIntent
      .resolves({ id: FAKE_READER_ID } as any);
    readersCancelActionStub = stripe.readersCancelAction
      .resolves({ id: FAKE_READER_ID } as any);
    stubs.push(stripe.factory);
  });

  afterEach(async () => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
    await TerminalReaderClaim.clear();
  });

  describe('#asTerminalPaymentResponse', () => {
    it('should map a CREATED terminal payment using its temporary transaction', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const tp = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(tp).to.not.be.null;

      const response = TerminalPaymentService.asTerminalPaymentResponse(tp!);

      expect(response.id).to.equal(tp!.id);
      expect(response.version).to.equal(tp!.version);
      expect(response.state).to.equal(TerminalPaymentState.CREATED);
      expect(response.amount).to.deep.equal(
        tp!.stripePaymentIntent.amount.toObject(),
      );
      expect(response.createdBy.id).to.equal(tp!.createdBy.id);
      expect(response.transaction).to.not.be.undefined;
      expect(response.transaction!.id).to.equal(tp!.temporaryTransaction!.id);
      expect(response.transfer).to.be.undefined;
    });

    it('should map a PAID terminal payment using its final transaction and transfer', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PAID,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "PAID"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const tp = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(tp).to.not.be.null;

      const response = TerminalPaymentService.asTerminalPaymentResponse(tp!);

      expect(response.id).to.equal(tp!.id);
      expect(response.state).to.equal(TerminalPaymentState.PAID);
      // The final transaction should be mapped since there is no temporary one
      expect(response.transaction).to.not.be.undefined;
      expect(response.transaction!.id).to.equal(tp!.finalTransaction!.id);
      expect(response.transfer).to.not.be.undefined;
      expect(response.transfer!.id).to.equal(tp!.transfer!.id);
    });

    it('should map a DECLINED terminal payment using its temporary transaction', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "DECLINED"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const tp = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(tp).to.not.be.null;

      const response = TerminalPaymentService.asTerminalPaymentResponse(tp!);

      expect(response.id).to.equal(tp!.id);
      expect(response.state).to.equal(TerminalPaymentState.DECLINED);
      // The payment can still be paid, so it keeps its temporary transaction
      expect(response.transaction).to.not.be.undefined;
      expect(response.transaction!.id).to.equal(tp!.temporaryTransaction!.id);
      expect(response.transfer).to.be.undefined;
    });

    it('should map a CANCELLED terminal payment without a transaction or transfer', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CANCELLED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CANCELLED"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const tp = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(tp).to.not.be.null;

      const response = TerminalPaymentService.asTerminalPaymentResponse(tp!);

      expect(response.id).to.equal(tp!.id);
      expect(response.state).to.equal(TerminalPaymentState.CANCELLED);
      expect(response.transaction).to.be.undefined;
      expect(response.transfer).to.be.undefined;
    });
  });

  describe('#verifyTerminalPaymentRequest', () => {
    it('should use transaction validator', async () => {
      const transactionValidateStub = sinon
        .stub(TransactionService.prototype, 'verifyTransaction')
        .callThrough();
      stubs.push(transactionValidateStub);

      const service = new TerminalPaymentService();
      const res = await service.verifyTerminalPaymentRequest({
        transaction: ctx.validTransactionRequest,
      });
      expect(res.valid).to.be.true;
      expect(transactionValidateStub).to.have.been.calledWith(
        ctx.validTransactionRequest,
      );
    });

    it('should return a transaction context for a valid request', async () => {
      const service = new TerminalPaymentService();
      const res = await service.verifyTerminalPaymentRequest({
        transaction: ctx.validTransactionRequest,
      });
      expect(res.valid).to.be.true;
      expect(res.context).to.not.be.undefined;
      const reqProduct = ctx.validTransactionRequest.subTransactions[0].subTransactionRows[0].product;
      expect(res.context!.products.has(`${reqProduct.id}-${reqProduct.revision}`)).to.be.true;
    });

    it('should reject an invalid transaction request', async () => {
      const invalidTransactionReq: TransactionRequest = {
        ...ctx.validTransactionRequest,
        createdBy: 100000,
      };
      const service = new TerminalPaymentService();
      const res = await service.verifyTerminalPaymentRequest({
        transaction: invalidTransactionReq,
      });
      expect(res.valid).to.be.false;
    });

    it('should reject creating a terminal payment for a soft-deleted container or product', async () => {
      const [{ container, subTransactionRows: [{ product }] }] = ctx.validTransactionRequest.subTransactions;
      const rollback = new Error('rollback');

      await expect(ctx.connection.manager.transaction(async (manager) => {
        await manager.softDelete(Container, container.id);
        const res = await new TerminalPaymentService(manager).verifyTerminalPaymentRequest({
          transaction: ctx.validTransactionRequest,
        });
        expect(res.valid).to.be.false;
        throw rollback;
      })).to.eventually.be.rejectedWith(rollback);

      await expect(ctx.connection.manager.transaction(async (manager) => {
        await manager.softDelete(Product, product.id);
        const res = await new TerminalPaymentService(manager).verifyTerminalPaymentRequest({
          transaction: ctx.validTransactionRequest,
        });
        expect(res.valid).to.be.false;
        throw rollback;
      })).to.eventually.be.rejectedWith(rollback);
    });

    it('should reject a mismatched POS token id', async () => {
      const service = new TerminalPaymentService();
      const res = await service.verifyTerminalPaymentRequest(
        { transaction: ctx.validTransactionRequest },
        undefined,
        ctx.validTransactionRequest.pointOfSale.id + 999,
      );
      expect(res.valid).to.be.false;
      expect(res.reason).to.equal('NOT_POS_CASHIER');
    });
  });

  describe('#getTerminalPayment', () => {
    it('should return a CREATED terminal payment with the given id', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const dbTerminalPayment = await service.getTerminalPayment(
        ctxTerminalPayment!.id,
      );
      expect(dbTerminalPayment).to.not.be.null;
      expect(dbTerminalPayment!.id).to.equal(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.finalTransaction).to.be.null;
      expect(dbTerminalPayment!.transfer).to.be.null;
      expect(dbTerminalPayment!.temporaryTransaction).to.not.be.null;
      expect(dbTerminalPayment!.temporaryTransaction!.id).to.equal(
        ctxTerminalPayment!.temporaryTransaction!.id,
      );
      expect(dbTerminalPayment!.stripePaymentIntent).to.not.be.null;
      expect(dbTerminalPayment!.stripePaymentIntent.id).to.equal(
        ctxTerminalPayment!.stripePaymentIntent.id,
      );
      expect(dbTerminalPayment!.stripePaymentIntent.stripeId).to.equal(
        ctxTerminalPayment!.stripePaymentIntent.stripeId,
      );
    });

    it('should return a PAID terminal payment with the given id', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PAID,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "PAID"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const dbTerminalPayment = await service.getTerminalPayment(
        ctxTerminalPayment!.id,
      );
      expect(dbTerminalPayment).to.not.be.null;
      expect(dbTerminalPayment!.id).to.equal(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.temporaryTransaction).to.be.null;
      expect(dbTerminalPayment!.transfer).to.not.be.null;
      expect(dbTerminalPayment!.transfer!.id).to.equal(
        ctxTerminalPayment!.transfer!.id,
      );
      expect(dbTerminalPayment!.finalTransaction).to.not.be.null;
      expect(dbTerminalPayment!.finalTransaction!.id).to.equal(
        ctxTerminalPayment!.finalTransaction!.id,
      );
      expect(dbTerminalPayment!.stripePaymentIntent).to.not.be.null;
      expect(dbTerminalPayment!.stripePaymentIntent.id).to.equal(
        ctxTerminalPayment!.stripePaymentIntent.id,
      );
      expect(dbTerminalPayment!.stripePaymentIntent.stripeId).to.equal(
        ctxTerminalPayment!.stripePaymentIntent.stripeId,
      );
    });
    it('should return null if no terminal payment exists with the given id', async () => {
      const id = ctx.terminalPayments.length + 1000;

      const service = new TerminalPaymentService();
      const terminalPayment = await service.getTerminalPayment(id);

      expect(terminalPayment).to.be.undefined;
    });
  });

  describe('#createTerminalPayment', () => {
    it('should create a new TerminalPayment together with a TmpTransaction and Stripe payment intent', async () => {
      const req: CreateTerminalPaymentRequest = {
        transaction: ctx.validTransactionRequest,
      };
      const service = new TerminalPaymentService();
      const { valid, context } =
        await service.verifyTerminalPaymentRequest(req);
      expect(valid).to.be.true;
      expect(context).to.not.be.undefined;
      const terminalPayment = await service.createTerminalPayment(
        req,
        context!,
        ctx.users[0],
      );

      expect(terminalPayment).to.not.be.null;
      expect(terminalPayment.stripePaymentIntent).to.not.be.null;
      expect(terminalPayment.temporaryTransaction).to.not.be.null;
      expect(terminalPayment.finalTransaction).to.be.null;
      expect(terminalPayment.transfer).to.be.null;
      expect(terminalPayment.createdBy).to.not.be.null;
      expect(terminalPayment.createdBy.id).to.equal(terminalPayment.temporaryTransaction.createdBy.id);

      const id = terminalPayment.id;
      const dbTerminalPayment = await ctx.connection
        .getRepository(TerminalPayment)
        .findOne({ where: { id } });
      expect(dbTerminalPayment).to.not.be.null;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_CREATE, entityId: String(id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(id));
      expect(entry.actor.id).to.equal(ctx.users[0].id);
      expect(entry.systemActor).to.be.null;
      expect(entry.changes).to.deep.equal({
        fromId: ctx.validTransactionRequest.from,
        pointOfSaleId: ctx.validTransactionRequest.pointOfSale.id,
        amount: terminalPayment.stripePaymentIntent.amount.toObject(),
      });

      expect(paymentIntentsCreateStub).to.be.calledOnce;
      expect(terminalPayment.stripePaymentIntent.stripeId).to.equal(
        FAKE_PAYMENT_INTENT,
      );

      // The card-present payment must be captured automatically, otherwise the
      // authorization expires and payment_intent.succeeded never fires.
      const createParams = paymentIntentsCreateStub.firstCall.args[0];
      expect(createParams.capture_method).to.equal('automatic');
      expect(createParams.payment_method_options?.card_present?.capture_method)
        .to.be.undefined;

      await ctx.connection
        .getRepository(TerminalPayment)
        .remove(terminalPayment);
    });

    it('should throw if the transaction request cannot be transformed into a transaction entity', async () => {
      const req: CreateTerminalPaymentRequest = {
        transaction: ctx.validTransactionRequest,
      };
      const service = new TerminalPaymentService();
      const { valid, context } =
        await service.verifyTerminalPaymentRequest(req);
      expect(valid).to.be.true;
      expect(context).to.not.be.undefined;
      const intentsBefore = await StripePaymentIntent.countBy({ stripeId: FAKE_PAYMENT_INTENT });
      const promise = service.createTerminalPayment(
        {
          ...req,
          transaction: {
            ...ctx.validTransactionRequest,
            createdBy: 10000,
          },
        },
        context!,
        ctx.users[0],
      );

      // Error message differs per database (SQLite vs MariaDB), so only check that it rejects.
      await expect(promise).to.eventually.be.rejected;
      // Stripe is called before anything is saved, so the unsaved intent is cancelled again.
      expect(paymentIntentsCancelStub).to.be.calledOnceWith(FAKE_PAYMENT_INTENT);
      expect(await StripePaymentIntent.countBy({ stripeId: FAKE_PAYMENT_INTENT })).to.equal(intentsBefore);
    });

    it('should throw if the transaction service yields no transaction entity', async () => {
      const req: CreateTerminalPaymentRequest = {
        transaction: ctx.validTransactionRequest,
      };
      const service = new TerminalPaymentService();
      const { context } = await service.verifyTerminalPaymentRequest(req);

      const asTransactionStub = sinon
        .stub(TransactionService.prototype, 'asTransaction')
        .resolves(undefined);
      stubs.push(asTransactionStub);

      const promise = service.createTerminalPayment(req, context!, ctx.users[0]);
      await expect(promise).to.eventually.be.rejectedWith(
        'Could not transform transaction request into a transaction entity',
      );
    });
  });

  describe('#startTerminalPayment', () => {
    it('should call the Stripe service with the matching payment intent id', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const response = await service.startTerminalPayment(ctxTerminalPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);

      expect(response).to.not.be.null;
      expect(response.getState()).to.equal(TerminalPaymentState.PROCESSING);

      expect(readersProcessIntentStub).to.be.calledOnceWith(FAKE_READER_ID, {
        payment_intent: ctxTerminalPayment?.stripePaymentIntent.stripeId,
      });
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(0);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_START, entityId: String(ctxTerminalPayment!.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(ctxTerminalPayment!.id));
      expect(entry.actor.id).to.equal(ctx.users[0].id);
      expect(entry.systemActor).to.be.null;
      expect(entry.changes).to.deep.equal({ stripeTerminalId: FAKE_READER_ID });

      await TerminalPayment.save(ctxTerminalPayment);
    });

    it('should record every restart in the audit log', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(ctxTerminalPayment).to.not.be.undefined;
      const service = new TerminalPaymentService();
      const id = ctxTerminalPayment!.id;
      const before = await AuditLogEntry.count({
        where: { action: AuditAction.TERMINAL_PAYMENT_START, entityId: String(id) },
      });

      await service.startTerminalPayment(id, { stripeTerminalId: FAKE_READER_ID }, ctx.users[0]);
      await service.startTerminalPayment(id, { stripeTerminalId: FAKE_READER_ID }, ctx.users[0]);

      expect(await AuditLogEntry.count({
        where: { action: AuditAction.TERMINAL_PAYMENT_START, entityId: String(id) },
      })).to.equal(before + 2);

      await ctx.connection.getRepository(TerminalPayment).update(id, { processedByTerminal: null });
    });

    it('should throw if the terminal payment does not exist', async () => {
      const id = ctx.terminalPayments.length + 100;

      const service = new TerminalPaymentService();
      const promise = service.startTerminalPayment(id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      await expect(promise).to.eventually.be.rejectedWith(
        `TerminalPayment with ID "${id}" not found`,
      );
    });

    it('should throw if the Stripe terminal does not exist', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      // readersListStub only knows about FAKE_READER_ID, so getSingleTerminal
      // returns undefined for any other id.
      const unknownTerminalId = 'non_existent_reader_id';
      const service = new TerminalPaymentService();
      const promise = service.startTerminalPayment(ctxTerminalPayment!.id, {
        stripeTerminalId: unknownTerminalId,
      }, ctx.users[0]);
      await expect(promise).to.eventually.be.rejectedWith(
        TerminalNotFoundError,
        `Stripe terminal with ID "${unknownTerminalId}" not found.`,
      );
      expect(readersProcessIntentStub).to.not.have.been.called;
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: unknownTerminalId })).to.equal(0);
    });

    it('should not record the reader when Stripe fails to start the payment', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(ctxTerminalPayment).to.not.be.undefined;
      readersProcessIntentStub.rejects(new Error('Reader offline'));

      const service = new TerminalPaymentService();
      const promise = service.startTerminalPayment(ctxTerminalPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);

      await expect(promise).to.eventually.be.rejectedWith('Reader offline');
      const dbTerminalPayment = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.processedByTerminal).to.be.null;
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.CREATED);
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(0);
    });

    it('should reject a start while another start holds the reader claim', async () => {
      const firstPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      const secondPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(firstPayment).to.not.be.undefined;
      expect(secondPayment).to.not.be.undefined;

      let releaseFirst!: () => void;
      let firstStarted!: () => void;
      const firstAtReader = new Promise<void>((resolve) => { firstStarted = resolve; });
      readersProcessIntentStub.callsFake(() => {
        firstStarted();
        return new Promise<void>((resolve) => { releaseFirst = resolve; });
      });

      const service = new TerminalPaymentService();
      const firstStart = service.startTerminalPayment(firstPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      await firstAtReader;

      const secondStart = service.startTerminalPayment(secondPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      let secondError: unknown;
      try {
        await secondStart;
      } catch (error) {
        secondError = error;
      }
      expect(secondError).to.be.instanceOf(TerminalUnavailableError);
      expect(readersProcessIntentStub).to.have.been.calledOnce;

      releaseFirst();
      const first = await firstStart;
      expect(first.processedByTerminal).to.equal(FAKE_READER_ID);
      const second = await service.getTerminalPayment(secondPayment!.id);
      expect(second!.processedByTerminal).to.be.null;
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(0);

      await ctx.connection.getRepository(TerminalPayment)
        .update(firstPayment!.id, { processedByTerminal: null });
    });

    it('should reject a start whose claim loses a database deadlock to another start', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const deadlock = Object.assign(new Error('Deadlock found when trying to get lock'), { code: 'ER_LOCK_DEADLOCK' });
      stubs.push(sinon.stub(ctx.connection.manager, 'insert')
        .rejects(new QueryFailedError('INSERT INTO `terminal_reader_claim`', [], deadlock)));

      const promise = new TerminalPaymentService().startTerminalPayment(terminalPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      await expect(promise).to.eventually.be.rejectedWith(TerminalUnavailableError);
      expect(readersListStub).to.not.have.been.called;
      expect(readersProcessIntentStub).to.not.have.been.called;
    });

    it('should start payments on different readers at the same time', async () => {
      const otherReaderId = 'fake_other_reader_id_do_not_use';
      readersListStub.resolves({
        data: [
          { id: FAKE_READER_ID, label: 'First reader', last_seen_at: Date.now(), action: null },
          { id: otherReaderId, label: 'Second reader', last_seen_at: Date.now(), action: null },
        ],
      });
      const firstPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      const secondPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(firstPayment).to.not.be.undefined;
      expect(secondPayment).to.not.be.undefined;

      let releaseFirst!: () => void;
      let firstStarted!: () => void;
      const firstAtReader = new Promise<void>((resolve) => { firstStarted = resolve; });
      readersProcessIntentStub.callsFake((terminalId: string) => {
        if (terminalId === FAKE_READER_ID) {
          firstStarted();
          return new Promise<void>((resolve) => { releaseFirst = resolve; });
        }
        return Promise.resolve();
      });

      const service = new TerminalPaymentService();
      const firstStart = service.startTerminalPayment(firstPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      await firstAtReader;

      const second = await service.startTerminalPayment(secondPayment!.id, {
        stripeTerminalId: otherReaderId,
      }, ctx.users[0]);
      expect(second.processedByTerminal).to.equal(otherReaderId);
      expect((await service.getTerminalPayment(firstPayment!.id))!.processedByTerminal).to.be.null;

      releaseFirst();
      const first = await firstStart;
      expect(first.processedByTerminal).to.equal(FAKE_READER_ID);
      expect(readersProcessIntentStub).to.have.been.calledTwice;

      await ctx.connection.getRepository(TerminalPayment)
        .update(firstPayment!.id, { processedByTerminal: null });
      await ctx.connection.getRepository(TerminalPayment)
        .update(secondPayment!.id, { processedByTerminal: null });
    });

    it('should take over an expired claim', async () => {
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;
      await ctx.connection.getRepository(TerminalReaderClaim).save(Object.assign(
        new TerminalReaderClaim(),
        {
          stripeTerminalId: FAKE_READER_ID,
          token: 'expired-claim-token',
          expiresAt: new Date(Date.now() - 1000),
        },
      ));

      const service = new TerminalPaymentService();
      const started = await service.startTerminalPayment(terminalPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);

      expect(started.processedByTerminal).to.equal(FAKE_READER_ID);
      expect(readersProcessIntentStub).to.be.calledOnce;
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(0);
      await ctx.connection.getRepository(TerminalPayment)
        .update(terminalPayment!.id, { processedByTerminal: null });
    });

    it('should not release the claim that replaced an expired start', async () => {
      const firstPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      const secondPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(firstPayment).to.not.be.undefined;
      expect(secondPayment).to.not.be.undefined;

      let releaseFirst!: () => void;
      let releaseSecond!: () => void;
      let firstStarted!: () => void;
      let secondStarted!: () => void;
      const firstAtReader = new Promise<void>((resolve) => { firstStarted = resolve; });
      const secondAtReader = new Promise<void>((resolve) => { secondStarted = resolve; });
      let calls = 0;
      readersProcessIntentStub.callsFake(() => {
        calls += 1;
        if (calls === 1) {
          firstStarted();
          return new Promise<void>((resolve) => { releaseFirst = resolve; });
        }
        secondStarted();
        return new Promise<void>((resolve) => { releaseSecond = resolve; });
      });

      const service = new TerminalPaymentService();
      const firstStart = service.startTerminalPayment(firstPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      await firstAtReader;

      await ctx.connection.getRepository(TerminalReaderClaim).update(
        { stripeTerminalId: FAKE_READER_ID },
        { expiresAt: new Date(Date.now() - 1000) },
      );
      const secondStart = service.startTerminalPayment(secondPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      await secondAtReader;

      const newerClaim = await ctx.connection.getRepository(TerminalReaderClaim)
        .findOneBy({ stripeTerminalId: FAKE_READER_ID });
      expect(newerClaim).to.not.be.null;

      releaseFirst();
      await firstStart;
      const claimAfterLateRelease = await ctx.connection.getRepository(TerminalReaderClaim)
        .findOneBy({ stripeTerminalId: FAKE_READER_ID });
      expect(claimAfterLateRelease).to.not.be.null;
      expect(claimAfterLateRelease!.token).to.equal(newerClaim!.token);

      releaseSecond();
      await secondStart;
      expect(await ctx.connection.getRepository(TerminalReaderClaim)
        .findOneBy({ stripeTerminalId: FAKE_READER_ID })).to.be.null;

      await ctx.connection.getRepository(TerminalPayment)
        .update(firstPayment!.id, { processedByTerminal: null });
      await ctx.connection.getRepository(TerminalPayment)
        .update(secondPayment!.id, { processedByTerminal: null });
    });

    it('should reject when Stripe reports the terminal in use', async () => {
      readersListStub.resolves({
        data: [{
          id: FAKE_READER_ID,
          label: 'Busy reader',
          last_seen_at: Date.now(),
          action: { status: 'in_progress' },
        }],
      });
      const terminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(terminalPayment).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const promise = service.startTerminalPayment(terminalPayment!.id, {
        stripeTerminalId: FAKE_READER_ID,
      }, ctx.users[0]);
      let error: unknown;
      try {
        await promise;
      } catch (caught) {
        error = caught;
      }

      expect(error).to.be.instanceOf(TerminalUnavailableError);
      expect(readersProcessIntentStub).to.not.have.been.called;
      expect(await TerminalReaderClaim.countBy({ stripeTerminalId: FAKE_READER_ID })).to.equal(0);
    });
  });

  describe('#handleTerminalPaymentSuccess', () => {
    it('should correctly create transaction and transfer', async () => {
      const tp = ctx.terminalPayments.find((t) => t.getState() === TerminalPaymentState.PROCESSING);
      expect(tp).to.not.be.undefined;
      const tmpT = tp?.temporaryTransaction!;

      const nrTransactionsBefore = await ctx.connection
        .getRepository(Transaction)
        .count();
      const nrTransfersBefore = await ctx.connection
        .getRepository(Transfer)
        .count();
      const nrTmpTransactionsBefore = await ctx.connection
        .getRepository(TmpTransaction)
        .count();

      const tpCopy = { ...tp };
      tpCopy.stripePaymentIntent!.terminalPayment = tp;

      const res =
        await new TerminalPaymentService().handleTerminalPaymentSuccess(
          tp!.stripePaymentIntent,
        );
      expect(res.finalTransaction).to.not.be.null;
      expect(res.transfer).to.not.be.null;
      expect(res.temporaryTransaction).to.be.null;

      const finalT = res.finalTransaction!;
      const transfer = res.transfer!;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_SETTLE, entityId: String(res.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(res.id));
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.STRIPE);
      expect(entry.changes).to.deep.equal({
        transactionId: finalT.id,
        transferId: transfer.id,
        amount: tp!.stripePaymentIntent.amount.toObject(),
      });

      const nrTransactionsAfter = await ctx.connection
        .getRepository(Transaction)
        .count();
      const nrTransfersAfter = await ctx.connection
        .getRepository(Transfer)
        .count();
      const nrTmpTransactionsAfter = await ctx.connection
        .getRepository(TmpTransaction)
        .count();

      expect(nrTransactionsAfter).to.equal(nrTransactionsBefore + 1);
      expect(nrTransfersAfter).to.equal(nrTransfersBefore + 1);
      expect(nrTmpTransactionsAfter).to.equal(nrTmpTransactionsBefore - 1);

      expect(tmpT.createdBy.id).to.equal(finalT.createdBy.id);
      expect(tmpT.from.id).to.equal(finalT.from.id);
      expect(tmpT.pointOfSale.pointOfSaleId).to.equal(
        finalT.pointOfSale.pointOfSaleId,
      );
      expect(tmpT.pointOfSale.revision).to.equal(finalT.pointOfSale.revision);
      expect(tmpT.subTransactions.length).to.equal(
        finalT.subTransactions.length,
      );
      expect(tmpT.subTransactions.length).to.equal(1);
      expect(tmpT.subTransactions[0].to.id).to.equal(
        finalT.subTransactions[0].to.id,
      );
      expect(tmpT.subTransactions[0].container.containerId).to.equal(
        finalT.subTransactions[0].container.containerId,
      );
      expect(tmpT.subTransactions[0].container.revision).to.equal(
        finalT.subTransactions[0].container.revision,
      );
      expect(tmpT.subTransactions[0].subTransactionRows.length).to.equal(
        finalT.subTransactions[0].subTransactionRows.length,
      );
      expect(tmpT.subTransactions[0].subTransactionRows.length).to.equal(1);
      expect(tmpT.subTransactions[0].subTransactionRows[0].amount).to.equal(
        finalT.subTransactions[0].subTransactionRows[0].amount,
      );
      expect(
        tmpT.subTransactions[0].subTransactionRows[0].product.productId,
      ).to.equal(
        finalT.subTransactions[0].subTransactionRows[0].product.productId,
      );
      expect(
        tmpT.subTransactions[0].subTransactionRows[0].product.revision,
      ).to.equal(
        finalT.subTransactions[0].subTransactionRows[0].product.revision,
      );

      expect(transfer.amountInclVat.getAmount()).to.equal(
        finalT.subTransactions[0].subTransactionRows[0].amount *
          finalT.subTransactions[0].subTransactionRows[0].product.priceInclVat.getAmount(),
      );
      expect(transfer.to).to.not.be.null;
      expect(transfer.to!.id).to.equal(finalT.from.id);
      expect(transfer.from).to.be.undefined;
      expect(transfer.description).to.equal(
        'Terminal Payment for transaction "3"',
      );

      res.finalTransaction = null;
      res.transfer = null;
      await ctx.connection.getRepository(TerminalPayment).save(res);

      await ctx.connection
        .getRepository(TmpTransaction)
        .save(tp!.temporaryTransaction!);
      await ctx.connection.getRepository(TerminalPayment).save(tp!);
      await ctx.connection.manager.delete(Transaction, finalT.id);
      await ctx.connection.getRepository(Transfer).remove(transfer);
    });
    it('should raise error if paymentIntent is not for TerminalPayment', async () => {
      const { stripeDeposits } = await new DepositSeeder().seed(ctx.users);
      const deposit = stripeDeposits.find((s) => s.transfer == null);
      expect(deposit).to.not.be.undefined;

      const promise = new TerminalPaymentService().handleTerminalPaymentSuccess(
        deposit.stripePaymentIntent,
      );

      await expect(promise).to.eventually.be
        .rejectedWith('Given paymentIntent does not have a TerminalPayment');
    });
    it('should raise error if terminalPayment is not yet procesing', async () => {
      const tp = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(tp).to.not.be.undefined;
      tp.stripePaymentIntent.terminalPayment = tp;

      const promise = new TerminalPaymentService().handleTerminalPaymentSuccess(
        tp.stripePaymentIntent,
      );

      await expect(promise).to.eventually.be
        .rejectedWith('TerminalPayment has state "created", but expected state "processing" or "declined"');
    });
    it('should create transaction and transfer for a declined terminal payment', async () => {
      // The reader stopped after a decline, but the intent still succeeded
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(ctxTerminalPayment).to.not.be.undefined;
      const tmpTransaction = ctxTerminalPayment!.temporaryTransaction!;
      ctxTerminalPayment!.stripePaymentIntent.terminalPayment = ctxTerminalPayment;

      const res = await new TerminalPaymentService().handleTerminalPaymentSuccess(
        ctxTerminalPayment!.stripePaymentIntent,
      );
      expect(res.getState()).to.equal(TerminalPaymentState.PAID);
      expect(res.finalTransaction.from.id).to.equal(tmpTransaction.from.id);
      expect(res.transfer.to.id).to.equal(tmpTransaction.from.id);
      expect(res.transfer.amountInclVat.getAmount()).to.equal(
        ctxTerminalPayment!.stripePaymentIntent.amount.getAmount(),
      );
      expect(await ctx.connection.getRepository(TmpTransaction).findOne({ where: { id: tmpTransaction.id } })).to.be.null;

      // Cleanup, so the seeded DECLINED terminal payment is left intact
      const { finalTransaction, transfer } = res;
      res.finalTransaction = null;
      res.transfer = null;
      await ctx.connection.getRepository(TerminalPayment).save(res);
      await ctx.connection.getRepository(TmpTransaction).save(tmpTransaction);
      await ctx.connection.getRepository(TerminalPayment).save(ctxTerminalPayment!);
      await ctx.connection.manager.delete(Transaction, finalTransaction.id);
      await ctx.connection.getRepository(Transfer).remove(transfer);
    });
    it('should raise error if terminalPayment is already successful', async () => {
      const tp = ctx.terminalPayments.find(
        (t) => t.finalTransaction && t.transfer,
      );
      expect(tp).to.not.be.undefined;
      tp.stripePaymentIntent.terminalPayment = tp;

      const promise = new TerminalPaymentService().handleTerminalPaymentSuccess(
        tp.stripePaymentIntent,
      );

      await expect(promise).to.eventually.be
        .rejectedWith('TerminalPayment has state "paid", but expected state "processing"');
    });
    it('should raise error if the terminal payment cannot be found in the database', async () => {
      const tp = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(tp).to.not.be.undefined;
      tp.stripePaymentIntent.terminalPayment = tp;

      const service = new TerminalPaymentService();
      const getStub = sinon
        .stub(TerminalPaymentService.prototype, 'getTerminalPayment')
        .resolves(undefined);
      stubs.push(getStub);

      const promise = service.handleTerminalPaymentSuccess(tp.stripePaymentIntent);

      await expect(promise).to.eventually.be
        .rejectedWith(`TerminalPayment with ID "${tp.id}" not found!`);
    });
    it('should raise error if the processing terminal payment has no temporary transaction', async () => {
      const tp = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(tp).to.not.be.undefined;
      tp.stripePaymentIntent.terminalPayment = tp;

      // A PROCESSING payment that lost its temporary transaction.
      const fakeTerminalPayment = {
        getState: () => TerminalPaymentState.PROCESSING,
        temporaryTransaction: null,
      } as unknown as TerminalPayment;

      const service = new TerminalPaymentService();
      const getStub = sinon
        .stub(TerminalPaymentService.prototype, 'getTerminalPayment')
        .resolves(fakeTerminalPayment);
      stubs.push(getStub);

      const promise = service.handleTerminalPaymentSuccess(tp.stripePaymentIntent);

      await expect(promise).to.eventually.be
        .rejectedWith('No temporary transaction found to convert to an actual transaction.');
    });
    it('should raise error if the stored transaction is no longer valid', async () => {
      const tp = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(tp).to.not.be.undefined;
      tp.stripePaymentIntent.terminalPayment = tp;

      const verifyStub = sinon
        .stub(TransactionService.prototype, 'verifyTransaction')
        .resolves({ valid: false });
      stubs.push(verifyStub);

      const promise = new TerminalPaymentService().handleTerminalPaymentSuccess(
        tp.stripePaymentIntent,
      );

      await expect(promise).to.eventually.be
        .rejectedWith('Stored transaction is invalid');
    });
    it('should settle a captured payment even if the buyer became inactive meanwhile', async () => {
      const processing = (await TerminalPayment.find()).find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING && t.temporaryTransaction,
      );
      expect(processing, 'no processing terminal payment left to settle').to.not.be.undefined;
      const tp = await new TerminalPaymentService().getTerminalPayment(processing.id);
      tp.stripePaymentIntent.terminalPayment = tp;
      const buyerId = tp.temporaryTransaction.from.id;
      await User.update(buyerId, { active: false });

      // Roll the settlement back so later tests can still use this processing payment.
      const rollback = new Error('rollback');
      try {
        await expect(ctx.connection.manager.transaction(async (manager) => {
          const res = await new TerminalPaymentService(manager).handleTerminalPaymentSuccess(tp.stripePaymentIntent);
          expect(res.finalTransaction).to.not.be.null;
          throw rollback;
        })).to.eventually.be.rejectedWith(rollback);
      } finally {
        await User.update(buyerId, { active: true });
      }
    });
    it('should settle a payment bought by the account of the point of sale', async () => {
      const processing = (await TerminalPayment.find()).find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING && t.temporaryTransaction,
      );
      expect(processing, 'no processing terminal payment left to settle').to.not.be.undefined;
      const till = await User.findOneByOrFail({ id: ctx.validTransactionRequest.from });
      expect(till.type).to.equal(UserType.POINT_OF_SALE);

      // Roll the settlement back so later tests can still use this processing payment.
      const rollback = new Error('rollback');
      await expect(ctx.connection.manager.transaction(async (manager) => {
        await manager.update(TmpTransaction, processing.temporaryTransaction.id, { from: till, createdBy: till });
        const service = new TerminalPaymentService(manager);
        const tp = await service.getTerminalPayment(processing.id);
        tp.stripePaymentIntent.terminalPayment = tp;

        const res = await service.handleTerminalPaymentSuccess(tp.stripePaymentIntent);
        expect(res.finalTransaction.from.id).to.equal(till.id);
        expect(res.transfer.to.id).to.equal(till.id);
        throw rollback;
      })).to.eventually.be.rejectedWith(rollback);
    });
    it.each(['point of sale', 'container', 'product', 'all'])('should settle a captured payment even if its %s was deleted meanwhile', async (deleted) => {
      const processing = (await TerminalPayment.find()).find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING && t.temporaryTransaction,
      );
      expect(processing, 'no processing terminal payment left to settle').to.not.be.undefined;
      const tp = await new TerminalPaymentService().getTerminalPayment(processing.id);
      tp.stripePaymentIntent.terminalPayment = tp;
      const { from, pointOfSale, subTransactions } = tp.temporaryTransaction;
      const [{ container, subTransactionRows: [{ product }] }] = subTransactions;

      // Roll everything back so later tests can still use this processing payment.
      const rollback = new Error('rollback');
      await expect(ctx.connection.manager.transaction(async (manager) => {
        if (deleted === 'point of sale' || deleted === 'all') {
          await manager.softDelete(PointOfSale, pointOfSale.pointOfSaleId);
          await manager.update(User, from.id, { active: false, deleted: true, canGoIntoDebt: false });
        }
        if (deleted === 'container' || deleted === 'all') {
          await manager.softDelete(Container, container.containerId);
        }
        if (deleted === 'product' || deleted === 'all') {
          await manager.softDelete(Product, product.productId);
        }

        const service = new TerminalPaymentService(manager);
        const { transfer } = await service.handleTerminalPaymentSuccess(tp.stripePaymentIntent);
        expect(transfer.to.id).to.equal(from.id);

        // Reload, as the webhook does to report the payment to the point of sale.
        const settled = await service.getTerminalPaymentByPaymentIntentId(tp.stripePaymentIntent.id);
        const response = TerminalPaymentService.asTerminalPaymentResponse(settled);
        expect(response.state).to.equal(TerminalPaymentState.PAID);
        expect(response.transfer.amountInclVat).to.deep.equal(tp.stripePaymentIntent.amount.toObject());
        expect(response.transaction.from.id).to.equal(from.id);
        expect(response.transaction.pointOfSale.id).to.equal(pointOfSale.pointOfSaleId);
        const sold = response.transaction.subTransactions.find((s) => s.container.id === container.containerId);
        expect(sold.subTransactionRows.map((r) => r.product.id)).to.include(product.productId);
        throw rollback;
      })).to.eventually.be.rejectedWith(rollback);
    });
    it('should raise error if no transaction context is returned', async () => {
      const tp = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(tp).to.not.be.undefined;
      tp.stripePaymentIntent.terminalPayment = tp;

      const verifyStub = sinon
        .stub(TransactionService.prototype, 'verifyTransaction')
        .resolves({ valid: true, context: undefined });
      stubs.push(verifyStub);

      const promise = new TerminalPaymentService().handleTerminalPaymentSuccess(
        tp.stripePaymentIntent,
      );

      await expect(promise).to.eventually.be
        .rejectedWith('No context given');
    });
  });

  describe('#declineTerminalPayment', () => {
    it('should take a processing terminal payment off its reader without calling Stripe', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "PROCESSING"',
      ).to.not.be.undefined;
      const { processedByTerminal } = ctxTerminalPayment!;
      const tmpTransactionId = ctxTerminalPayment!.temporaryTransaction!.id;

      // The webhook records the decline before taking the payment off its reader
      const status = await ctx.connection.getRepository(StripePaymentIntentStatus).save({
        stripePaymentIntent: ctxTerminalPayment!.stripePaymentIntent,
        state: StripePaymentIntentState.FAILED,
      });
      const result = await new TerminalPaymentService().declineTerminalPayment(ctxTerminalPayment!.id);

      // The reader action already ended, and the intent is kept
      expect(readersCancelActionStub).to.not.be.called;
      expect(paymentIntentsCancelStub).to.not.be.called;
      expect(result.processedByTerminal).to.be.null;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_DECLINE, entityId: String(ctxTerminalPayment!.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(ctxTerminalPayment!.id));
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.STRIPE);
      expect(entry.changes).to.deep.equal({ stripeTerminalId: processedByTerminal });

      // The payment keeps its temporary transaction, so it can be sent again
      const dbTerminalPayment = await new TerminalPaymentService().getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.DECLINED);
      expect(dbTerminalPayment!.processedByTerminal).to.be.null;
      expect(dbTerminalPayment!.temporaryTransaction!.id).to.equal(tmpTransactionId);

      await ctx.connection.getRepository(StripePaymentIntentStatus).remove(status);
      await ctx.connection.getRepository(TerminalPayment).update(ctxTerminalPayment!.id, { processedByTerminal });
    });
    it('should throw when terminal payment is not processing', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const promise = new TerminalPaymentService().declineTerminalPayment(ctxTerminalPayment!.id);

      await expect(promise).to.eventually.be.rejectedWith(InvalidStateTransitionError, 'TerminalPayment has state "created", but expected state "processing"');
      expect(paymentIntentsCancelStub).to.not.have.been.called;
    });
    it('should throw when terminal payment does not exist', async () => {
      const id = ctx.terminalPayments.length + 100;

      const promise = new TerminalPaymentService().declineTerminalPayment(id);

      await expect(promise).to.eventually.be.rejectedWith(NotFoundError, `TerminalPayment with ID "${id}" not found`);
    });
  });

  describe('#cancelTerminalPayment', () => {
    const cancel = (id: number, actor: User, sendStripeCancellation = true) => ctx.connection.manager.transaction(
      (manager) => new TerminalPaymentService(manager).cancelTerminalPayment(id, actor, sendStripeCancellation),
    );

    it('should correctly cancel a terminal payment', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const tmpTransactionId = ctxTerminalPayment!.temporaryTransaction!.id;
      const nrTmpTransactionsBefore = await ctx.connection
        .getRepository(TmpTransaction)
        .count();

      const service = new TerminalPaymentService();
      const result = await cancel(ctxTerminalPayment!.id, ctx.users[0]);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(ctxTerminalPayment!.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(ctxTerminalPayment!.id));
      expect(entry.actor.id).to.equal(ctx.users[0].id);
      expect(entry.systemActor).to.be.null;
      expect(entry.changes).to.be.null;

      expect(readersCancelActionStub).to.be.calledOnceWith(
        ctxTerminalPayment.processedByTerminal,
      );
      expect(paymentIntentsCancelStub).to.be.calledOnceWith(
        ctxTerminalPayment!.stripePaymentIntent.stripeId,
      );

      expect(result).to.not.be.null;
      expect(result.temporaryTransaction).to.be.null;
      expect(result.getState()).to.equal(
        TerminalPaymentState.CANCELLED,
      );
      expect(result.stripePaymentIntent.cancelledWithAPI).to.be.true;

      const dbTerminalPayment = await service.getTerminalPayment(
        ctxTerminalPayment!.id,
      );
      expect(dbTerminalPayment!.temporaryTransaction).to.be.null;
      expect(dbTerminalPayment!.getState()).to.equal(
        TerminalPaymentState.CANCELLED,
      );

      const nrTmpTransactionsAfter = await ctx.connection
        .getRepository(TmpTransaction)
        .count();
      expect(nrTmpTransactionsAfter).to.equal(nrTmpTransactionsBefore - 1);
      const removedTmp = await ctx.connection
        .getRepository(TmpTransaction)
        .findOne({ where: { id: tmpTransactionId } });
      expect(removedTmp).to.be.null;

      // Cleanup: restore the temporary transaction and re-attach it, and reset
      // the payment intent's cancelledWithAPI flag, so the seeded CREATED
      // terminal payment is left intact for other tests.
      ctxTerminalPayment!.stripePaymentIntent.cancelledWithAPI = false;
      await ctx.connection
        .getRepository(StripePaymentIntent)
        .save(ctxTerminalPayment!.stripePaymentIntent);
      await ctx.connection
        .getRepository(TmpTransaction)
        .save(ctxTerminalPayment!.temporaryTransaction!);
      await ctx.connection
        .getRepository(TerminalPayment)
        .save(ctxTerminalPayment!);
    });
    it('should cancel a declined terminal payment and its intent at Stripe', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.DECLINED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "DECLINED"',
      ).to.not.be.undefined;

      const service = new TerminalPaymentService();
      const result = await service.cancelTerminalPayment(ctxTerminalPayment!.id, ctx.users[0]);

      // No reader is processing it, but its intent is still open at Stripe
      expect(readersCancelActionStub).to.not.be.called;
      expect(paymentIntentsCancelStub).to.be.calledOnceWith(
        ctxTerminalPayment!.stripePaymentIntent.stripeId,
      );
      expect(result.getState()).to.equal(TerminalPaymentState.CANCELLED);
      const dbTerminalPayment = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.CANCELLED);

      ctxTerminalPayment!.stripePaymentIntent.cancelledWithAPI = false;
      await ctx.connection
        .getRepository(StripePaymentIntent)
        .save(ctxTerminalPayment!.stripePaymentIntent);
      await ctx.connection
        .getRepository(TmpTransaction)
        .save(ctxTerminalPayment!.temporaryTransaction!);
      await ctx.connection
        .getRepository(TerminalPayment)
        .save(ctxTerminalPayment!);
    });
    it('should not cancel terminal payment at Stripe when instructed', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const tmpTransactionId = ctxTerminalPayment!.temporaryTransaction!.id;
      const nrTmpTransactionsBefore = await ctx.connection
        .getRepository(TmpTransaction)
        .count();

      const service = new TerminalPaymentService();
      const result = await cancel(ctxTerminalPayment!.id, ctx.users[0], false);

      expect(paymentIntentsCancelStub).to.not.be.called;
      expect(readersCancelActionStub).to.not.be.called;

      expect(result).to.not.be.null;
      expect(result.temporaryTransaction).to.be.null;
      expect(result.getState()).to.equal(
        TerminalPaymentState.CANCELLED,
      );
      expect(result.stripePaymentIntent.cancelledWithAPI).to.equal(ctxTerminalPayment.stripePaymentIntent.cancelledWithAPI);

      const dbTerminalPayment = await service.getTerminalPayment(
        ctxTerminalPayment!.id,
      );
      expect(dbTerminalPayment!.temporaryTransaction).to.be.null;
      expect(dbTerminalPayment!.getState()).to.equal(
        TerminalPaymentState.CANCELLED,
      );

      const nrTmpTransactionsAfter = await ctx.connection
        .getRepository(TmpTransaction)
        .count();
      expect(nrTmpTransactionsAfter).to.equal(nrTmpTransactionsBefore - 1);
      const removedTmp = await ctx.connection
        .getRepository(TmpTransaction)
        .findOne({ where: { id: tmpTransactionId } });
      expect(removedTmp).to.be.null;

      // Cleanup: restore the temporary transaction and re-attach it, and reset
      // the payment intent's cancelledWithAPI flag, so the seeded CREATED
      // terminal payment is left intact for other tests.
      ctxTerminalPayment!.stripePaymentIntent.cancelledWithAPI = false;
      await ctx.connection
        .getRepository(StripePaymentIntent)
        .save(ctxTerminalPayment!.stripePaymentIntent);
      await ctx.connection
        .getRepository(TmpTransaction)
        .save(ctxTerminalPayment!.temporaryTransaction!);
      await ctx.connection
        .getRepository(TerminalPayment)
        .save(ctxTerminalPayment!);
    });
    it('should not cancel reader action if intent is not processing', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const tmpTransactionId = ctxTerminalPayment!.temporaryTransaction!.id;
      const nrTmpTransactionsBefore = await ctx.connection
        .getRepository(TmpTransaction)
        .count();

      const service = new TerminalPaymentService();
      const result = await cancel(ctxTerminalPayment!.id, ctx.users[0]);

      expect(readersCancelActionStub).to.not.be.called;
      expect(paymentIntentsCancelStub).to.be.calledOnceWith(
        ctxTerminalPayment!.stripePaymentIntent.stripeId,
      );

      expect(result).to.not.be.null;
      expect(result.temporaryTransaction).to.be.null;
      expect(result.getState()).to.equal(
        TerminalPaymentState.CANCELLED,
      );
      expect(result.stripePaymentIntent.cancelledWithAPI).to.equal(true);

      const dbTerminalPayment = await service.getTerminalPayment(
        ctxTerminalPayment!.id,
      );
      expect(dbTerminalPayment!.temporaryTransaction).to.be.null;
      expect(dbTerminalPayment!.getState()).to.equal(
        TerminalPaymentState.CANCELLED,
      );

      const nrTmpTransactionsAfter = await ctx.connection
        .getRepository(TmpTransaction)
        .count();
      expect(nrTmpTransactionsAfter).to.equal(nrTmpTransactionsBefore - 1);
      const removedTmp = await ctx.connection
        .getRepository(TmpTransaction)
        .findOne({ where: { id: tmpTransactionId } });
      expect(removedTmp).to.be.null;

      // Cleanup: restore the temporary transaction and re-attach it, and reset
      // the payment intent's cancelledWithAPI flag, so the seeded CREATED
      // terminal payment is left intact for other tests.
      ctxTerminalPayment!.stripePaymentIntent.cancelledWithAPI = false;
      await ctx.connection
        .getRepository(StripePaymentIntent)
        .save(ctxTerminalPayment!.stripePaymentIntent);
      await ctx.connection
        .getRepository(TmpTransaction)
        .save(ctxTerminalPayment!.temporaryTransaction!);
      await ctx.connection
        .getRepository(TerminalPayment)
        .save(ctxTerminalPayment!);
    });
    it('should throw when terminal payment is already processed', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PAID,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "PAID"',
      ).to.not.be.undefined;

      const promise = cancel(ctxTerminalPayment!.id, ctx.users[0], false);

      await expect(promise).to.eventually.be.rejectedWith('TerminalPayment has state "paid", but expected state "created", "processing" or "declined"');
      expect(readersCancelActionStub).to.not.have.been.called;
      expect(paymentIntentsCancelStub).to.not.have.been.called;
    });
    it('should leave the terminal payment untouched when Stripe fails to cancel', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(ctxTerminalPayment).to.not.be.undefined;
      paymentIntentsCancelStub.rejects(new Error('Stripe is down'));

      const service = new TerminalPaymentService();
      const promise = service.cancelTerminalPayment(ctxTerminalPayment!.id, ctx.users[0]);

      await expect(promise).to.eventually.be.rejectedWith('Stripe is down');
      const dbTerminalPayment = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.temporaryTransaction).to.not.be.null;
      expect(dbTerminalPayment!.stripePaymentIntent.cancelledWithAPI).to.equal(false);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.PROCESSING);
    });

    it.each(['succeeded', 'processing'])('should reject without changing the terminal payment when the intent is %s', async (status) => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      paymentIntentsCancelStub.rejects(Object.assign(new Error(`Intent is ${status}`), {
        code: 'payment_intent_unexpected_state',
        payment_intent: { status },
      }));
      const auditsBefore = await AuditLogEntry.count({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(ctxTerminalPayment!.id) },
      });

      const promise = new TerminalPaymentService().cancelTerminalPayment(ctxTerminalPayment!.id, ctx.users[0]);

      await expect(promise).to.eventually.be.rejectedWith(InvalidStateTransitionError);
      const dbTerminalPayment = await ctx.service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.CREATED);
      expect(dbTerminalPayment!.temporaryTransaction).to.not.be.null;
      expect(dbTerminalPayment!.stripePaymentIntent.cancelledWithAPI).to.be.false;
      expect(await AuditLogEntry.count({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(ctxTerminalPayment!.id) },
      })).to.equal(auditsBefore);
    });

    it('should reject without changing the terminal payment when the reader is busy', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "PROCESSING"',
      ).to.not.be.undefined;

      readersCancelActionStub.rejects(Object.assign(new Error('Reader is busy'), {
        code: 'terminal_reader_busy',
      }));
      const auditsBefore = await AuditLogEntry.count({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(ctxTerminalPayment!.id) },
      });

      const promise = new TerminalPaymentService().cancelTerminalPayment(ctxTerminalPayment!.id, ctx.users[0]);

      await expect(promise).to.eventually.be.rejectedWith(InvalidStateTransitionError);
      expect(paymentIntentsCancelStub).to.not.have.been.called;
      const dbTerminalPayment = await ctx.service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(dbTerminalPayment!.temporaryTransaction).to.not.be.null;
      expect(dbTerminalPayment!.stripePaymentIntent.cancelledWithAPI).to.be.false;
      expect(await AuditLogEntry.count({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(ctxTerminalPayment!.id) },
      })).to.equal(auditsBefore);
    });

    it('should leave other reader failures as server errors', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "PROCESSING"',
      ).to.not.be.undefined;

      readersCancelActionStub.rejects(Object.assign(new Error('Reader is offline'), {
        code: 'terminal_reader_offline',
      }));

      const promise = new TerminalPaymentService().cancelTerminalPayment(ctxTerminalPayment!.id, ctx.users[0]);

      await expect(promise).to.eventually.be.rejectedWith('Reader is offline');
      expect(paymentIntentsCancelStub).to.not.have.been.called;
      const dbTerminalPayment = await ctx.service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(dbTerminalPayment!.temporaryTransaction).to.not.be.null;
    });

    it('should complete the local cancellation when Stripe reports the intent already canceled', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.CREATED,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "CREATED"',
      ).to.not.be.undefined;

      const tmpTransactionId = ctxTerminalPayment!.temporaryTransaction!.id;
      const nrTmpTransactionsBefore = await ctx.connection.getRepository(TmpTransaction).count();
      paymentIntentsCancelStub.rejects(Object.assign(new Error('Intent is canceled'), {
        code: 'payment_intent_unexpected_state',
        payment_intent: { status: 'canceled' },
      }));

      const service = new TerminalPaymentService();
      const result = await service.cancelTerminalPayment(ctxTerminalPayment!.id, ctx.users[0]);

      expect(result.getState()).to.equal(TerminalPaymentState.CANCELLED);
      expect(result.temporaryTransaction).to.be.null;
      expect(result.stripePaymentIntent.cancelledWithAPI).to.be.true;
      const dbTerminalPayment = await service.getTerminalPayment(ctxTerminalPayment!.id);
      expect(dbTerminalPayment!.getState()).to.equal(TerminalPaymentState.CANCELLED);
      expect(dbTerminalPayment!.temporaryTransaction).to.be.null;
      expect(dbTerminalPayment!.stripePaymentIntent.cancelledWithAPI).to.be.true;
      expect(await ctx.connection.getRepository(TmpTransaction).count()).to.equal(nrTmpTransactionsBefore - 1);
      expect(await ctx.connection.getRepository(TmpTransaction).findOne({ where: { id: tmpTransactionId } })).to.be.null;

      // Cleanup: restore the seeded terminal payment.
      ctxTerminalPayment!.stripePaymentIntent.cancelledWithAPI = false;
      await ctx.connection.getRepository(StripePaymentIntent).save(ctxTerminalPayment!.stripePaymentIntent);
      await ctx.connection.getRepository(TmpTransaction).save(ctxTerminalPayment!.temporaryTransaction!);
      await ctx.connection.getRepository(TerminalPayment).save(ctxTerminalPayment!);
    });

    it('should reject with the mapped error when the payment settles before the lock', async () => {
      const ctxTerminalPayment = ctx.terminalPayments.find(
        (t) => t.getState() === TerminalPaymentState.PROCESSING,
      );
      expect(
        ctxTerminalPayment,
        'Precondition failed: could not find terminal payment with state "PROCESSING"',
      ).to.not.be.undefined;

      const paymentIntent = await ctx.connection.getRepository(StripePaymentIntent).findOne({
        where: { id: ctxTerminalPayment!.stripePaymentIntent.id },
        relations: { terminalPayment: true, paymentIntentStatuses: true },
      });
      expect(paymentIntent).to.not.be.null;
      paymentIntentsCancelStub.callsFake(async () => {
        await new TerminalPaymentService().handleTerminalPaymentSuccess(paymentIntent!);
        return { id: paymentIntent!.stripeId, status: 'canceled' };
      });

      const promise = new TerminalPaymentService().cancelTerminalPayment(ctxTerminalPayment!.id, ctx.users[0]);

      await expect(promise).to.eventually.be.rejectedWith(InvalidStateTransitionError);
      const settled = await ctx.connection.getRepository(TerminalPayment).findOne({
        where: { id: ctxTerminalPayment!.id },
        relations: { finalTransaction: true, transfer: true },
      });
      expect(settled!.getState()).to.equal(TerminalPaymentState.PAID);

      // Cleanup: undo the simulated settlement.
      const finalTransaction = settled!.finalTransaction!;
      const transfer = settled!.transfer!;
      settled!.finalTransaction = null;
      settled!.transfer = null;
      await ctx.connection.getRepository(TerminalPayment).save(settled!);
      await ctx.connection.getRepository(TmpTransaction).save(ctxTerminalPayment!.temporaryTransaction!);
      await ctx.connection.getRepository(TerminalPayment).save(ctxTerminalPayment!);
      await ctx.connection.manager.delete(Transaction, finalTransaction.id);
      await ctx.connection.getRepository(Transfer).remove(transfer);
      await ctx.connection.getRepository(StripePaymentIntent).update(ctxTerminalPayment!.stripePaymentIntent.id, {
        cancelledWithAPI: false,
      });
    });

    it('should throw when terminal payment does not exist', async () => {
      const id = ctx.terminalPayments.length + 100;

      const promise = cancel(id, ctx.users[0]);

      await expect(promise).to.eventually.be.rejectedWith(NotFoundError, `TerminalPayment with ID "${id}" not found`);
      expect(readersCancelActionStub).to.not.have.been.called;
      expect(paymentIntentsCancelStub).to.not.have.been.called;
    });
  });
});
