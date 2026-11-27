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
 * This is the module page of the stripe-webhook-service.
 *
 * @module stripe
 */

import log4js, { Logger } from 'log4js';
import WithManager from '../database/with-manager';
import { EntityManager, QueryFailedError } from 'typeorm';
import Stripe from 'stripe';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../entity/stripe/stripe-payment-intent-status';
import Config from '../config';
import StripeService, { StripeFactory } from './stripe-service';
import PaymentRequestService from './payment-request-service';
import TerminalPaymentService from './terminal-payment-service';
import TabService from './tab-service';
import { TerminalPaymentState } from '../entity/transactions/terminal/terminal-payment';
import Tab from '../entity/tab/tab';
import TabPaymentAttempt from '../entity/tab/tab-payment-attempt';
import { writeLock } from '../database/row-lock';

/**
 * Thrown when a payment intent already has the given status, or a final status
 * that rules it out. Stripe sends events more than once and not always in
 * order, so this is expected and retrying the event would not change it.
 */
export class PaymentIntentStatusConflictError extends Error {
  /**
   * @param message - What conflicted.
   * @param unbookedCharge - Whether Stripe reports a charge for an intent that
   * SudoSOS already recorded as failed or cancelled, so the money was taken
   * but is not booked.
   */
  constructor(message: string, public readonly unbookedCharge = false) {
    super(message);
    this.name = 'PaymentIntentStatusConflictError';
  }
}

/**
 * Whether handling a webhook event failed in a way that sending the event
 * again can fix, such as a deadlock or a lock-wait timeout. Any other failure
 * fails the same way on every retry.
 */
export function isRetryableWebhookError(error: unknown): boolean {
  return error instanceof QueryFailedError;
}

export default class StripeWebhookService extends WithManager {
  private stripe: Stripe;

  private logger: Logger;

  constructor(manager?: EntityManager) {
    super(manager);
    this.stripe = StripeFactory.create();
    this.logger = log4js.getLogger('StripeWebhookService');
  }

  /**
   * Validate a Stripe webhook event
   * @param body
   * @param signature
   */
  public async constructWebhookEvent(
    body: any, signature: string | string[],
  ): Promise<Stripe.Event> {
    const webhookSecret = Config.get().stripe.webhookSecret;
    if (!webhookSecret) {
      throw new Error('STRIPE_WEBHOOK_SECRET environment variable is not set.');
    }

    return this.stripe.webhooks.constructEvent(body, signature, webhookSecret);
  }

  /**
   * Lock the rows that handling an event for the intent changes, and read the
   * intent's current state from them.
   *
   * When the intent pays a tab, the tab row is locked first, in the same
   * order as {@link TabService.cancelPayment}, so the two never deadlock.
   * Then the intent row is locked, so events for the same intent run one
   * after the other.
   *
   * Run this before any plain read in the transaction (see {@link writeLock}).
   * The tab of the intent never changes, so it is looked up outside the
   * transaction.
   * @param paymentIntentId - The local (database) ID of the payment intent.
   * @returns Whether SudoSOS cancelled the intent, and its current states.
   */
  private async lockPaymentIntent(paymentIntentId: number)
    : Promise<{ cancelledWithAPI: boolean, states: StripePaymentIntentState[] }> {
    const lock = writeLock(this.manager);
    const attempt = await this.manager.connection.manager.findOne(TabPaymentAttempt, {
      where: { paymentIntentId }, loadEagerRelations: false,
    });
    if (attempt) {
      await this.manager.findOne(Tab, { where: { id: attempt.tabId }, lock, loadEagerRelations: false });
    }

    const paymentIntent = await this.manager.findOne(StripePaymentIntent, {
      where: { id: paymentIntentId }, lock, loadEagerRelations: false,
    });
    if (!paymentIntent) {
      throw new Error(`PaymentIntent with id "${paymentIntentId}" not found.`);
    }
    const statuses = await this.manager.find(StripePaymentIntentStatus, {
      where: { stripePaymentIntentId: paymentIntentId },
      lock: lock ? { mode: 'pessimistic_read' } : undefined,
      loadEagerRelations: false,
    });
    return { cancelledWithAPI: paymentIntent.cancelledWithAPI, states: statuses.map((s) => s.state) };
  }

