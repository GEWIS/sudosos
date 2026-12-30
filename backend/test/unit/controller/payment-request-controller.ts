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

import { DataSource } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import sinon from 'sinon';
import Stripe from 'stripe';
import { request } from '../../helpers/request';

import PaymentRequestController from '../../../src/controller/payment-request-controller';
import UserController from '../../../src/controller/user-controller';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import TaskService from '../../../src/service/task-service';
import Task, { TaskStatus } from '../../../src/entity/task';
import TaskRunner from '../../../src/workers/task-runner';
import Mailer from '../../../src/mailer';
import MailMessage, { Language } from '../../../src/mailer/mail-message';
import { EmailChannel } from '../../../src/notifications/channels/mail-channel';
import Config from '../../../src/config';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { PaymentRequestSeeder } from '../../seed';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import { CreatePaymentRequestRequest } from '../../../src/controller/request/payment-request-request';
import { BasePaymentRequestResponse } from '../../../src/controller/response/payment-request-response';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import UserService from '../../../src/service/user-service';
import { StripeFactory } from '../../../src/service/stripe-service';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import Transfer from '../../../src/entity/transactions/transfer';
import { stubStripeClient } from '../../helpers/stripe-helpers';

describe('PaymentRequestController', (): void => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: PaymentRequestController,
    adminUser: User,
    localUser: User,
    otherUser: User,
    adminToken: string,
    userToken: string,
    otherUserToken: string,
    paymentRequests: PaymentRequest[],
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const adminUser = await User.save({
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    });
    const localUser = await User.save({
      firstName: 'User',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    });
    const otherUser = await User.save({
      firstName: 'Other',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    });

    // Seed 8 PaymentRequests — two per status, all with localUser as beneficiary
    // so the "own vs all" relation checks are exercisable.
    const paymentRequests = await new PaymentRequestSeeder().seed([localUser], adminUser, 8);

    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(localUser, tokenHandler);
    const otherUserToken = await signTokenFor(otherUser, tokenHandler, 'nonce other');

    const controller = new PaymentRequestController({ specification, roleManager });
    const userController = new UserController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/payment-requests', controller.getRouter());
    app.use('/users', userController.getRouter());

    ctx = {
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      otherUser,
      adminToken,
      userToken,
      otherUserToken,
      paymentRequests,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /payment-requests', () => {
    it('should return paginated list for admin', async () => {
      const res = await request(ctx.app)
        .get('/payment-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBasePaymentRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      const records = res.body.records as BasePaymentRequestResponse[];
      expect(records.length).to.equal(ctx.paymentRequests.length);
    });

    it('should return 403 for a regular user (admin-only listing)', async () => {
      const res = await request(ctx.app)
        .get('/payment-requests')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should filter by forId', async () => {
      const res = await request(ctx.app)
        .get('/payment-requests')
        .query({ forId: ctx.localUser.id })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const records = res.body.records as BasePaymentRequestResponse[];
      records.forEach((r) => {
        expect(r.for.id).to.equal(ctx.localUser.id);
      });
    });

    it('should filter by status=PAID', async () => {
      const res = await request(ctx.app)
        .get('/payment-requests')
        .query({ status: 'PAID' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const records = res.body.records as BasePaymentRequestResponse[];
      records.forEach((r) => {
        expect(r.status).to.equal(PaymentRequestStatus.PAID);
      });
      const expected = ctx.paymentRequests.filter(
        (p) => p.status === PaymentRequestStatus.PAID,
      ).length;
      expect(records.length).to.equal(expected);
    });

    it('should return 400 on unknown status token', async () => {
      const res = await request(ctx.app)
        .get('/payment-requests')
        .query({ status: 'BOGUS' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
    });

    it('should treat repeated status parameters as a union', async () => {
      const res = await request(ctx.app)
        .get('/payment-requests?status=PENDING&status=PAID')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const records = res.body.records as BasePaymentRequestResponse[];
      const allowed = [PaymentRequestStatus.PENDING, PaymentRequestStatus.PAID];
      expect(records.every((r) => allowed.includes(r.status as PaymentRequestStatus))).to.be.true;
      const expected = ctx.paymentRequests.filter(
        (p) => allowed.includes(p.status),
      ).length;
      expect(records.length).to.equal(expected);
    });

    it('should return 400 for comma-separated or lowercase statuses', async () => {
      for (const status of ['PENDING,PAID', 'pending']) {
        const res = await request(ctx.app)
          .get('/payment-requests')
          .query({ status })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
      }
    });

    it('should return 401 without bearer token', async () => {
      const res = await request(ctx.app).get('/payment-requests');
      expect(res.status).to.equal(401);
    });
  });

  describe('GET /users/:id/payment-requests', () => {
    it('should return own requests for a regular user hitting their own id', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.localUser.id}/payment-requests`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBasePaymentRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      const records = res.body.records as BasePaymentRequestResponse[];
      records.forEach((r) => {
        expect(r.for.id).to.equal(ctx.localUser.id);
      });
      expect(records.length).to.equal(ctx.paymentRequests.length);
    });

    it('should return 403 when a regular user requests another user\'s list', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.otherUser.id}/payment-requests`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should allow an admin to list any user\'s requests', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.localUser.id}/payment-requests`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const records = res.body.records as BasePaymentRequestResponse[];
      records.forEach((r) => {
        expect(r.for.id).to.equal(ctx.localUser.id);
      });
      expect(records.length).to.equal(ctx.paymentRequests.length);
    });

    it('should allow an admin to list the requests of a soft-deleted user', async () => {
      const deletedUser = await User.save({
        firstName: 'Deleted', type: UserType.MEMBER, active: false, deleted: true,
      } as User);
      const [paymentRequest] = await new PaymentRequestSeeder().seed([deletedUser], ctx.adminUser, 1);
      try {
        const res = await request(ctx.app)
          .get(`/users/${deletedUser.id}/payment-requests`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        const records = res.body.records as BasePaymentRequestResponse[];
        expect(records.map((r) => r.uuid)).to.deep.equal([paymentRequest.id]);
      } finally {
        // Other tests count every request.
        await PaymentRequest.remove(paymentRequest);
      }
    });

    it('should return an empty list when the user has no requests', async () => {
      const res = await request(ctx.app)
        .get(`/users/${ctx.otherUser.id}/payment-requests`)
        .set('Authorization', `Bearer ${ctx.otherUserToken}`);
      expect(res.status).to.equal(200);
      const records = res.body.records as BasePaymentRequestResponse[];
      expect(records.length).to.equal(0);
    });

    it('should return 404 for an unknown user id', async () => {
      const res = await request(ctx.app)
        .get('/users/999999/payment-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('USER_NOT_FOUND');
      expect(res.body.message).to.be.a('string');
    });
  });

  describe('beneficiary account state', () => {
    const states = [
      { name: 'active', active: true, deleted: false },
      { name: 'inactive', active: false, deleted: false },
      { name: 'soft-deleted', active: false, deleted: true },
    ];
    let requests: PaymentRequest[];

    beforeAll(async () => {
      requests = [];
      for (const { name, active, deleted } of states) {
        const beneficiary = await User.save({
          firstName: name, email: 'beneficiary@example.com', type: UserType.MEMBER, active, deleted,
        } as User);
        requests.push(await PaymentRequest.save(Object.assign(new PaymentRequest(), {
          for: beneficiary,
          createdBy: ctx.adminUser,
          amount: DineroTransformer.Instance.from(1000),
          expiresAt: new Date(Date.now() + 86400000),
        })));
      }
    });

    afterAll(async () => {
      // Other tests count every request.
      await PaymentRequest.remove(requests);
    });

    states.forEach(({ name, active, deleted }, i) => {
      it(`should return the account state in the lists and the single response (${name})`, async () => {
        const { id: uuid, for: beneficiary } = requests[i];
        const get = async (path: string) => {
          const res = await request(ctx.app).get(path).set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(res.status).to.equal(200);
          return res.body;
        };
        const single = await get(`/payment-requests/${uuid}`);
        const all = await get('/payment-requests');
        const ofUser = await get(`/users/${beneficiary.id}/payment-requests`);

        const responses = ([single, ...all.records, ...ofUser.records] as BasePaymentRequestResponse[])
          .filter((r) => r.uuid === uuid);
        expect(responses).to.have.length(3);
        for (const response of responses) {
          expect(response.for).to.deep.equal({
            id: beneficiary.id, firstName: name, lastName: '', nickname: null, type: beneficiary.type, active, deleted,
          });
          expect(response.createdBy).to.not.have.any.keys('active', 'deleted');
        }
        expect(ctx.specification.validateModel('BasePaymentRequestResponse', single, false, true).valid).to.be.true;
      });
    });
  });

  describe('GET /payment-requests/:id', () => {
    it('should return own PaymentRequest for regular user', async () => {
      const own = ctx.paymentRequests[0];
      const res = await request(ctx.app)
        .get(`/payment-requests/${own.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.uuid).to.equal(own.id);
      expect(ctx.specification.validateModel(
        'BasePaymentRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should return 403 when another user tries to fetch someone else\'s request', async () => {
      // otherUser is not the beneficiary and has no `get:all:PaymentRequest` permission.
      const foreign = ctx.paymentRequests[0];
      const res = await request(ctx.app)
        .get(`/payment-requests/${foreign.id}`)
        .set('Authorization', `Bearer ${ctx.otherUserToken}`);
      expect(res.status).to.equal(403);
    });

    it('should not let a forId in the body grant own access to someone else\'s request', async () => {
      const foreign = ctx.paymentRequests[0];
      const res = await request(ctx.app)
        .get(`/payment-requests/${foreign.id}`)
        .set('Authorization', `Bearer ${ctx.otherUserToken}`)
        .send({ forId: ctx.otherUser.id });
      expect(res.status).to.equal(403);

      for (const action of ['cancel', 'start']) {
        const write = await request(ctx.app)
          .post(`/payment-requests/${foreign.id}/${action}`)
          .set('Authorization', `Bearer ${ctx.otherUserToken}`)
          .send({ forId: ctx.otherUser.id });
        expect(write.status).to.equal(403);
      }
    });

    it('should return 200 for admin regardless of ownership', async () => {
      const req = ctx.paymentRequests[0];
      const res = await request(ctx.app)
        .get(`/payment-requests/${req.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.uuid).to.equal(req.id);
    });

    it('should return 404 for unknown id', async () => {
      const res = await request(ctx.app)
        .get('/payment-requests/00000000-0000-0000-0000-000000000000')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
  });

  describe('POST /payment-requests', () => {
    const futureDate = (): string => new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

    it('should create a PaymentRequest for self (regular user)', async () => {
      const body: CreatePaymentRequestRequest = {
        forId: ctx.localUser.id,
        amount: { amount: 1250, precision: 2, currency: 'EUR' },
        expiresAt: futureDate(),
        description: 'Unit test self-create',
      };
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(body);
      expect(res.status).to.equal(201);
      expect(res.body.for.id).to.equal(ctx.localUser.id);
      expect(res.body.amount.amount).to.equal(1250);
      expect(res.body.status).to.equal(PaymentRequestStatus.PENDING);
      expect(ctx.specification.validateModel(
        'CreatedPaymentRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should return HTTP 500 when looking up the beneficiary fails', async () => {
      const lookup = sinon.stub(UserService.prototype, 'getSingleUser').rejects(new Error('Connection lost'));
      try {
        const res = await request(ctx.app)
          .post('/payment-requests')
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .send({
            forId: ctx.localUser.id,
            amount: { amount: 1250, precision: 2, currency: 'EUR' },
            expiresAt: futureDate(),
          });
        expect(lookup.calledOnce).to.be.true;
        expect(res.status).to.equal(500);
        expect(res.body.code).to.equal('INTERNAL_SERVER_ERROR');
      } finally {
        lookup.restore();
      }
    });

    describe('email to the beneficiary', () => {
      let send: sinon.SinonStub;

      beforeEach(async () => {
        await Task.clear();
        send = sinon.stub().resolves();
        sinon.stub(Mailer, 'getInstance').returns({ send } as unknown as Mailer);
      });

      afterEach(() => {
        sinon.restore();
      });

      async function createFor(email: string) {
        const beneficiary = await User.save({
          firstName: 'Alumnus', type: UserType.MEMBER, active: false, email,
        } as User);
        await Transfer.save({ fromId: beneficiary.id, amountInclVat: DineroTransformer.Instance.from(1840) });
        const res = await request(ctx.app)
          .post('/payment-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            forId: beneficiary.id,
            amount: { amount: 1840, precision: 2, currency: 'EUR' },
            expiresAt: futureDate(),
            description: 'Remaining debt',
          });
        expect(res.status).to.equal(201);
        return { beneficiary, res };
      }

      it('should send the payment link, also to an inactive user', async () => {
        const { beneficiary, res } = await createFor('alumnus@example.test');

        expect(res.body.emailSent).to.be.true;
        expect(send.called).to.be.false;
        await new TaskRunner().runOne();
        expect(send.calledOnce).to.be.true;
        const [to, message] = send.firstCall.args as [User, MailMessage<unknown>];
        expect(to.id).to.equal(beneficiary.id);
        const { text } = message.getOptions(to, Language.ENGLISH);
        expect(text).to.include(`${Config.get().app.frontendUrl}/pay/${res.body.uuid}`);
        expect(text).to.include('Remaining debt');
      });

      it('should create the request and report no email when the user has no address', async () => {
        for (const empty of ['', '   ']) {
          const { res } = await createFor(empty);

          expect(res.body.emailSent).to.be.false;
          expect(send.called).to.be.false;
        }
      });

      it('should create the request and report no email when queueing fails', async () => {
        sinon.stub(TaskService.prototype, 'enqueue').rejects(new Error('Queue unavailable'));
        const { res } = await createFor('unreachable@example.test');

        expect(res.body.emailSent).to.be.false;
        expect(await PaymentRequest.countBy({ id: res.body.uuid })).to.equal(1);
      });

      it('should still report emailSent true when logging the notification fails after sending', async () => {
        sinon.stub(EmailChannel.prototype, 'log').rejects(new Error('log insert failed'));
        const { res } = await createFor('logged-fail@example.test');

        expect(res.body.emailSent).to.be.true;
        expect(send.called).to.be.false;
        await new TaskRunner().runOne();
        expect(send.calledOnce).to.be.true;
        expect(await Task.countBy({ status: TaskStatus.Completed })).to.equal(1);
      });
    });

    it('should return 409 USER_INACTIVE when an inactive beneficiary does not owe the amount', async () => {
      const beneficiary = await User.save({ firstName: 'Alumnus', type: UserType.MEMBER, active: false } as User);
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          forId: beneficiary.id,
          amount: { amount: 1840, precision: 2, currency: 'EUR' },
          expiresAt: futureDate(),
        });

      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('USER_INACTIVE');
      expect(ctx.specification.validateModel('PaymentRequestErrorResponse', res.body, false, true).valid).to.be.true;
      expect(await PaymentRequest.countBy({ for: { id: beneficiary.id } })).to.equal(0);
    });

    it('should record the payment request id on the audit entry', async () => {
      const body: CreatePaymentRequestRequest = {
        forId: ctx.localUser.id,
        amount: { amount: 1300, precision: 2, currency: 'EUR' },
        expiresAt: futureDate(),
      };
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(body);
      expect(res.status).to.equal(201);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYMENT_REQUEST_CREATE, entityId: res.body.uuid },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entry.entityId).to.equal(res.body.uuid);
    });

    it('should return 403 when regular user tries to create for someone else', async () => {
      const body: CreatePaymentRequestRequest = {
        forId: ctx.otherUser.id,
        amount: { amount: 500, precision: 2, currency: 'EUR' },
        expiresAt: futureDate(),
      };
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(body);
      expect(res.status).to.equal(403);
    });

    it('should allow admin to create for any user', async () => {
      const body: CreatePaymentRequestRequest = {
        forId: ctx.otherUser.id,
        amount: { amount: 750, precision: 2, currency: 'EUR' },
        expiresAt: futureDate(),
      };
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body);
      expect(res.status).to.equal(201);
      expect(res.body.for.id).to.equal(ctx.otherUser.id);
    });

    it('should return 404 when beneficiary user does not exist', async () => {
      const body: CreatePaymentRequestRequest = {
        forId: 999999,
        amount: { amount: 500, precision: 2, currency: 'EUR' },
        expiresAt: futureDate(),
      };
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body);
      expect(res.status).to.equal(404);
    });

    it('should return 400 on invalid expiresAt', async () => {
      const body = {
        forId: ctx.localUser.id,
        amount: { amount: 500, precision: 2, currency: 'EUR' },
        expiresAt: 'not-a-date',
      };
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_EXPIRES_AT');
    });

    it('should accept the minimum amount of 50 cents', async () => {
      const res = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          forId: ctx.localUser.id,
          amount: { amount: 50, precision: 2, currency: 'EUR' },
          expiresAt: futureDate(),
        });
      expect(res.status).to.equal(201);
    });

    describe('validation rejects without creating a request', () => {
      const validBody = () => ({
        forId: ctx.localUser.id,
        amount: { amount: 500, precision: 2, currency: 'EUR' },
        expiresAt: futureDate(),
      });

      const expectRejected = async (
        body: object,
        code: string,
      ): Promise<void> => {
        const before = await PaymentRequest.count();
        const res = await request(ctx.app)
          .post('/payment-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(body);
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal(code);
        expect(await PaymentRequest.count()).to.equal(before);
      };

      it('should reject a past expiry with INVALID_EXPIRES_AT', async () => {
        await expectRejected({
          ...validBody(),
          expiresAt: new Date(Date.now() - 1000).toISOString(),
        }, 'INVALID_EXPIRES_AT');
      });

      it('should reject invalid amounts with INVALID_AMOUNT', async () => {
        const invalidAmounts = [
          { amount: 49, precision: 2, currency: 'EUR' },
          { amount: 0, precision: 2, currency: 'EUR' },
          { amount: -100, precision: 2, currency: 'EUR' },
          { amount: 1000, precision: 3, currency: 'EUR' },
          { amount: 1000, precision: 2, currency: 'USD' },
        ];
        for (const amount of invalidAmounts) {
          await expectRejected({ ...validBody(), amount }, 'INVALID_AMOUNT');
        }
      });

      it('should answer 400 for a non-integer or malformed amount', async () => {
        const malformedAmounts: unknown[] = [
          { amount: 12.5, precision: 2, currency: 'EUR' },
          { amount: '100', precision: 2, currency: 'EUR' },
          null,
        ];
        for (const amount of malformedAmounts) {
          const before = await PaymentRequest.count();
          const res = await request(ctx.app)
            .post('/payment-requests')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ ...validBody(), amount });
          expect(res.status).to.equal(400);
          expect(await PaymentRequest.count()).to.equal(before);
        }
      });

      it('should reject a description over 255 characters with DESCRIPTION_TOO_LONG', async () => {
        await expectRejected({
          ...validBody(),
          description: 'x'.repeat(256),
        }, 'DESCRIPTION_TOO_LONG');
      });

      it('should reject a soft-deleted beneficiary with INVALID_BENEFICIARY', async () => {
        const beneficiary = await User.save({
          firstName: 'Deleted Beneficiary',
          type: UserType.MEMBER,
          active: true,
          deleted: true,
        } as User);
        try {
          await expectRejected({ ...validBody(), forId: beneficiary.id }, 'INVALID_BENEFICIARY');
        } finally {
          await User.delete(beneficiary.id);
        }
      });

      it('should reject a POINT_OF_SALE beneficiary with INVALID_BENEFICIARY', async () => {
        const beneficiary = await User.save({
          firstName: 'POS Beneficiary',
          type: UserType.POINT_OF_SALE,
          active: true,
        } as User);
        try {
          await expectRejected({ ...validBody(), forId: beneficiary.id }, 'INVALID_BENEFICIARY');
        } finally {
          await User.delete(beneficiary.id);
        }
      });
    });
  });

  /**
   * Create a PENDING payment request of our own, so tests that change its state leave
   * the seeded requests alone.
   */
  async function createPendingRequest(): Promise<BasePaymentRequestResponse> {
    const body: CreatePaymentRequestRequest = {
      forId: ctx.localUser.id,
      amount: { amount: 900, precision: 2, currency: 'EUR' },
      expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString(),
    };
    const res = await request(ctx.app)
      .post('/payment-requests')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send(body);
    expect(res.status).to.equal(201);
    return res.body as BasePaymentRequestResponse;
  }

  describe('POST /payment-requests/:id/start', () => {
    it('should record the start with the signed-in user as actor', async () => {
      const created = await createPendingRequest();
      const create = sinon.stub().resolves({ id: 'pi_authenticated_start', client_secret: 'secret_test' });
      // Only `paymentIntents.create` is exercised by a successful start.
      const stripeClient = { paymentIntents: { create } } as unknown as Stripe;
      const factoryStub = sinon.stub(StripeFactory, 'create').returns(stripeClient);
      try {
        const res = await request(ctx.app)
          .post(`/payment-requests/${created.uuid}/start`)
          .set('Authorization', `Bearer ${ctx.userToken}`);
        expect(res.status).to.equal(200);
      } finally {
        factoryStub.restore();
      }

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYMENT_REQUEST_START, entityId: created.uuid },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entry.entityId).to.equal(created.uuid);
      expect(entry.actor.id).to.equal(ctx.localUser.id);
      expect(entry.systemActor).to.be.null;
      expect(entry.changes).to.deep.equal({
        stripeId: 'pi_authenticated_start',
        amount: created.amount,
      });
    });

    it('should return 409 while a payment is processing', async () => {
      const created = await createPendingRequest();
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_processing_start_${created.uuid}`,
        amount: DineroTransformer.Instance.from(900),
      } as StripePaymentIntent);
      await PaymentRequestAttempt.save({ paymentRequestUuid: created.uuid, paymentIntentId: intent.id });
      const stripe = stubStripeClient();
      stripe.paymentIntentsRetrieve.resolves({ status: 'processing' });

      try {
        const res = await request(ctx.app)
          .post(`/payment-requests/${created.uuid}/start`)
          .set('Authorization', `Bearer ${ctx.userToken}`);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('PAYMENT_IN_PROGRESS');
        expect(ctx.specification.validateModel('PaymentRequestErrorResponse', res.body, false, true).valid).to.be.true;
      } finally {
        stripe.factory.restore();
      }
    });
  });

  describe('a link that an inactive beneficiary can no longer pay', () => {
    async function createStaleRequest(): Promise<PaymentRequest> {
      const beneficiary = await User.save({ firstName: 'Alumnus', type: UserType.MEMBER, active: false } as User);
      return Object.assign(new PaymentRequest(), {
        for: beneficiary,
        createdBy: ctx.adminUser,
        amount: DineroTransformer.Instance.from(900),
        expiresAt: new Date(Date.now() + 86400000),
      }).save();
    }

    it('should answer 409 USER_INACTIVE when its payment starts', async () => {
      const { id } = await createStaleRequest();
      const res = await request(ctx.app)
        .post(`/payment-requests/${id}/start`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('USER_INACTIVE');
      expect(ctx.specification.validateModel('PaymentRequestErrorResponse', res.body, false, true).valid).to.be.true;
    });

    it('should still be marked fulfilled', async () => {
      const { id } = await createStaleRequest();
      const res = await request(ctx.app)
        .post(`/payment-requests/${id}/mark-fulfilled`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reason: 'bank transfer' });

      expect(res.status).to.equal(200);
      expect(res.body.status).to.equal(PaymentRequestStatus.PAID);
    });
  });

  ['cancel', 'mark-fulfilled'].forEach((action) => {
    it(`POST /payment-requests/:id/${action} should return 409 while a payment is processing`, async () => {
      const created = await createPendingRequest();
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_processing_${action}`,
        amount: DineroTransformer.Instance.from(900),
      } as StripePaymentIntent);
      await PaymentRequestAttempt.save({ paymentRequestUuid: created.uuid, paymentIntentId: intent.id });
      const stripe = stubStripeClient();
      stripe.paymentIntentsRetrieve.resolves({ status: 'processing' });

      try {
        const res = await request(ctx.app)
          .post(`/payment-requests/${created.uuid}/${action}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ reason: 'bank transfer' });
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('PAYMENT_IN_PROGRESS');
        expect(ctx.specification.validateModel('PaymentRequestErrorResponse', res.body, false, true).valid).to.be.true;
      } finally {
        stripe.factory.restore();
      }
    });
  });

  // Seeder assigns statuses by `i % 4`: 0=PENDING, 1=PAID, 2=CANCELLED, 3=EXPIRED.
  // With count=8 we have two rows per status. We use indices explicitly (rather
  // than `.find(status===X)`) so that tests which mutate state (cancel, mark-
  // fulfilled) don't cause the next `.find()` to return a stale reference.
  describe('POST /payment-requests/:id/cancel', () => {
    it('should cancel a PENDING request (admin)', async () => {
      const pending = ctx.paymentRequests[0]; // PENDING
      const res = await request(ctx.app)
        .post(`/payment-requests/${pending.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.status).to.equal(PaymentRequestStatus.CANCELLED);
      expect(res.body.cancelledBy.id).to.equal(ctx.adminUser.id);
    });

    it('should record the cancellation in the audit log', async () => {
      const created = await createPendingRequest();
      const res = await request(ctx.app)
        .post(`/payment-requests/${created.uuid}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYMENT_REQUEST_CANCEL, entityId: created.uuid },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entry.entityId).to.equal(created.uuid);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
    });

    it('should return 409 when cancelling an already-cancelled request', async () => {
      const cancelled = ctx.paymentRequests[2]; // CANCELLED
      const res = await request(ctx.app)
        .post(`/payment-requests/${cancelled.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
    });

    it('should return 409 when cancelling a PAID request', async () => {
      const paid = ctx.paymentRequests[1]; // PAID
      const res = await request(ctx.app)
        .post(`/payment-requests/${paid.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
    });

    it('should return 404 for unknown id', async () => {
      const res = await request(ctx.app)
        .post('/payment-requests/00000000-0000-0000-0000-000000000000/cancel')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });

    it('should allow a beneficiary to cancel a request they created for themselves', async () => {
      const created = await request(ctx.app)
        .post('/payment-requests')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({
          forId: ctx.localUser.id,
          amount: { amount: 900, precision: 2, currency: 'EUR' },
          expiresAt: new Date(Date.now() + 86400000).toISOString(),
        });
      expect(created.status).to.equal(201);

      const res = await request(ctx.app)
        .post(`/payment-requests/${created.body.uuid}/cancel`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.status).to.equal(PaymentRequestStatus.CANCELLED);
      expect(res.body.cancelledBy.id).to.equal(ctx.localUser.id);
    });

    it('should forbid a beneficiary from cancelling a request an admin made for them', async () => {
      const created = await createPendingRequest();
      const res = await request(ctx.app)
        .post(`/payment-requests/${created.uuid}/cancel`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });

  describe('POST /payment-requests/:id/mark-fulfilled', () => {
    it('should mark a PENDING request as PAID with a Transfer', async () => {
      const pending = ctx.paymentRequests[4]; // PENDING (second one, index 0 was cancelled above)
      const res = await request(ctx.app)
        .post(`/payment-requests/${pending.id}/mark-fulfilled`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reason: 'bank transfer 2026-04-23' });
      expect(res.status).to.equal(200);
      expect(res.body.status).to.equal(PaymentRequestStatus.PAID);
      expect(res.body.paidAt).to.not.be.null;
      // The admin performing the escape hatch is recorded for audit.
      expect(res.body.fulfilledBy).to.not.be.null;
      expect(res.body.fulfilledBy.id).to.equal(ctx.adminUser.id);
      expect(res.body.for.id).to.equal(ctx.localUser.id);
      expect(res.body.createdBy?.id).to.equal(ctx.adminUser.id);
      expect(ctx.specification.validateModel(
        'BasePaymentRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should record the reason in the audit log', async () => {
      const created = await createPendingRequest();
      const reason = 'bank transfer 2026-04-24';
      const res = await request(ctx.app)
        .post(`/payment-requests/${created.uuid}/mark-fulfilled`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reason });
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYMENT_REQUEST_MARK_FULFILLED, entityId: created.uuid },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entry.entityId).to.equal(created.uuid);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({ reason });
    });

    it('should return 400 on empty reason', async () => {
      // Body check runs before state check, so any id works.
      const target = ctx.paymentRequests[3]; // EXPIRED
      const res = await request(ctx.app)
        .post(`/payment-requests/${target.id}/mark-fulfilled`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reason: '   ' });
      expect(res.status).to.equal(400);
    });

    it('should return 403 for non-admin (mark-fulfilled requires update:all)', async () => {
      const target = ctx.paymentRequests[3]; // EXPIRED
      const res = await request(ctx.app)
        .post(`/payment-requests/${target.id}/mark-fulfilled`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ reason: 'trying' });
      expect(res.status).to.equal(403);
    });

    it('should return 409 when request is already PAID', async () => {
      const paid = ctx.paymentRequests[5]; // PAID (second one)
      const res = await request(ctx.app)
        .post(`/payment-requests/${paid.id}/mark-fulfilled`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reason: 'late fallback' });
      expect(res.status).to.equal(409);
    });

    it('should return 400 REASON_TOO_LONG when the reason does not fit the transfer description', async () => {
      const created = await createPendingRequest();
      const transferCountBefore = await Transfer.count();
      const res = await request(ctx.app)
        .post(`/payment-requests/${created.uuid}/mark-fulfilled`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reason: 'x'.repeat(255) });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('REASON_TOO_LONG');
      expect(await Transfer.count()).to.equal(transferCountBefore);
      const reloaded = await PaymentRequest.findOneByOrFail({ id: created.uuid });
      expect(reloaded.status).to.equal(PaymentRequestStatus.PENDING);
    });

    it('should return 409 USER_DELETED for a soft-deleted beneficiary without cancelling checkouts', async () => {
      const beneficiary = await User.save({
        firstName: 'Deleted Mark Fulfilled',
        type: UserType.MEMBER,
        active: true,
      } as User);
      let requestId: string | undefined;
      let intentId: number | undefined;
      const stripe = stubStripeClient();
      try {
        const created = await request(ctx.app)
          .post('/payment-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            forId: beneficiary.id,
            amount: { amount: 900, precision: 2, currency: 'EUR' },
            expiresAt: new Date(Date.now() + 86400000).toISOString(),
          });
        expect(created.status).to.equal(201);
        requestId = created.body.uuid;

        const intent = await StripePaymentIntent.save({
          stripeId: 'pi_deleted_beneficiary',
          amount: DineroTransformer.Instance.from(900),
        } as StripePaymentIntent);
        intentId = intent.id;
        await PaymentRequestAttempt.save({
          paymentRequestUuid: requestId,
          paymentIntentId: intent.id,
        });
        await User.update(beneficiary.id, { deleted: true });
        stripe.paymentIntentsRetrieve.resolves({ status: 'requires_payment_method' });

        const transferCountBefore = await Transfer.count();
        const res = await request(ctx.app)
          .post(`/payment-requests/${requestId}/mark-fulfilled`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ reason: 'bank transfer' });
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('USER_DELETED');
        expect(await Transfer.count()).to.equal(transferCountBefore);
        const reloaded = await PaymentRequest.findOneByOrFail({ id: requestId });
        expect(reloaded.status).to.equal(PaymentRequestStatus.PENDING);
        expect(stripe.paymentIntentsCancel.called).to.equal(false);
        expect(stripe.paymentIntentsRetrieve.called).to.equal(false);
      } finally {
        stripe.factory.restore();
        if (requestId) {
          await PaymentRequestAttempt.delete({ paymentRequestUuid: requestId });
          await PaymentRequest.delete({ id: requestId });
        }
        if (intentId !== undefined) await StripePaymentIntent.delete({ id: intentId });
        await User.delete(beneficiary.id);
      }
    });
  });
});
