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
 * @module payout-requests
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import PayoutRequestService from '../service/payout-request-service';
import { parseGetPayoutRequestsFilters } from './request/filters/payout-request-filters';
import { PayoutRequestState } from '../entity/transactions/payout/payout-request-status';
import PayoutRequestRequest from './request/payout-request-request';
import { PdfUrlResponse } from './response/simple-file-response';
import { InsufficientBalanceError, InvalidStateTransitionError, NotFoundError, PdfError } from '../errors';
import { asBoolean } from '../helpers/validators';
import { getRequestBody } from '../helpers/request-body';
import { InternalServerErrorResponse, PayoutRequestErrorResponse, sendError } from './response/error-response';
import PayoutRequestPdfService from '../service/pdf/payout-request-pdf-service';
import { PaginatedBasePayoutRequestResponse, PayoutRequestResponse } from './response/payout-request-response';
import { Operation } from '../openapi/operation';

/**
 * Controller for the `/payout-requests` endpoints in the
 * {@link payout-requests | payout-requests} module. Creation is open to members for their
 * own balance; status transitions go through
 * {@link PayoutRequestService.canUpdateStatus | canUpdateStatus} so that only the
 * treasurer can move a request to a terminal state and the
 * {@link transfers!Transfer | Transfer} is created on `APPROVED`.
 */
