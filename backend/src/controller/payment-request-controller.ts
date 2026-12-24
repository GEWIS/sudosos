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
 * Authenticated endpoints for managing {@link stripe/payment-request!PaymentRequest | PaymentRequest}
 * rows. The unauthenticated share-link surface lives in
 * {@link stripe/payment-request!PaymentRequestPublicController | PaymentRequestPublicController}.
 *
 * @module stripe/payment-request
 */

import { Response } from 'express';
import Dinero from 'dinero.js';
import BaseController from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { getConfiguredLogger } from '../helpers/logging';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { getRequestBody } from '../helpers/request-body';
import PaymentRequestService from '../service/payment-request-service';
import { STRIPE_MIN_AMOUNT } from '../entity/stripe/stripe-payment-intent';
import { parseGetPaymentRequestsFilters } from './request/filters/payment-request-filters';
import PaymentRequestCheckoutService from '../service/payment-request-checkout-service';
import PaymentRequest from '../entity/payment-request/payment-request';
import UserService from '../service/user-service';
import { CreatedPaymentRequestResponse, PaymentRequestStartResponse } from './response/payment-request-response';
import {
  CreatePaymentRequestRequest,
  MarkFulfilledExternallyRequest,
} from './request/payment-request-request';
import {
  InternalServerErrorResponse,
  PaymentRequestErrorResponse,
  sendError,
} from './response/error-response';
import {
  ConflictError,
  IllegalPaymentRequestTransitionError,
  InvalidPaymentRequestBeneficiaryError,
  InvalidPaymentRequestError,
  PaymentInProgressError,
  UserInactiveError,
} from '../errors';

