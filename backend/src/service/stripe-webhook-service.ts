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

/**
 * @module stripe
 */

import log4js, { Logger } from 'log4js';
import Transfer from '../entity/transactions/transfer';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import { hasPaymentIntentState } from '../helpers/payment-intent-state';
import { lockUsers } from '../helpers/lock-users';
import { EntityManager, QueryFailedError } from 'typeorm';
import Stripe from 'stripe';
import PaymentRequestAttempt from '../entity/payment-request/payment-request-attempt';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../entity/stripe/stripe-payment-intent-status';
import Config from '../config';
import StripeService, { StripeFactory } from './stripe-service';
import PaymentRequestService from './payment-request-service';
import PaymentRequestCheckoutService from './payment-request-checkout-service';
import TerminalPaymentService from './terminal-payment-service';
import AuditService, { AuditEvent } from './audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import { ConfigurationError, ConflictError, ConflictingPaymentIntentStateError, NotFoundError } from '../errors';
import { afterCommit } from '../subscriber/after-commit-subscriber';

/** Success and cancellation are both final, so an intent can only have one of them. */
const EXCLUDED_BY: Partial<Record<StripePaymentIntentState, StripePaymentIntentState>> = {
  [StripePaymentIntentState.SUCCEEDED]: StripePaymentIntentState.CANCELLED,
  [StripePaymentIntentState.CANCELLED]: StripePaymentIntentState.SUCCEEDED,
};

export default class StripeWebhookService extends WithManager {
  private stripe: Stripe;

  private logger: Logger;

  constructor(manager?: EntityManager) {
    super(manager);
    this.stripe = StripeFactory.create();
    this.logger = log4js.getLogger('StripeWebhookService');
    this.configureLogger(this.logger);
  }

  /**
   * Constructs the webhook event after verifying its signature.
   * @param body - The raw, unparsed request body, because the signature is calculated over it.
   * @param signature - The signature header that Stripe sent with the event.
   */
  public async constructWebhookEvent(
    body: any, signature: string | string[],
  ): Promise<Stripe.Event> {
    const webhookSecret = Config.get().stripe.webhookSecret;
    if (!webhookSecret) {
      throw new ConfigurationError('STRIPE_WEBHOOK_SECRET environment variable is not set.');
    }

    return this.stripe.webhooks.constructEvent(body, signature, webhookSecret);
  }

  /**
   * Append a new status to a {@link StripePaymentIntent} and, when the new
   * state is terminal, run the side effects for whatever the intent is linked
   * to. On `SUCCEEDED` this settles the deposit (and marks any linked
   * PaymentRequest as paid) or finalises the terminal payment; on `CANCELLED`
   * it propagates a Stripe-initiated cancellation to a linked terminal payment.
   *
   * `FAILED` only records a declined attempt. It is not final at Stripe: the
   * same intent can still succeed (after a PIN prompt, or with another card)
   * or be cancelled, so a later success is still credited. Stripe does not
   * deliver events in order, so a failure may also arrive after the success.
   * A terminal payment is marked declined by {@link handleReaderActionFailed}
   * instead, once its reader has stopped.
   *
   * Rejects when the intent does not exist, when the status already exists, or
   * when it would conflict with a final state already present
   * (SUCCEEDED/CANCELLED).
   * @param paymentIntentId - The local (database) ID of the payment intent.
   * @param state - The new state to record.
   * @returns The persisted {@link StripePaymentIntentStatus}.
   */
  public async createNewPaymentIntentStatus(
    paymentIntentId: number, state: StripePaymentIntentState,
  ): Promise<StripePaymentIntentStatus> {
    return runInTransaction(this.manager, async (manager) => {
      const paymentIntent = await manager.getRepository(StripePaymentIntent).findOne({
        where: { id: paymentIntentId },
        relations: {
          deposit: { transfer: true, to: true },
          paymentRequestAttempt: { paymentRequest: { for: true } },
          terminalPayment: true,
        },
      });
      if (!paymentIntent) {
        throw new NotFoundError(`PaymentIntent with id "${paymentIntentId}" not found.`);
      }

      if (hasPaymentIntentState(paymentIntent, state)) throw new ConflictError(`Status ${state} already exists.`);
      const excludedBy = EXCLUDED_BY[state];
      if (excludedBy && hasPaymentIntentState(paymentIntent, excludedBy)) {
        throw new ConflictingPaymentIntentStateError(`Cannot create status ${StripePaymentIntentState[state]}, because ${StripePaymentIntentState[excludedBy]} already exists`);
      }

      const paymentIntentStatus = await manager.getRepository(StripePaymentIntentStatus)
        .save({ stripePaymentIntent: paymentIntent, state });

      const service = new StripeWebhookService(manager);
      if (state === StripePaymentIntentState.SUCCEEDED) await service.settle(paymentIntent);
      if (state === StripePaymentIntentState.CANCELLED) await service.propagateCancellation(paymentIntent);

      return paymentIntentStatus;
    });
  }

