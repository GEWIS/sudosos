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
 * This is the module page of the payment-request-public-controller.
 *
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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import PaymentRequestService from '../service/payment-request-service';
import PaymentRequestCheckoutService from '../service/payment-request-checkout-service';
import { PaymentRequestStartResponse, PublicPaymentRequestResponse } from './response/payment-request-response';
import {
  InternalServerErrorResponse,
  PaymentRequestErrorResponse,
  sendError,
} from './response/error-response';
import { IllegalPaymentRequestTransitionError, InvalidPaymentRequestBeneficiaryError } from '../errors';
import { Operation } from '../openapi/operation';

export default class PaymentRequestPublicController extends BaseController {
  private logger: Logger = log4js.getLogger('PaymentRequestPublicController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * Returns the routing policy for this controller.
   *
   * All endpoints here bypass authentication (policy is `async () => true`).
   * The controller is mounted before `setupAuthentication` in `src/index.ts`.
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

  @Operation({
    method: 'get',
    path: '/public/payment-requests/{id}',
    operationId: 'getPublicPaymentRequest',
    summary: 'Fetch a PaymentRequest via the public share link. Returns a trimmed response that omits internal audit fields.',
    tag: 'paymentRequestsPublic',
    public: true,
    params: {
      id: z.string().meta({ description: 'UUID v4 of the payment request.' }),
    },
    responses: {
      200: [PublicPaymentRequestResponse, 'Single payment request (trimmed shape)'],
      404: [PaymentRequestErrorResponse, 'Unknown id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSinglePaymentRequest(req: RequestWithToken, res: Response<PublicPaymentRequestResponse>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/public/payment-requests/{id}/start',
    operationId: 'startPaymentRequestPublic',
    summary: 'Start a Stripe payment session for the given PaymentRequest without authentication — the share link IS the credential.',
    tag: 'paymentRequestsPublic',
    public: true,
    params: {
      id: z.string().meta({ description: 'UUID v4 of the payment request.' }),
    },
    responses: {
      200: [PaymentRequestStartResponse, 'Stripe client secret'],
      400: [PaymentRequestErrorResponse, 'Invalid beneficiary'],
      404: [PaymentRequestErrorResponse, 'Unknown id'],
      409: [PaymentRequestErrorResponse, 'Request is not in PENDING state'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async startPaymentPublic(req: RequestWithToken, res: Response<PaymentRequestStartResponse>): Promise<void> {
    this.logger.trace('payment_request.public_start_payment', { id: req.params.id });

    try {
      const service = new PaymentRequestService();
      const request = await service.getPublicPaymentRequest(req.params.id);
      if (!request) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
        return;
      }
      const checkout = new PaymentRequestCheckoutService();
      const { intentId, clientSecret } = await checkout.startPayment(request);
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
