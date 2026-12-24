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
import { request } from '../../helpers/request';

import PayoutRequestController from '../../../src/controller/payout-request-controller';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import Database from '../../../src/database/database';
import PayoutRequestRequest from '../../../src/controller/request/payout-request-request';
import TokenHandler from '../../../src/authentication/token-handler';
import { payoutRequestRequestSpec } from '../../../src/controller/request/validators/payout-request-request-spec';
import { isFail, validateSpecification } from '../../../src/helpers/specification-validation';
import RoleManager from '../../../src/rbac/role-manager';
import Swagger from '../../../src/start/swagger';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import {
  BasePayoutRequestResponse,
  PayoutRequestResponse,
} from '../../../src/controller/response/payout-request-response';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import { truncateAllTables } from '../../helpers/database-helpers';
import generateBalance, { finishTestDB } from '../../helpers/test-helpers';
import BalanceService from '../../../src/service/balance-service';
import PayoutRequestService from '../../../src/service/payout-request-service';
import {
  acceptCurrentTos, ensureProductionRoles, inUserContext, signTokenFor, tokenFor, UserFactory,
} from '../../helpers/user-factory';
import { PayoutRequestSeeder, UserSeeder } from '../../seed';
import sinon from 'sinon';
import fs from 'fs';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { PdfError } from '../../../src/errors';
import { getLatestStatus } from '../../../src/helpers/latest-status';
import PayoutRequestPdf from '../../../src/entity/file/payout-request-pdf';
import { PAYOUT_REQUEST_PDF_LOCATION } from '../../../src/files/storage';
import AuditService from '../../../src/service/audit-service';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import { stubStripeClient } from '../../helpers/stripe-helpers';
import AuditLogEntry, { AuditAction } from '../../../src/entity/audit/audit-log-entry';