  /**
   * Settle whichever consumer a succeeded intent belongs to. A deposit and a
   * PaymentRequest are mutually exclusive on a given intent, each with its own
   * settlement path: a deposit already has a StripeDeposit row, so
   * StripeService.handleStripeDepositPaid creates its Transfer; a
   * PaymentRequest-originated intent never gets a StripeDeposit row, so
   * PaymentRequestService.settlePaidStripeIntent creates its Transfer and marks
   * the request PAID in one step.
   */
  private async settle(paymentIntent: StripePaymentIntent): Promise<void> {
    const { deposit, paymentRequestAttempt, terminalPayment } = paymentIntent;
    if (deposit) await new StripeService(this.manager).handleStripeDepositPaid(paymentIntent);
    if (paymentRequestAttempt) {
      await new PaymentRequestService(this.manager).settlePaidStripeIntent(paymentIntent);
      const requestId = paymentRequestAttempt.paymentRequest.id;
      await afterCommit(this.manager, () => new PaymentRequestCheckoutService().cancelRemainingCheckouts(requestId));
    }
    if (terminalPayment) await new TerminalPaymentService(this.manager).handleTerminalPaymentSuccess(paymentIntent);
  }

  private async propagateCancellation(paymentIntent: StripePaymentIntent): Promise<void> {
    const { deposit, terminalPayment, amount, cancelledWithAPI } = paymentIntent;
    if (deposit) {
      await new AuditService(this.manager).log(SystemActor.STRIPE, {
        action: AuditAction.STRIPE_DEPOSIT_CANCEL,
        entityType: AuditEntityType.STRIPE_DEPOSIT,
        entityId: deposit.id,
        changes: { toId: deposit.to.id, amount: amount.toObject(), cancelledWithAPI },
      });
    }
    // Cancel an open terminal payment when Stripe cancels its intent; SudoSOS cancels its own directly.
    if (StripeWebhookService.terminalPaymentIsOpen(paymentIntent)) {
      await new TerminalPaymentService(this.manager).cancelTerminalPayment(terminalPayment.id, SystemActor.STRIPE, false);
    }
  }

  /**
   * Failure codes of a reader action that mark its terminal payment as
   * declined. The reader has stopped, so the payment waits for the cashier to
   * send it to a reader again or cancel it.
   * See https://docs.stripe.com/terminal/references/testing.
   */
  private static readonly DECLINE_FAILURE_CODES = ['card_declined', 'expired_card', 'processing_error'];

