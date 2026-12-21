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

import { runWithLockedUsers } from '../helpers/lock-users';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import PayoutRequestService, { parseGetPayoutRequestsFilters } from '../service/payout-request-service';
import { PayoutRequestStatusRequest } from './request/payout-request-status-request';
import PayoutRequest from '../entity/transactions/payout/payout-request';
import { PayoutRequestState } from '../entity/transactions/payout/payout-request-status';
import PayoutRequestRequest from './request/payout-request-request';
import User from '../entity/user/user';
import UserService from '../service/user-service';
import BalanceService from '../service/balance-service';
import { PdfUrlResponse } from './response/simple-file-response';
import { PdfError } from '../errors';
import { asBoolean } from '../helpers/validators';
import { getRequestBody } from '../helpers/request-body';
import { InternalServerErrorResponse, PayoutRequestErrorResponse, sendError } from './response/error-response';
import PayoutRequestPdfService from '../service/pdf/payout-request-pdf-service';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

/**
 * Controller for the `/payoutrequests` endpoints in the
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
          body: { modelName: 'PayoutRequestRequest' },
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
      '/:id(\\d+)/status': {
        POST: {
          body: { modelName: 'PayoutRequestStatusRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await PayoutRequestController.getRelation(req), 'PayoutRequest', ['*']),
          handler: this.updatePayoutRequestStatus.bind(this),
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
    const payoutRequest = await PayoutRequest.findOne({ where: { id }, relations: {
      requestedBy: true,
    } });
    return (payoutRequest != null && payoutRequest.requestedBy.id === req.token.user.id) ? 'own' : 'all';
  }

  /**
   * GET /payoutrequests
   * @summary Returns all payout requests given the filter parameters
   * @operationId getAllPayoutRequests
   * @tags payoutRequests - Operations of the payout request controller
   * @security JWT
   * @param {integer | Array<integer>} requestedById.query - ID of user(s) who requested a payout
   * @param {integer | Array<integer>} approvedById.query - ID of user(s) who approved a payout
   * @param {string} fromDate.query - Start date for selected transactions (inclusive)
   * @param {string} tillDate.query - End date for selected transactions (exclusive)
   * @param {Array<string>} status.query - Status of the payout requests (OR relation)
   * @param {integer} take.query - How many payout requests the endpoint should return
   * @param {integer} skip.query - How many payout requests should be skipped (for pagination)
   * @return {PaginatedBasePayoutRequestResponse} 200 - All existing payout requests
   * @return {PayoutRequestErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllPayoutRequests(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /payoutrequests/{id}
   * @summary Get a single payout request
   * @operationId getSinglePayoutRequest
   * @tags payoutRequests - Operations of the payout request controller
   * @param {integer} id.path.required - The ID of the payout request object that should be returned
   * @security JWT
   * @return {PayoutRequestResponse} 200 - Single payout request with given id
   * @return {PayoutRequestErrorResponse} 404 - Nonexistent payout request id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSinglePayoutRequest(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * POST /payoutrequests
   * @summary Create a new payout request
   * @operationId createPayoutRequest
   * @tags payoutRequests - Operations of the payout request controller
   * @param {PayoutRequestRequest} request.body.required - New payout request
   * @security JWT
   * @return {PayoutRequestResponse} 200 - The created payout request.
   * @return {ValidationResponse} 400 - Validation error
   * @return {PayoutRequestErrorResponse} 400 - Validation error, amount not positive or user does not exist (`INVALID_AMOUNT`, `USER_NOT_FOUND`, `INSUFFICIENT_BALANCE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createPayoutRequest(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as PayoutRequestRequest;
    this.logger.trace('payout_request.create', { forId: body.forId });

    if (!body.amount || !Number.isInteger(body.amount.amount) || body.amount.amount <= 0) {
      sendError<PayoutRequestErrorResponse>(res, 400, 'INVALID_AMOUNT', 'Amount must be a positive number of cents.');
      return;
    }

    try {
      const user = await User.findOne(UserService.getOptions({ id: body.forId }));
      if (!user) {
        sendError<PayoutRequestErrorResponse>(res, 400, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }

      const payoutRequest = await runWithLockedUsers([user.id], async (manager) => {
        const balance = await new BalanceService(manager).getBalance(user.id);
        if (balance.amount.amount < body.amount.amount) return undefined;
        const created = await new PayoutRequestService(manager).createPayoutRequest(body, user);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PAYOUT_REQUEST_CREATE,
          entityType: AuditEntityType.PAYOUT_REQUEST,
          entityId: created.id,
          changes: { forId: body.forId, amount: body.amount },
        });
        return created;
      });
      if (!payoutRequest) {
        sendError<PayoutRequestErrorResponse>(res, 400, 'INSUFFICIENT_BALANCE', 'Insufficient balance.');
        return;
      }

      res.status(200).json(PayoutRequestService.asPayoutRequestResponse(payoutRequest));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('payout_request.create.failed', e);
    }
  }

  /**
   * POST /payoutrequests/{id}/status
   * @summary Create a new status for a payout request
   * @operationId setPayoutRequestStatus
   * @tags payoutRequests - Operations of the payout request controller
   * @param {integer} id.path.required - The ID of the payout request object that should be returned
   * @param {PayoutRequestStatusRequest} request.body.required - New state of payout request
   * @security JWT
   * @return {PayoutRequestResponse} 200 - The updated payout request
   * @return {ValidationResponse} 400 - Validation error
   * @return {PayoutRequestErrorResponse} 400 - Validation error
   * @return {PayoutRequestErrorResponse} 403 - Forbidden state change
   * @return {PayoutRequestErrorResponse} 404 - Nonexistent payout request id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updatePayoutRequestStatus(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    const body = req.body as PayoutRequestStatusRequest;
    this.logger.trace('payout_request.update_status', { id: parameters.id, request: body });

    const id = parseInt(parameters.id, 10);

    // Check if payout request exists
    let payoutRequest;
    try {
      payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(id);
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('payout_request.update_status.failed', e);
      return;
    }

    if (payoutRequest === undefined) {
      sendError<PayoutRequestErrorResponse>(res, 404, 'PAYOUT_REQUEST_NOT_FOUND', 'Unknown payout request ID.');
      return;
    }

    // Everyone can cancel their own payout requests, but only admins can update to other states.
    if (body.state !== PayoutRequestState.CANCELLED) {
      if (!(await this.roleManager.can(req.token.roles, 'update', 'all', 'PayoutRequest', ['*']))) {
        sendError<PayoutRequestErrorResponse>(res, 403, 'FORBIDDEN_STATE_CHANGE', 'You can only cancel your own payout requests.');
        return;
      }
    } else if (payoutRequest.requestedBy.id !== req.token.user.id) {
      sendError<PayoutRequestErrorResponse>(res, 403, 'FORBIDDEN_STATE_CHANGE', 'You can only cancel your own payout requests.');
      return;
    }

    // The latest status, ordered like PayoutRequestService.stateSubQuery, since createdAt alone can tie.
    const previousState = [...payoutRequest.payoutRequestStatus]
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)[0]?.state;

    try {
      // Lock the requester so concurrent approvals cannot both spend the same balance,
      // and check the transition again in case another change committed meanwhile.
      const outcome = await runWithLockedUsers([payoutRequest.requestedBy.id], async (manager) => {
        if (body.state === PayoutRequestState.APPROVED) {
          const balance = await new BalanceService(manager).getBalance(payoutRequest.requestedBy.id);
          if (balance.amount.amount < payoutRequest.amount.getAmount()) {
            return { error: 'INSUFFICIENT_BALANCE' as const, message: 'Insufficient balance.' };
          }
        }
        try {
          await new PayoutRequestService(manager).canUpdateStatus(id, body.state);
        } catch (e) {
          return { error: 'INVALID_STATE_TRANSITION' as const, message: e instanceof Error ? e.message : String(e) };
        }
        const updated = await new PayoutRequestService(manager).updateStatus(id, body.state, req.token.user);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS,
          entityType: AuditEntityType.PAYOUT_REQUEST,
          entityId: id,
          changes: AuditService.diff({ state: previousState }, { state: body.state }),
        });
        return { updated };
      });
      if ('error' in outcome) {
        sendError<PayoutRequestErrorResponse>(res, 400, outcome.error, outcome.message);
        return;
      }
      const updatedPayoutRequest = outcome.updated;

      res.status(200).json(PayoutRequestService.asPayoutRequestResponse(updatedPayoutRequest));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('payout_request.update_status.failed', e);
    }
  }


  /**
   * GET /payoutrequests/{id}/pdf
   * @summary Get a payout request pdf
   * @operationId getPayoutRequestPdf
   * @tags payoutRequests - Operations of the payout request controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the payout request object that should be returned
   * @param {boolean} force.query - Whether to force regeneration of the pdf
   * @return {PdfUrlResponse} 200 - The pdf location information.
   * @return {PayoutRequestErrorResponse} 404 - Nonexistent payout request id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {PayoutRequestErrorResponse} 502 - PDF generation failed
   */
  public async getPayoutRequestPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const payoutRequestId = parseInt(id, 10);
    this.logger.trace('payout_request.get_pdf', { id });

    try {
      const force = !!asBoolean(req.query.force);
      const payoutRequest = await PayoutRequest.findOne({ where: { id: payoutRequestId }, relations: {
        requestedBy: true,
        approvedBy: true,
        payoutRequestStatus: true,
      } });
      if (!payoutRequest) {
        sendError<PayoutRequestErrorResponse>(res, 404, 'PAYOUT_REQUEST_NOT_FOUND', 'Unknown payout request ID.');
        return;
      }

      const pdf = await new PayoutRequestPdfService().getOrCreate(payoutRequest, force);

      res.status(200).json({ pdf: pdf.downloadName } as PdfUrlResponse);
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