describe('PayoutRequestController', () => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: PayoutRequestController,
    userToken: string,
    adminToken: string,
    users: User[],
    adminUser: User,
    localUser: User,
    payoutRequests: PayoutRequest[],
    validPayoutRequestRequest: PayoutRequestRequest,
  };

  function getValidPayoutRequest(id: number): PayoutRequestRequest {
    return {
      bankAccountNumber: 'NL22 ABNA 0528195913',
      bankAccountName: 'Studievereniging GEWIS',
      forId: id,
    };
  }

  /** Approve a request as admin, for the amount that the admin saw. */
  const approve = (id: number, amount: number) => request(ctx.app)
    .post(`/payout-requests/${id}/approve`)
    .set('Authorization', `Bearer ${ctx.adminToken}`)
    .send({ amount: { amount, precision: 2, currency: 'EUR' } });

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { payoutRequests } = await new PayoutRequestSeeder().seed(users);

    const adminUser = users.filter((u) => u.type === UserType.LOCAL_ADMIN)[0];
    const localUser = users.filter((u) => u.type === UserType.LOCAL_USER)[0];

    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(localUser, tokenHandler);

    const controller = new PayoutRequestController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/payout-requests', controller.getRouter());


    // Every seeded user already has an open request, which blocks a new one.
    const requester = await (await (await UserFactory()).addBalance(1000)).get();
    const validPayoutRequestRequest: PayoutRequestRequest = getValidPayoutRequest(requester.id);

    ctx = {
      connection,
      app,
      specification,
      controller,
      users,
      adminUser,
      localUser,
      payoutRequests,
      adminToken,
      userToken,
      validPayoutRequestRequest,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /payout-requests', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBasePayoutRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return all payout requests if admin', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const payoutRequests = res.body.records as BasePayoutRequestResponse[];
      const pagination = res.body._pagination as PaginationResult;

      expect(payoutRequests.length).to.equal(pagination.take);
      payoutRequests.forEach((req) => {
        const validation = ctx.specification.validateModel('BasePayoutRequestResponse', req, false, true);
        expect(validation.valid).to.be.true;
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(ctx.payoutRequests.length);
    });

    it('should return forbidden if user not admin', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return correct payout requests when single requestedById is set', async () => {
      const requestedById = ctx.payoutRequests[0].requestedBy.id;
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ requestedById });
      expect(res.status).to.equal(200);

      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => req.requestedBy.id === requestedById);
      const payoutRequests = res.body.records as BasePayoutRequestResponse[];

      expect(payoutRequests.length).to.equal(actualPayoutRequests.length);
      payoutRequests.forEach((req) => {
        expect(req.requestedBy.id).to.equal(requestedById);
      });
    });

    it('should return correct payout requests when multiple requestedByIds are set', async () => {
      const ids = Array.from(new Set(ctx.payoutRequests.map((req) => req.requestedBy.id)));
      const requestedById = ids.slice(0, 3);
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ requestedById });
      expect(res.status).to.equal(200);

      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => requestedById.includes(req.requestedBy.id));
      const payoutRequests = res.body.records as BasePayoutRequestResponse[];

      expect(payoutRequests.length).to.equal(actualPayoutRequests.length);
      payoutRequests.forEach((req) => {
        expect(requestedById).to.include(req.requestedBy.id);
      });
    });

    it('should return 400 when requestedBy is a string', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ requestedById: 'yee' });
      expect(res.status).to.equal(400);
    });

    it('should return correct payout requests when single approvedById is set', async () => {
      const approvedById = ctx.payoutRequests.filter(
        (req) => req.approvedBy !== undefined,
      )[0].approvedBy.id;
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ approvedById });
      expect(res.status).to.equal(200);

      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => req.approvedBy !== undefined && req.approvedBy.id === approvedById);
      const payoutRequests = res.body.records as BasePayoutRequestResponse[];

      expect(payoutRequests.length).to.equal(actualPayoutRequests.length);
      payoutRequests.forEach((req) => {
        expect(req.approvedBy.id).to.equal(approvedById);
      });
    });

    it('should return correct payout requests when multiple approvedByIds are set', async () => {
      const ids = Array.from(new Set(ctx.payoutRequests.filter(
        (req) => req.approvedBy !== undefined,
      ).map((req) => req.approvedBy.id)));
      const approvedById = ids.slice(0, 3);
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ approvedById });
      expect(res.status).to.equal(200);

      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => req.approvedBy !== undefined && approvedById.includes(req.approvedBy.id));
      const payoutRequests = res.body.records as BasePayoutRequestResponse[];

      expect(payoutRequests.length).to.equal(actualPayoutRequests.length);
      payoutRequests.forEach((req) => {
        expect(approvedById).to.include(req.approvedBy.id);
      });
    });

    it('should return 400 when approvedById is a string', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ approvedById: 'yee' });
      expect(res.status).to.equal(400);
    });

    it('should return correct transactions when fromDate is set', async () => {
      let fromDate = new Date(ctx.payoutRequests[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      let res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate });
      expect(res.status).to.equal(200);

      let payoutRequests = res.body.records as BasePayoutRequestResponse[];
      expect(payoutRequests.length).to
        .equal(Math.min(defaultPagination(), ctx.payoutRequests.length));
      payoutRequests.forEach((req) => {
        expect(new Date(req.createdAt)).to.be.greaterThan(fromDate);
      });

      fromDate = new Date(ctx.payoutRequests[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate });
      expect(res.status).to.equal(200);
      payoutRequests = res.body.records as BasePayoutRequestResponse[];

      expect(payoutRequests.length).to.equal(0);
    });

    it('should return 400 when fromDate is not a date', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return correct transactions when tillDate is set', async () => {
      let tillDate = new Date(ctx.payoutRequests[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      let res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ tillDate });
      expect(res.status).to.equal(200);

      let payoutRequests = res.body.records as BasePayoutRequestResponse[];
      expect(payoutRequests.length).to
        .equal(Math.min(defaultPagination(), ctx.payoutRequests.length));
      payoutRequests.forEach((req) => {
        expect(new Date(req.createdAt)).to.be.lessThan(tillDate);
      });

      tillDate = new Date(ctx.payoutRequests[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ tillDate });
      expect(res.status).to.equal(200);
      payoutRequests = res.body.records as BasePayoutRequestResponse[];

      expect(payoutRequests.length).to.equal(0);
    });

    it('should return 400 when tillDate is not a date', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ tillDate: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should correctly filter on single status', async () => {
      const status = [PayoutRequestState.CREATED];
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ status });
      expect(res.status).to.equal(200);

      const payoutRequests = res.body.records as BasePayoutRequestResponse[];
      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => {
          if (req.payoutRequestStatus.length === 0) return false;
          return status.includes(req.payoutRequestStatus
            .sort((a, b) => (
              a.createdAt.getTime() < b.createdAt.getTime() ? 1 : -1))[0].state);
        });

      expect(payoutRequests.length).to
        .equal(Math.min(defaultPagination(), actualPayoutRequests.length));
      payoutRequests.forEach((req) => {
        expect(status).to.include(req.status);
      });
    });

    it('should correctly filter on multiple statuses', async () => {
      const status = [PayoutRequestState.APPROVED, PayoutRequestState.DENIED];
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ status });
      expect(res.status).to.equal(200);

      const payoutRequests = res.body.records as BasePayoutRequestResponse[];
      const actualPayoutRequests = ctx.payoutRequests
        .filter((req) => {
          if (req.payoutRequestStatus.length === 0) return false;
          return status.includes(req.payoutRequestStatus
            .sort((a, b) => (
              a.createdAt.getTime() < b.createdAt.getTime() ? 1 : -1))[0].state);
        });

      expect(payoutRequests.length).to.equal(actualPayoutRequests.length);
      payoutRequests.forEach((req) => {
        expect(status).to.include(req.status);
      });
    });

    it('should return 400 when status is not a valid PayoutRequestState', async () => {
      const res = await request(ctx.app)
        .get('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ status: 'Yeeeee' });
      expect(res.status).to.equal(400);
    });
  });

  describe('GET /payout-requests/{id}', () => {
    it('should should return correct model', async () => {
      const { id } = ctx.payoutRequests[0];
      const res = await request(ctx.app)
        .get(`/payout-requests/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PayoutRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should correctly return a payout request response', async () => {
      const { id } = ctx.payoutRequests[0];
      const res = await request(ctx.app)
        .get(`/payout-requests/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PayoutRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      const payoutRequest = res.body as PayoutRequestResponse;

      const validation = ctx.specification.validateModel('PayoutRequestResponse', payoutRequest, false, true);
      expect(validation.valid).to.be.true;
    });

    it('should return the nickname of the approver', async () => {
      const { id, approvedBy } = ctx.payoutRequests.find((req) => req.approvedBy != null);
      await User.update(approvedBy.id, { nickname: 'Penny' });

      const res = await request(ctx.app)
        .get(`/payout-requests/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const payoutRequest = res.body as PayoutRequestResponse;
      expect(payoutRequest.approvedBy.id).to.equal(approvedBy.id);
      expect(payoutRequest.approvedBy.nickname).to.equal('Penny');
    });

    it("should return 403 if requesting someone else's payout request and not admin", async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.requestedBy.id !== ctx.localUser.id)[0];
      const res = await request(ctx.app)
        .get(`/payout-requests/${id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it("should not let a forId in the body grant own access to someone else's payout request", async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.requestedBy.id !== ctx.localUser.id)[0];
      const res = await request(ctx.app)
        .get(`/payout-requests/${id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ forId: ctx.localUser.id });
      expect(res.status).to.equal(403);
      const pdf = await request(ctx.app)
        .get(`/payout-requests/${id}/pdf/download`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ forId: ctx.localUser.id });
      expect(pdf.status).to.equal(403);
    });

    it('should return 404 if payout request does not exist', async () => {
      const id = ctx.payoutRequests[ctx.payoutRequests.length - 1].id + 1000;
      const res = await request(ctx.app)
        .get(`/payout-requests/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
  });

  describe('POST /payout-requests', () => {
    const cancelOpenRequests = () => new PayoutRequestService()
      .cancelOpenPayoutRequests(ctx.validPayoutRequestRequest.forId, ctx.adminUser);

    afterEach(cancelOpenRequests);

    it('should return 404 and save nothing for a deleted user', async () => {
      const countBefore = await PayoutRequest.count();
      const { forId } = ctx.validPayoutRequestRequest;
      await User.update(forId, { deleted: true });
      try {
        const res = await request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(ctx.validPayoutRequestRequest);
        expect(res.status).to.equal(404);
        expect(res.body.code).to.equal('USER_NOT_FOUND');
        expect(await PayoutRequest.count()).to.equal(countBefore);
      } finally {
        await User.update(forId, { deleted: false });
      }
    });
    it('should correctly create payout request if admin', async () => {
      const countBefore = await PayoutRequest.count();
      const res = await request(ctx.app)
        .post('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPayoutRequestRequest);
      expect(res.status).to.equal(201);
      expect(ctx.specification.validateModel(
        'PayoutRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const payoutRequest = res.body as PayoutRequestResponse;

      const validation = ctx.specification.validateModel('PayoutRequestResponse', payoutRequest, false, true);
      expect(validation.valid).to.be.true;
      expect(await PayoutRequest.count()).to.equal(countBefore + 1);
      expect(payoutRequest.amount).to.deep.equal({ amount: 1000, precision: 2, currency: 'EUR' });
    });

    it('should save nothing when the audit entry fails to record', async () => {
      const countBefore = await PayoutRequest.count();
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit insert failed'));
      try {
        const res = await request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(ctx.validPayoutRequestRequest);
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }
      expect(await PayoutRequest.count()).to.equal(countBefore);
    });

    it('should return 400 VALIDATION_ERROR if the request chooses an amount', async () => {
      const countBefore = await PayoutRequest.count();
      const res = await request(ctx.app)
        .post('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validPayoutRequestRequest, amount: { amount: 500, precision: 2, currency: 'EUR' } });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('VALIDATION_ERROR');
      expect(await PayoutRequest.count()).to.equal(countBefore);
    });

    it('should return 400 VALIDATION_ERROR if the bank details are blank, null or too long', async () => {
      const countBefore = await PayoutRequest.count();
      for (const field of ['bankAccountNumber', 'bankAccountName']) {
        for (const value of ['', '   ', null, 'a'.repeat(256)]) {
          const res = await request(ctx.app)
            .post('/payout-requests')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ ...ctx.validPayoutRequestRequest, [field]: value });
          expect(res.status, `${field} ${JSON.stringify(value)}`).to.equal(400);
          expect(res.body.code).to.equal('VALIDATION_ERROR');
          expect(res.body.message).to.include(field);
        }
      }
      expect(await PayoutRequest.count()).to.equal(countBefore);
    });

    it('should reject missing bank details in the specification itself', async () => {
      for (const field of ['bankAccountNumber', 'bankAccountName']) {
        const result = await validateSpecification(
          { ...ctx.validPayoutRequestRequest, [field]: undefined }, payoutRequestRequestSpec(),
        );
        expect(isFail(result), field).to.be.true;
      }
    });

    it('should return 400 VALIDATION_ERROR if the bank account number is not a valid IBAN', async () => {
      const countBefore = await PayoutRequest.count();
      const invalid = [
        'NL23 ABNA 0528195913', // wrong check digits
        'NL22 ABNA 0528195931', // swapped digits
        'NL22 ABNA 052819591', // digit missing
        'XX22 ABNA 0528195913', // unknown country
        '0528195913', // no IBAN
        `NL22${' '.repeat(255)}ABNA0528195913`, // valid, but does not fit the column
      ];
      for (const bankAccountNumber of invalid) {
        const res = await request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...ctx.validPayoutRequestRequest, bankAccountNumber });
        expect(res.status, bankAccountNumber).to.equal(400);
        expect(res.body.code).to.equal('VALIDATION_ERROR');
        expect(res.body.message).to.include('bankAccountNumber');
      }
      expect(await PayoutRequest.count()).to.equal(countBefore);
    });

    it('should accept IBANs from other countries, with or without spaces', async () => {
      const valid = [
        'NL22ABNA0528195913',
        'nl22 abna 0528 1959 13',
        'DE89 3704 0044 0532 0130 00',
        'GB82 WEST 1234 5698 7654 32',
        'BE68539007547034',
        'FR1420041010050500013M02606',
        'NO9386011117947',
        'MT84MALT011000012345MTLCAST001S',
      ];
      for (const bankAccountNumber of valid) {
        const res = await request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...ctx.validPayoutRequestRequest, bankAccountNumber });
        expect(res.status, bankAccountNumber).to.equal(201);
        expect(res.body.bankAccountNumber).to.equal(bankAccountNumber);
        await cancelOpenRequests();
      }
    });

    it('should accept a bank account name of exactly 255 characters', async () => {
      const res = await request(ctx.app)
        .post('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.validPayoutRequestRequest,
          bankAccountName: 'a'.repeat(255),
        });
      expect(res.status).to.equal(201);
    });

    const requesterTypes: [UserType, number, string | undefined][] = [
      [UserType.MEMBER, 201, undefined],
      [UserType.LOCAL_USER, 201, undefined],
      [UserType.LOCAL_ADMIN, 400, 'INVALID_USER_TYPE'],
      [UserType.INVOICE, 400, 'INVALID_USER_TYPE'],
      [UserType.ORGAN, 400, 'INVALID_USER_TYPE'],
      [UserType.INTEGRATION, 400, 'INVALID_USER_TYPE'],
      [UserType.POINT_OF_SALE, 404, 'USER_NOT_FOUND'],
    ];
    requesterTypes.forEach(([type, status, code]) => {
      it(`should return ${status} for a requester of type ${type}`, async () => {
        const builder = await (await UserFactory()).addBalance(500);
        await inUserContext([await builder.get()], async (user: User) => {
          await User.update(user.id, { type });
          const res = await request(ctx.app)
            .post('/payout-requests')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({
              ...ctx.validPayoutRequestRequest,
              forId: user.id,
            });
          expect(res.status).to.equal(status);
          expect(res.body.code).to.equal(code);
          expect((await User.findOneByOrFail({ id: user.id })).active).to.equal(status !== 201);
        });
      });
    });

    it('should return 409 DEPOSIT_PENDING while a top-up is processing', async () => {
      const requester = await (await (await UserFactory()).addBalance(500)).get();
      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: 'pi_payout_processing', amount: DineroTransformer.Instance.from(1000),
      } as StripePaymentIntent);
      await StripeDeposit.save({ stripePaymentIntent, to: requester } as StripeDeposit);
      const stripe = stubStripeClient();
      stripe.paymentIntentsRetrieve.resolves({ status: 'processing' });

      try {
        const res = await request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(getValidPayoutRequest(requester.id));
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('DEPOSIT_PENDING');
        expect(ctx.specification.validateModel('PayoutRequestErrorResponse', res.body, false, true).valid).to.be.true;
      } finally {
        stripe.factory.restore();
      }
      expect((await User.findOneByOrFail({ id: requester.id })).active).to.be.true;
    });

    it('should return 404 if forId does not exist', async () => {
      const UNKNOWN_USER_ID = 999999;
      const res = await request(ctx.app)
        .post('/payout-requests')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validPayoutRequestRequest, forId: UNKNOWN_USER_ID });
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('USER_NOT_FOUND');
    });

    it('should return 409 OPEN_REQUEST_EXISTS for the member and for an admin acting for them', async () => {
      const builder = await (await UserFactory()).addBalance(500);
      await inUserContext([await builder.get()], async (user: User) => {
        const tokenHandler = new TokenHandler({
          algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
        });
        const memberToken = await signTokenFor(user, tokenHandler);
        const body = getValidPayoutRequest(user.id);
        const create = (token: string) => request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${token}`)
          .send(body);

        expect((await create(memberToken)).status).to.equal(201);
        for (const token of [memberToken, ctx.adminToken]) {
          const res = await create(token);
          expect(res.status).to.equal(409);
          expect(res.body).to.deep.equal({
            code: 'OPEN_REQUEST_EXISTS',
            message: 'This user already has an open payout request.',
          });
        }
        expect(await PayoutRequest.countBy({ requestedBy: { id: user.id } })).to.equal(1);
      });
    });

    [0, -100].forEach((balance) => {
      it(`should return 409 INSUFFICIENT_BALANCE for a balance of ${balance}`, async () => {
        const builder = await (await UserFactory()).addBalance(balance);
        await inUserContext([await builder.get()], async (user: User) => {
          const res = await request(ctx.app)
            .post('/payout-requests')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ ...ctx.validPayoutRequestRequest, forId: user.id });
          expect(res.status).to.equal(409);
          expect(res.body.code).to.equal('INSUFFICIENT_BALANCE');
        });
      });
    });

    it('should return 403 if not admin tries to create for someone else', async () => {
      const res = await request(ctx.app)
        .post('/payout-requests')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(ctx.validPayoutRequestRequest);
      expect(res.status).to.equal(403);
    });
  });

  describe('POST /payout-requests/{id}/{action}', async () => {
    it('should approve a payout request as admin', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.requestedBy.id !== ctx.adminUser.id
        && req.payoutRequestStatus.length === 1)[1];
      const before = await PayoutRequest.findOne({
        where: { id },
        relations: {
          payoutRequestStatus: true,
          requestedBy: true,
        },
      });
      const { amount } = (await new BalanceService().getBalance(before.requestedBy.id)).amount;
      await generateBalance(before.amount.getAmount() - amount, before.requestedBy.id);
      const res = await approve(id, before.amount.getAmount());
      expect(res.status).to.equal(200);

      const payoutRequest = res.body as PayoutRequestResponse;

      const validation = ctx.specification.validateModel('PayoutRequestResponse', payoutRequest, false, true);
      expect(validation.valid).to.be.true;
      expect(payoutRequest.statuses.length).to.equal(before.payoutRequestStatus.length + 1);
      expect(payoutRequest.statuses.map((status) => status.state)).to.include(PayoutRequestState.APPROVED);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS, entityId: String(id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.changes).to.deep.equal({
        state: { before: before.payoutRequestStatus[0].state, after: PayoutRequestState.APPROVED },
      });
    });

    it('should deny a payout request as admin', async () => {
      // The approve test above already moved the second one out of CREATED.
      const { id } = ctx.payoutRequests.filter((req) => req.requestedBy.id !== ctx.adminUser.id
        && req.payoutRequestStatus.length === 1)[2];
      const res = await request(ctx.app)
        .post(`/payout-requests/${id}/deny`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PayoutRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      const payoutRequest = res.body as PayoutRequestResponse;
      const denied = payoutRequest.statuses.find((status) => status.state === PayoutRequestState.DENIED);
      expect(denied?.changedBy?.id).to.equal(ctx.adminUser.id);
    });

    it('should return 409 USER_DELETED when approving a payout request of a deleted user', async () => {
      const requester = await User.save({
        firstName: 'Deleted', lastName: 'Requester', type: UserType.MEMBER, active: false, deleted: true,
      } as User);
      const { id } = await new PayoutRequestSeeder().init(requester);
      await generateBalance(1000, requester.id);

      const res = await approve(id, 1000);

      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('USER_DELETED');
      expect((await new BalanceService().getBalance(requester.id)).amount.amount).to.equal(1000);
    });

    it('should return 409 INSUFFICIENT_BALANCE when approving a balance of zero or less, whatever amount was seen', async () => {
      const builder = await (await UserFactory()).addBalance(1000);
      await inUserContext([await builder.get()], async (user: User) => {
        const { id } = await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(user.id), ctx.adminUser);

        await generateBalance(-1000, user.id);
        for (const seen of [1000, 0, -5]) {
          const res = await approve(id, seen);
          expect(res.status, `${seen}`).to.equal(409);
          expect(res.body).to.deep.equal({
            code: 'INSUFFICIENT_BALANCE',
            message: 'Insufficient balance.',
          });
        }
      });
    });

    it('should return 409 AMOUNT_CHANGED until the approver sends the current balance', async () => {
      const builder = await (await UserFactory()).addBalance(4250);
      await inUserContext([await builder.get()], async (user: User) => {
        const { id } = await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(user.id), ctx.adminUser);
        await generateBalance(-1000, user.id);

        const refused = await approve(id, 4250);
        expect(refused.status).to.equal(409);
        expect(refused.body.code).to.equal('AMOUNT_CHANGED');

        const single = await request(ctx.app)
          .get(`/payout-requests/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        const list = await request(ctx.app)
          .get('/payout-requests')
          .query({ requestedById: user.id })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        for (const shown of [single.body, list.body.records[0]] as BasePayoutRequestResponse[]) {
          expect(shown.status).to.equal(PayoutRequestState.CREATED);
          expect(shown.amount.amount).to.equal(3250);
        }

        const approved = await approve(id, 3250);
        expect(approved.status).to.equal(200);
        expect(approved.body.amount.amount).to.equal(3250);
        expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(0);
      });
    });

    it('should return 400 INVALID_AMOUNT when approving without a valid amount', async () => {
      const builder = await (await UserFactory()).addBalance(500);
      await inUserContext([await builder.get()], async (user: User) => {
        const { id } = await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(user.id), ctx.adminUser);
        const valid = { amount: 500, precision: 2, currency: 'EUR' };
        const bodies = [
          undefined, {}, { amount: null }, { amount: 500 }, { amount: {} },
          { amount: { ...valid, amount: '500' } }, { amount: { ...valid, amount: 4.5 } },
          { amount: { ...valid, currency: 'USD' } }, { amount: { ...valid, precision: 3, amount: 5000 } },
        ];
        for (const body of bodies) {
          const res = await request(ctx.app)
            .post(`/payout-requests/${id}/approve`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(body);
          expect(res.status, JSON.stringify(body)).to.equal(400);
          expect(res.body.code).to.equal('INVALID_AMOUNT');
        }
        expect((await new PayoutRequestService().getSinglePayoutRequest(id)).payoutRequestStatus.length).to.equal(1);
      });
    });

    it('should return 409 INVALID_STATE_TRANSITION when transitioning an already finalized payout request', async () => {
      const amount = 500;
      const builder = await (await UserFactory()).addBalance(amount);
      await inUserContext([await builder.get()], async (user: User) => {
        const created = await request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(getValidPayoutRequest(user.id));
        expect(created.status).to.equal(201);

        const denied = await request(ctx.app)
          .post(`/payout-requests/${created.body.id}/deny`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(denied.status).to.equal(200);

        const repeat = await approve(created.body.id, amount);
        expect(repeat.status).to.equal(409);
        expect(repeat.body.code).to.equal('INVALID_STATE_TRANSITION');
      });
    });

    it('should return 409 INVALID_STATE_TRANSITION when approving an already approved full-balance payout request', async () => {
      const amount = 500;
      const builder = await (await UserFactory()).addBalance(amount);
      await inUserContext([await builder.get()], async (user: User) => {
        const created = await request(ctx.app)
          .post('/payout-requests')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(getValidPayoutRequest(user.id));
        expect(created.status).to.equal(201);

        const approved = await approve(created.body.id, amount);
        expect(approved.status).to.equal(200);

        const repeat = await approve(created.body.id, amount);
        expect(repeat.status).to.equal(409);
        expect(repeat.body.code).to.equal('INVALID_STATE_TRANSITION');
      });
    });

    it("should return 403 if admin tries to cancel someone else's payout request", async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.requestedBy.id !== ctx.adminUser.id
        && req.payoutRequestStatus.length === 1)[1];
      const res = await request(ctx.app)
        .post(`/payout-requests/${id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('FORBIDDEN_STATE_CHANGE');
    });

    it('should return 403 if not admin tries to approve', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.requestedBy.id !== ctx.localUser.id)[0];
      const res = await request(ctx.app)
        .post(`/payout-requests/${id}/approve`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return 403 if not admin tries to deny', async () => {
      const { id } = ctx.payoutRequests.filter((req) => req.requestedBy.id !== ctx.localUser.id)[0];
      const res = await request(ctx.app)
        .post(`/payout-requests/${id}/deny`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('lets an owner with update:own cancel their request but reserves denial for update:all', async () => {
      const payout = await new PayoutRequestSeeder().init(ctx.localUser);

      expect((await request(ctx.app)
        .post(`/payout-requests/${payout.id}/deny`)
        .set('Authorization', `Bearer ${ctx.userToken}`)).status).to.equal(403);
      expect((await request(ctx.app)
        .post(`/payout-requests/${payout.id}/approve`)
        .set('Authorization', `Bearer ${ctx.userToken}`)).status).to.equal(403);
      const cancelled = await request(ctx.app)
        .post(`/payout-requests/${payout.id}/cancel`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(cancelled.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PayoutRequestResponse',
        cancelled.body,
        false,
        true,
      ).valid).to.be.true;
      const states = (cancelled.body as PayoutRequestResponse).statuses.map((status) => status.state);
      expect(states).to.have.members([PayoutRequestState.CREATED, PayoutRequestState.CANCELLED]);
    });

    it("should return 403 if not admin tries to cancel someone else's payout request", async () => {
      const { id } = ctx.payoutRequests.find((req) => req.requestedBy.id !== ctx.localUser.id
        && req.payoutRequestStatus.length === 1);
      const res = await request(ctx.app)
        .post(`/payout-requests/${id}/cancel`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return 404 for approve if payout request does not exist', async () => {
      const id = ctx.payoutRequests[ctx.payoutRequests.length - 1].id + 1000;
      const res = await approve(id, 500);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PAYOUT_REQUEST_NOT_FOUND');
      expect(res.body.message).to.be.a('string');
    });

    it('should return 404 for deny if payout request does not exist', async () => {
      const id = ctx.payoutRequests[ctx.payoutRequests.length - 1].id + 1000;
      const res = await request(ctx.app)
        .post(`/payout-requests/${id}/deny`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PAYOUT_REQUEST_NOT_FOUND');
      expect(res.body.message).to.be.a('string');
    });

    it('should return 404 for cancel if payout request does not exist', async () => {
      const id = ctx.payoutRequests[ctx.payoutRequests.length - 1].id + 1000;
      const res = await request(ctx.app)
        .post(`/payout-requests/${id}/cancel`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PAYOUT_REQUEST_NOT_FOUND');
      expect(res.body.message).to.be.a('string');
    });
  });

  describe('with only the default roles', () => {
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const call = (token: string, method: 'get' | 'post', path: string, body?: object) => request(ctx.app)[method](`/payout-requests${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

    it('should let a member create, read and cancel their own request, but not decide on it', async () => {
      const builder = await (await UserFactory()).addBalance(500);
      await inUserContext([await builder.get()], async (user: User) => {
        const token = await signTokenFor(user, tokenHandler);

        const created = await call(token, 'post', '', getValidPayoutRequest(user.id));
        expect(created.status).to.equal(201);
        const { id } = created.body as PayoutRequestResponse;

        const read = await call(token, 'get', `/${id}`);
        expect(read.status).to.equal(200);
        expect(read.body.requestedBy.id).to.equal(user.id);

        const { amount } = created.body as PayoutRequestResponse;
        expect((await call(token, 'post', `/${id}/approve`, { amount })).status).to.equal(403);
        expect((await call(token, 'post', `/${id}/deny`)).status).to.equal(403);

        const cancelled = await call(token, 'post', `/${id}/cancel`);
        expect(cancelled.status).to.equal(200);
        expect(cancelled.body.status).to.equal(PayoutRequestState.CANCELLED);
      });
    });

    it("should refuse a member the full list and everything on someone else's request", async () => {
      const users = [
        await (await UserFactory()).get(),
        await (await (await UserFactory()).addBalance(500)).get(),
      ];
      await inUserContext(users, async (user: User, other: User) => {
        const token = await signTokenFor(user, tokenHandler);
        expect((await call(token, 'post', '', getValidPayoutRequest(other.id))).status).to.equal(403);

        const { id, amount } = await new PayoutRequestService()
          .createPayoutRequest(getValidPayoutRequest(other.id), other);
        expect((await call(token, 'get', '')).status).to.equal(403);
        expect((await call(token, 'get', `?requestedById=${user.id}`)).status).to.equal(403);
        expect((await call(token, 'get', `/${id}`)).status).to.equal(403);
        expect((await call(token, 'get', `/${id}/pdf/download`)).status).to.equal(403);
        expect((await call(token, 'post', `/${id}/approve`, { amount: amount.toObject() })).status).to.equal(403);
        expect((await call(token, 'post', `/${id}/deny`)).status).to.equal(403);
        expect((await call(token, 'post', `/${id}/cancel`)).status).to.equal(403);

        const { payoutRequestStatus } = await new PayoutRequestService().getSinglePayoutRequest(id);
        expect(payoutRequestStatus.map(({ state }) => state)).to.deep.equal([PayoutRequestState.CREATED]);
      });
    });

    [UserType.INVOICE, UserType.ORGAN].forEach((type) => {
      it(`should return 400 INVALID_USER_TYPE when an account of type ${type} requests its own payout`, async () => {
        const builder = await (await UserFactory()).addBalance(500);
        await inUserContext([await builder.get()], async (user: User) => {
          await User.update(user.id, { type });
          const account = await User.findOneByOrFail({ id: user.id });

          const res = await call(await signTokenFor(account, tokenHandler), 'post', '', getValidPayoutRequest(user.id));

          expect(res.status).to.equal(400);
          expect(res.body.code).to.equal('INVALID_USER_TYPE');
          expect((await User.findOneByOrFail({ id: user.id })).active).to.be.true;
          expect(await PayoutRequest.countBy({ requestedBy: { id: user.id } })).to.equal(0);
        });
      });
    });

    it('should return 403 LESSER_TOKEN_FORBIDDEN for a member who signed in at a till', async () => {
      const builder = await (await UserFactory()).addBalance(500);
      await inUserContext([await builder.get()], async (user: User) => {
        const { id } = await new PayoutRequestService().createPayoutRequest(getValidPayoutRequest(user.id), user);
        const token = await signTokenFor(user, tokenHandler, 'nonce', undefined, 1);

        for (const res of [
          await call(token, 'post', '', getValidPayoutRequest(user.id)),
          await call(token, 'get', `/${id}`),
          await call(token, 'get', `/${id}/pdf/download`),
          await call(token, 'post', `/${id}/cancel`),
        ]) {
          expect(res.status).to.equal(403);
          expect(res.body.code).to.equal('LESSER_TOKEN_FORBIDDEN');
        }
      });
    });
  });

  describe('before the terms of service are accepted', () => {
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    /** Sign a token that says that the user has not accepted the terms, whatever the database says. */
    const notAccepted = async (user: User, posId?: number) => tokenHandler.signToken({
      ...await tokenFor(user, undefined, posId), acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
    }, 'not accepted');

    const newUser = async (balance: number, type = UserType.MEMBER) => {
      const user = await User.save({
        firstName: 'Declines', lastName: 'Tos', type, active: true, tosRequired: true,
      } as User);
      await generateBalance(balance, user.id);
      return user;
    };

    const call = (token: string, method: 'get' | 'post', path: string, body?: object) => request(ctx.app)[method](`/payout-requests${path}`)
      .set('Authorization', `Bearer ${token}`)
      .send(body);

    const closing = (user: User) => ({ ...getValidPayoutRequest(user.id), closeAccount: true });

    const amount = { amount: 1250, precision: 2, currency: 'EUR' };

    it('should let a user create, read and cancel their own request, and nothing else', async () => {
      const user = await newUser(1250);
      const token = await notAccepted(user);

      const created = await call(token, 'post', '', closing(user));
      expect(created.status).to.equal(201);
      expect(ctx.specification.validateModel('PayoutRequestResponse', created.body, false, true).valid).to.be.true;
      expect(created.body.closeAccount).to.be.true;
      const { id } = created.body as PayoutRequestResponse;

      const read = await call(token, 'get', `/${id}`);
      expect(read.status).to.equal(200);
      expect(read.body.closeAccount).to.be.true;

      for (const res of [
        await call(token, 'get', ''),
        await call(token, 'get', `?requestedById=${user.id}`),
        await call(token, 'get', `/${id}/pdf/download`),
        await call(token, 'post', `/${id}/approve`, { amount }),
        await call(token, 'post', `/${id}/deny`),
      ]) {
        expect(res.status).to.equal(403);
        expect(res.body.code).to.equal('TOS_NOT_ACCEPTED');
      }

      const cancelled = await call(token, 'post', `/${id}/cancel`);
      expect(cancelled.status).to.equal(200);
      expect(cancelled.body.status).to.equal(PayoutRequestState.CANCELLED);
      const { active, deleted } = await User.findOneByOrFail({ id: user.id });
      expect({ active, deleted }).to.deep.equal({ active: true, deleted: false });
    });

    it('should refuse everything for someone else with the all grant, also for an unknown id', async () => {
      const other = await newUser(1250);
      const withoutRequest = await newUser(1250);
      const { id } = await new PayoutRequestService().createPayoutRequest(closing(other), other);
      const token = await notAccepted(ctx.adminUser);
      const unknown = id + 1000;

      for (const res of [
        await call(token, 'post', '', getValidPayoutRequest(withoutRequest.id)),
        await call(token, 'post', '', getValidPayoutRequest(999999)),
        await call(token, 'post', '', {}),
        await call(token, 'get', `/${id}`),
        await call(token, 'get', `/${unknown}`),
        await call(token, 'post', `/${id}/cancel`),
        await call(token, 'post', `/${unknown}/cancel`),
        await call(token, 'get', ''),
        await call(token, 'get', `/${id}/pdf/download`),
        await call(token, 'post', `/${id}/approve`, { amount }),
        await call(token, 'post', `/${id}/deny`),
      ]) {
        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'TOS_NOT_ACCEPTED',
          message: 'You have not yet accepted the Terms of Service. Please do this first.',
        });
      }
      expect(await PayoutRequest.countBy({ requestedBy: { id: withoutRequest.id } })).to.equal(0);
      const { payoutRequestStatus } = await new PayoutRequestService().getSinglePayoutRequest(id);
      expect(payoutRequestStatus.map(({ state }) => state)).to.deep.equal([PayoutRequestState.CREATED]);
    });

    it('should refuse a login at a till', async () => {
      const user = await newUser(1250);
      const res = await call(await notAccepted(user, 1), 'post', '', closing(user));
      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('LESSER_TOKEN_FORBIDDEN');
    });

    it('should return 400 CLOSE_ACCOUNT_NOT_ALLOWED for someone else, and after accepting with an outdated token', async () => {
      const user = await newUser(1250);
      const byTreasurer = await call(ctx.adminToken, 'post', '', closing(user));
      await acceptCurrentTos(user);
      const outdated = await call(await notAccepted(user), 'post', '', closing(user));

      for (const res of [byTreasurer, outdated]) {
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('CLOSE_ACCOUNT_NOT_ALLOWED');
        expect(ctx.specification.validateModel('PayoutRequestErrorResponse', res.body, false, true).valid).to.be.true;
      }
      expect(await PayoutRequest.countBy({ requestedBy: { id: user.id } })).to.equal(0);
      expect((await User.findOneByOrFail({ id: user.id })).active).to.be.true;
    });

    it('should return 400 VALIDATION_ERROR when closeAccount is not a boolean', async () => {
      const user = await newUser(1250);
      for (const closeAccount of ['true', 1]) {
        const res = await call(await notAccepted(user), 'post', '', { ...closing(user), closeAccount });
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('VALIDATION_ERROR');
      }
    });

    it('should refuse a balance of zero or less, and a local admin, and leave the account active', async () => {
      for (const [balance, type, status, code] of [
        [0, UserType.MEMBER, 409, 'INSUFFICIENT_BALANCE'],
        [-833, UserType.MEMBER, 409, 'INSUFFICIENT_BALANCE'],
        [1000, UserType.LOCAL_ADMIN, 400, 'INVALID_USER_TYPE'],
      ] as const) {
        const user = await newUser(balance, type);
        const res = await call(await notAccepted(user), 'post', '', closing(user));
        expect(res.status, `${type} with ${balance}`).to.equal(status);
        expect(res.body.code).to.equal(code);
        expect((await User.findOneByOrFail({ id: user.id })).active).to.be.true;
      }
    });

    it('should return 409 DEPOSIT_PENDING when approving while a top-up is processing', async () => {
      const user = await newUser(1250);
      const { id } = await new PayoutRequestService().createPayoutRequest(closing(user), user);
      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: 'pi_closing_processing', amount: DineroTransformer.Instance.from(1000),
      } as StripePaymentIntent);
      await StripeDeposit.save({ stripePaymentIntent, to: user } as StripeDeposit);
      const stripe = stubStripeClient();
      stripe.paymentIntentsRetrieve.resolves({ status: 'processing' });
      try {
        const res = await approve(id, 1250);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('DEPOSIT_PENDING');
      } finally {
        stripe.factory.restore();
      }
    });

    it('should refuse the token of the closed account, and keep the request and its PDF for the treasurer', async () => {
      const user = await newUser(1250);
      const token = await notAccepted(user);
      const { id } = (await call(token, 'post', '', closing(user))).body as PayoutRequestResponse;

      const approved = await approve(id, 1250);
      expect(approved.status).to.equal(200);
      expect(ctx.specification.validateModel('PayoutRequestResponse', approved.body, false, true).valid).to.be.true;
      expect(approved.body).to.include({ status: PayoutRequestState.APPROVED, closeAccount: true });
      expect(approved.body.requestedBy.id).to.equal(user.id);

      const read = await call(token, 'get', `/${id}`);
      expect(read.status).to.equal(401);
      expect(read.body.code).to.equal('INVALID_TOKEN');

      expect((await call(ctx.adminToken, 'get', `/${id}`)).body.status).to.equal(PayoutRequestState.APPROVED);
      fs.mkdirSync(PAYOUT_REQUEST_PDF_LOCATION, { recursive: true });
      const compile = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      try {
        expect((await call(ctx.adminToken, 'get', `/${id}/pdf/download`)).status).to.equal(200);
      } finally {
        compile.restore();
        const pdfs = await PayoutRequestPdf.find();
        pdfs.forEach((pdf) => fs.rmSync(pdf.location, { force: true }));
        await PayoutRequestPdf.remove(pdfs);
      }
    });
  });

  describe('GET /payout-requests/{id}/pdf/download', () => {
    let compileStub: sinon.SinonStub;

    const download = (id: number, token: string) => request(ctx.app)
      .get(`/payout-requests/${id}/pdf/download`)
      .set('Authorization', `Bearer ${token}`)
      .buffer(true);

    const inState = (state: PayoutRequestState) => ctx.payoutRequests
      .find((req) => getLatestStatus(req.payoutRequestStatus)?.state === state);

    const storedPdfs = (id: number) => PayoutRequestPdf.find({ where: { payoutRequest: { id } } });

    beforeEach(() => {
      fs.mkdirSync(PAYOUT_REQUEST_PDF_LOCATION, { recursive: true });
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(async () => {
      sinon.restore();
      const pdfs = await PayoutRequestPdf.find();
      pdfs.forEach((pdf) => fs.rmSync(pdf.location, { force: true }));
      await PayoutRequestPdf.remove(pdfs);
    });

    it('should return the stored PDF of an approved request, and render it only once', async () => {
      const { id } = inState(PayoutRequestState.APPROVED);

      for (const res of [await download(id, ctx.adminToken), await download(id, ctx.adminToken)]) {
        expect(res.status).to.equal(200);
        expect(res.header['content-type']).to.equal('application/pdf');
        expect(res.header['content-disposition']).to.include(`payout-request-${id}.pdf`);
        expect(Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text)).to.deep.equal(Buffer.from('PDF content'));
      }
      expect(compileStub).to.have.been.calledOnce;
      expect(await storedPdfs(id)).to.have.length(1);
    });

    it('should not expose the name of the stored file on the payout request', async () => {
      const { id } = inState(PayoutRequestState.APPROVED);
      expect((await download(id, ctx.adminToken)).status).to.equal(200);

      const single = await request(ctx.app)
        .get(`/payout-requests/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(single.status).to.equal(200);
      expect(single.body).to.not.have.property('pdf');
    });

    [PayoutRequestState.CREATED, PayoutRequestState.DENIED, PayoutRequestState.CANCELLED].forEach((state) => {
      it(`should return 409 and render nothing for a ${state} request`, async () => {
        const { id } = inState(state);
        const res = await download(id, ctx.adminToken);

        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'PAYOUT_REQUEST_NOT_APPROVED',
          message: 'Only an approved payout request has a PDF.',
        });
        expect(compileStub).to.not.have.been.called;
        expect(await storedPdfs(id)).to.be.empty;
      });
    });

    it('should let the requester download their own PDF', async () => {
      const { id, requestedBy } = inState(PayoutRequestState.APPROVED);
      const tokenHandler = new TokenHandler({
        algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
      });

      expect((await download(id, await signTokenFor(requestedBy, tokenHandler))).status).to.equal(200);
    });

    it("should return 403 for someone else's PDF if not admin", async () => {
      const { id } = ctx.payoutRequests.find((req) => req.requestedBy.id !== ctx.localUser.id
        && getLatestStatus(req.payoutRequestStatus)?.state === PayoutRequestState.APPROVED);
      expect((await download(id, ctx.userToken)).status).to.equal(403);
      expect(compileStub).to.not.have.been.called;
    });

    it('should return 404 if the payout request does not exist', async () => {
      const id = ctx.payoutRequests[ctx.payoutRequests.length - 1].id + 1000;
      const res = await download(id, ctx.adminToken);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PAYOUT_REQUEST_NOT_FOUND');
    });

    it('should return 502 and store nothing if PDF generation fails', async () => {
      compileStub.rejects(new PdfError('Failed to generate PDF'));
      const { id } = inState(PayoutRequestState.APPROVED);
      const res = await download(id, ctx.adminToken);
      expect(res.status).to.equal(502);
      expect(res.body.code).to.equal('PDF_SERVICE_FAILED');
      expect(await storedPdfs(id)).to.be.empty;
    });
  });

  describe('Swagger', () => {
    it('should document status query param as an array of strings on GET /payout-requests', async () => {
      const spec = await Swagger.importSpecification();
      const params = (spec as any).paths['/payout-requests'].get.parameters as Array<{
        name: string;
        schema?: { type?: string; items?: { type?: string } };
      }>;
      const statusParam = params.find((p) => p.name === 'status');
      expect(statusParam?.schema?.type).to.equal('array');
      expect(statusParam?.schema?.items?.type).to.equal('string');
    });
  });
});
