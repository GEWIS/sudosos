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
import { expect } from 'chai';
import sinon from 'sinon';
import log4js from 'log4js';
import Stripe from 'stripe';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripeService, { STRIPE_API_VERSION, StripeFactory, StripePaymentTerminal } from '../../../src/service/stripe-service';
import StripeWebhookService from '../../../src/service/stripe-webhook-service';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../../../src/entity/stripe/stripe-payment-intent-status';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { DepositSeeder, TerminalPaymentSeeder, UserSeeder } from '../../seed';
import TerminalPayment, { TerminalPaymentState } from '../../../src/entity/transactions/terminal/terminal-payment';
import TerminalPaymentService from '../../../src/service/terminal-payment-service';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import Sinon from 'sinon';
import PaymentRequest from '../../../src/entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../../../src/entity/payment-request/payment-request-status';
import PaymentRequestAttempt from '../../../src/entity/payment-request/payment-request-attempt';
import PaymentRequestService from '../../../src/service/payment-request-service';
import PaymentRequestCheckoutService from '../../../src/service/payment-request-checkout-service';
import Transfer from '../../../src/entity/transactions/transfer';
import TmpTransaction from '../../../src/entity/transactions/terminal/tmp-transaction';
import TransferService from '../../../src/service/transfer-service';
import AuditService from '../../../src/service/audit-service';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';

const shouldSkipStripe = (process.env.STRIPE_PUBLIC_KEY === '' || process.env.STRIPE_PUBLIC_KEY === undefined
  || process.env.STRIPE_PRIVATE_KEY === '' || process.env.STRIPE_PRIVATE_KEY === undefined);