  /**
   * Append a new status to a {@link StripePaymentIntent} and, when the new
   * state is terminal, run the side effects for whatever the intent is linked
   * to. On `SUCCEEDED` this settles the deposit (and marks any linked
   * PaymentRequest as paid), finalises the terminal payment or settles the
   * tab; on `CANCELLED` it propagates a Stripe-initiated cancellation to a
   * linked terminal payment or tab; on `FAILED` it reopens a linked tab.
   *
   * Rejects when the intent does not exist. Rejects with a
   * {@link PaymentIntentStatusConflictError} when the status already exists, or
   * when it would conflict with a mutually exclusive terminal state already
   * present (SUCCEEDED/FAILED/CANCELLED).
   * @param paymentIntentId The local (database) ID of the payment intent.
   * @param state The new state to record.
   * @returns The persisted {@link StripePaymentIntentStatus}.
   */
  public async createNewPaymentIntentStatus(
    paymentIntentId: number, state: StripePaymentIntentState,
  ): Promise<StripePaymentIntentStatus> {
    const { states } = await this.lockPaymentIntent(paymentIntentId);
    const paymentIntent = await this.manager.getRepository(StripePaymentIntent)
      .findOne({ where: { id: paymentIntentId }, relations: { deposit: true, paymentRequestAttempt: { paymentRequest: true }, terminalPayment: true, tabPaymentAttempt: true } });
    if (!paymentIntent) {
      throw new Error(`PaymentIntent with id "${paymentIntentId}" not found.`);
    }

    const mutuallyExclusiveStates = [
      StripePaymentIntentState.SUCCEEDED,
      StripePaymentIntentState.FAILED,
      StripePaymentIntentState.CANCELLED,
    ];
    if (states.includes(state)) throw new PaymentIntentStatusConflictError(`Status ${state} already exists.`);
    if (mutuallyExclusiveStates.includes(state)) {
      const forbiddenStates = [...mutuallyExclusiveStates];
      forbiddenStates.splice(forbiddenStates.indexOf(state), 1);
      for (const s of forbiddenStates) {
        if (states.includes(s)) {
          throw new PaymentIntentStatusConflictError(
            `Cannot create status ${StripePaymentIntentState[state]}, because ${StripePaymentIntentState[s]} already exists`,
            state === StripePaymentIntentState.SUCCEEDED,
          );
        }
      }
    }

    const paymentIntentStatus = await this.manager.getRepository(StripePaymentIntentStatus)
      .save({ stripePaymentIntent: paymentIntent, state });

    // If payment has succeeded, settle whichever consumer this intent
    // belongs to. A deposit and a PaymentRequest are mutually exclusive on a
    // given intent, each with its own settlement path: a deposit already
    // has a StripeDeposit row, so StripeService.handleStripeDepositPaid
    // creates its Transfer; a PaymentRequest-originated intent never gets a
    // StripeDeposit row, so PaymentRequestService.settlePaidStripeIntent
    // creates its Transfer and marks the request PAID in one step.
    if (state === StripePaymentIntentState.SUCCEEDED && !!paymentIntent.deposit) {
      await new StripeService(this.manager).handleStripeDepositPaid(paymentIntent);
    }
    if (state === StripePaymentIntentState.SUCCEEDED && !!paymentIntent.paymentRequestAttempt) {
      // Best-effort on the PaymentRequest side only: if the credit Transfer
      // is created but the subsequent state-machine flip to PAID conflicts
      // (e.g. an admin cancelled the request after the intent was created),
      // that must not undo the Transfer — log and continue. The user is
      // credited either way; reconciling the PaymentRequest state is a
      // secondary concern.
      try {
        await new PaymentRequestService(this.manager).settlePaidStripeIntent(paymentIntent);
      } catch (error) {
        this.logger.error(
          'stripe_webhook.settle_payment_request.failed',
          {
            paymentIntentId: paymentIntent.id,
            stripeId: paymentIntent.stripeId,
            paymentRequestId: paymentIntent.paymentRequestAttempt.paymentRequest.id,
          },
          error,
        );
      }
    }
    if (state === StripePaymentIntentState.SUCCEEDED && !!paymentIntent.terminalPayment) {
      await new TerminalPaymentService(this.manager).handleTerminalPaymentSuccess(paymentIntent);
    }
    if (state === StripePaymentIntentState.SUCCEEDED && !!paymentIntent.tabPaymentAttempt) {
      await new TabService(this.manager).settlePaidIntent(paymentIntent);
    }

    // If payment is cancelled, propagate this to appropriate entity if cancellation is done by Stripe (and not SudoSOS)
    if (state === StripePaymentIntentState.CANCELLED && !!paymentIntent.terminalPayment && paymentIntent.terminalPayment.getState() !== TerminalPaymentState.CANCELLED) {
      await new TerminalPaymentService(this.manager).cancelTerminalPayment(paymentIntent.terminalPayment.id, false);
    }
    // A failed tab payment (e.g. a declined card) frees the reader too, so the
    // tab is reopened to be paid with a new attempt.
    if ((state === StripePaymentIntentState.CANCELLED || state === StripePaymentIntentState.FAILED)
      && !!paymentIntent.tabPaymentAttempt) {
      await new TabService(this.manager).reopenAfterStripe(paymentIntent, state === StripePaymentIntentState.FAILED);
    }

    return paymentIntentStatus;
  }

