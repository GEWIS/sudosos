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
 * Orchestrator for the parts of a PaymentRequest that talk to Stripe: starting
 * a payment session, and cancelling the open sessions before the request is
 * closed. Lives outside both {@link stripe!StripeService | StripeService}
 * and {@link stripe/payment-request-service!PaymentRequestService | PaymentRequestService}
 * so `PaymentRequestService` does not depend on `StripeService`.
 *
 * `PaymentRequestService` stays a pure CRUD and state-machine module, while
 * `StripeWebhookService` imports it for the settlement hook in
 * {@link stripe!StripeWebhookService.createNewPaymentIntentStatus | createNewPaymentIntentStatus}.
 *
 * @module stripe/payment-request-checkout-service
 */

import { EntityManager } from 'typeorm';
import PaymentRequest from '../entity/payment-request/payment-request';
import PaymentRequestService from './payment-request-service';
import PaymentStartService from './payment-start-service';
import StripeService from './stripe-service';
import WithManager, { runInSerialTransaction } from '../database/with-manager';
import { lockUsers } from '../helpers/lock-users';
import { getConfiguredLogger } from '../helpers/logging';
import PaymentRequestAttempt from '../entity/payment-request/payment-request-attempt';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import AuditService, { AuditActor } from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import User from '../entity/user/user';
import UserService from './user-service';
import { ConflictError, PaymentInProgressError } from '../errors';

/**
 * Start Stripe payment sessions for a PaymentRequest, and close a request
 * without leaving a session behind that can still be paid.
 *
 * A session is a {@link stripe!StripePaymentIntent | StripePaymentIntent} tied
 * back to the request. Starting one is used by both the authenticated "I want
 * to pay my own request" endpoint and the public share-link endpoint.
 */
export default class PaymentRequestCheckoutService extends WithManager {
  public constructor(manager?: EntityManager) {
    super(manager);
  }

  /**
   * Start a Stripe payment session for the given PaymentRequest.
   *
   * Whether the payment may start is checked under a lock on the beneficiary, before the open
   * checkout is resumed or a new intent is created at Stripe, and again when that intent is saved.
   * The lock is not held across the Stripe calls.
   *
   * @param request - The PaymentRequest to start payment for.
   * @param actor - The user or system part starting the payment, recorded in the audit log.
   * @throws IllegalPaymentRequestTransitionError if the request is not PENDING.
   * @throws InvalidPaymentRequestBeneficiaryError if the beneficiary is no
   *   longer payable (soft-deleted, type became invalid, etc.), also when that
   *   happens while Stripe is called.
   * @throws UserInactiveError if a payment of the amount may not start now, for example because
   *   it no longer matches the debt of an inactive beneficiary. See
   *   {@link stripe!PaymentStartService.assertMayStart | PaymentStartService.assertMayStart}.
   * @throws PaymentInProgressError if a payment for the request may still succeed.
   *
   * @returns the open Stripe PaymentIntent's ID and the Stripe `client_secret` the caller
   *   forwards to the browser. Returns the checkout that is still open when there is one.
   */
  public async startPayment(
    request: PaymentRequest, actor: AuditActor,
  ): Promise<{ intentId: string; clientSecret: string }> {
    PaymentRequestService.assertPending(request, 'start payment on');
    PaymentRequestService.validatePayable(request.for);

    const { open, abandoned } = await runInSerialTransaction(
      this.manager, (manager) => PaymentRequestCheckoutService.lockAndCheckStart(manager, request),
    );
    const stripeService = new StripeService(this.manager);
    await stripeService.cancelAbandonedIntents(abandoned);
    if (open.length > 0) {
      const resumed = await this.resumeCheckout(request.id, open);
      if (resumed) return resumed;
    }

    // The attempt is saved in the same transaction as the intent: an intent without one could be
    // paid but never settle the request.
    try {
      const { stripePaymentIntent, clientSecret } = await stripeService.createStripePaymentIntent(
        request.for,
        request.amount,
        'digital',
        { paymentRequestId: request.id },
        async (manager, paymentIntent) => {
          const attempt = new PaymentRequestAttempt();
          attempt.paymentRequest = request;
          attempt.paymentIntent = paymentIntent;
          const saved = await manager.getRepository(PaymentRequestAttempt).save(attempt);
          await new AuditService(manager).log(actor, {
            action: AuditAction.PAYMENT_REQUEST_START,
            entityType: AuditEntityType.PAYMENT_REQUEST,
            entityId: request.id,
            changes: { stripeId: paymentIntent.stripeId, amount: request.amount.toObject() },
          });
          return saved;
        },
        async (manager) => {
          // The request may have been closed while Stripe was called, and closing checks open
          // attempts under the same lock.
          await PaymentRequestCheckoutService.lockAndCheckStart(
            manager, request, abandoned.map((intent) => intent.id),
          );
          // Another start may have saved an intent while Stripe was called.
          await new PaymentRequestService(manager)
            .assertNoOpenIntents(request.id, open.map((intent) => intent.id));
        },
        User.publicName(request.for),
      );

      return { intentId: stripePaymentIntent.stripeId, clientSecret };
    } catch (error) {
      if (!(error instanceof PaymentInProgressError)) throw error;
      const service = new PaymentRequestService(this.manager);
      const currentOpen = await service.getOpenPaymentIntents(request.id);
      if (currentOpen.length > 0) {
        const resumed = await this.resumeCheckout(request.id, currentOpen);
        if (resumed) return resumed;
      }
      // If the request settled or was closed while racing, report the terminal state
      // instead of a stale PaymentInProgressError.
      const fresh = await service.getPaymentRequest(request.id);
      if (fresh) PaymentRequestService.assertPending(fresh, 'start payment on');
      throw error;
    }
  }