  /**
   * Update the terminal payment of a reader action that failed.
   *
   * This, and not `payment_intent.payment_failed`, takes a terminal payment
   * off its reader. The intent fails on every declined attempt, including a
   * soft decline that asks for a PIN, after which the reader carries on with
   * the same payment. The reader action only fails once the reader has stopped.
   *
   * - `customer_canceled`: the customer pressed cancel, so the payment is
   *   cancelled, and so is its intent at Stripe.
   * - `connection_error`: the reader lost its connection, but the payment may
   *   still have been authorised, so the payment stays open. A succeeded
   *   webhook settles it, or the cashier cancels it.
   * - A decline ({@link DECLINE_FAILURE_CODES}): the payment is declined. It
   *   stays open with the same intent, as Stripe advises, so the cashier can
   *   send it to a reader again or cancel it. A late success still pays it.
   * - Anything else: the payment stays open, as the money might have been
   *   taken. The cashier cancels it, which also cancels the intent at Stripe.
   * @param paymentIntent - The payment intent the reader was processing, with its
   * statuses and terminal payment.
   * @param reader - The reader from the `terminal.reader.action_failed` event.
   */
  private async handleReaderActionFailed(paymentIntent: StripePaymentIntent, reader: Stripe.Terminal.Reader): Promise<void> {
    // Webhooks for intents SudoSOS ended itself, or that are not terminal payments
    if (!StripeWebhookService.terminalPaymentIsOpen(paymentIntent)) return;

    const terminalPaymentId = paymentIntent.terminalPayment.id;

    // The payment can be restarted on another reader, so the old reader's action
    // may still fail afterwards. Only the reader processing the payment can end
    // it. A declined payment has no reader, so a late failure is ignored too.
    const { processedByTerminal } = paymentIntent.terminalPayment;
    if (reader.id !== processedByTerminal) {
      this.logger.warn('stripe_webhook.reader_action_failed.ignored', {
        readerId: reader.id,
        terminalPaymentId,
        processedByTerminal,
        reason: processedByTerminal ? 'other_reader' : 'not_processing',
      });
      return;
    }

    const failureCode = reader.action?.failure_code;
    const service = new TerminalPaymentService(this.manager);

    if (failureCode === 'connection_error') {
      this.logger.warn('stripe_webhook.reader_action_failed.connection_error', { readerId: reader.id, terminalPaymentId });
      return;
    }

    if (failureCode === 'customer_canceled') {
      // The reader has stopped, but the intent is still open at Stripe. Cancel
      // it there too.
      const terminalPayment = await service.cancelTerminalPayment(terminalPaymentId, SystemActor.STRIPE, false);
      await new StripeService(this.manager).cancelPaymentIntent(terminalPayment.stripePaymentIntent);
      return;
    }

    if (!StripeWebhookService.DECLINE_FAILURE_CODES.includes(failureCode)) {
      this.logger.error('stripe_webhook.reader_action_failed.unknown_failure_code', {
        readerId: reader.id, terminalPaymentId, failureCode,
      });
      return;
    }

    // The FAILED status marks the terminal payment as declined rather than
    // created. Its own webhook may arrive after this one, so record it now.
    await this.recordDecline(paymentIntent.id);
    await service.declineTerminalPayment(terminalPaymentId);
  }

  /**
   * Record a FAILED status for the payment intent, unless it already has one.
   *
   * A decline sends both `payment_intent.payment_failed` and
   * `terminal.reader.action_failed`, often at the same moment. Each is handled
   * in its own database transaction, so neither sees the status the other is
   * inserting. The insert is ignored rather than rejected by the unique index,
   * so the handler that loses this race still declines the terminal payment.
   * A second decline of the same intent, after a retry, is ignored the same way.
   * @param paymentIntentId - The local (database) ID of the payment intent.
   */
  private async recordDecline(paymentIntentId: number): Promise<void> {
    await this.manager.createQueryBuilder()
      .insert()
      .into(StripePaymentIntentStatus)
      .values({ stripePaymentIntentId: paymentIntentId, state: StripePaymentIntentState.FAILED })
      .orIgnore()
      .execute();
  }

  /**
   * Whether the payment intent belongs to a terminal payment that can still be
   * paid. Only such a payment can still be cancelled or declined; this also
   * skips the webhooks caused by SudoSOS ending a payment itself.
   * @param paymentIntent - The payment intent, with its terminal payment.
   */
  private static terminalPaymentIsOpen(paymentIntent: StripePaymentIntent): boolean {
    return !!paymentIntent.terminalPayment && paymentIntent.terminalPayment.isOpen();
  }

  /**
   * Get the Stripe ID of the payment intent a webhook event is about. For a
   * `terminal.reader.action_failed` event, this is the intent the reader was
   * processing.
   * @param event - Event received from the Stripe webhook.
   * @returns The Stripe ID, or `undefined` if the event is not about a payment intent.
   */
  public static getPaymentIntentStripeId(event: Stripe.Event): string | undefined {
    if (event.type.startsWith('payment_intent.')) {
      return (event.data.object as Stripe.PaymentIntent).id;
    }
    if (event.type === 'terminal.reader.action_failed') {
      const intent = event.data.object.action?.process_payment_intent?.payment_intent;
      return typeof intent === 'string' ? intent : intent?.id;
    }
    return undefined;
  }