  /**
   * Handle the event by making the appropriate database additions.
   *
   * Run this inside a database transaction. When handling fails, this rejects
   * so the transaction rolls back as a whole, and a failure halfway never
   * commits a charge without its settlement. The caller decides with
   * {@link isRetryableWebhookError} whether Stripe should send the event
   * again. The exception is a {@link PaymentIntentStatusConflictError}: a
   * repeated or out-of-order event, which is logged and accepted.
   * @param event {Stripe.Event} Event received from Stripe webhook
   */
  public async handleWebhookEvent(event: Stripe.Event) {
    try {
      const eventPaymentIntent = event.data.object as Stripe.PaymentIntent;
      // Lock before any plain read in this transaction, see writeLock.
      const known = await this.manager.connection.manager.findOne(StripePaymentIntent, {
        where: { stripeId: eventPaymentIntent.id }, loadEagerRelations: false,
      });
      if (known) await this.lockPaymentIntent(known.id);

      const paymentIntent = await this.manager.findOne(StripePaymentIntent, {
        where: { stripeId: eventPaymentIntent.id },
        relations: {
          deposit: { transfer: true },
          paymentIntentStatuses: true,
          paymentRequestAttempt: { paymentRequest: true },
          terminalPayment: true,
          tabPaymentAttempt: true,
        },
      });

      if (!paymentIntent) {
        throw new Error(`Could not find payment intent with ID "${eventPaymentIntent.id}"`);
      }

      switch (event.type) {
        case 'payment_intent.created':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.CREATED);
          break;
        case 'payment_intent.processing':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.PROCESSING);
          break;
        case 'payment_intent.succeeded':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.SUCCEEDED);
          break;
        case 'payment_intent.payment_failed':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.FAILED);
          break;
        case 'payment_intent.canceled': {
          // TabService.reopenAfterStripe cancels a failed intent through the
          // API, so this event is expected then. Read from the locked rows:
          // that cancel may not have committed when this event arrives.
          const { cancelledWithAPI, states } = await this.lockPaymentIntent(paymentIntent.id);
          if (cancelledWithAPI && states.includes(StripePaymentIntentState.FAILED)) {
            this.logger.trace('stripe_webhook.cancel_after_failure.ignored', {
              eventId: event.id, stripeId: eventPaymentIntent.id, paymentIntentId: paymentIntent.id,
            });
            return;
          }
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.CANCELLED);
          break;
        }
        default:
          this.logger.warn('stripe_webhook.event_unhandled', { eventId: event.id, type: event.type });
      }

      this.logger.trace('stripe_webhook.event_processed', {
        eventId: event.id, type: event.type, stripeId: eventPaymentIntent.id, paymentIntentId: paymentIntent.id,
      });
    } catch (error) {
      if (error instanceof PaymentIntentStatusConflictError) {
        const fields = { eventId: event.id, type: event.type, reason: error.message };
        if (error.unbookedCharge) this.logger.error('stripe_webhook.charge_not_booked', fields);
        else this.logger.warn('stripe_webhook.event_processed.conflict', fields);
        return;
      }
      this.logger.error('stripe_webhook.event_processed.failed', { eventId: event.id, type: event.type }, error);
      throw error;
    }
  }
}
