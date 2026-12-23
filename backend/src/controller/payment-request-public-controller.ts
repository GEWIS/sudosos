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
 * Unauthenticated share-link surface for {@link stripe/payment-request!PaymentRequest | PaymentRequest}.
 * Mirrors the pattern of {@link stripe!StripeWebhookController | StripeWebhookController}:
 * mounted *before* `setupAuthentication` in `src/index.ts`, with an
 * `async () => true` policy on every endpoint. Do **not** reuse endpoint
 * paths from the authenticated controller — the mount order is significant.
 *
 * The response shape here is {@link stripe/payment-request!PublicPaymentRequestResponse | PublicPaymentRequestResponse}
 * — it deliberately omits `createdBy`, `cancelledBy`, and other internal
 * audit fields, because anyone holding the link can hit these endpoints.
 *
 * @module stripe/payment-request
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import PaymentRequestService from '../service/payment-request-service';
import PaymentRequestCheckoutService from '../service/payment-request-checkout-service';
import RateLimiter from '../helpers/rate-limiter';
import { SystemActor } from '../entity/audit/audit-log-entry';
import { PaymentRequestStartResponse } from './response/payment-request-response';
import {
  InternalServerErrorResponse,
  PaymentRequestErrorResponse,
  sendError,
} from './response/error-response';
import { IllegalPaymentRequestTransitionError, InvalidPaymentRequestBeneficiaryError } from '../errors';

/**
 * The public start endpoint is unauthenticated and creates a Stripe
 * PaymentIntent on each call. Keying by payment request id caps intents
 * created on a shared link across all callers; keying by IP address would
 * share one bucket behind the reverse proxy where callers have the same
 * address. Unknown ids never reach Stripe and are not counted.
 */
const START_LIMIT = 10;
const START_WINDOW_MS = 60 * 1000;

export default class PaymentRequestPublicController extends BaseController {
  private logger: Logger = log4js.getLogger('PaymentRequestPublicController');

  private startLimiter = new RateLimiter(START_LIMIT, START_WINDOW_MS);

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * All endpoints here bypass authentication (policy is `async () => true`), and the
   * controller is mounted before `setupAuthentication` in `src/index.ts`.
   */
  public getPolicy(): Policy {
    return {
      '/:id': {
        GET: {
          policy: async () => true,
          handler: this.returnSinglePaymentRequest.bind(this),
        },
      },
      '/:id/start': {
        POST: {
          policy: async () => true,
          handler: this.startPaymentPublic.bind(this),
        },
      },
    };
  }

  /**
   * GET /public/payment-requests/{id}
   * @summary Fetch a PaymentRequest via the public share link. Returns a
   *   trimmed response that omits internal audit fields.
   * @operationId getPublicPaymentRequest
   * @tags paymentRequestsPublic - Unauthenticated share-link surface
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @return {PublicPaymentRequestResponse} 200 - Single payment request (trimmed shape)
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSinglePaymentRequest(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.public_get', { id: req.params.id });

    try {
      const service = new PaymentRequestService();
      const request = await service.getPublicPaymentRequest(req.params.id);
      if (!request) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
        return;
      }
      res.status(200).json(PaymentRequestService.asPublicPaymentRequestResponse(request));
    } catch (e) {
      this.logger.error('payment_request.public_get.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /public/payment-requests/{id}/start
   * @summary Start a Stripe payment session for the given PaymentRequest
   *   without authentication — the share link IS the credential.
   * @operationId startPaymentRequestPublic
   * @tags paymentRequestsPublic - Unauthenticated share-link surface
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @return {PaymentRequestStartResponse} 200 - Stripe client secret
   * @return {PaymentRequestErrorResponse} 400 - Invalid beneficiary
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {PaymentRequestErrorResponse} 409 - Request is not in PENDING state
   * @return {PaymentRequestErrorResponse} 429 - Too many starts for this request, retry after the `Retry-After` header (`TOO_MANY_REQUESTS`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async startPaymentPublic(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.public_start_payment', { id: req.params.id });

    try {
      const service = new PaymentRequestService();
      const request = await service.getPublicPaymentRequest(req.params.id);
      if (!request) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
        return;
      }
      const retryAfterMs = this.startLimiter.hit(request.id);
      if (retryAfterMs > 0) {
        this.logger.warn('payment_request.public_start_payment.rate_limited', { id: request.id, retryAfterMs });
        res.setHeader('Retry-After', String(Math.ceil(retryAfterMs / 1000)));
        sendError<PaymentRequestErrorResponse>(res, 429, 'TOO_MANY_REQUESTS', 'Too many starts for this payment request.');
        return;
      }
      const checkout = new PaymentRequestCheckoutService();
      const { intentId, clientSecret } = await checkout.startPayment(request, SystemActor.PAYMENT_LINK);
      const response: PaymentRequestStartResponse = {
        paymentRequestId: request.id,
        stripeId: intentId,
        clientSecret,
      };
      res.status(200).json(response);
    } catch (e) {
      if (e instanceof IllegalPaymentRequestTransitionError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'INVALID_STATE_TRANSITION', e.message);
        return;
      }
      if (e instanceof InvalidPaymentRequestBeneficiaryError) {
        sendError<PaymentRequestErrorResponse>(res, 400, 'INVALID_BENEFICIARY', e.message);
        return;
      }
      this.logger.error('payment_request.public_start_payment.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