export default class PaymentRequestController extends BaseController {
  private logger = getConfiguredLogger('PaymentRequestController');

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get', 'all', 'PaymentRequest', ['*'],
          ),
          handler: this.returnAllPaymentRequests.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'create',
            PaymentRequestController.postRelation(req),
            'PaymentRequest', ['*'],
          ),
          handler: this.createPaymentRequest.bind(this),
          body: { modelName: 'CreatePaymentRequestRequest' },
        },
      },
      '/:id': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'get',
            await PaymentRequestController.getRelation(req),
            'PaymentRequest', ['*'],
          ),
          handler: this.returnSinglePaymentRequest.bind(this),
        },
      },
      '/:id/cancel': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update',
            await PaymentRequestController.getCancelRelation(req),
            'PaymentRequest', ['*'],
          ),
          handler: this.cancelPaymentRequest.bind(this),
        },
      },
      '/:id/start': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update',
            await PaymentRequestController.getRelation(req),
            'PaymentRequest', ['*'],
          ),
          handler: this.startPaymentAuthenticated.bind(this),
        },
      },
      '/:id/mark-fulfilled': {
        POST: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', 'all', 'PaymentRequest', ['*'],
          ),
          handler: this.markFulfilledExternally.bind(this),
          body: { modelName: 'MarkFulfilledExternallyRequest' },
        },
      },
    };
  }

  /**
   * Loads the PaymentRequest for the current `/:id` request, caching the result
   * on `req` so the policy and handler share one query.
   *
   * The full relation set (`for`, `createdBy`, `cancelledBy`, `fulfilledBy`)
   * is loaded so that handlers can serialize the response directly from
   * the cached entity without re-querying.
   *
   * Returns `null` when there is no `:id` param or no request with that id.
   */
  public static async loadPaymentRequest(
    req: RequestWithToken & { paymentRequest?: PaymentRequest | null },
  ): Promise<PaymentRequest | null> {
    if (req.paymentRequest !== undefined) {
      return req.paymentRequest;
    }
    const { id } = req.params;
    if (!id) {
      req.paymentRequest = null;
      return null;
    }
    req.paymentRequest = await new PaymentRequestService().getPaymentRequest(id) ?? null;
    return req.paymentRequest;
  }

  /**
   * Relation for creating a payment request, based on the beneficiary in the body.
   */
  public static postRelation(req: RequestWithToken): string {
    const body = getRequestBody<CreatePaymentRequestRequest>(req);
    return body.forId === req.token.user.id ? 'own' : 'all';
  }

  /**
   * Relation for an existing payment request, based on the beneficiary of the
   * request found by the `:id` in the path. The lookup goes through
   * {@link loadPaymentRequest}.
   */
  public static async getRelation(req: RequestWithToken): Promise<string> {
    const request = await PaymentRequestController.loadPaymentRequest(
      req as RequestWithToken & { paymentRequest?: PaymentRequest | null },
    );
    return (request != null && request.for.id === req.token.user.id) ? 'own' : 'all';
  }

  /**
   * Relation for cancelling a payment request, based on its creator rather
   * than its beneficiary: a beneficiary cannot cancel a request someone else
   * issued for them.
   */
  public static async getCancelRelation(req: RequestWithToken): Promise<string> {
    const request = await PaymentRequestController.loadPaymentRequest(
      req as RequestWithToken & { paymentRequest?: PaymentRequest | null },
    );
    return (request != null && request.createdBy.id === req.token.user.id) ? 'own' : 'all';
  }

  /**
   * GET /payment-requests
   * @summary List PaymentRequests (paginated, with filtering by beneficiary, creator, and status)
   * @operationId getAllPaymentRequests
   * @tags paymentRequests - Operations of the payment request controller
   * @security JWT
   * @param {integer} forId.query - Filter by beneficiary user id.
   * @param {integer} createdById.query - Filter by creator user id.
   * @param {Array<string>} status.query - enum:PENDING,PAID,EXPIRED,CANCELLED - Derived statuses of the payment requests (OR relation)
   * @param {string} fromDate.query - Filter requests created on or after this ISO date (inclusive).
   * @param {string} tillDate.query - Filter requests created strictly before this ISO date (exclusive).
   * @param {integer} take.query - How many rows the endpoint should return
   * @param {integer} skip.query - How many rows to skip (for pagination)
   * @return {PaginatedBasePaymentRequestResponse} 200 - All existing payment requests
   * @return {PaymentRequestErrorResponse} 400 - Invalid filter (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllPaymentRequests(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.list', { query: req.query });

    let filters;
    let pagination;
    try {
      filters = parseGetPaymentRequestsFilters(req);
      pagination = parseRequestPagination(req);
    } catch (e) {
      sendError<PaymentRequestErrorResponse>(res, 400, 'INVALID_FILTER', e instanceof Error ? e.message : String(e));
      return;
    }

    try {
      const service = new PaymentRequestService();
      const [rows, count] = await service.getPaymentRequests(filters, pagination);
      const records = rows.map((r) => PaymentRequestService.asBasePaymentRequestResponse(r));
      res.status(200).json(toResponse(records, count, pagination));
    } catch (e) {
      this.logger.error('payment_request.list.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /payment-requests/{id}
   * @summary Fetch a single PaymentRequest by id.
   * @operationId getSinglePaymentRequest
   * @tags paymentRequests - Operations of the payment request controller
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @security JWT
   * @return {BasePaymentRequestResponse} 200 - Single payment request
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSinglePaymentRequest(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.get', { id: req.params.id });

    try {
      const request = await PaymentRequestController.loadPaymentRequest(
        req as RequestWithToken & { paymentRequest?: PaymentRequest | null },
      );
      if (!request) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
        return;
      }
      res.status(200).json(PaymentRequestService.asBasePaymentRequestResponse(request));
    } catch (e) {
      this.logger.error('payment_request.get.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /payment-requests
   * @summary Create a new PaymentRequest and email the payment link to the beneficiary.
   * @operationId createPaymentRequest
   * @tags paymentRequests - Operations of the payment request controller
   * @param {CreatePaymentRequestRequest} request.body.required - The request to create
   * @security JWT
   * @return {CreatedPaymentRequestResponse} 201 - The created payment request
   * @return {PaymentRequestErrorResponse} 400 - Validation error (`INVALID_EXPIRES_AT`, `INVALID_AMOUNT`, `DESCRIPTION_TOO_LONG`), invalid beneficiary (`INVALID_BENEFICIARY`); the amount must be an integer of at least 50 in the system currency and precision
   * @return {PaymentRequestErrorResponse} 404 - Beneficiary user not found
   * @return {PaymentRequestErrorResponse} 409 - The beneficiary is inactive and the amount is not their exact debt or another payment is open, or their payout request waits (`USER_INACTIVE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createPaymentRequest(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.create', { request: req.body });
    const body = req.body as CreatePaymentRequestRequest;

    const expiresAt = new Date(body.expiresAt);
    if (Number.isNaN(expiresAt.getTime())) {
      sendError<PaymentRequestErrorResponse>(
        res, 400, 'INVALID_EXPIRES_AT', 'Invalid expiresAt; must be a valid ISO-8601 timestamp.',
      );
      return;
    }

    // Dinero throws on an amount that is not an integer, so check before building one.
    if (!body.amount || !PaymentRequestService.isPayableAmount(body.amount)) {
      sendError<PaymentRequestErrorResponse>(
        res, 400, 'INVALID_AMOUNT',
        `Amount must be an integer of at least ${STRIPE_MIN_AMOUNT} in ${Dinero.defaultCurrency} with precision ${Dinero.defaultPrecision}.`,
      );
      return;
    }

    try {
      const forUser = await new UserService().getSingleUser(body.forId, {
        allowPos: true,
        allowDeleted: true,
      });
      if (!forUser) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'BENEFICIARY_NOT_FOUND', 'Beneficiary user not found.');
        return;
      }

      const request = await new PaymentRequestService().createPaymentRequest({
        for: forUser,
        createdBy: req.token.user,
        amount: Dinero(body.amount),
        expiresAt,
        description: body.description ?? null,
      });
      const response: CreatedPaymentRequestResponse = {
        ...PaymentRequestService.asBasePaymentRequestResponse(request),
        emailSent: await PaymentRequestService.sendPaymentLink(request),
      };
      res.status(201).json(response);
    } catch (e) {
      if (e instanceof InvalidPaymentRequestError) {
        sendError<PaymentRequestErrorResponse>(res, 400, e.code, e.message);
        return;
      }
      if (e instanceof InvalidPaymentRequestBeneficiaryError) {
        sendError<PaymentRequestErrorResponse>(res, 400, 'INVALID_BENEFICIARY', e.message);
        return;
      }
      if (e instanceof UserInactiveError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'USER_INACTIVE', e.message);
        return;
      }
      this.logger.error('payment_request.create.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /payment-requests/{id}/cancel
   * @summary Cancel a PENDING PaymentRequest.
   * @operationId cancelPaymentRequest
   * @tags paymentRequests - Operations of the payment request controller
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @security JWT
   * @return {BasePaymentRequestResponse} 200 - The cancelled payment request
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {PaymentRequestErrorResponse} 409 - Request is not in PENDING state (`INVALID_STATE_TRANSITION`) or a payment is in progress (`PAYMENT_IN_PROGRESS`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async cancelPaymentRequest(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.cancel', { id: req.params.id });

    try {
      const request = await PaymentRequestController.loadPaymentRequest(
        req as RequestWithToken & { paymentRequest?: PaymentRequest | null },
      );
      if (!request) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
        return;
      }
      const cancelled = await new PaymentRequestCheckoutService().cancelPaymentRequest(request, req.token.user);
      res.status(200).json(PaymentRequestService.asBasePaymentRequestResponse(cancelled));
    } catch (e) {
      if (e instanceof PaymentInProgressError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'PAYMENT_IN_PROGRESS', e.message);
        return;
      }
      if (e instanceof IllegalPaymentRequestTransitionError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'INVALID_STATE_TRANSITION', e.message);
        return;
      }
      this.logger.error('payment_request.cancel.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /payment-requests/{id}/start
   * @summary Start a Stripe payment session for the given PaymentRequest while authenticated.
   * @operationId startPaymentRequestAuthenticated
   * @tags paymentRequests - Operations of the payment request controller
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @security JWT
   * @return {PaymentRequestStartResponse} 200 - Stripe client secret
   * @return {PaymentRequestErrorResponse} 400 - Invalid beneficiary (`INVALID_BENEFICIARY`)
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {PaymentRequestErrorResponse} 409 - Request is not in PENDING state (`INVALID_STATE_TRANSITION`), a payment is in progress (`PAYMENT_IN_PROGRESS`), or the beneficiary is inactive and the amount is not their exact debt or another payment is open, or their payout request waits (`USER_INACTIVE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async startPaymentAuthenticated(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.start_payment', { id: req.params.id });

    try {
      const request = await PaymentRequestController.loadPaymentRequest(
        req as RequestWithToken & { paymentRequest?: PaymentRequest | null },
      );
      if (!request) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
        return;
      }
      const checkout = new PaymentRequestCheckoutService();
      const { intentId, clientSecret } = await checkout.startPayment(request, req.token.user);
      const response: PaymentRequestStartResponse = {
        paymentRequestId: request.id,
        stripeId: intentId,
        clientSecret,
      };
      res.status(200).json(response);
    } catch (e) {
      if (e instanceof PaymentInProgressError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'PAYMENT_IN_PROGRESS', e.message);
        return;
      }
      if (e instanceof IllegalPaymentRequestTransitionError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'INVALID_STATE_TRANSITION', e.message);
        return;
      }
      if (e instanceof InvalidPaymentRequestBeneficiaryError) {
        sendError<PaymentRequestErrorResponse>(res, 400, 'INVALID_BENEFICIARY', e.message);
        return;
      }
      if (e instanceof UserInactiveError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'USER_INACTIVE', e.message);
        return;
      }
      this.logger.error('payment_request.start_payment.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /payment-requests/{id}/mark-fulfilled
   * @summary Admin escape hatch: mark a PaymentRequest paid out-of-band (e.g. bank transfer).
   *   Creates a void->user credit Transfer manually.
   * @operationId markPaymentRequestFulfilledExternally
   * @tags paymentRequests - Operations of the payment request controller
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @param {MarkFulfilledExternallyRequest} request.body.required - The audit reason
   * @security JWT
   * @return {BasePaymentRequestResponse} 200 - The marked-paid payment request
   * @return {PaymentRequestErrorResponse} 400 - Missing reason (`REASON_REQUIRED`) or reason too long (`REASON_TOO_LONG`)
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {PaymentRequestErrorResponse} 409 - Request is not in PENDING state (`INVALID_STATE_TRANSITION`), a payment is in progress (`PAYMENT_IN_PROGRESS`), or the beneficiary is deleted (`USER_DELETED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async markFulfilledExternally(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.mark_fulfilled_externally', { id: req.params.id });
    const body = req.body as MarkFulfilledExternallyRequest;

    if (!body?.reason || body.reason.trim().length === 0) {
      sendError<PaymentRequestErrorResponse>(res, 400, 'REASON_REQUIRED', 'The reason field is required.');
      return;
    }

    try {
      const request = await PaymentRequestController.loadPaymentRequest(
        req as RequestWithToken & { paymentRequest?: PaymentRequest | null },
      );
      if (!request) {
        sendError<PaymentRequestErrorResponse>(res, 404, 'PAYMENT_REQUEST_NOT_FOUND', 'Payment request not found.');
        return;
      }
      const updated = await new PaymentRequestCheckoutService().markFulfilledExternally(request, body.reason, req.token.user);
      res.status(200).json(PaymentRequestService.asBasePaymentRequestResponse(updated));
    } catch (e) {
      if (e instanceof PaymentInProgressError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'PAYMENT_IN_PROGRESS', e.message);
        return;
      }
      if (e instanceof IllegalPaymentRequestTransitionError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'INVALID_STATE_TRANSITION', e.message);
        return;
      }
      if (e instanceof InvalidPaymentRequestError) {
        sendError<PaymentRequestErrorResponse>(res, 400, e.code, e.message);
        return;
      }
      if (e instanceof ConflictError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'USER_DELETED', e.message);
        return;
      }
      this.logger.error('payment_request.mark_fulfilled_externally.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