  /**
   * Lock the beneficiary and the request, and check that a payment for the request may start.
   * Call it before any other read or insert in the transaction.
   * @param manager - The manager of the open transaction.
   * @param request - The request to start, whose state is read again under the lock.
   * @param resolvedIntentIds - When saving a new intent, the abandoned checkouts that were
   *   cancelled at Stripe. Any other one refuses the start.
   * @returns The intents of the request that can still be paid, and the abandoned checkouts of
   *   an inactive beneficiary to cancel at Stripe.
   */
  private static async lockAndCheckStart(
    manager: EntityManager, request: PaymentRequest, resolvedIntentIds?: number[],
  ): Promise<{ open: StripePaymentIntent[], abandoned: StripePaymentIntent[] }> {
    const service = new PaymentRequestService(manager);
    // Deleting the beneficiary checks open intents under a lock on the user, so take it too.
    await lockUsers(manager, [request.for.id]);
    const current = await service.lockPendingRequest(request.id, 'start payment on');
    PaymentRequestService.validatePayable(current.for);
    const open = await service.getOpenPaymentIntents(request.id);
    const abandoned = await new PaymentStartService(manager)
      .assertMayStart(current.for.id, current.amount, open.map((intent) => intent.id), resolvedIntentIds);
    return { open, abandoned };
  }

  /**
   * Cancel a PENDING request, after cancelling its open payment sessions at Stripe.
   *
   * @throws IllegalPaymentRequestTransitionError if the request is not PENDING.
   * @throws PaymentInProgressError if a payment for the request may still succeed.
   */
  public async cancelPaymentRequest(request: PaymentRequest, cancelledBy: User): Promise<PaymentRequest> {
    PaymentRequestService.assertPending(request, 'cancel');
    const resolvedIntentIds = await this.resolveOpenIntents(request.id);
    return new PaymentRequestService(this.manager).cancelPaymentRequest(request, cancelledBy, resolvedIntentIds);
  }