describe.skipIf(shouldSkipStripe)('StripeWebhookService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    users: User[],
    stripeDeposits: StripeDeposit[],
    terminalPayments: TerminalPayment[],
    dineroTransformer: DineroTransformer,
  };

  let stubs: Sinon.SinonStub[] = [];

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { stripeDeposits } = await new DepositSeeder().seed(users);
    const { terminalPayments } = await new TerminalPaymentSeeder().seed(users);

    const dineroTransformer = DineroTransformer.Instance;

    ctx = {
      connection,
      users,
      stripeDeposits,
      terminalPayments,
      dineroTransformer,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  it('rolls back a stale deposit settlement without replacing the original transfer', async () => {
    const intent = await StripePaymentIntent.save({ stripeId: 'pi_stale_deposit', amount: ctx.dineroTransformer.from(2000) });
    const deposit = await StripeDeposit.save({ stripePaymentIntent: intent, to: ctx.users[0] });
    const service = new StripeService();
    const first = await service.getPaymentIntent(intent.stripeId);
    const stale = await service.getPaymentIntent(intent.stripeId);
    const settle = (paymentIntent: StripePaymentIntent) => ctx.connection.transaction((manager) =>
      new StripeService(manager).handleStripeDepositPaid(paymentIntent));

    const before = await Transfer.count();
    await settle(first);
    const original = await StripeService.getStripeDeposit(deposit.id, { transfer: true });
    await expect(settle(stale)).to.be.rejectedWith('Deposit already settled');

    const reloaded = await StripeService.getStripeDeposit(deposit.id, { transfer: true });
    expect(reloaded.transfer.id).to.equal(original.transfer.id);
    expect(await Transfer.count()).to.equal(before + 1);
  });

  it('credits a deposit that settles after its recipient was deleted and flags it for a refund', async () => {
    const recipient = await User.save({
      firstName: 'Late', lastName: 'Credit', type: UserType.MEMBER, active: false, deleted: true,
    } as User);
    const intent = await StripePaymentIntent.save({ stripeId: 'pi_deleted_recipient', amount: ctx.dineroTransformer.from(1500) });
    const deposit = await StripeDeposit.save({ stripePaymentIntent: intent, to: recipient });

    const loggerProto = Object.getPrototypeOf(log4js.getLogger('StripeService'));
    const errorStub = sinon.stub(loggerProto, 'error');
    stubs.push(errorStub);

    await AppDataSource.manager.transaction((manager) => new StripeWebhookService(manager)
      .createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED));

    const settled = await StripeService.getStripeDeposit(deposit.id, { transfer: true });
    expect(settled.transfer.toId).to.equal(recipient.id);
    expect(settled.transfer.amountInclVat.getAmount()).to.equal(1500);
    expect(errorStub).to.have.been.calledWith('stripe_deposit.deleted_recipient', sinon.match({
      depositId: deposit.id, userId: recipient.id, transferId: settled.transfer.id,
    }));
  });

  describe('createNewPaymentIntentStatus', () => {
    const testStatusCreation = async (paymentIntentId: number, state: StripePaymentIntentState) => {
      const beforePaymentIntent = await ctx.connection.manager.getRepository(StripePaymentIntent).findOne({
        where: { id: paymentIntentId },
        relations: { paymentIntentStatuses: true },
      });

      // Precondition: state does not yet exist
      expect(beforePaymentIntent.paymentIntentStatuses
        .some((s) => s.state === state))
        .to.be.false;

      const status = await AppDataSource.manager.transaction(async (manager) => new StripeWebhookService(manager).createNewPaymentIntentStatus(paymentIntentId, state));
      expect(status.state).to.equal(state);

      const afterPaymentIntent = await ctx.connection.manager.getRepository(StripePaymentIntent).findOne({
        where: { id: paymentIntentId },
        relations: { paymentIntentStatuses: true },
      });
      expect(afterPaymentIntent.paymentIntentStatuses.length)
        .to.equal(beforePaymentIntent.paymentIntentStatuses.length + 1);
      expect(afterPaymentIntent.paymentIntentStatuses
        .some((s) => s.state === state))
        .to.be.true;

      await expect(AppDataSource.manager.transaction(async (manager) => new StripeWebhookService(manager).createNewPaymentIntentStatus(paymentIntentId, state)))
        .to.eventually.be.rejectedWith(`Status ${state} already exists.`);
    };
    it('should correctly create only one created status', async () => {
      const deposit = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 0))[0];
      await testStatusCreation(deposit.stripePaymentIntent.id, StripePaymentIntentState.CREATED);
    });
    it('should correctly create only one processing status', async () => {
      const deposit = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 1))[0];
      await testStatusCreation(deposit.stripePaymentIntent.id, StripePaymentIntentState.PROCESSING);
    });
    it('should correctly create only one success status for deposit', async () => {
      const ctxDeposit = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 2 && !d.transfer))[0];
      let deposit = await StripeService.getStripeDeposit(ctxDeposit.id, { transfer: { to: true }, to: true });
      expect(deposit.transfer).to.be.null;

      await testStatusCreation(ctxDeposit.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);

      deposit = await StripeService.getStripeDeposit(ctxDeposit.id, { transfer: { to: true }, to: true });
      // Correct transfer should have been created
      expect(deposit.transfer).to.not.be.null;
      expect(ctx.dineroTransformer.to(deposit.transfer.amountInclVat))
        .to.equal(ctx.dineroTransformer.to(deposit.stripePaymentIntent.amount));
      expect(deposit.transfer.to.id).to.equal(deposit.to.id);
    });
    it('should record the deposit settlement in the audit log', async () => {
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_settle_audit_${Math.random().toString(36).slice(2)}`,
        amount: ctx.dineroTransformer.from(1500),
      });
      const deposit = await StripeDeposit.save({ stripePaymentIntent: intent, to: ctx.users[0] });

      await AppDataSource.manager.transaction((manager) => new StripeWebhookService(manager)
        .createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.SUCCEEDED));

      const settled = await StripeService.getStripeDeposit(deposit.id, { transfer: true, to: true });
      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.STRIPE_DEPOSIT_SETTLE, entityId: String(deposit.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.STRIPE_DEPOSIT);
      expect(entry.entityId).to.equal(String(deposit.id));
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.STRIPE);
      expect(entry.changes).to.deep.equal({
        toId: ctx.users[0].id,
        amount: intent.amount.toObject(),
        transferId: settled.transfer.id,
      });
    });
    it('should record the deposit cancellation in the audit log', async () => {
      const intent = await StripePaymentIntent.save({
        stripeId: `pi_cancel_audit_${Math.random().toString(36).slice(2)}`,
        amount: ctx.dineroTransformer.from(1200),
        cancelledWithAPI: true,
      });
      const deposit = await StripeDeposit.save({ stripePaymentIntent: intent, to: ctx.users[0] });

      await AppDataSource.manager.transaction((manager) => new StripeWebhookService(manager)
        .createNewPaymentIntentStatus(intent.id, StripePaymentIntentState.CANCELLED));

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.STRIPE_DEPOSIT_CANCEL, entityId: String(deposit.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.STRIPE_DEPOSIT);
      expect(entry.entityId).to.equal(String(deposit.id));
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.STRIPE);
      expect(entry.changes).to.deep.equal({
        toId: ctx.users[0].id,
        amount: intent.amount.toObject(),
        cancelledWithAPI: true,
      });
    });
    it('should correctly create only one success status for terminal payment', async () => {
      const { id } = (ctx.terminalPayments.filter((t) => t.getState() === TerminalPaymentState.PROCESSING))[0];
      let terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment).to.not.be.null;
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);

      await testStatusCreation(terminalPayment.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PAID);
    });
    it('should correctly create only one failed status', async () => {
      const deposit = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 1))[1];
      await testStatusCreation(deposit.stripePaymentIntent.id, StripePaymentIntentState.FAILED);
    });
    it('should correctly create only one cancelled status', async () => {
      const deposit = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 1))[2];
      await testStatusCreation(deposit.stripePaymentIntent.id, StripePaymentIntentState.CANCELLED);
    });
    it('should correctly create only one cancelled status for terminal payment and mark cancelled', async () => {
      const { id } = (ctx.terminalPayments.filter((t) => t.getState() === TerminalPaymentState.CREATED))[1];
      let terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment).to.not.be.null;
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CREATED);

      await testStatusCreation(terminalPayment.stripePaymentIntent.id, StripePaymentIntentState.CANCELLED);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);
    });
    it('should correctly create only one cancelled status for terminal payment and not propagate', async () => {
      const { id } = (ctx.terminalPayments.filter((t) => t.getState() === TerminalPaymentState.CANCELLED))[0];
      let terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment).to.not.be.null;
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);
      expect(terminalPayment.stripePaymentIntent.paymentIntentStatuses.length).to.equal(2);

      // Remove status for this test
      const stateEntity = terminalPayment.stripePaymentIntent.paymentIntentStatuses.find((s) => s.state !== StripePaymentIntentState.CREATED);
      expect(stateEntity).to.not.be.undefined;
      await StripePaymentIntentStatus.remove(stateEntity);

      // The terminal payment is already CANCELLED, so the cancellation must not
      // be propagated back to Stripe.
      const cancelPaymentIntentStub = sinon.stub(StripeService.prototype, 'cancelPaymentIntent');
      stubs.push(cancelPaymentIntentStub);

      await testStatusCreation(terminalPayment.stripePaymentIntent.id, StripePaymentIntentState.CANCELLED);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);
      expect(terminalPayment.stripePaymentIntent.paymentIntentStatuses.length).to.equal(2);
      expect(cancelPaymentIntentStub).to.not.have.been.called;
    });
    it('should record a failed status for a terminal payment without ending it', async () => {
      const { id } = (ctx.terminalPayments.filter((t) => t.getState() === TerminalPaymentState.PROCESSING))[1];
      let terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment).to.not.be.null;
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);

      // A soft decline (PIN required) fails the intent while the reader carries on
      await testStatusCreation(terminalPayment.stripePaymentIntent.id, StripePaymentIntentState.FAILED);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(terminalPayment.temporaryTransaction).to.not.be.null;

      // The customer enters their PIN and the payment goes through
      await testStatusCreation(terminalPayment.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PAID);
    });
    it('should not create duplicate created status', async () => {
      const deposit = ctx.stripeDeposits[0];
      const state = StripePaymentIntentState.CREATED;

      await expect(AppDataSource.manager.transaction(async (manager) => new StripeWebhookService(manager).createNewPaymentIntentStatus(deposit.stripePaymentIntent.id, state)))
        .to.eventually.be.rejectedWith(`Status ${state} already exists.`);
    });
    it('should not create "SUCCEEDED" state when "CANCELLED" already exists', async () => {
      const deposit = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses
        .some((s) => s.state === StripePaymentIntentState.CANCELLED)))[0];
      const state = StripePaymentIntentState.SUCCEEDED;

      await expect(AppDataSource.manager.transaction(async (manager) => new StripeWebhookService(manager).createNewPaymentIntentStatus(deposit.stripePaymentIntent.id, state)))
        .to.eventually.be.rejectedWith('Cannot create status SUCCEEDED, because CANCELLED already exists');
    });
    it('should not create "CANCELLED" state when "SUCCEEDED" already exists', async () => {
      const deposit = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses
        .some((s) => s.state === StripePaymentIntentState.SUCCEEDED)))[0];
      const state = StripePaymentIntentState.CANCELLED;

      await expect(AppDataSource.manager.transaction(async (manager) => new StripeWebhookService(manager).createNewPaymentIntentStatus(deposit.stripePaymentIntent.id, state)))
        .to.eventually.be.rejectedWith('Cannot create status CANCELLED, because SUCCEEDED already exists');
    });
    it('should throw when paymentIntent does not exist', async () => {
      const id = ctx.stripeDeposits.length + ctx.terminalPayments.length + 100;
      const promise = new StripeWebhookService().createNewPaymentIntentStatus(id, StripePaymentIntentState.CREATED);
      await expect(promise).to.eventually.be.rejectedWith(`PaymentIntent with id "${id}" not found.`);
    });
    it('should create a Transfer and mark the PaymentRequest PAID when its payment intent succeeds, even though no StripeDeposit was ever created for it', async () => {
      const admin = await User.save({ firstName: 'PR-Admin', type: UserType.LOCAL_ADMIN, active: true });
      const member = await User.save({ firstName: 'PR-Member', type: UserType.MEMBER, active: true });

      const paymentIntentsCreateStub = sinon.stub().resolves({
        id: `pi_${Math.random().toString(36).slice(2)}`,
        client_secret: 'secret_test',
      });
      const stripeFactoryStub = sinon.stub(StripeFactory, 'create').returns({
        paymentIntents: { create: paymentIntentsCreateStub },
      } as any);
      stubs.push(stripeFactoryStub);

      const request = await new PaymentRequestService().createPaymentRequest({
        for: member,
        createdBy: admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const { intentId } = await new PaymentRequestCheckoutService().startPayment(request, admin);
      const attempt = await PaymentRequestAttempt.findOne({
        where: { paymentRequestUuid: request.id },
        relations: { paymentIntent: true },
      });

      // Precondition: this intent settles a PaymentRequest, not a StripeDeposit.
      const intentBefore = await StripePaymentIntent.findOne({
        where: { id: attempt.paymentIntent.id },
        relations: { deposit: true },
      });
      expect(intentBefore.deposit).to.be.null;

      await new StripeWebhookService().createNewPaymentIntentStatus(attempt.paymentIntent.id, StripePaymentIntentState.SUCCEEDED);

      const reloadedRequest = await PaymentRequest.findOne({ where: { id: request.id } });
      expect(reloadedRequest.status).to.equal(PaymentRequestStatus.PAID);

      const transfer = await Transfer.findOne({ where: { description: intentId }, relations: { to: true } });
      expect(transfer, 'expected a credit Transfer to have been created for the paid PaymentRequest').to.not.be.null;
      expect(transfer!.to.id).to.equal(member.id);
      expect(ctx.dineroTransformer.to(transfer!.amountInclVat)).to.equal(1500);
    });
  });

  const handleWebhookEvent = (event: Stripe.Event) => AppDataSource.manager.transaction(async (manager) => {
    const stripeId = StripeWebhookService.getPaymentIntentStripeId(event) ?? (event.data.object as Stripe.PaymentIntent)?.id;
    const intent = await new StripeService(manager).getPaymentIntent(stripeId);
    await new StripeWebhookService(manager).handleWebhookEvent(event, intent);
  });

  describe('handleWebhookEvent', async () => {

    const testHandleWebhookEvent = async (id: number, state: StripePaymentIntentState) => {
      const beforeStripeDeposit = await StripeService.getStripeDeposit(id);

      // Precondition: state does not yet exist
      expect(beforeStripeDeposit.stripePaymentIntent.paymentIntentStatuses.some((s) => s.state === state)).to.be.false;

      let type;
      switch (state) {
        case StripePaymentIntentState.CREATED:
          type = 'payment_intent.created';
          break;
        case StripePaymentIntentState.PROCESSING:
          type = 'payment_intent.processing';
          break;
        case StripePaymentIntentState.SUCCEEDED:
          type = 'payment_intent.succeeded';
          break;
        case StripePaymentIntentState.FAILED:
          type = 'payment_intent.payment_failed';
          break;
        case StripePaymentIntentState.CANCELLED:
          type = 'payment_intent.canceled';
          break;
        default:
          type = 'UNKNOWN';
          break;
      }

      const event = {
        type,
        api_version: STRIPE_API_VERSION,
        data: {
          object: {
            id: beforeStripeDeposit.stripePaymentIntent.stripeId,
          } as any,
        },
      } as Stripe.Event;

      await expect(handleWebhookEvent(event)).to.eventually.be.fulfilled;

      const afterStripeDeposit = await StripeService.getStripeDeposit(id);
      expect(afterStripeDeposit.stripePaymentIntent.paymentIntentStatuses.length)
        .to.equal(beforeStripeDeposit.stripePaymentIntent.paymentIntentStatuses.length + 1);
      expect(afterStripeDeposit.stripePaymentIntent.paymentIntentStatuses.some((s) => s.state === state)).to.be.true;
    };

    it('should correctly handle payment_intent.created', async () => {
      const { id } = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 0))[1];
      await testHandleWebhookEvent(id, StripePaymentIntentState.CREATED);
    });
    it('should correctly handle payment_intent.processing', async () => {
      const { id } = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 1))[1];
      await testHandleWebhookEvent(id, StripePaymentIntentState.PROCESSING);
    });
    it('should correctly handle payment_intent.succeeded', async () => {
      const { id } = ctx.stripeDeposits.filter((d) => !d.transfer && d.stripePaymentIntent.paymentIntentStatuses.length === 2)[1];
      await testHandleWebhookEvent(id, StripePaymentIntentState.SUCCEEDED);
    });
    it('should correctly handle payment_intent.payment_failed', async () => {
      const { id } = ctx.stripeDeposits.filter((d) => !d.transfer && d.stripePaymentIntent.paymentIntentStatuses.length === 2)[2];
      await testHandleWebhookEvent(id, StripePaymentIntentState.FAILED);
    });
    it('should correctly handle payment_intent.payment_cancelled', async () => {
      const { id } = (ctx.stripeDeposits.filter((d) => d.stripePaymentIntent.paymentIntentStatuses.length === 1))[3];
      await testHandleWebhookEvent(id, StripePaymentIntentState.CANCELLED);
    });
    describe('after a failed attempt on the same intent', () => {
      let sequence = 0;
      const seedDeposit = async (states: StripePaymentIntentState[], transfer?: Transfer) => {
        const stripePaymentIntent = await StripePaymentIntent.save({
          stripeId: `pi_retry_${sequence++}`,
          amount: ctx.dineroTransformer.from(2500),
          paymentIntentStatuses: states.map((state) => ({ state })),
        });
        return StripeDeposit.save({ to: ctx.users[0], stripePaymentIntent, transfer });
      };
      const event = (type: string, deposit: StripeDeposit) => ({
        type,
        api_version: STRIPE_API_VERSION,
        data: { object: { id: deposit.stripePaymentIntent.stripeId } as any },
      } as Stripe.Event);
      const states = async (id: number) => (await StripeService.getStripeDeposit(id))
        .stripePaymentIntent.paymentIntentStatuses.map((s) => s.state).sort();

      it('credits a later success', async () => {
        const deposit = await seedDeposit([StripePaymentIntentState.CREATED, StripePaymentIntentState.FAILED]);

        await expect(handleWebhookEvent(event('payment_intent.succeeded', deposit))).to.eventually.be.fulfilled;

        const settled = await StripeService.getStripeDeposit(deposit.id, { transfer: { to: true }, to: true });
        expect(settled.transfer, 'the success is credited').to.not.be.null;
        expect(settled.transfer.to.id).to.equal(ctx.users[0].id);
        expect(ctx.dineroTransformer.to(settled.transfer.amountInclVat)).to.equal(2500);
        expect(await states(deposit.id)).to.deep.equal([
          StripePaymentIntentState.CREATED, StripePaymentIntentState.SUCCEEDED, StripePaymentIntentState.FAILED,
        ]);
        expect(StripeService.asStripeDepositReceiptResponse(settled).status).to.equal('POSTED');
      });

      it('credits a success only once when it is delivered again', async () => {
        const deposit = await seedDeposit([StripePaymentIntentState.FAILED]);
        const before = await Transfer.count();

        await handleWebhookEvent(event('payment_intent.succeeded', deposit));
        await handleWebhookEvent(event('payment_intent.succeeded', deposit));

        expect(await Transfer.count()).to.equal(before + 1);
      });

      it('records a failure delivered after the success without touching the credit', async () => {
        const deposit = await seedDeposit([StripePaymentIntentState.PROCESSING]);
        await handleWebhookEvent(event('payment_intent.succeeded', deposit));
        const { transfer } = await StripeService.getStripeDeposit(deposit.id, { transfer: true });
        const before = await Transfer.count();

        await expect(handleWebhookEvent(event('payment_intent.payment_failed', deposit))).to.eventually.be.fulfilled;

        const after = await StripeService.getStripeDeposit(deposit.id, { transfer: true, to: true });
        expect(after.transfer.id).to.equal(transfer.id);
        expect(await Transfer.count()).to.equal(before);
        expect(await states(deposit.id)).to.include(StripePaymentIntentState.FAILED);
        expect(StripeService.asStripeDepositReceiptResponse(after).status).to.equal('POSTED');
      });

      it('records a later cancellation', async () => {
        const deposit = await seedDeposit([StripePaymentIntentState.FAILED]);

        await expect(handleWebhookEvent(event('payment_intent.canceled', deposit))).to.eventually.be.fulfilled;

        const after = await StripeService.getStripeDeposit(deposit.id, { transfer: true, to: true });
        expect(after.transfer).to.be.null;
        expect(await states(deposit.id)).to.deep.equal([
          StripePaymentIntentState.FAILED, StripePaymentIntentState.CANCELLED,
        ]);
        expect(StripeService.asStripeDepositReceiptResponse(after).status).to.equal('CANCELLED');
      });
    });
    it('should correctly do nothing when type is not listed', async () => {
      const { id } = ctx.stripeDeposits[ctx.stripeDeposits.length - 1];
      const beforeStripeDeposit = await StripeService.getStripeDeposit(id);

      const event = {
        type: 'unknown_stripe_event_to_test_stuff',
        api_version: STRIPE_API_VERSION,
        data: {
          object: {
            id: beforeStripeDeposit.stripePaymentIntent.stripeId,
          } as any,
        },
      } as unknown as Stripe.Event;

      await expect(handleWebhookEvent(event)).to.be.eventually.fulfilled;
      const afterStripeDeposit = await StripeService.getStripeDeposit(id);

      expect(afterStripeDeposit.stripePaymentIntent.paymentIntentStatuses.length)
        .to.equal(beforeStripeDeposit.stripePaymentIntent.paymentIntentStatuses.length);
      expect(afterStripeDeposit.updatedAt.getTime())
        .to.equal(beforeStripeDeposit.updatedAt.getTime());
    });
    it('should log an error when paymentIntent does not exist', async () => {
      const id = 'abc-non-existent-id-fake';
      const event = {
        type: 'payment_intent.created',
        api_version: STRIPE_API_VERSION,
        data: {
          object: {
            id,
          } as any,
        },
      } as Stripe.Event;

      // The service swallows the error and only logs it, so stub the logger to intercept it.
      // log4js.getLogger() returns a fresh Logger wrapper each call, so we stub the shared
      // Logger prototype to also affect the instance the service created in beforeAll.
      const loggerProto = Object.getPrototypeOf(log4js.getLogger('StripeController'));
      const errorStub = sinon.stub(loggerProto, 'error');
      try {
        await expect(handleWebhookEvent(event)).to.eventually.be.fulfilled;

        expect(errorStub).to.have.been.called;
        const loggedError = errorStub.getCalls()
          .flatMap((call) => call.args)
          .find((arg) => arg instanceof Error
            && arg.message === `Could not find payment intent with ID "${id}"`);
        expect(loggedError, 'expected the missing-payment-intent error to be logged').to.exist;
      } finally {
        errorStub.restore();
      }
    });

    describe('for a payment request', () => {
      async function startPaymentRequest() {
        const admin = await User.save({ firstName: 'PR-Admin', type: UserType.LOCAL_ADMIN, active: true });
        const member = await User.save({ firstName: 'PR-Member', type: UserType.MEMBER, active: true });
        const stripeFactoryStub = sinon.stub(StripeFactory, 'create').returns({
          paymentIntents: {
            create: sinon.stub().resolves({ id: `pi_${Math.random().toString(36).slice(2)}`, client_secret: 'secret_test' }),
          },
        } as any);
        try {
          const request = await new PaymentRequestService().createPaymentRequest({
            for: member,
            createdBy: admin,
            amount: DineroTransformer.Instance.from(1500),
            expiresAt: new Date(Date.now() + 86400000),
          });
          const { intentId } = await new PaymentRequestCheckoutService().startPayment(request, admin);
          return { admin, request, intentId };
        } finally {
          stripeFactoryStub.restore();
        }
      }

      const succeeded = (stripeId: string) => ({
        type: 'payment_intent.succeeded',
        api_version: STRIPE_API_VERSION,
        data: { object: { id: stripeId } as any },
      } as Stripe.Event);

      it('rethrows and rolls back when settling fails, so Stripe retries', async () => {
        const { request, intentId } = await startPaymentRequest();
        const createTransfer = sinon.stub(TransferService.prototype, 'createTransfer').rejects(new Error('deadlock'));
        stubs.push(createTransfer);

        await expect(handleWebhookEvent(succeeded(intentId))).to.eventually.be.rejectedWith('deadlock');

        const intent = await StripePaymentIntent.findOne({ where: { stripeId: intentId } });
        expect(intent.paymentIntentStatuses.map((status) => status.state))
          .to.not.include(StripePaymentIntentState.SUCCEEDED);
        expect((await PaymentRequest.findOne({ where: { id: request.id } })).status)
          .to.equal(PaymentRequestStatus.PENDING);
      });

      it('credits a repeated success only once', async () => {
        const { intentId } = await startPaymentRequest();

        await expect(handleWebhookEvent(succeeded(intentId))).to.eventually.be.fulfilled;
        await expect(handleWebhookEvent(succeeded(intentId))).to.eventually.be.fulfilled;

        expect(await Transfer.count({ where: { description: intentId } })).to.equal(1);
      });

      it('records the success without a credit when the request was cancelled before', async () => {
        const { admin, request, intentId } = await startPaymentRequest();
        const { id } = await StripePaymentIntent.findOneByOrFail({ stripeId: intentId });
        await new PaymentRequestService().cancelPaymentRequest(request, admin, [id]);

        await expect(handleWebhookEvent(succeeded(intentId))).to.eventually.be.fulfilled;

        const intent = await StripePaymentIntent.findOneByOrFail({ id });
        expect(intent.paymentIntentStatuses.map((status) => status.state)).to.include(StripePaymentIntentState.SUCCEEDED);
        expect(await Transfer.count({ where: { description: intentId } })).to.equal(0);
        expect((await PaymentRequest.findOne({ where: { id: request.id } })).status)
          .to.equal(PaymentRequestStatus.CANCELLED);
      });
    });
  });

  describe('handleWebhookEvent with payment_intent.succeeded after a decline', () => {
    const event = (type: string, stripeId: string) => ({
      type,
      api_version: STRIPE_API_VERSION,
      data: { object: { id: stripeId } as any },
    } as Stripe.Event);

    it('should mark a PaymentRequest PAID when its intent succeeds after it was declined', async () => {
      const admin = await User.save({ firstName: 'PR-Admin-Declined', type: UserType.LOCAL_ADMIN, active: true });
      const member = await User.save({ firstName: 'PR-Member-Declined', type: UserType.MEMBER, active: true });

      const paymentIntentsCreateStub = sinon.stub().resolves({
        id: `pi_${Math.random().toString(36).slice(2)}`,
        client_secret: 'secret_test',
      });
      const stripeFactoryStub = sinon.stub(StripeFactory, 'create').returns({
        paymentIntents: { create: paymentIntentsCreateStub },
      } as any);
      stubs.push(stripeFactoryStub);

      const request = await new PaymentRequestService().createPaymentRequest({
        for: member,
        createdBy: admin,
        amount: DineroTransformer.Instance.from(1500),
        expiresAt: new Date(Date.now() + 86400000),
      });
      const { intentId } = await new PaymentRequestCheckoutService().startPayment(request, admin);

      await handleWebhookEvent(event('payment_intent.payment_failed', intentId));
      expect((await PaymentRequest.findOne({ where: { id: request.id } })).status).to.not.equal(PaymentRequestStatus.PAID);

      await handleWebhookEvent(event('payment_intent.succeeded', intentId));

      const reloadedRequest = await PaymentRequest.findOne({ where: { id: request.id } });
      expect(reloadedRequest.status).to.equal(PaymentRequestStatus.PAID);
      const transfers = await Transfer.find({ where: { description: intentId }, relations: { to: true } });
      expect(transfers).to.have.length(1);
      expect(transfers[0].to.id).to.equal(member.id);
      expect(ctx.dineroTransformer.to(transfers[0].amountInclVat)).to.equal(1500);
    });
  });

  describe('handleWebhookEvent with terminal.reader.action_failed', () => {
    const readerActionFailedEvent = (stripeId: string, failureCode: string, readerId = 'test_terminal_id') => ({
      type: 'terminal.reader.action_failed',
      api_version: STRIPE_API_VERSION,
      data: {
        object: {
          id: readerId,
          object: 'terminal.reader',
          action: {
            type: 'process_payment_intent',
            status: 'failed',
            failure_code: failureCode,
            process_payment_intent: { payment_intent: stripeId },
          },
        } as any,
      },
    } as Stripe.Event);

    const paymentFailedEvent = (stripeId: string) => ({
      type: 'payment_intent.payment_failed',
      api_version: STRIPE_API_VERSION,
      data: { object: { id: stripeId } as any },
    } as Stripe.Event);

    const getTerminalPayment = async (state: TerminalPaymentState, index: number) => {
      const { id } = ctx.terminalPayments.filter((t) => t.getState() === state)[index];
      const terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment.getState()).to.equal(state);
      return terminalPayment;
    };

    /**
     * A PROCESSING terminal payment whose transaction can still be created,
     * for the tests that pay it. Skips the payments the other tests use by index.
     */
    const getPayableTerminalPayment = async (index: number) => {
      const { id } = ctx.terminalPayments
        .filter((t) => t.getState() === TerminalPaymentState.PROCESSING)
        .slice(11)
        .filter((t) => t.temporaryTransaction.from.active && t.temporaryTransaction.from.type === UserType.MEMBER)[index];
      return new TerminalPaymentService().getTerminalPayment(id);
    };

    const countFailedStatuses = (terminalPayment: TerminalPayment) => terminalPayment.stripePaymentIntent.paymentIntentStatuses
      .filter((s) => s.state === StripePaymentIntentState.FAILED).length;

    // Ending a declined payment must never call Stripe back
    const stubStripeCancellation = () => {
      const cancelPaymentIntentStub = sinon.stub(StripeService.prototype, 'cancelPaymentIntent');
      const cancelTerminalActionStub = sinon.stub(StripeService.prototype, 'cancelTerminalAction');
      stubs.push(cancelPaymentIntentStub, cancelTerminalActionStub);
      return { cancelPaymentIntentStub, cancelTerminalActionStub };
    };

    it('should decline the terminal payment when the card is declined', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 2);
      const tmpTransactionId = terminalPayment.temporaryTransaction.id;
      const { cancelPaymentIntentStub, cancelTerminalActionStub } = stubStripeCancellation();

      await handleWebhookEvent(readerActionFailedEvent(terminalPayment.stripePaymentIntent.stripeId, 'card_declined'));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);
      expect(terminalPayment.processedByTerminal).to.be.null;
      // The payment stays open with the same intent, so it keeps its transaction
      expect(terminalPayment.temporaryTransaction.id).to.equal(tmpTransactionId);
      expect(await TmpTransaction.findOne({ where: { id: tmpTransactionId } })).to.not.be.null;
      expect(countFailedStatuses(terminalPayment)).to.equal(1);
      expect(cancelPaymentIntentStub).to.not.have.been.called;
      expect(cancelTerminalActionStub).to.not.have.been.called;
    });
    it('should record the decline once, whichever webhook arrives first', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 3);
      const { stripeId } = terminalPayment.stripePaymentIntent;
      stubStripeCancellation();

      await handleWebhookEvent(paymentFailedEvent(stripeId));
      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(countFailedStatuses(terminalPayment)).to.equal(1);

      await handleWebhookEvent(readerActionFailedEvent(stripeId, 'card_declined'));
      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);
      expect(countFailedStatuses(terminalPayment)).to.equal(1);

      await handleWebhookEvent(paymentFailedEvent(stripeId));
      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);
      expect(countFailedStatuses(terminalPayment)).to.equal(1);
    });
    it('should still decline the terminal payment when the other webhook records the decline first', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 6);
      const { id: intentId, stripeId } = terminalPayment.stripePaymentIntent;
      stubStripeCancellation();

      // payment_intent.payment_failed commits its FAILED status right after
      // this webhook has read the intent, so this webhook does not see it
      const staleIntent = await new StripeService().getPaymentIntent(stripeId);
      await StripePaymentIntentStatus.save({ stripePaymentIntentId: intentId, state: StripePaymentIntentState.FAILED } as StripePaymentIntentStatus);
      await AppDataSource.manager.transaction((manager) => new StripeWebhookService(manager)
        .handleWebhookEvent(readerActionFailedEvent(stripeId, 'card_declined'), staleIntent));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);
      expect(countFailedStatuses(terminalPayment)).to.equal(1);
    });

    describe('when the customer cancels on the reader', () => {
      // Let StripeService cancel the intent for real, minus the API call
      const stubStripeApi = () => {
        const sampleStripe = new Stripe('sk_test_dummy', { apiVersion: STRIPE_API_VERSION });
        const paymentIntentsCancelStub = sinon.stub(Object.getPrototypeOf(sampleStripe.paymentIntents), 'cancel')
          .resolves({ status: 'canceled' } as any);
        const cancelTerminalActionStub = sinon.stub(StripeService.prototype, 'cancelTerminalAction');
        stubs.push(paymentIntentsCancelStub, cancelTerminalActionStub);
        return { paymentIntentsCancelStub, cancelTerminalActionStub };
      };

      it('should cancel the terminal payment and its intent at Stripe', async () => {
        let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 4);
        const { stripeId } = terminalPayment.stripePaymentIntent;
        const { paymentIntentsCancelStub, cancelTerminalActionStub } = stubStripeApi();

        await handleWebhookEvent(readerActionFailedEvent(stripeId, 'customer_canceled'));

        terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
        expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);
        expect(terminalPayment.stripePaymentIntent.cancelledWithAPI).to.be.true;
        expect(countFailedStatuses(terminalPayment)).to.equal(0);
        expect(paymentIntentsCancelStub).to.have.been.calledOnceWith(stripeId);
        // The reader action has already ended
        expect(cancelTerminalActionStub).to.not.have.been.called;
      });
      it('should report the terminal payment as cancelled after a soft decline', async () => {
        let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 7);
        const { stripeId } = terminalPayment.stripePaymentIntent;
        stubStripeApi();

        await handleWebhookEvent(paymentFailedEvent(stripeId));
        await handleWebhookEvent(readerActionFailedEvent(stripeId, 'customer_canceled'));

        terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
        expect(countFailedStatuses(terminalPayment)).to.equal(1);
        expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);

        // Stripe confirms the cancellation afterwards
        await handleWebhookEvent({
          type: 'payment_intent.canceled',
          api_version: STRIPE_API_VERSION,
          data: { object: { id: stripeId } as any },
        } as Stripe.Event);
        terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
        expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);
      });
    });
    it('should leave the terminal payment open when the reader loses its connection', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 5);

      await handleWebhookEvent(readerActionFailedEvent(terminalPayment.stripePaymentIntent.stripeId, 'connection_error'));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(terminalPayment.temporaryTransaction).to.not.be.null;
      expect(countFailedStatuses(terminalPayment)).to.equal(0);
    });
    it('should decline the terminal payment on a processing error, as the reader has stopped', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 9);
      stubStripeCancellation();

      await handleWebhookEvent(readerActionFailedEvent(terminalPayment.stripePaymentIntent.stripeId, 'processing_error'));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);
      expect(countFailedStatuses(terminalPayment)).to.equal(1);
    });
    it('should leave the terminal payment open on an unknown failure code', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 10);
      const { cancelPaymentIntentStub } = stubStripeCancellation();

      await handleWebhookEvent(readerActionFailedEvent(terminalPayment.stripePaymentIntent.stripeId, 'some_new_failure_code'));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(terminalPayment.temporaryTransaction).to.not.be.null;
      expect(countFailedStatuses(terminalPayment)).to.equal(0);
      expect(cancelPaymentIntentStub).to.not.have.been.called;
    });
    it('should ignore a failed action of a reader that no longer processes the terminal payment', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.PROCESSING, 8);
      const { cancelPaymentIntentStub } = stubStripeCancellation();

      await handleWebhookEvent(readerActionFailedEvent(terminalPayment.stripePaymentIntent.stripeId, 'card_declined', 'old_terminal_id'));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(terminalPayment.temporaryTransaction).to.not.be.null;
      expect(countFailedStatuses(terminalPayment)).to.equal(0);
      expect(cancelPaymentIntentStub).to.not.have.been.called;
    });
    it('should let a declined terminal payment be retried with the same intent until it is paid', async () => {
      let terminalPayment = await getPayableTerminalPayment(0);
      const { id } = terminalPayment;
      const { stripeId } = terminalPayment.stripePaymentIntent;
      const readerId = terminalPayment.processedByTerminal;
      const { cancelPaymentIntentStub } = stubStripeCancellation();
      const startStub = sinon.stub(StripeService.prototype, 'startTerminalPayment').resolves();
      const getTerminalStub = sinon.stub(StripeService.prototype, 'getSingleTerminal')
        .resolves({ id: readerId } as StripePaymentTerminal);
      stubs.push(startStub, getTerminalStub);
      const retry = () => AppDataSource.manager.transaction(async (manager) => new TerminalPaymentService(manager)
        .startTerminalPayment(id, { stripeTerminalId: readerId }, ctx.users[0]));

      // Declined twice on the same reader
      for (let i = 0; i < 2; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await handleWebhookEvent(readerActionFailedEvent(stripeId, 'card_declined', readerId));
        // eslint-disable-next-line no-await-in-loop
        terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
        expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);
        expect(countFailedStatuses(terminalPayment)).to.equal(1);

        // eslint-disable-next-line no-await-in-loop
        await retry();
        // eslint-disable-next-line no-await-in-loop
        terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
        expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);
      }
      expect(startStub).to.have.been.calledTwice;
      startStub.getCalls().forEach((call) => expect(call.args).to.deep.equal([readerId, stripeId]));

      // Paid at the third attempt
      const transfersBefore = await Transfer.count();
      await handleWebhookEvent({
        type: 'payment_intent.succeeded',
        api_version: STRIPE_API_VERSION,
        data: { object: { id: stripeId } as any },
      } as Stripe.Event);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PAID);
      expect(terminalPayment.finalTransaction).to.not.be.null;
      expect(await Transfer.count()).to.equal(transfersBefore + 1);
      expect(cancelPaymentIntentStub).to.not.have.been.called;
    });
    it('should record a sale when the intent of a declined terminal payment still succeeds', async () => {
      let terminalPayment = await getPayableTerminalPayment(1);
      const { stripeId } = terminalPayment.stripePaymentIntent;
      stubStripeCancellation();

      await handleWebhookEvent(readerActionFailedEvent(stripeId, 'processing_error'));
      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);

      // The customer was charged after all
      await handleWebhookEvent({
        type: 'payment_intent.succeeded',
        api_version: STRIPE_API_VERSION,
        data: { object: { id: stripeId } as any },
      } as Stripe.Event);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PAID);
      expect(terminalPayment.finalTransaction).to.not.be.null;
      expect(terminalPayment.transfer).to.not.be.null;
      expect(terminalPayment.transfer.amountInclVat.getAmount())
        .to.equal(terminalPayment.stripePaymentIntent.amount.getAmount());
    });
    it('should ignore a late failed reader action for a declined terminal payment', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.DECLINED, 0);
      const statusCount = terminalPayment.stripePaymentIntent.paymentIntentStatuses.length;

      await handleWebhookEvent(readerActionFailedEvent(terminalPayment.stripePaymentIntent.stripeId, 'card_declined'));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.DECLINED);
      expect(terminalPayment.temporaryTransaction).to.not.be.null;
      expect(terminalPayment.stripePaymentIntent.paymentIntentStatuses.length).to.equal(statusCount);
    });
    it('should cancel a declined terminal payment when Stripe cancels its intent', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.DECLINED, 1);

      await handleWebhookEvent({
        type: 'payment_intent.canceled',
        api_version: STRIPE_API_VERSION,
        data: { object: { id: terminalPayment.stripePaymentIntent.stripeId } as any },
      } as Stripe.Event);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);
      expect(terminalPayment.temporaryTransaction).to.be.null;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TERMINAL_PAYMENT_CANCEL, entityId: String(terminalPayment.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TERMINAL_PAYMENT);
      expect(entry.entityId).to.equal(String(terminalPayment.id));
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.STRIPE);
      expect(entry.changes).to.be.null;
    });
    it('should reject and leave the terminal payment open when the cancellation audit entry fails', async () => {
      let terminalPayment = await getPayableTerminalPayment(3);
      const { stripeId } = terminalPayment.stripePaymentIntent;
      const auditStub = sinon.stub(AuditService.prototype, 'log')
        .rejects(new QueryFailedError('INSERT INTO audit_log_entry', [], new Error('disk full')));
      stubs.push(auditStub);

      // Only the event type and payment intent id are read by the service.
      const cancelEvent = {
        type: 'payment_intent.canceled',
        api_version: STRIPE_API_VERSION,
        data: { object: { id: stripeId } },
      } as unknown as Stripe.Event;
      await expect(handleWebhookEvent(cancelEvent)).to.eventually.be.rejectedWith(QueryFailedError);

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PROCESSING);
      expect(terminalPayment.temporaryTransaction).to.not.be.null;
      expect(terminalPayment.stripePaymentIntent.paymentIntentStatuses.map((s) => s.state))
        .to.not.include(StripePaymentIntentState.CANCELLED);
    });
    it('should keep a paid terminal payment paid when a decline arrives after the success', async () => {
      // Stripe does not guarantee the order of its events, so the
      // payment_failed of a soft decline can arrive after the succeeded event
      let terminalPayment = await getPayableTerminalPayment(2);
      const { stripeId } = terminalPayment.stripePaymentIntent;
      await handleWebhookEvent({
        type: 'payment_intent.succeeded',
        api_version: STRIPE_API_VERSION,
        data: { object: { id: stripeId } as any },
      } as Stripe.Event);
      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PAID);

      const loggerProto = Object.getPrototypeOf(log4js.getLogger('StripeWebhookService'));
      const errorStub = sinon.stub(loggerProto, 'error');
      stubs.push(errorStub);
      await handleWebhookEvent(paymentFailedEvent(stripeId));
      errorStub.restore();

      expect(errorStub).to.not.have.been.called;
      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(countFailedStatuses(terminalPayment)).to.equal(1);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.PAID);
    });
    it('should ignore a failed reader action for a terminal payment that has already ended', async () => {
      let terminalPayment = await getTerminalPayment(TerminalPaymentState.CANCELLED, 1);
      const statusCount = terminalPayment.stripePaymentIntent.paymentIntentStatuses.length;

      await handleWebhookEvent(readerActionFailedEvent(terminalPayment.stripePaymentIntent.stripeId, 'card_declined'));

      terminalPayment = await new TerminalPaymentService().getTerminalPayment(terminalPayment.id);
      expect(terminalPayment.getState()).to.equal(TerminalPaymentState.CANCELLED);
      expect(terminalPayment.stripePaymentIntent.paymentIntentStatuses.length).to.equal(statusCount);
    });
  });
});
