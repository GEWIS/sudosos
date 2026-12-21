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
 * This is the module page of the payment-request-controller.
 *
 * Authenticated endpoints for managing {@link stripe/payment-request!PaymentRequest | PaymentRequest}
 * rows. The unauthenticated share-link surface lives in
 * {@link stripe/payment-request!PaymentRequestPublicController | PaymentRequestPublicController}.
 *
 * @module stripe/payment-request
 */

import { withSqliteTransactionLock } from '../helpers/database';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import Dinero from 'dinero.js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { getRequestBody } from '../helpers/request-body';
import PaymentRequestService, {
  parseGetPaymentRequestsFilters,
} from '../service/payment-request-service';
import PaymentRequestCheckoutService from '../service/payment-request-checkout-service';
import PaymentRequest from '../entity/payment-request/payment-request';
import User from '../entity/user/user';
import UserService from '../service/user-service';
import { PaymentRequestStartResponse } from './response/payment-request-response';
import {
  CreatePaymentRequestRequest,
  MarkFulfilledExternallyRequest,
} from './request/payment-request-request';
import { AppDataSource } from '../database/app-data-source';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import {
  InternalServerErrorResponse,
  PaymentRequestErrorResponse,
  sendError,
} from './response/error-response';
import { IllegalPaymentRequestTransitionError, InvalidInputError, InvalidPaymentRequestBeneficiaryError } from '../errors';