  /**
   * Mark a PENDING request as paid out-of-band, after cancelling its open payment sessions
   * at Stripe. See {@link PaymentRequestService.markFulfilledExternally}.
   *
   * @throws IllegalPaymentRequestTransitionError if the request is not PENDING.
   * @throws InvalidPaymentRequestError if the reason is empty or too long.
   * @throws ConflictError if the beneficiary is soft-deleted.
   * @throws PaymentInProgressError if a payment for the request may still succeed.
   */
  public async markFulfilledExternally(
    request: PaymentRequest, reason: string, actor: User,
  ): Promise<PaymentRequest> {
    // Validate first: a refused call must not end the payer's session.
    PaymentRequestService.assertPending(request, 'mark-fulfilled');
    PaymentRequestService.describeExternalFulfilment(request, reason, actor);
    const beneficiary = await this.manager.findOne(User, UserService.getOptions({
      id: request.for.id,
      allowDeleted: true,
      allowPos: true,
    }));
    if (beneficiary?.deleted) {
      throw new ConflictError(`Beneficiary user ${request.for.id} is deleted.`);
    }
    const resolvedIntentIds = await this.resolveOpenIntents(request.id);
    return new PaymentRequestService(this.manager)
      .markFulfilledExternally(request, reason, actor, resolvedIntentIds);
  }

  /**
   * Cancel whatever checkouts of a paid request are still open at Stripe, so the payer cannot
   * pay twice from another tab. One that is already being paid is left alone:
   * {@link PaymentRequestService.settlePaidStripeIntent} flags it when it succeeds.
   *
   * This talks to Stripe, so call it after the settlement is committed.
   */
  public async cancelRemainingCheckouts(requestId: string): Promise<void> {
    const open = await new PaymentRequestService(this.manager).getOpenPaymentIntents(requestId);
    if (open.length === 0) return;
    const stripeService = new StripeService(this.manager);
    const logger = getConfiguredLogger('PaymentRequestCheckoutService');
    // One at a time: a single call cancels nothing when any of its intents is being paid,
    // and one transient Stripe failure must not leave the remaining checkouts open.
    for (const intent of open) {
      try {
        await stripeService.cancelOpenPaymentIntents([intent]);
      } catch (error) {
        logger.error('payment_request.cancel_remaining_checkout.failed', {
          paymentRequestId: requestId,
          paymentIntentId: intent.id,
          stripeId: intent.stripeId,
        }, error);
      }
    }
  }

  /**
   * Continue the open checkout of a request, or report a payment in progress.
   * @returns The resumed checkout, or `undefined` when no open intent is left to resume.
   * @throws PaymentInProgressError if a payment for the request may still succeed.
   */
  private async resumeCheckout(
    requestId: string,
    open: StripePaymentIntent[],
  ): Promise<{ intentId: string; clientSecret: string } | undefined> {
    const resumed = await new StripeService(this.manager).resumePaymentIntent(open);
    if (resumed === 'IN_PROGRESS') throw new PaymentInProgressError(requestId);
    if (!resumed) return undefined;
    return { intentId: resumed.stripeId, clientSecret: resumed.clientSecret };
  }

  /**
   * Cancel the open payment intents of a request at Stripe, so none of them can be paid
   * anymore. This talks to Stripe, so call it before opening the transaction that closes
   * the request.
   *
   * @throws PaymentInProgressError if an intent is processing or paid. No intent is
   *   cancelled when this is known up front.
   * @returns The IDs of the intents that can no longer be paid.
   */
  private async resolveOpenIntents(requestId: string): Promise<number[]> {
    const open = await new PaymentRequestService(this.manager).getOpenPaymentIntents(requestId);
    if (open.length === 0) return [];
    const payable = await new StripeService(this.manager).cancelOpenPaymentIntents(open);
    if (payable.length > 0) throw new PaymentInProgressError(requestId);
    return open.map((intent) => intent.id);
  }
}