  /**
   * Handle a webhook event for the payment intent with the given Stripe ID in
   * its own transaction, locking the intent so overlapping deliveries settle
   * it one at a time. A success that cannot be settled rolls back, is recorded
   * on the intent in a new transaction, and rejects so Stripe retries it.
   * @param event - Event received from Stripe.
   * @param stripeId - Stripe ID of the payment intent the event is about.
   * @returns The settled payment intent, or null when it is not known here.
   */
  public async handleWebhookEventByStripeId(
    event: Stripe.Event, stripeId: string,
  ): Promise<StripePaymentIntent | null> {
    // An intent never moves to another payment request, and a request's beneficiary never changes,
    // so this read needs no transaction.
    const attempt = await this.manager.findOne(PaymentRequestAttempt, {
      where: { paymentIntent: { stripeId } },
      relations: { paymentRequest: { for: true } },
    });

    try {
      // On SQLite, an overlapping delivery would otherwise commit inside this one's transaction.
      return await runInSerialTransaction(this.manager, async (manager) => {
        // Lock in canonical order (User -> PaymentRequest -> StripePaymentIntent) before any plain
        // read: MariaDB refuses to lock a row that changed after the transaction's first read, and
        // locking User first matches startPayment, cancelPaymentRequest, markFulfilledExternally
        // and deleteUser.
        if (attempt) {
          await lockUsers(manager, [attempt.paymentRequest.for.id]);
          await new PaymentRequestService(manager).findForUpdate(attempt.paymentRequestUuid);
        }
        const stripeService = new StripeService(manager);
        // Overlapping deliveries for one intent must not both settle it.
        await stripeService.lockPaymentIntent({ stripeId });
        const intent = await stripeService.getPaymentIntent(stripeId);
        if (!intent) return null;

        await new StripeWebhookService(manager).handleWebhookEvent(event, intent);
        return intent;
      });
    } catch (error) {
      if (event.type === 'payment_intent.succeeded') await this.recordRolledBackSettlement(stripeId, error);
      throw error;
    }
  }

  /**
   * Record a settlement that rolled back, in a new transaction. A failure to
   * record it is only logged, so the caller still reports why settling failed.
   * @param stripeId - Stripe ID of the payment intent that succeeded.
   * @param cause - Why the settlement failed.
   */
  private async recordRolledBackSettlement(stripeId: string, cause: unknown): Promise<void> {
    try {
      await runInSerialTransaction(this.manager, async (manager) => {
        await new StripeService(manager).lockPaymentIntent({ stripeId });
        await new StripeWebhookService(manager).markSettlementFailed(stripeId, cause);
      });
    } catch (error) {
      this.logger.error('stripe_webhook.record_failed_settlement.failed', { stripeId }, error);
    }
  }

  /**
   * Mark a succeeded payment intent as not settled, with an audit entry on
   * whatever it pays for. Only the first failure is recorded: Stripe delivers
   * the event again for days. Does nothing when another delivery has settled
   * the intent in the meantime.
   *
   * Call it inside a transaction that holds the lock on the intent.
   * @param stripeId - Stripe ID of the payment intent that succeeded.
   * @param cause - Why the settlement failed. Only its name is stored, because
   * a message can hold query parameters.
   */
  private async markSettlementFailed(stripeId: string, cause: unknown): Promise<void> {
    const paymentIntent = await this.manager.findOne(StripePaymentIntent, {
      where: { stripeId },
      relations: {
        deposit: { transfer: true, to: true },
        paymentRequestAttempt: { paymentRequest: { for: true } },
        terminalPayment: true,
      },
    });
    if (!paymentIntent || paymentIntent.settlementFailedAt || StripeWebhookService.isSettled(paymentIntent)) return;

    const subject = StripeWebhookService.getFailedSettlementSubject(paymentIntent);
    if (!subject) return;

    await this.manager.update(StripePaymentIntent, paymentIntent.id, { settlementFailedAt: new Date() });
    await new AuditService(this.manager).log(SystemActor.STRIPE, {
      ...subject,
      changes: {
        ...subject.changes,
        amount: paymentIntent.amount.toObject(),
        stripeId,
        error: cause instanceof Error ? cause.name : 'Error',
      },
    });
  }

  /**
   * The audit event of a failed settlement, on the deposit, payment request or
   * terminal payment the intent pays for.
   * @param paymentIntent - The payment intent, with those relations loaded.
   */
  private static getFailedSettlementSubject(paymentIntent: StripePaymentIntent): AuditEvent | undefined {
    const { deposit, paymentRequestAttempt, terminalPayment } = paymentIntent;
    if (deposit) {
      return {
        action: AuditAction.STRIPE_DEPOSIT_SETTLE_FAILED,
        entityType: AuditEntityType.STRIPE_DEPOSIT,
        entityId: deposit.id,
        changes: { toId: deposit.to.id },
      };
    }
    if (paymentRequestAttempt) {
      return {
        action: AuditAction.PAYMENT_REQUEST_SETTLE_FAILED,
        entityType: AuditEntityType.PAYMENT_REQUEST,
        entityId: paymentRequestAttempt.paymentRequest.id,
        changes: { forId: paymentRequestAttempt.paymentRequest.for.id },
      };
    }
    if (terminalPayment) {
      return {
        action: AuditAction.TERMINAL_PAYMENT_SETTLE_FAILED,
        entityType: AuditEntityType.TERMINAL_PAYMENT,
        entityId: terminalPayment.id,
      };
    }
    return undefined;
  }

