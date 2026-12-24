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
import Stripe from 'stripe';

import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import PaymentRequestService from '../../../src/service/payment-request-service';
import PaymentRequestCheckoutService from '../../../src/service/payment-request-checkout-service';
import StripeWebhookService from '../../../src/service/stripe-webhook-service';
import UserService from '../../../src/service/user-service';
import StripeService, {
  DEPOSIT_RESERVATION_WINDOW_MS, STRIPE_API_VERSION, StripeFactory,
} from '../../../src/service/stripe-service';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import { PayoutRequestSeeder } from '../../seed';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import Transfer from '../../../src/entity/transactions/transfer';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import {
  ConflictError,
  ExternalServiceError,
  IllegalPaymentRequestTransitionError,
  InvalidPaymentRequestBeneficiaryError,
  InvalidPaymentRequestError,
  InvalidStateTransitionError,
  OpenDepositsError,
  PaymentInProgressError,
  UserInactiveError,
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
      firstName: 'John',
      lastName: 'Doe',
      nickname: 'Johnny',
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
    paymentIntentsRetrieveStub = sinon.stub().resolves({
      status: 'requires_payment_method',
      client_secret: 'secret_test',
    });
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

  async function saveOpenIntent(requestId: string, stripeId: string): Promise<StripePaymentIntent> {
    const intent = await StripePaymentIntent.save({
      stripeId,
      amount: DineroTransformer.Instance.from(1500),
    } as StripePaymentIntent);
    await PaymentRequestAttempt.save({ paymentRequestUuid: requestId, paymentIntentId: intent.id });
    return intent;
  }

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
      const description = paymentIntentsCreateStub.firstCall.args[0].description as string;
      expect(description).to.match(/for John D\.$/);
      expect(description).to.not.include('..');
      expect(description).to.not.include('Doe');
      expect(description).to.not.include('Johnny');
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

    it('leaves nothing to pay when the beneficiary is deleted while Stripe creates the intent', async () => {
      const beneficiary = await User.save({
        firstName: 'Deleted During Start',
        type: UserType.MEMBER,
        active: true,
      } as User);
      const request = await ctx.service.createPaymentRequest({
        for: beneficiary,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      paymentIntentsCreateStub.callsFake(async () => {
        await new UserService().deleteUser(beneficiary.id, ctx.admin);
        return { id: 'pi_deleted_beneficiary', client_secret: 'secret_test' };
      });

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(InvalidPaymentRequestBeneficiaryError);

      expect(paymentIntentsCancelStub).to.have.been.calledOnceWith('pi_deleted_beneficiary');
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

    it('returns the same open checkout on a second start', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });

      const first = await ctx.checkoutService.startPayment(request, ctx.member);
      const second = await ctx.checkoutService.startPayment(request, ctx.member);

      expect(second).to.deep.equal(first);
      expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
      expect(await PaymentRequestAttempt.countBy({ paymentRequestUuid: request.id })).to.equal(1);
      expect(await AuditLogEntry.countBy({
        action: AuditAction.PAYMENT_REQUEST_START,
        entityId: request.id,
      })).to.equal(1);
    });

    ['processing', 'succeeded', 'requires_capture'].forEach((status) => {
      it(`refuses to start while a payment is ${status} at Stripe`, async () => {
        const request = await ctx.service.createPaymentRequest({
          for: ctx.member,
          createdBy: ctx.admin,
          amount: DineroTransformer.Instance.from(1500),
          expiresAt: new Date(Date.now() + 86400000),
        });
        await ctx.checkoutService.startPayment(request, ctx.member);
        paymentIntentsRetrieveStub.resolves({ status, client_secret: 'secret_test' });

        await expect(ctx.checkoutService.startPayment(request, ctx.member))
          .to.be.rejectedWith(PaymentInProgressError);
        expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
      });
    });

    it('creates a new intent when the open one was cancelled at Stripe', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const first = await ctx.checkoutService.startPayment(request, ctx.member);
      paymentIntentsRetrieveStub.withArgs(first.intentId).resolves({ status: 'canceled' });

      const second = await ctx.checkoutService.startPayment(request, ctx.member);

      expect(paymentIntentsCreateStub.calledTwice).to.equal(true);
      expect(second.intentId).to.not.equal(first.intentId);
      expect(await PaymentRequestAttempt.countBy({ paymentRequestUuid: request.id })).to.equal(2);
    });

    it('resumes the newest open intent and cancels older ones', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const older = await saveOpenIntent(request.id, `pi_older_${request.id}`);
      const olderSecond = await saveOpenIntent(request.id, `pi_older2_${request.id}`);
      const newest = await saveOpenIntent(request.id, `pi_newest_${request.id}`);

      const resumed = await ctx.checkoutService.startPayment(request, ctx.member);

      expect(resumed).to.deep.equal({ intentId: newest.stripeId, clientSecret: 'secret_test' });
      expect(paymentIntentsCreateStub.called).to.equal(false);
      expect(paymentIntentsCancelStub.args.flat())
        .to.have.members([older.stripeId, olderSecond.stripeId]);
      const openIds = (await ctx.service.getOpenPaymentIntents(request.id)).map((intent) => intent.id);
      expect(openIds).to.deep.equal([newest.id]);
    });

    it('returns one intent when two starts race', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const createdIds: string[] = [];
      paymentIntentsCreateStub.callsFake(async () => {
        const id = `pi_race_${createdIds.length}_${request.id}`;
        createdIds.push(id);
        return { id, client_secret: 'secret_test' };
      });

      const [first, second] = await Promise.all([
        ctx.checkoutService.startPayment(request, ctx.member),
        ctx.checkoutService.startPayment(request, ctx.member),
      ]);

      expect(first.intentId).to.equal(second.intentId);
      expect(createdIds).to.have.length(2);
      const losingId = createdIds.find((id) => id !== first.intentId);
      expect(paymentIntentsCancelStub).to.have.been.calledOnceWith(losingId);
      expect(await PaymentRequestAttempt.countBy({ paymentRequestUuid: request.id })).to.equal(1);
    });

    ['requires_action', 'requires_confirmation'].forEach((status) => {
      it(`cancels a ${status} intent and creates a fresh one instead of resuming it`, async () => {
        const request = await ctx.service.createPaymentRequest({
          for: ctx.member,
          createdBy: ctx.admin,
          amount: DineroTransformer.Instance.from(1500),
          expiresAt: new Date(Date.now() + 86400000),
        });
        const older = await saveOpenIntent(request.id, `pi_older_${status}_${request.id}`);
        const stuck = await saveOpenIntent(request.id, `pi_stuck_${status}_${request.id}`);
        paymentIntentsRetrieveStub.withArgs(stuck.stripeId).resolves({
          status,
          client_secret: 'secret_stuck',
        });
        paymentIntentsRetrieveStub.withArgs(older.stripeId).resolves({
          status: 'requires_payment_method',
          client_secret: 'secret_older',
        });

        const fresh = await ctx.checkoutService.startPayment(request, ctx.member);

        expect(paymentIntentsCancelStub.args.flat()).to.have.members([stuck.stripeId, older.stripeId]);
        expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
        expect(fresh.intentId).to.not.equal(stuck.stripeId);
        expect(fresh.intentId).to.not.equal(older.stripeId);
        const openIds = (await ctx.service.getOpenPaymentIntents(request.id)).map((intent) => intent.stripeId);
        expect(openIds).to.deep.equal([fresh.intentId]);
      });
    });

    it('refuses to start when a requires_action intent starts processing before cancellation', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const stuck = await saveOpenIntent(request.id, `pi_stuck_race_${request.id}`);
      paymentIntentsRetrieveStub.withArgs(stuck.stripeId).resolves({
        status: 'requires_action',
        client_secret: 'secret_stuck',
      });
      paymentIntentsCancelStub.withArgs(stuck.stripeId).rejects(Object.assign(new Error('unexpected state'), {
        code: 'payment_intent_unexpected_state',
        payment_intent: { status: 'processing' },
      }));

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(PaymentInProgressError);
      expect(paymentIntentsCreateStub.called).to.equal(false);
    });

    it('refuses to resume when an older open intent is processing at Stripe', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const older = await saveOpenIntent(request.id, `pi_older_proc_${request.id}`);
      const newest = await saveOpenIntent(request.id, `pi_newest_rpm_${request.id}`);
      paymentIntentsRetrieveStub.withArgs(older.stripeId).resolves({
        status: 'processing',
        client_secret: 'secret_older',
      });
      paymentIntentsRetrieveStub.withArgs(newest.stripeId).resolves({
        status: 'requires_payment_method',
        client_secret: 'secret_newest',
      });

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(PaymentInProgressError);
      expect(paymentIntentsCancelStub.called).to.equal(false);
      expect(paymentIntentsCreateStub.called).to.equal(false);
    });

    it('refuses to resume when cancelling an older open intent hits payment_intent_unexpected_state', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const older = await saveOpenIntent(request.id, `pi_older_race_${request.id}`);
      await saveOpenIntent(request.id, `pi_newest_race_${request.id}`);
      paymentIntentsCancelStub.withArgs(older.stripeId).rejects(Object.assign(new Error('unexpected state'), {
        code: 'payment_intent_unexpected_state',
        payment_intent: { status: 'processing' },
      }));

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(PaymentInProgressError);
      expect(paymentIntentsCreateStub.called).to.equal(false);
    });

    it('throws ExternalServiceError when a resumed intent has a blank client_secret', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const open = await saveOpenIntent(request.id, `pi_blank_secret_${request.id}`);
      paymentIntentsRetrieveStub.withArgs(open.stripeId).resolves({
        status: 'requires_payment_method',
        client_secret: '   ',
      });

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(ExternalServiceError);
      expect(paymentIntentsCreateStub.called).to.equal(false);
    });

    it('throws InvalidStateTransitionError when a racing startPayment settles the request to PAID before recovery', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const losingId = `pi_losing_paid_${request.id}`;
      let winner!: StripePaymentIntent;
      paymentIntentsCreateStub.callsFake(async () => {
        winner = await saveOpenIntent(request.id, `pi_winner_paid_${request.id}`);
        return { id: losingId, client_secret: 'secret_losing' };
      });
      paymentIntentsCancelStub.withArgs(losingId).callsFake(async () => {
        await StripePaymentIntentStatus.save({
          stripePaymentIntent: winner,
          state: StripePaymentIntentState.SUCCEEDED,
        });
        await ctx.service.markPaid(request);
        return { status: 'canceled' };
      });

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(InvalidStateTransitionError);
    });

    it('throws InvalidStateTransitionError when a racing request is CANCELLED before recovery', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const losingId = `pi_losing_cancel_${request.id}`;
      let winner!: StripePaymentIntent;
      paymentIntentsCreateStub.callsFake(async () => {
        winner = await saveOpenIntent(request.id, `pi_winner_cancel_${request.id}`);
        return { id: losingId, client_secret: 'secret_losing' };
      });
      paymentIntentsCancelStub.withArgs(losingId).callsFake(async () => {
        paymentIntentsRetrieveStub.withArgs(winner.stripeId).resolves({ status: 'canceled' });
        await ctx.service.cancelPaymentRequest(request, ctx.admin, [winner.id]);
        return { status: 'canceled' };
      });

      await expect(ctx.checkoutService.startPayment(request, ctx.member))
        .to.be.rejectedWith(InvalidStateTransitionError);
    });
  });

  describe('startPayment for inactive accounts and waiting payout requests', () => {
    let debtor: User;

    const charge = (amount: number) => Transfer.save({
      fromId: debtor.id, amountInclVat: DineroTransformer.Instance.from(amount),
    });

    beforeEach(async () => {
      debtor = await User.save({ firstName: 'Alumnus', type: UserType.MEMBER, active: false } as User);
      await charge(1500);
    });

    const createRequest = () => ctx.service.createPaymentRequest({
      for: debtor,
      createdBy: ctx.admin,
      amount: DineroTransformer.Instance.from(1500),
      expiresAt: new Date(Date.now() + 86400000),
    });
    const start = (request: PaymentRequest) => ctx.checkoutService.startPayment(request, ctx.admin);

    async function saveOpenDeposit(createdAt = new Date()): Promise<StripePaymentIntent> {
      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: `pi_deposit_${debtor.id}`,
        amount: DineroTransformer.Instance.from(1500),
        createdAt,
      } as StripePaymentIntent);
      await StripeDeposit.save({ to: debtor, stripePaymentIntent } as StripeDeposit);
      return stripePaymentIntent;
    }

    it('starts a link for the exact debt and resumes the same intent', async () => {
      const request = await createRequest();
      const first = await start(request);
      expect(await start(request)).to.deep.equal(first);
      expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
      expect(paymentIntentsCancelStub.called).to.equal(false);
    });

    [
      { change: 'one cent higher', update: () => charge(1) },
      {
        change: 'one cent lower',
        update: () => Transfer.save({ toId: debtor.id, amountInclVat: DineroTransformer.Instance.from(1) }),
      },
      {
        change: 'paid off',
        update: () => Transfer.save({ toId: debtor.id, amountInclVat: DineroTransformer.Instance.from(1500) }),
      },
    ].forEach(({ change, update }) => {
      it(`refuses a link when the debt is now ${change}, also when its checkout is open`, async () => {
        const request = await createRequest();
        const started = await createRequest();
        await start(started);
        await update();

        await expect(start(request)).to.be.rejectedWith(UserInactiveError);
        await expect(start(started)).to.be.rejectedWith(UserInactiveError);
        expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
        expect(paymentIntentsRetrieveStub.called).to.equal(false);
      });
    });

    it('leaves nothing to pay when the debt changes while Stripe creates the intent', async () => {
      const request = await createRequest();
      paymentIntentsCreateStub.callsFake(async () => {
        await charge(1);
        return { id: 'pi_debt_changed', client_secret: 'secret_test' };
      });

      await expect(start(request)).to.be.rejectedWith(UserInactiveError);
      expect(paymentIntentsCancelStub).to.have.been.calledOnceWith('pi_debt_changed');
      expect(await PaymentRequestAttempt.countBy({ paymentRequestUuid: request.id })).to.equal(0);
    });

    it('refuses a link while a deposit or another link of the account is open', async () => {
      const first = await createRequest();
      const second = await createRequest();
      const deposit = await saveOpenDeposit();
      await expect(start(first)).to.be.rejectedWith(UserInactiveError);

      await StripePaymentIntentStatus.save({
        stripePaymentIntent: deposit, state: StripePaymentIntentState.CANCELLED,
      } as StripePaymentIntentStatus);
      await start(first);
      await expect(start(second)).to.be.rejectedWith(UserInactiveError);
    });

    it('starts only one of two links that race for the same debt', async () => {
      const requests = [await createRequest(), await createRequest()];

      const results = await Promise.allSettled(requests.map(start));

      const refused = results.filter((result) => result.status === 'rejected');
      expect(refused).to.have.length(1);
      expect(refused[0].reason).to.be.instanceOf(UserInactiveError);
      expect(await ctx.service.getOpenPaymentIntentsOfUser(debtor.id)).to.have.length(1);
    });

    it('starts only one of a link and a deposit that race for the same debt', async () => {
      const request = await createRequest();

      const results = await Promise.allSettled([
        start(request),
        new StripeService().startStripeDeposit(debtor, request.amount),
      ]);

      const refused = results.filter((result) => result.status === 'rejected');
      expect(refused).to.have.length(1);
      expect(refused[0].reason).to.be.instanceOf(UserInactiveError);
      expect(await UserService.collectOpenIntents(debtor.id, ctx.connection.manager)).to.have.length(1);
    });

    it('refuses the save when the account becomes inactive with an old checkout still payable', async () => {
      await User.update(debtor.id, { active: true });
      const request = await createRequest();
      const deposit = await saveOpenDeposit(new Date(Date.now() - DEPOSIT_RESERVATION_WINDOW_MS - 60000));
      paymentIntentsCreateStub.onFirstCall().callsFake(async () => {
        await User.update(debtor.id, { active: false });
        return { id: 'pi_deactivated', client_secret: 'secret_test' };
      });

      await expect(start(request)).to.be.rejectedWith(UserInactiveError);
      expect(paymentIntentsCancelStub).to.have.been.calledOnceWith('pi_deactivated');
      expect(await StripePaymentIntent.countBy({ stripeId: 'pi_deactivated' })).to.equal(0);
      expect(await PaymentRequestAttempt.countBy({ paymentRequestUuid: request.id })).to.equal(0);

      const { intentId } = await start(request);
      expect(paymentIntentsCancelStub.calledTwice).to.equal(true);
      expect(paymentIntentsCancelStub.secondCall.args[0]).to.equal(deposit.stripeId);
      const open = await UserService.collectOpenIntents(debtor.id, ctx.connection.manager);
      expect(open.map((intent) => intent.stripeId)).to.deep.equal([intentId]);
    });

    it('starts the link when Stripe cancelled the old checkout but the webhook has not arrived', async () => {
      const request = await createRequest();
      await saveOpenDeposit(new Date(Date.now() - DEPOSIT_RESERVATION_WINDOW_MS - 60000));
      paymentIntentsRetrieveStub.resolves({ status: 'canceled' });

      await start(request);
      expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
      expect(paymentIntentsCancelStub.called).to.equal(false);
    });

    it('cancels an abandoned deposit at Stripe before it starts the link', async () => {
      const request = await createRequest();
      const deposit = await saveOpenDeposit(new Date(Date.now() - DEPOSIT_RESERVATION_WINDOW_MS - 60000));

      await start(request);

      expect(paymentIntentsCancelStub).to.have.been.calledOnceWith(deposit.stripeId);
      expect(paymentIntentsCreateStub.calledAfter(paymentIntentsCancelStub)).to.equal(true);
    });

    [true, false].forEach((active) => {
      it(`refuses to start or resume a link while a payout request waits, with active ${active}`, async () => {
        await User.update(debtor.id, { active });
        const started = await createRequest();
        await start(started);
        const request = await Object.assign(new PaymentRequest(), {
          for: debtor, createdBy: ctx.admin, amount: started.amount, expiresAt: started.expiresAt,
        }).save();
        await new PayoutRequestSeeder().init(debtor);

        await expect(start(request)).to.be.rejectedWith(UserInactiveError);
        await expect(start(started)).to.be.rejectedWith(UserInactiveError);
        expect(paymentIntentsCreateStub.calledOnce).to.equal(true);
      });
    });

    it('does not limit an active account to its debt or to one open payment', async () => {
      await User.update(debtor.id, { active: true });
      const requests = [await createRequest(), await createRequest()];
      await charge(1);
      await saveOpenDeposit();

      for (const request of requests) await start(request);
      expect(paymentIntentsCreateStub.calledTwice).to.equal(true);
      expect(paymentIntentsCancelStub.called).to.equal(false);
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
      const second = await saveOpenIntent(request.id, `pi_second_${request.id}`);

      expect((await close(request)).status).to.equal(closed);

      expect(paymentIntentsCancelStub.args.flat()).to.have.members([first.intentId, second.stripeId]);
      expect(await ctx.service.getOpenPaymentIntents(request.id)).to.be.empty;
      expect(await Transfer.countBy({ paymentRequest: { id: request.id } })).to.equal(credits);
    });

    ['processing', 'succeeded'].forEach((status) => {
      it(`changes nothing while a payment is ${status} at Stripe`, async () => {
        const request = await createRequest();
        await ctx.checkoutService.startPayment(request, ctx.member);
        const { stripeId } = await saveOpenIntent(request.id, `pi_open_${status}_${request.id}`);
        paymentIntentsRetrieveStub.withArgs(stripeId).resolves({ status });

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
        paymentIntentsRetrieveStub.resolves({ status: 'canceled' });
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

  describe('simultaneous lock races', () => {
    it('serializes startPayment racing with deleteUser without leaving an open intent on a deleted user', async () => {
      const beneficiary = await User.save({
        firstName: 'Race Start Delete',
        type: UserType.MEMBER,
        active: true,
      } as User);
      let requestId: string | undefined;
      try {
        const request = await ctx.service.createPaymentRequest({
          for: beneficiary,
          createdBy: ctx.admin,
          amount: DineroTransformer.Instance.from(1500),
          expiresAt: new Date(Date.now() + 86400000),
        });
        requestId = request.id;

        const [startResult, deleteResult] = await Promise.allSettled([
          ctx.checkoutService.startPayment(request, beneficiary),
          new UserService().deleteUser(beneficiary.id, ctx.admin),
        ]);

        const storedUser = await User.findOneByOrFail({ id: beneficiary.id });
        const openIntents = await ctx.service.getOpenPaymentIntentsOfUser(beneficiary.id);

        if (deleteResult.status === 'fulfilled') {
          expect(storedUser.deleted).to.equal(true);
          expect(openIntents).to.be.empty;
          if (startResult.status === 'rejected') {
            expect(startResult.reason).to.be.instanceOf(InvalidPaymentRequestBeneficiaryError);
            expect(paymentIntentsCancelStub.callCount).to.equal(paymentIntentsCreateStub.callCount);
          } else {
            expect(paymentIntentsCancelStub).to.have.been.calledOnceWith(startResult.value.intentId);
          }
        } else {
          expect(deleteResult.reason).to.be.instanceOf(OpenDepositsError);
          expect(storedUser.deleted).to.equal(false);
          expect(startResult.status).to.equal('fulfilled');
          expect(openIntents).to.have.length(1);
        }
      } finally {
        if (requestId) {
          const attempts = await PaymentRequestAttempt.find({ where: { paymentRequestUuid: requestId } });
          await PaymentRequestAttempt.delete({ paymentRequestUuid: requestId });
          await PaymentRequest.delete({ id: requestId });
          for (const attempt of attempts) {
            await StripePaymentIntent.delete({ id: attempt.paymentIntentId });
          }
        }
        await User.delete(beneficiary.id);
      }
    });

    it('serializes startPayment racing with cancelPaymentRequest without leaving an open intent on a cancelled request', async () => {
      const request = await ctx.service.createPaymentRequest({
        for: ctx.member,
        createdBy: ctx.admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });

      const [startResult, cancelResult] = await Promise.allSettled([
        ctx.checkoutService.startPayment(request, ctx.member),
        ctx.checkoutService.cancelPaymentRequest(request, ctx.admin),
      ]);

      const stored = await ctx.service.getPaymentRequest(request.id);
      const openIntents = await ctx.service.getOpenPaymentIntents(request.id);

      if (cancelResult.status === 'fulfilled') {
        expect(stored!.status).to.equal(PaymentRequestStatus.CANCELLED);
        expect(openIntents).to.be.empty;
        if (startResult.status === 'rejected') {
          expect(startResult.reason).to.be.instanceOf(IllegalPaymentRequestTransitionError);
          expect(paymentIntentsCancelStub.callCount).to.equal(paymentIntentsCreateStub.callCount);
        } else {
          expect(paymentIntentsCancelStub).to.have.been.calledOnceWith(startResult.value.intentId);
        }
      } else {
        expect(cancelResult.reason).to.be.instanceOf(PaymentInProgressError);
        expect(stored!.status).to.equal(PaymentRequestStatus.PENDING);
        expect(startResult.status).to.equal('fulfilled');
        expect(openIntents).to.have.length(1);
      }
    });

    it('serializes deleteUser racing with payment_intent.succeeded webhook without crediting a deleted user', async () => {
      const beneficiary = await User.save({
        firstName: 'Race Delete Webhook',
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
        const intent = await saveOpenIntent(request.id, `pi_race_delete_webhook_${request.id}`);
        intentId = intent.id;

        const succeededEvent = {
          type: 'payment_intent.succeeded',
          api_version: STRIPE_API_VERSION,
          data: { object: { id: intent.stripeId } as any },
        } as Stripe.Event;

        const [deleteResult, webhookResult] = await Promise.allSettled([
          new UserService().deleteUser(beneficiary.id, ctx.admin),
          new StripeWebhookService().handleWebhookEventByStripeId(succeededEvent, intent.stripeId),
        ]);

        expect(webhookResult.status).to.equal('fulfilled');
        const storedUser = await User.findOneByOrFail({ id: beneficiary.id });
        const storedRequest = await ctx.service.getPaymentRequest(request.id);
        const creditCount = await Transfer.countBy({ paymentRequest: { id: request.id } });
        const refusals = await AuditLogEntry.findBy({
          action: AuditAction.PAYMENT_REQUEST_SETTLE_REFUSED,
          entityId: request.id,
        });

        if (deleteResult.status === 'fulfilled') {
          expect(storedUser.deleted).to.equal(true);
          expect(storedRequest!.status).to.equal(PaymentRequestStatus.PENDING);
          expect(creditCount).to.equal(0);
          expect(refusals).to.have.length(1);
          expect(refusals[0].changes).to.include({ reason: 'deleted_beneficiary' });
        } else {
          expect(deleteResult.reason).to.be.instanceOf(ConflictError);
          expect(storedUser.deleted).to.equal(false);
          expect(storedRequest!.status).to.equal(PaymentRequestStatus.PAID);
          expect(creditCount).to.equal(1);
          expect(refusals).to.have.length(0);
        }
      } finally {
        if (requestId) {
          await Transfer.delete({ paymentRequest: { id: requestId } });
          await PaymentRequestAttempt.delete({ paymentRequestUuid: requestId });
          await PaymentRequest.delete({ id: requestId });
        }
        if (intentId !== undefined) {
          await StripePaymentIntentStatus.delete({ stripePaymentIntentId: intentId });
          await StripePaymentIntent.delete({ id: intentId });
        }
        await User.delete(beneficiary.id);
      }
    });
  });
});
