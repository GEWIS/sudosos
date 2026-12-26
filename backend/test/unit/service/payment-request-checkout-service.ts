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

import { DataSource, EntitySubscriberInterface } from 'typeorm';
import { expect } from 'chai';
import sinon from 'sinon';

import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import PaymentRequestService from '../../../src/service/payment-request-service';
import PaymentRequestCheckoutService from '../../../src/service/payment-request-checkout-service';
import { StripeFactory } from '../../../src/service/stripe-service';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import Transfer from '../../../src/entity/transactions/transfer';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import {
  ConflictError,
  IllegalPaymentRequestTransitionError,
  InvalidPaymentRequestBeneficiaryError,
  InvalidPaymentRequestError,
  PaymentInProgressError,
} from '../../../src/errors';

describe('PaymentRequestCheckoutService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    admin: User,
    member: User,
    posUser: User,
    service: PaymentRequestService,
    checkoutService: PaymentRequestCheckoutService,
  };

  let createStripeFactoryStub: sinon.SinonStub;
  let paymentIntentsCreateStub: sinon.SinonStub;
  let paymentIntentsCancelStub: sinon.SinonStub;
  let paymentIntentsRetrieveStub: sinon.SinonStub;

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const admin = await User.save({
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
    });
    const member = await User.save({
      firstName: 'Member',
      type: UserType.MEMBER,
      active: true,
    });
    const posUser = await User.save({
      firstName: 'POS',
      type: UserType.POINT_OF_SALE,
      active: true,
    });

    ctx = {
      connection,
      admin,
      member,
      posUser,
      service: new PaymentRequestService(),
      checkoutService: new PaymentRequestCheckoutService(),
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  beforeEach(() => {
    // `StripeService` builds its client via `StripeFactory.create()` in its
    // constructor, so stubbing the factory is enough to keep `startPayment`
    // from ever reaching Stripe's real API.
    paymentIntentsCreateStub = sinon.stub().callsFake(async () => ({
      id: `pi_${Math.random().toString(36).slice(2)}`,
      client_secret: 'secret_test',
    }));
    paymentIntentsCancelStub = sinon.stub().resolves({ status: 'canceled' });
    paymentIntentsRetrieveStub = sinon.stub().resolves({ status: 'requires_payment_method' });
    createStripeFactoryStub = sinon.stub(StripeFactory, 'create').returns({
      paymentIntents: {
        create: paymentIntentsCreateStub,
        cancel: paymentIntentsCancelStub,
        retrieve: paymentIntentsRetrieveStub,
      },
    } as any);
  });

  afterEach(() => {
    createStripeFactoryStub.restore();
  });

  describe('startPayment', () => {
    it('creates a Stripe payment intent and records the attempt for a PENDING request', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });

      const attemptCountBefore = await PaymentRequestAttempt.count();

      const { intentId, clientSecret } = await ctx.checkoutService.startPayment(request, ctx.member);

      expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
      expect(intentId).to.be.a('string').and.not.empty;
      expect(clientSecret).to.equal('secret_test');

      const attemptCountAfter = await PaymentRequestAttempt.count();
      expect(attemptCountAfter).to.equal(attemptCountBefore + 1);

      const attempt = await PaymentRequestAttempt.findOne({
        where: { paymentRequestUuid: request.id },
        relations: { paymentIntent: true },
      });
      expect(attempt).to.not.equal(null);
      expect(attempt!.paymentIntent.stripeId).to.equal(intentId);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PAYMENT_REQUEST_START, entityId: request.id },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PAYMENT_REQUEST);
      expect(entry.entityId).to.equal(request.id);
      expect(entry.actor.id).to.equal(ctx.member.id);
      expect(entry.systemActor).to.be.null;
      expect(entry.changes).to.deep.equal({
        stripeId: intentId,
        amount: request.amount.toObject(),
      });
      expect(JSON.stringify(entry)).to.not.include('secret_test');
    });

    it('saves no intent and cancels it at Stripe when the attempt cannot be recorded', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      paymentIntentsCreateStub.resolves({ id: 'pi_unrecorded', client_secret: 'secret_test' });
      const subscriber: EntitySubscriberInterface = {
        listenTo: () => PaymentRequestAttempt,
        beforeInsert: () => { throw new Error('Attempt insert failed'); },
      };
      ctx.connection.subscribers.push(subscriber);

      try {
        await expect(ctx.checkoutService.startPayment(request, ctx.member)).to.eventually.be.rejectedWith('Attempt insert failed');
      } finally {
        ctx.connection.subscribers.splice(ctx.connection.subscribers.indexOf(subscriber), 1);
      }

      expect(await StripePaymentIntent.countBy({ stripeId: 'pi_unrecorded' })).to.equal(0);
      expect(paymentIntentsCancelStub).to.have.been.calledOnceWith('pi_unrecorded');
    });

    it('rejects a request that is not PENDING', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const cancelled = await ctx.service.cancelPaymentRequest(request, ctx.admin);

      await expect(ctx.checkoutService.startPayment(cancelled, ctx.member))
        .to.be.rejectedWith(IllegalPaymentRequestTransitionError);
      expect(paymentIntentsCreateStub.called).to.equal(false);
    });

    it('leaves nothing to pay when the request is cancelled while Stripe creates the intent', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      paymentIntentsCreateStub.callsFake(async () => {
        await ctx.service.cancelPaymentRequest(request, ctx.admin);
        return { id: 'pi_too_late', client_secret: 'secret_test' };
      });

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(IllegalPaymentRequestTransitionError);

      expect(paymentIntentsCancelStub).to.have.been.calledOnceWith('pi_too_late');
      expect(await PaymentRequestAttempt.countBy({ paymentRequestUuid: request.id })).to.equal(0);
    });

    it('rejects a request whose beneficiary is no longer payable', async () => {
      // `createPaymentRequest` itself validates payability, so a request
      // for an ineligible (POS) beneficiary is built directly here to
      // simulate a beneficiary that became ineligible after the request
      // was created (e.g. converted to a POS account).
      const request = new PaymentRequest();
      request.for = ctx.posUser;
      request.createdBy = ctx.admin;
      request.amount = DineroTransformer.Instance.from(500);
      request.expiresAt = new Date(Date.now() + 86400000);

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(InvalidPaymentRequestBeneficiaryError);
      expect(paymentIntentsCreateStub.called).to.equal(false);
    });
  });

  [
    {
      name: 'cancelPaymentRequest',
      close: (request: PaymentRequest) => ctx.checkoutService.cancelPaymentRequest(request, ctx.admin),
      closed: PaymentRequestStatus.CANCELLED,
      credits: 0,
    },
    {
      name: 'markFulfilledExternally',
      close: (request: PaymentRequest) => ctx.checkoutService.markFulfilledExternally(request, 'Bank transfer', ctx.admin),
      closed: PaymentRequestStatus.PAID,
      credits: 1,
    },
  ].forEach(({ name, close, closed, credits }) => describe(name, () => {
    const createRequest = () => ctx.service.createPaymentRequest({
      for: ctx.member,
      createdBy: ctx.admin,
      amount: DineroTransformer.Instance.from(1500),
      expiresAt: new Date(Date.now() + 86400000),
    });

    async function expectStillPending(request: PaymentRequest) {
      expect((await ctx.service.getPaymentRequest(request.id))!.status).to.equal(PaymentRequestStatus.PENDING);
      expect(await Transfer.countBy({ paymentRequest: { id: request.id } })).to.equal(0);
    }

    it('cancels every open checkout at Stripe, then closes the request', async () => {
      const request = await createRequest();
      const first = await ctx.checkoutService.startPayment(request, ctx.member);
      const second = await ctx.checkoutService.startPayment(request, ctx.member);

      expect((await close(request)).status).to.equal(closed);

      expect(paymentIntentsCancelStub.args.flat()).to.have.members([first.intentId, second.intentId]);
      expect(await ctx.service.getOpenPaymentIntents(request.id)).to.be.empty;
      expect(await Transfer.countBy({ paymentRequest: { id: request.id } })).to.equal(credits);
    });

    ['processing', 'succeeded'].forEach((status) => {
      it(`changes nothing while a payment is ${status} at Stripe`, async () => {
        const request = await createRequest();
        await ctx.checkoutService.startPayment(request, ctx.member);
        const { intentId } = await ctx.checkoutService.startPayment(request, ctx.member);
        paymentIntentsRetrieveStub.withArgs(intentId).resolves({ status });

        await expect(close(request)).to.be.rejectedWith(PaymentInProgressError);

        expect(paymentIntentsCancelStub.called).to.equal(false);
        await expectStillPending(request);
      });
    });

    it('refuses when the payer pays between the check and the cancellation', async () => {
      const request = await createRequest();
      await ctx.checkoutService.startPayment(request, ctx.member);
      paymentIntentsCancelStub.rejects(Object.assign(new Error('unexpected state'), {
        code: 'payment_intent_unexpected_state', payment_intent: { status: 'processing' },
      }));

      await expect(close(request)).to.be.rejectedWith(PaymentInProgressError);
      await expectStillPending(request);
    });

    it('refuses when another checkout starts while Stripe is called', async () => {
      const request = await createRequest();
      await ctx.checkoutService.startPayment(request, ctx.member);
      paymentIntentsCancelStub.callsFake(async () => {
        await ctx.checkoutService.startPayment(request, ctx.member);
      });

      await expect(close(request)).to.be.rejectedWith(PaymentInProgressError);
      await expectStillPending(request);
    });

    it('does not need Stripe when no checkout was started', async () => {
      const request = await createRequest();
      createStripeFactoryStub.throws(new Error('Stripe is not configured'));

      expect((await close(request)).status).to.equal(closed);
    });
  }));

  it('keeps the checkout open when the fulfilment reason is refused', async () => {
    const request = await ctx.service.createPaymentRequest({
      for: ctx.member,
      createdBy: ctx.admin,
      amount: DineroTransformer.Instance.from(1500),
      expiresAt: new Date(Date.now() + 86400000),
    });
    await ctx.checkoutService.startPayment(request, ctx.member);

    await expect(ctx.checkoutService.markFulfilledExternally(request, 'x'.repeat(255), ctx.admin))
      .to.be.rejectedWith(InvalidPaymentRequestError);
    expect(paymentIntentsCancelStub.called).to.equal(false);
  });

  it('keeps the checkout open when the beneficiary is soft-deleted', async () => {
    const beneficiary = await User.save({
      firstName: 'Deleted Checkout Beneficiary',
      type: UserType.MEMBER,
      active: true,
    } as User);
    let requestId: string | undefined;
    let intentId: number | undefined;
    try {
      const request = await ctx.service.createPaymentRequest({
        for: beneficiary,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      requestId = request.id;
      await ctx.checkoutService.startPayment(request, ctx.member);
      const attempt = await PaymentRequestAttempt.findOneOrFail({
        where: { paymentRequestUuid: request.id },
        relations: { paymentIntent: true },
      });
      intentId = attempt.paymentIntent.id;
      await User.update(beneficiary.id, { deleted: true });

      const transferCountBefore = await Transfer.count();
      await expect(ctx.checkoutService.markFulfilledExternally(request, 'Bank transfer', ctx.admin))
        .to.be.rejectedWith(ConflictError);
      expect(paymentIntentsCancelStub.called).to.equal(false);
      expect(paymentIntentsRetrieveStub.called).to.equal(false);
      expect(await Transfer.count()).to.equal(transferCountBefore);
      expect((await ctx.service.getPaymentRequest(request.id))!.status)
        .to.equal(PaymentRequestStatus.PENDING);
    } finally {
      if (requestId) {
        await PaymentRequestAttempt.delete({ paymentRequestUuid: requestId });
        await PaymentRequest.delete({ id: requestId });
      }
      if (intentId !== undefined) await StripePaymentIntent.delete({ id: intentId });
      await User.delete(beneficiary.id);
    }
  });
});