export default class PayoutRequestController extends BaseController {
  private logger: Logger = log4js.getLogger('PayoutRequestController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'PayoutRequest', ['*']),
          handler: this.returnAllPayoutRequests.bind(this),
        },
        POST: {
          body: { schema: PayoutRequestRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', PayoutRequestController.postRelation(req), 'PayoutRequest', ['*']),
          handler: this.createPayoutRequest.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PayoutRequestController.getRelation(req), 'PayoutRequest', ['*']),
          handler: this.returnSinglePayoutRequest.bind(this),
        },
      },
      '/:id(\\d+)/pdf': {
        GET: {
          // Forcing re-renders a frozen PDF, so only those who can see all payout requests may do it.
          policy: async (req) => this.roleManager.can(req.token.roles, 'get',
            asBoolean(req.query.force) ? 'all' : await PayoutRequestController.getRelation(req), 'PayoutRequest', ['*']),
          handler: this.getPayoutRequestPdf.bind(this),
        },
      },
      '/:id(\\d+)/approve': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'PayoutRequest', ['*']),
          handler: this.approvePayoutRequest.bind(this),
        },
      },
      '/:id(\\d+)/deny': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'PayoutRequest', ['*']),
          handler: this.denyPayoutRequest.bind(this),
        },
      },
      '/:id(\\d+)/cancel': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await PayoutRequestController.getRelation(req), 'PayoutRequest', ['*']),
          handler: this.cancelPayoutRequest.bind(this),
        },
      },
    };
  }

  /**
   * Relation for creating a payout request, based on the requester in the body.
   */
  static postRelation(req: RequestWithToken): string {
    const body = getRequestBody<PayoutRequestRequest>(req);
    return body.forId === req.token.user.id ? 'own' : 'all';
  }

  /**
   * Relation for an existing payout request, based only on the `:id` in the path.
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const id = parseInt(req.params.id, 10);
    const payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(id);
    return (payoutRequest != null && payoutRequest.requestedBy.id === req.token.user.id) ? 'own' : 'all';
  }

  @Operation({
    method: 'get',
    path: '/payout-requests',
    operationId: 'getAllPayoutRequests',
    summary: 'Returns all payout requests given the filter parameters',
    tag: 'payoutRequests',
    query: {
      requestedById: z.xor([z.int(), z.array(z.int())]).optional().meta({ description: 'ID of user(s) who requested a payout' }),
      approvedById: z.xor([z.int(), z.array(z.int())]).optional().meta({ description: 'ID of user(s) who approved a payout' }),
      fromDate: z.string().optional().meta({ description: 'Start date for selected transactions (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transactions (exclusive)' }),
      status: z.array(z.string()).optional().meta({ description: 'Status of the payout requests (OR relation)' }),
      take: z.int().optional().meta({ description: 'How many payout requests the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many payout requests should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedBasePayoutRequestResponse, 'All existing payout requests'],
      400: [PayoutRequestErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllPayoutRequests(req: RequestWithToken, res: Response<PaginatedBasePayoutRequestResponse>): Promise<void> {
    this.logger.trace('payout_request.list');

    let filters;
    let pagination;
    try {
      filters = parseGetPayoutRequestsFilters(req);
      pagination = parseRequestPagination(req);
    } catch (e) {
      sendError<PayoutRequestErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [data, count] = await new PayoutRequestService().getPayoutRequests(filters, pagination);
      const records = data.map((o) => PayoutRequestService.asBasePayoutRequestResponse(o));
      res.status(200).json(toResponse(records, count, pagination));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('payout_request.list.failed', e);
    }
  }

  @Operation({
    method: 'get',
    path: '/payout-requests/{id}',
    operationId: 'getSinglePayoutRequest',
    summary: 'Get a single payout request',
    tag: 'payoutRequests',
    params: {
      id: z.int().meta({ description: 'The ID of the payout request object that should be returned' }),
    },
    responses: {
      200: [PayoutRequestResponse, 'Single payout request with given id'],
      404: [PayoutRequestErrorResponse, 'Nonexistent payout request id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSinglePayoutRequest(req: RequestWithToken, res: Response<PayoutRequestResponse>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('payout_request.get', { id: parameters.id });

    let payoutRequest;
    try {
      payoutRequest = await new PayoutRequestService()
        .getSinglePayoutRequest(parseInt(parameters.id, 10));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('payout_request.get.failed', e);
      return;
    }

    if (payoutRequest === undefined) {
      sendError<PayoutRequestErrorResponse>(res, 404, 'PAYOUT_REQUEST_NOT_FOUND', 'Unknown payout request ID.');
      return;
    }

    res.status(200).json(PayoutRequestService.asPayoutRequestResponse(payoutRequest));
  }

  @Operation({
    method: 'post',
    path: '/payout-requests',
    operationId: 'createPayoutRequest',
    summary: 'Create a new payout request',
    tag: 'payoutRequests',
    body: { schema: PayoutRequestRequest, description: 'New payout request' },
    responses: {
      201: [PayoutRequestResponse, 'The created payout request.'],
      400: [PayoutRequestErrorResponse, 'Validation error, amount not positive or user does not exist (`INVALID_AMOUNT`, `USER_NOT_FOUND`)'],
      409: [PayoutRequestErrorResponse, 'Insufficient balance (`INSUFFICIENT_BALANCE`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createPayoutRequest(req: RequestWithToken, res: Response<PayoutRequestResponse>): Promise<void> {
    const body = req.body as PayoutRequestRequest;
    this.logger.trace('payout_request.create', { forId: body.forId });

    if (!body.amount || !Number.isInteger(body.amount.amount) || body.amount.amount <= 0) {
      sendError<PayoutRequestErrorResponse>(res, 400, 'INVALID_AMOUNT', 'Amount must be a positive number of cents.');
      return;
    }

    try {
      const payoutRequest = await new PayoutRequestService().createPayoutRequest(body, req.token.user);
      res.status(201).json(PayoutRequestService.asPayoutRequestResponse(payoutRequest));
    } catch (e) {
      if (e instanceof NotFoundError) {
        sendError<PayoutRequestErrorResponse>(res, 400, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
      if (e instanceof InsufficientBalanceError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'INSUFFICIENT_BALANCE', 'Insufficient balance.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('payout_request.create.failed', e);
    }
  }

  @Operation({
    method: 'post',
    path: '/payout-requests/{id}/approve',
    operationId: 'approvePayoutRequest',
    summary: 'Approve a payout request',
    tag: 'payoutRequests',
    params: {
      id: z.int().meta({ description: 'The ID of the payout request object that should be approved' }),
    },
    responses: {
      200: [PayoutRequestResponse, 'The updated payout request'],
      404: [PayoutRequestErrorResponse, 'Nonexistent payout request id'],
      409: [PayoutRequestErrorResponse, 'Insufficient balance or invalid state transition (`INSUFFICIENT_BALANCE`, `INVALID_STATE_TRANSITION`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async approvePayoutRequest(req: RequestWithToken, res: Response<PayoutRequestResponse>): Promise<void> {
    await this.transitionPayoutRequest(req, res, PayoutRequestState.APPROVED, 'approve');
  }

  @Operation({
    method: 'post',
    path: '/payout-requests/{id}/deny',
    operationId: 'denyPayoutRequest',
    summary: 'Deny a payout request',
    tag: 'payoutRequests',
    params: {
      id: z.int().meta({ description: 'The ID of the payout request object that should be denied' }),
    },
    responses: {
      200: [PayoutRequestResponse, 'The updated payout request'],
      404: [PayoutRequestErrorResponse, 'Nonexistent payout request id'],
      409: [PayoutRequestErrorResponse, 'Invalid state transition (`INVALID_STATE_TRANSITION`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async denyPayoutRequest(req: RequestWithToken, res: Response<PayoutRequestResponse>): Promise<void> {
    await this.transitionPayoutRequest(req, res, PayoutRequestState.DENIED, 'deny');
  }

  @Operation({
    method: 'post',
    path: '/payout-requests/{id}/cancel',
    operationId: 'cancelPayoutRequest',
    summary: 'Cancel a payout request',
    tag: 'payoutRequests',
    params: {
      id: z.int().meta({ description: 'The ID of the payout request object that should be cancelled' }),
    },
    responses: {
      200: [PayoutRequestResponse, 'The updated payout request'],
      403: [PayoutRequestErrorResponse, 'Forbidden state change'],
      404: [PayoutRequestErrorResponse, 'Nonexistent payout request id'],
      409: [PayoutRequestErrorResponse, 'Invalid state transition (`INVALID_STATE_TRANSITION`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async cancelPayoutRequest(req: RequestWithToken, res: Response<PayoutRequestResponse>): Promise<void> {
    await this.transitionPayoutRequest(req, res, PayoutRequestState.CANCELLED, 'cancel');
  }

  private async transitionPayoutRequest(
    req: RequestWithToken, res: Response, state: PayoutRequestState, action: string,
  ): Promise<void> {
    const parameters = req.params;
    const id = parseInt(parameters.id, 10);
    this.logger.trace(`payout_request.${action}`, { id });

    let payoutRequest;
    try {
      payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(id);
    } catch (e) {
      this.logger.error(`payout_request.${action}.failed`, e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      return;
    }

    if (payoutRequest === undefined) {
      sendError<PayoutRequestErrorResponse>(res, 404, 'PAYOUT_REQUEST_NOT_FOUND', 'Unknown payout request ID.');
      return;
    }

    if (state === PayoutRequestState.CANCELLED && payoutRequest.requestedBy.id !== req.token.user.id) {
      sendError<PayoutRequestErrorResponse>(res, 403, 'FORBIDDEN_STATE_CHANGE', 'You can only cancel your own payout requests.');
      return;
    }

    try {
      const updatedPayoutRequest = await new PayoutRequestService().updateStatus(id, state, req.token.user);
      res.status(200).json(PayoutRequestService.asPayoutRequestResponse(updatedPayoutRequest));
    } catch (e) {
      if (e instanceof InsufficientBalanceError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'INSUFFICIENT_BALANCE', 'Insufficient balance.');
        return;
      }
      if (e instanceof InvalidStateTransitionError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'INVALID_STATE_TRANSITION', e.message);
        return;
      }
      if (e instanceof NotFoundError) {
        sendError<PayoutRequestErrorResponse>(res, 404, 'PAYOUT_REQUEST_NOT_FOUND', 'Unknown payout request ID.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error(`payout_request.${action}.failed`, e);
    }
  }

  @Operation({
    method: 'get',
    path: '/payout-requests/{id}/pdf',
    operationId: 'getPayoutRequestPdf',
    summary: 'Get a payout request pdf',
    tag: 'payoutRequests',
    params: {
      id: z.int().meta({ description: 'The ID of the payout request object that should be returned' }),
    },
    query: {
      force: z.boolean().optional().meta({ description: 'Whether to force regeneration of the pdf' }),
    },
    responses: {
      200: [PdfUrlResponse, 'The pdf location information.'],
      404: [PayoutRequestErrorResponse, 'Nonexistent payout request id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [PayoutRequestErrorResponse, 'PDF generation failed'],
    },
  })
  public async getPayoutRequestPdf(req: RequestWithToken, res: Response<PdfUrlResponse>): Promise<void> {
    const { id } = req.params;
    const payoutRequestId = parseInt(id, 10);
    this.logger.trace('payout_request.get_pdf', { id });

    try {
      const force = !!asBoolean(req.query.force);
      const payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(payoutRequestId);
      if (!payoutRequest) {
        sendError<PayoutRequestErrorResponse>(res, 404, 'PAYOUT_REQUEST_NOT_FOUND', 'Unknown payout request ID.');
        return;
      }

      const pdf = await new PayoutRequestPdfService().getOrCreate(payoutRequest, force);

      res.status(200).json({ pdf: pdf.downloadName });
    } catch (error) {
      this.logger.error('payout_request.get_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<PayoutRequestErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