  /**
   * Whether the success of the payment intent has been processed. Payment
   * requests and terminal payments settle in the same transaction as the
   * status; an older deposit can have the status without its transfer.
   * @param paymentIntent - The payment intent, with its statuses and the transfer of its deposit.
   */
  private static isSettled(paymentIntent: StripePaymentIntent): boolean {
    const { deposit } = paymentIntent;
    return hasPaymentIntentState(paymentIntent, StripePaymentIntentState.SUCCEEDED)
      && (!deposit || !!deposit.transfer);
  }

  /**
   * Settle a succeeded intent that {@link isSettled} says is not settled yet,
   * and clear the mark of an earlier failure to do so.
   * @param paymentIntent - The payment intent, with its statuses and the transfer of its deposit.
   */
  private async handleSuccess(paymentIntent: StripePaymentIntent): Promise<void> {
    if (hasPaymentIntentState(paymentIntent, StripePaymentIntentState.SUCCEEDED)) {
      // Older settlements could save the transfer before its link. A matching
      // description is enough to flag a possible credit, never to claim it.
      if (await this.manager.existsBy(Transfer, { description: paymentIntent.stripeId })) {
        throw new ConflictError(`Deposit ${paymentIntent.deposit.id} needs reconciliation: a transfer already references ${paymentIntent.stripeId}.`);
      }
      await new StripeService(this.manager).handleStripeDepositPaid(paymentIntent);
    } else {
      await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.SUCCEEDED);
    }
    if (paymentIntent.settlementFailedAt) {
      await this.manager.update(StripePaymentIntent, paymentIntent.id, { settlementFailedAt: null });
    }
  }

  /**
   * Applies the event to the payment intent: records its new status, settles
   * a success and updates terminal payments.
   * @param event - Event received from Stripe webhook.
   * @param paymentIntent - Intent loaded with its deposit, transfer and
   * terminal payment in the webhook transaction.
   */
  public async handleWebhookEvent(event: Stripe.Event, paymentIntent: StripePaymentIntent) {
    const stripeId = StripeWebhookService.getPaymentIntentStripeId(event)
      ?? paymentIntent?.stripeId
      ?? (event.data.object as Stripe.PaymentIntent)?.id;
    try {
      if (!paymentIntent) {
        throw new NotFoundError(`Could not find payment intent with ID "${stripeId}"`);
      }

      switch (event.type) {
        case 'payment_intent.created':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.CREATED);
          break;
        case 'payment_intent.processing':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.PROCESSING);
          break;
        case 'payment_intent.succeeded':
          if (StripeWebhookService.isSettled(paymentIntent)) return;
          await this.handleSuccess(paymentIntent);
          break;
        case 'payment_intent.payment_failed':
          // Sent for every declined attempt, and a failed reader action may
          // already have recorded the decline. Record it once.
          await this.recordDecline(paymentIntent.id);
          break;
        case 'payment_intent.canceled':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.CANCELLED);
          break;
        case 'terminal.reader.action_failed':
          await this.handleReaderActionFailed(paymentIntent, event.data.object);
          break;
        default:
          this.logger.warn('stripe_webhook.event_unhandled', { eventId: event.id, type: event.type });
      }

      this.logger.trace('stripe_webhook.event_processed', {
        eventId: event.id, type: event.type, stripeId, paymentIntentId: paymentIntent.id,
      });
    } catch (error) {
      // A failed settlement must roll back with its transfer so Stripe can retry it. A database
      // failure must roll back too, even for another event, so a change never commits without its
      // audit entry; Stripe then retries the delivery. Other application errors are logged and
      // swallowed, so an event that can never apply does not make Stripe retry it forever.
      if (
        (event.type === 'payment_intent.succeeded' && !(error instanceof ConflictingPaymentIntentStateError))
        || error instanceof QueryFailedError
      ) {
        throw error;
      }
      this.logger.error('stripe_webhook.event_processed.failed', { eventId: event.id, type: event.type }, error);
      // Only a success after a stored cancellation gets here. A retry cannot settle it, but Stripe holds the money.
      if (event.type === 'payment_intent.succeeded') await this.markSettlementFailed(stripeId, error);
    }
  }
}
