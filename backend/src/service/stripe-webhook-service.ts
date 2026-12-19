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
import Transfer from '../entity/transactions/transfer';
import WithManager from '../database/with-manager';
import { EntityManager } from 'typeorm';
import Stripe from 'stripe';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../entity/stripe/stripe-payment-intent-status';
import Config from '../config';
import StripeService, { StripeFactory } from './stripe-service';
import PaymentRequestService from './payment-request-service';
import TerminalPaymentService from './terminal-payment-service';
import { TerminalPaymentState } from '../entity/transactions/terminal/terminal-payment';

class ConflictingPaymentIntentStateError extends Error {}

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
   * Append a new status to a {@link StripePaymentIntent} and, when the new
   * state is terminal, run the side effects for whatever the intent is linked
   * to. On `SUCCEEDED` this settles the deposit (and marks any linked
   * PaymentRequest as paid) or finalises the terminal payment; on `CANCELLED`
   * it propagates a Stripe-initiated cancellation to a linked terminal payment.
   *
   * `FAILED` only records a declined attempt. It is not final at Stripe: the
   * same intent can still succeed (for example with another card) or be
   * cancelled, so a later success is still credited. Stripe does not deliver
   * events in order, so a failure may also arrive after the success.
   *
   * Rejects when the intent does not exist, when the status already exists, or
   * when it would conflict with a final state already present
   * (SUCCEEDED/CANCELLED).
   * @param paymentIntentId The local (database) ID of the payment intent.
   * @param state The new state to record.
   * @returns The persisted {@link StripePaymentIntentStatus}.
   */
  public async createNewPaymentIntentStatus(
    paymentIntentId: number, state: StripePaymentIntentState,
  ): Promise<StripePaymentIntentStatus> {
    const paymentIntent = await this.manager.getRepository(StripePaymentIntent).findOne({
      where: { id: paymentIntentId },
      relations: { deposit: { transfer: true }, paymentRequestAttempt: { paymentRequest: true }, terminalPayment: true },
    });
    if (!paymentIntent) {
      throw new Error(`PaymentIntent with id "${paymentIntentId}" not found.`);
    }

    const states = paymentIntent.paymentIntentStatuses?.map((status) => status.state) ?? [];
    const mutuallyExclusiveStates = [
      StripePaymentIntentState.SUCCEEDED,
      StripePaymentIntentState.CANCELLED,
    ];
    if (states.includes(state)) throw new Error(`Status ${state} already exists.`);
    if (mutuallyExclusiveStates.includes(state)) {
      const forbiddenStates = [...mutuallyExclusiveStates];
      forbiddenStates.splice(forbiddenStates.indexOf(state), 1);
      for (const s of forbiddenStates) {
        if (states.includes(s)) {
          throw new ConflictingPaymentIntentStateError(`Cannot create status ${StripePaymentIntentState[state]}, because ${StripePaymentIntentState[s]} already exists`);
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

    // If payment is cancelled, propagate this to appropriate entity if cancellation is done by Stripe (and not SudoSOS)
    if (state === StripePaymentIntentState.CANCELLED && !!paymentIntent.terminalPayment && paymentIntent.terminalPayment.getState() !== TerminalPaymentState.CANCELLED) {
      await new TerminalPaymentService(this.manager).cancelTerminalPayment(paymentIntent.terminalPayment.id, false);
    }

    return paymentIntentStatus;
  }

  /**
   * Handle the event by making the appropriate database additions
   * @param event {Stripe.Event} Event received from Stripe webhook
   * @param paymentIntent Intent loaded with its deposit and transfer in the webhook transaction.
   */
  public async handleWebhookEvent(event: Stripe.Event, paymentIntent: StripePaymentIntent) {
    const eventPaymentIntent = event.data.object as Stripe.PaymentIntent;
    try {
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
          if (paymentIntent.deposit && paymentIntent.paymentIntentStatuses.some((s) => s.state === StripePaymentIntentState.SUCCEEDED)) {
            if (paymentIntent.deposit.transfer) return;
            // Older settlements could save the transfer before its link. A matching
            // description is enough to flag a possible credit, never to claim it.
            if (await this.manager.existsBy(Transfer, { description: paymentIntent.stripeId })) {
              throw new Error(`Deposit ${paymentIntent.deposit.id} needs reconciliation: a transfer already references ${paymentIntent.stripeId}.`);
            }
            await new StripeService(this.manager).handleStripeDepositPaid(paymentIntent);
            break;
          }
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.SUCCEEDED);
          break;
        case 'payment_intent.payment_failed':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.FAILED);
          break;
        case 'payment_intent.canceled':
          await this.createNewPaymentIntentStatus(paymentIntent.id, StripePaymentIntentState.CANCELLED);
          break;
        default:
          this.logger.warn('stripe_webhook.event_unhandled', { eventId: event.id, type: event.type });
      }

      this.logger.trace('stripe_webhook.event_processed', {
        eventId: event.id, type: event.type, stripeId: eventPaymentIntent.id, paymentIntentId: paymentIntent.id,
      });
    } catch (error) {
      // A deposit success must roll back with its transfer so Stripe can retry it.
      if (paymentIntent?.deposit && event.type === 'payment_intent.succeeded' && !(error instanceof ConflictingPaymentIntentStateError)) {
        throw error;
      }
      this.logger.error('stripe_webhook.event_processed.failed', { eventId: event.id, type: event.type }, error);
    }
  }
}
