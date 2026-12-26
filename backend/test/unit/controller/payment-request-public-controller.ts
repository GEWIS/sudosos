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

import PaymentRequestPublicController from '../../../src/controller/payment-request-public-controller';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { PaymentRequestSeeder, PayoutRequestSeeder } from '../../seed';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import { PublicPaymentRequestResponse } from '../../../src/controller/response/payment-request-response';
import { StripeFactory } from '../../../src/service/stripe-service';
import { UserInactiveError } from '../../../src/errors';
import PaymentRequestService from '../../../src/service/payment-request-service';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import { stubStripeClient } from '../../helpers/stripe-helpers';

describe('PaymentRequestPublicController', (): void => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: PaymentRequestPublicController,
    adminUser: User,
    localUser: User,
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
      lastName: 'Doe',
      nickname: 'Johnny',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    });

    // 8 requests → 2 per derived status.
    const paymentRequests = await new PaymentRequestSeeder().seed([localUser], adminUser, 8);

    const app = express();
    const specification = await Swagger.initialize(app);
    const roleManager = await new RoleManager().initialize();

    const controller = new PaymentRequestPublicController({ specification, roleManager });
    app.use(express.json());
    // Public controller bypasses token middleware — mounted before setupAuthentication in src/index.ts
    app.use('/public/payment-requests', controller.getRouter());

    ctx = {
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      paymentRequests,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /public/payment-requests/:id', () => {
    it('should return a trimmed PublicPaymentRequestResponse for a PENDING request', async () => {
      const pending = ctx.paymentRequests[0]; // PENDING per seeder i%4 mapping
      const res = await request(ctx.app).get(`/public/payment-requests/${pending.id}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PublicPaymentRequestResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const body = res.body as PublicPaymentRequestResponse;
      expect(body.uuid).to.equal(pending.id);
      expect(body.status).to.equal(PaymentRequestStatus.PENDING);
      expect(body.forDisplayName).to.equal('User D.');
      const raw = JSON.stringify(res.body);
      expect(raw).to.not.include('Doe');
      expect(raw).to.not.include('Johnny');
    });

    it('should omit createdBy/cancelledBy/paidAt audit fields', async () => {
      const cancelled = ctx.paymentRequests[2]; // CANCELLED
      const res = await request(ctx.app).get(`/public/payment-requests/${cancelled.id}`);
      expect(res.status).to.equal(200);
      // Response must NOT leak the admin that cancelled, the full createdBy, etc.
      expect(res.body.createdBy).to.be.undefined;
      expect(res.body.cancelledBy).to.be.undefined;
      expect(res.body.cancelledAt).to.be.undefined;
      expect(res.body.paidAt).to.be.undefined;
      // Nor whether the account of the beneficiary is inactive or deleted.
      expect(res.body).to.have.all.keys(
        'uuid', 'forDisplayName', 'amount', 'expiresAt', 'description', 'status',
      );
      expect(res.body.status).to.equal(PaymentRequestStatus.CANCELLED);
    });

    it('should return 404 for unknown id', async () => {
      const res = await request(ctx.app).get(
        '/public/payment-requests/00000000-0000-0000-0000-000000000000',
      );
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PAYMENT_REQUEST_NOT_FOUND');
      expect(res.body.message).to.be.a('string');
    });

    it('should NOT require a bearer token', async () => {
      // Same request, no Authorization header — must still succeed.
      const pending = ctx.paymentRequests[0];
      const res = await request(ctx.app).get(`/public/payment-requests/${pending.id}`);
      expect(res.status).to.equal(200);
    });
  });

  describe('POST /public/payment-requests/:id/start', () => {
    it('should return 404 for unknown id', async () => {
      const res = await request(ctx.app).post(
        '/public/payment-requests/00000000-0000-0000-0000-000000000000/start',
      );
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PAYMENT_REQUEST_NOT_FOUND');
      expect(res.body.message).to.be.a('string');
    });

    it('should record the start with the payment link system actor and no user', async () => {
      const pending = ctx.paymentRequests[0];
      const create = sinon.stub().resolves({ id: 'pi_public_start', client_secret: 'secret_test' });
      // Only `paymentIntents.create` is exercised by a successful start.
      const stripeClient = { paymentIntents: { create } } as unknown as Stripe;
      const factoryStub = sinon.stub(StripeFactory, 'create').returns(stripeClient);
      try {
        const res = await request(ctx.app).post(`/public/payment-requests/${pending.id}/start`);
        expect(res.status).to.equal(200);
      } finally {
        factoryStub.restore();
      }

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYMENT_REQUEST_START, entityId: pending.id },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entry.entityId).to.equal(pending.id);
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.PAYMENT_LINK);
      expect(entry.changes).to.deep.equal({
        stripeId: 'pi_public_start',
        amount: pending.amount.toObject(),
      });
    });

    it('should return 409 while a payment is processing', async () => {
      const pending = await new PaymentRequestService().createPaymentRequest({
        for: ctx.localUser,
        createdBy: ctx.adminUser,
        amount: DineroTransformer.Instance.from(900),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_public_processing_${pending.id}`,
        amount: DineroTransformer.Instance.from(900),
      } as StripePaymentIntent);
      await PaymentRequestAttempt.save({ paymentRequestUuid: pending.id, paymentIntentId: intent.id });
      const stripe = stubStripeClient();
      stripe.paymentIntentsRetrieve.resolves({ status: 'processing' });

      try {
        const res = await request(ctx.app).post(`/public/payment-requests/${pending.id}/start`);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('PAYMENT_IN_PROGRESS');
        expect(ctx.specification.validateModel('PaymentRequestErrorResponse', res.body, false, true).valid).to.be.true;
      } finally {
        stripe.factory.restore();
      }
    });

    it('should return 409 USER_INACTIVE when the beneficiary is inactive and does not owe the amount', async () => {
      const beneficiary = await User.save({ firstName: 'Alumnus', type: UserType.MEMBER, active: false } as User);
      const stale = await Object.assign(new PaymentRequest(), {
        for: beneficiary,
        createdBy: ctx.adminUser,
        amount: DineroTransformer.Instance.from(900),
        expiresAt: new Date(Date.now() + 86400000),
      }).save();

      const res = await request(ctx.app).post(`/public/payment-requests/${stale.id}/start`);

      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('USER_INACTIVE');
      expect(ctx.specification.validateModel('PaymentRequestErrorResponse', res.body, false, true).valid).to.be.true;
    });

    it('should not reveal that a payout request of the beneficiary blocks the payment', async () => {
      const beneficiary = await User.save({ firstName: 'Leaver', type: UserType.MEMBER, active: true } as User);
      await new PayoutRequestSeeder().init(beneficiary);
      const blocked = await Object.assign(new PaymentRequest(), {
        for: beneficiary,
        createdBy: ctx.adminUser,
        amount: DineroTransformer.Instance.from(900),
        expiresAt: new Date(Date.now() + 86400000),
      }).save();

      const res = await request(ctx.app).post(`/public/payment-requests/${blocked.id}/start`);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({ code: 'USER_INACTIVE', message: new UserInactiveError().message });
    });

    // The service rejects non-PENDING requests before any Stripe call, so these
    // 409 cases do not depend on Stripe credentials being present.
    it('should return 409 when request is CANCELLED', async () => {
      const cancelled = ctx.paymentRequests[2];
      const res = await request(ctx.app).post(
        `/public/payment-requests/${cancelled.id}/start`,
      );
      expect(res.status).to.equal(409);
    });

    it('should return 409 when request is PAID', async () => {
      const paid = ctx.paymentRequests[1];
      const res = await request(ctx.app).post(
        `/public/payment-requests/${paid.id}/start`,
      );
      expect(res.status).to.equal(409);
    });

    it('should return 409 when request is EXPIRED', async () => {
      const expired = ctx.paymentRequests[3];
      const res = await request(ctx.app).post(
        `/public/payment-requests/${expired.id}/start`,
      );
      expect(res.status).to.equal(409);
    });
  });
});