export default class PaymentRequestController extends BaseController {
  private logger: Logger = log4js.getLogger('PaymentRequestController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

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
            await PaymentRequestController.getRelation(req),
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
   * Load the PaymentRequest for the current `/:id` request, caching on `req`
   * so the policy + handler together only hit the DB once.
   *
   * The full relation set (`for`, `createdBy`, `cancelledBy`, `fulfilledBy`)
   * is loaded so that handlers can serialize the response directly from
   * the cached entity without re-querying.
   *
   * Returns `null` when there is no `:id` param or the request doesn't exist.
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
    req.paymentRequest = await new PaymentRequestService().getPaymentRequest(id);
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
   * Relation for an existing payment request, based only on the `:id` in the
   * path. The lookup is cached on `req` via {@link loadPaymentRequest}.
   */
  public static async getRelation(req: RequestWithToken): Promise<string> {
    const request = await PaymentRequestController.loadPaymentRequest(
      req as RequestWithToken & { paymentRequest?: PaymentRequest | null },
    );
    return (request != null && request.for.id === req.token.user.id) ? 'own' : 'all';
  }

  /**
   * GET /payment-requests
   * @summary List PaymentRequests (paginated, with filtering by beneficiary, creator, and status)
   * @operationId getAllPaymentRequests
   * @tags paymentRequests - Operations of the payment-request controller
   * @security JWT
   * @param {integer} forId.query - Filter by beneficiary user id.
   * @param {integer} createdById.query - Filter by creator user id.
   * @param {string} status.query - enum:PENDING,PAID,EXPIRED,CANCELLED - Comma-separated list of derived statuses.
   * @param {string} fromDate.query - Filter requests created on or after this ISO date (inclusive).
   * @param {string} tillDate.query - Filter requests created strictly before this ISO date (exclusive).
   * @param {integer} take.query - How many rows the endpoint should return
   * @param {integer} skip.query - How many rows to skip (for pagination)
   * @return {PaginatedBasePaymentRequestResponse} 200 - All existing payment requests
   * @return {PaymentRequestErrorResponse} 400 - Validation error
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
   * @tags paymentRequests - Operations of the payment-request controller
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
   * @summary Create a new PaymentRequest.
   * @operationId createPaymentRequest
   * @tags paymentRequests - Operations of the payment-request controller
   * @param {CreatePaymentRequestRequest} request.body.required - The request to create
   * @security JWT
   * @return {BasePaymentRequestResponse} 200 - The created payment request
   * @return {PaymentRequestErrorResponse} 400 - Validation error
   * @return {PaymentRequestErrorResponse} 404 - Beneficiary user not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createPaymentRequest(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('payment_request.create', { request: req.body });
    const body = req.body as CreatePaymentRequestRequest;

    const forUser = await User.findOne(UserService.getOptions({ id: body.forId }));
    if (!forUser) {
      sendError<PaymentRequestErrorResponse>(res, 404, 'BENEFICIARY_NOT_FOUND', 'Beneficiary user not found.');
      return;
    }

    let expiresAt: Date;
    try {
      expiresAt = new Date(body.expiresAt);
      if (Number.isNaN(expiresAt.getTime())) throw new InvalidInputError('Invalid expiresAt');
    } catch {
      sendError<PaymentRequestErrorResponse>(
        res, 400, 'INVALID_EXPIRES_AT', 'Invalid expiresAt; must be a valid ISO-8601 timestamp.',
      );
      return;
    }

    try {
      const request = await AppDataSource.manager.transaction(async (manager) => {
        const created = await new PaymentRequestService(manager).createPaymentRequest({
          for: forUser,
          createdBy: req.token.user,
          amount: Dinero(body.amount),
          expiresAt,
          description: body.description ?? null,
        });
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PAYMENT_REQUEST_CREATE,
          entityType: AuditEntityType.PAYMENT_REQUEST,
          entityId: created.id,
          changes: { forId: body.forId, amount: body.amount },
        });
        return created;
      });
      res.status(200).json(PaymentRequestService.asBasePaymentRequestResponse(request));
    } catch (e) {
      if (e instanceof InvalidPaymentRequestBeneficiaryError) {
        sendError<PaymentRequestErrorResponse>(res, 400, 'INVALID_BENEFICIARY', e.message);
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
   * @tags paymentRequests - Operations of the payment-request controller
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @security JWT
   * @return {BasePaymentRequestResponse} 200 - The cancelled payment request
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {PaymentRequestErrorResponse} 409 - Request is not in PENDING state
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
      const cancelled = await AppDataSource.manager.transaction(async (manager) => {
        const result = await new PaymentRequestService(manager).cancelPaymentRequest(request, req.token.user);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PAYMENT_REQUEST_CANCEL,
          entityType: AuditEntityType.PAYMENT_REQUEST,
          entityId: result.id,
        });
        return result;
      });
      res.status(200).json(PaymentRequestService.asBasePaymentRequestResponse(cancelled));
    } catch (e) {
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
   * @tags paymentRequests - Operations of the payment-request controller
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @security JWT
   * @return {PaymentRequestStartResponse} 200 - Stripe client secret
   * @return {PaymentRequestErrorResponse} 400 - Invalid beneficiary
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {PaymentRequestErrorResponse} 409 - Request is not in PENDING state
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
      this.logger.error('payment_request.start_payment.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /payment-requests/{id}/mark-fulfilled
   * @summary Admin escape hatch: mark a PaymentRequest paid out-of-band (e.g. bank transfer).
   *   Creates a void->user credit Transfer manually.
   * @operationId markPaymentRequestFulfilledExternally
   * @tags paymentRequests - Operations of the payment-request controller
   * @param {string} id.path.required - UUID v4 of the payment request.
   * @param {MarkFulfilledExternallyRequest} request.body.required - The audit reason
   * @security JWT
   * @return {BasePaymentRequestResponse} 200 - The marked-paid payment request
   * @return {PaymentRequestErrorResponse} 400 - Validation error
   * @return {PaymentRequestErrorResponse} 404 - Unknown id
   * @return {PaymentRequestErrorResponse} 409 - Request is not in PENDING state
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
      const updated = await withSqliteTransactionLock(() => AppDataSource.manager.transaction(async (manager) => {
        const result = await new PaymentRequestService(manager).markFulfilledExternally(request, body.reason, req.token.user);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PAYMENT_REQUEST_MARK_FULFILLED,
          entityType: AuditEntityType.PAYMENT_REQUEST,
          entityId: result.id,
          changes: { reason: body.reason },
        });
        return result;
      }));
      res.status(200).json(PaymentRequestService.asBasePaymentRequestResponse(updated));
    } catch (e) {
      if (e instanceof IllegalPaymentRequestTransitionError) {
        sendError<PaymentRequestErrorResponse>(res, 409, 'INVALID_STATE_TRANSITION', e.message);
        return;
      }
      this.logger.error('payment_request.mark_fulfilled_externally.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
