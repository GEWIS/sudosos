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

import dinero from 'dinero.js';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import PayoutRequestService from '../service/payout-request-service';
import { parseGetPayoutRequestsFilters } from './request/filters/payout-request-filters';
import { PayoutRequestState } from '../entity/transactions/payout/payout-request-status';
import PayoutRequestRequest, { ApprovePayoutRequestRequest } from './request/payout-request-request';
import { DineroObject } from './response/dinero-object';
import {
  CloseAccountNotAllowedError, ConflictError, InsufficientBalanceError, InvalidInputError,
  InvalidStateTransitionError, NotFoundError, OpenDepositsError, OpenPayoutRequestError, PayoutAmountChangedError, PdfError,
} from '../errors';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { payoutRequestRequestSpec } from './request/validators/payout-request-request-spec';
import { getRequestBody } from '../helpers/request-body';
import { InternalServerErrorResponse, PayoutRequestErrorResponse, sendError } from './response/error-response';
import PayoutRequestPdfService from '../service/pdf/payout-request-pdf-service';
import { sendPdfOrHtml } from '../helpers/express-pdf';
import { ReturnFileType } from '../helpers/pdf';

/**
 * Controller for the `/payout-requests` endpoints in the
 * {@link payout-requests | payout-requests} module. Status transitions are checked by
 * {@link PayoutRequestService.updateStatus | updateStatus}; approving a request
 * creates its {@link transfers!Transfer | Transfer} in the same transaction.
 */
export default class PayoutRequestController extends BaseController {
  private logger: Logger = log4js.getLogger('PayoutRequestController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register('PayoutRequestRequest', payoutRequestRequestSpec);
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
          restrictions: { ownBeforeTOS: PayoutRequestController.postRelation },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PayoutRequestController.getRelation(req), 'PayoutRequest', ['*']),
          handler: this.returnSinglePayoutRequest.bind(this),
          restrictions: { ownBeforeTOS: PayoutRequestController.getRelation },
        },
      },
      '/:id(\\d+)/pdf/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PayoutRequestController.getRelation(req), 'PayoutRequest', ['*']),
          handler: this.downloadPayoutRequestPdf.bind(this),
        },
      },
      '/:id(\\d+)/approve': {
        POST: {
          // No body model: its validation would answer VALIDATION_ERROR instead of INVALID_AMOUNT.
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
          restrictions: { ownBeforeTOS: PayoutRequestController.getRelation },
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

  /**
   * GET /payout-requests
   * @summary Returns all payout requests given the filter parameters
   * @operationId getAllPayoutRequests
   * @tags payoutRequests - Operations of the payout request controller
   * @security JWT
   * @param {integer | Array<integer>} requestedById.query - ID of user(s) who requested a payout
   * @param {integer | Array<integer>} approvedById.query - ID of user(s) who approved a payout
   * @param {string} fromDate.query - Start of the creation date range of the payout requests (inclusive)
   * @param {string} tillDate.query - End of the creation date range of the payout requests (exclusive)
   * @param {Array<string>} status.query - enum:CREATED,APPROVED,DENIED,CANCELLED - Current status of the payout requests (OR relation)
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
   * GET /payout-requests/{id}
   * @summary Get a single payout request. Your own is available before you accept the terms of service.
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
   * POST /payout-requests
   * @summary Create a new payout request for the full balance of the user. The account becomes inactive until the request is denied or cancelled, and unpaid top-ups and payment links are cancelled. You can make your own before you accept the terms of service, and then choose with `closeAccount` to close your account too.
   * @operationId createPayoutRequest
   * @tags payoutRequests - Operations of the payout request controller
   * @param {PayoutRequestRequest} request.body.required - New payout request
   * @security JWT
   * @return {PayoutRequestResponse} 201 - The created payout request.
   * @return {ValidationResponse|PayoutRequestErrorResponse} 400 - Validation error, user type cannot request payouts (`INVALID_USER_TYPE`), or `closeAccount` for someone else or for a user who does not have to accept the current terms of service anymore (`CLOSE_ACCOUNT_NOT_ALLOWED`)
   * @return {PayoutRequestErrorResponse} 404 - User does not exist (`USER_NOT_FOUND`)
   * @return {PayoutRequestErrorResponse} 409 - The user already has a request waiting for a decision (`OPEN_REQUEST_EXISTS`), their balance is zero or less (`INSUFFICIENT_BALANCE`), or a top-up or payment link to them is still being processed (`DEPOSIT_PENDING`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createPayoutRequest(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as PayoutRequestRequest;
    this.logger.trace('payout_request.create', { forId: body.forId });

    try {
      const payoutRequest = await new PayoutRequestService().createPayoutRequest(body, req.token.user);
      res.status(201).json(PayoutRequestService.asPayoutRequestResponse(payoutRequest));
    } catch (e) {
      if (e instanceof NotFoundError) {
        sendError<PayoutRequestErrorResponse>(res, 404, 'USER_NOT_FOUND', 'Unknown user ID.');
        return;
      }
      if (e instanceof CloseAccountNotAllowedError) {
        sendError<PayoutRequestErrorResponse>(res, 400, 'CLOSE_ACCOUNT_NOT_ALLOWED', 'You can only close your own account, and only before you accept the current Terms of Service.');
        return;
      }
      if (e instanceof InvalidInputError) {
        sendError<PayoutRequestErrorResponse>(res, 400, 'INVALID_USER_TYPE', e.message);
        return;
      }
      if (e instanceof OpenPayoutRequestError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'OPEN_REQUEST_EXISTS', 'This user already has an open payout request.');
        return;
      }
      if (e instanceof InsufficientBalanceError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'INSUFFICIENT_BALANCE', 'Insufficient balance.');
        return;
      }
      if (e instanceof OpenDepositsError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'DEPOSIT_PENDING', e.message);
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('payout_request.create.failed', e);
    }
  }

  /**
   * POST /payout-requests/{id}/approve
   * @summary Approve a payout request and pay out the full balance of the requester, whose account stays inactive. A request with `closeAccount` also closes the account, and first cancels unpaid top-ups and payment links.
   * @operationId approvePayoutRequest
   * @tags payoutRequests - Operations of the payout request controller
   * @param {integer} id.path.required - The ID of the payout request object that should be approved
   * @param {ApprovePayoutRequestRequest} request.body.required - The amount that the approver saw
   * @security JWT
   * @return {PayoutRequestResponse} 200 - The updated payout request
   * @return {PayoutRequestErrorResponse} 400 - The amount is missing or not an integer in the system currency and precision (`INVALID_AMOUNT`)
   * @return {PayoutRequestErrorResponse} 404 - Nonexistent payout request id
   * @return {PayoutRequestErrorResponse} 409 - Checked in this order: the request is already handled (`INVALID_STATE_TRANSITION`), the requester is deleted (`USER_DELETED`), their balance is zero or less (`INSUFFICIENT_BALANCE`), their balance is not the given amount (`AMOUNT_CHANGED`), or the request closes the account and a top-up or payment link to it is still being processed (`DEPOSIT_PENDING`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async approvePayoutRequest(req: RequestWithToken, res: Response): Promise<void> {
    const { amount } = getRequestBody<ApprovePayoutRequestRequest>(req);
    // An amount of zero or less is valid here: the approver can have seen that balance.
    if (!Number.isInteger(amount?.amount)
      || amount.precision !== dinero.defaultPrecision
      || amount.currency !== dinero.defaultCurrency) {
      sendError<PayoutRequestErrorResponse>(res, 400, 'INVALID_AMOUNT',
        `Amount must be an integer in ${dinero.defaultCurrency} with precision ${dinero.defaultPrecision}.`);
      return;
    }

    await this.transitionPayoutRequest(req, res, PayoutRequestState.APPROVED, 'approve', amount);
  }

  /**
   * POST /payout-requests/{id}/deny
   * @summary Deny a payout request. The requester becomes active again if the request made them inactive.
   * @operationId denyPayoutRequest
   * @tags payoutRequests - Operations of the payout request controller
   * @param {integer} id.path.required - The ID of the payout request object that should be denied
   * @security JWT
   * @return {PayoutRequestResponse} 200 - The updated payout request
   * @return {PayoutRequestErrorResponse} 404 - Nonexistent payout request id
   * @return {PayoutRequestErrorResponse} 409 - Invalid state transition (`INVALID_STATE_TRANSITION`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async denyPayoutRequest(req: RequestWithToken, res: Response): Promise<void> {
    await this.transitionPayoutRequest(req, res, PayoutRequestState.DENIED, 'deny');
  }

  /**
   * POST /payout-requests/{id}/cancel
   * @summary Cancel your own payout request, also before you accept the terms of service. You become active again if the request made you inactive.
   * @operationId cancelPayoutRequest
   * @tags payoutRequests - Operations of the payout request controller
   * @param {integer} id.path.required - The ID of the payout request object that should be cancelled
   * @security JWT
   * @return {PayoutRequestResponse} 200 - The updated payout request
   * @return {PayoutRequestErrorResponse} 403 - Forbidden state change
   * @return {PayoutRequestErrorResponse} 404 - Nonexistent payout request id
   * @return {PayoutRequestErrorResponse} 409 - Invalid state transition (`INVALID_STATE_TRANSITION`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async cancelPayoutRequest(req: RequestWithToken, res: Response): Promise<void> {
    await this.transitionPayoutRequest(req, res, PayoutRequestState.CANCELLED, 'cancel');
  }

  private async transitionPayoutRequest(
    req: RequestWithToken, res: Response, state: PayoutRequestState, action: string, seenAmount?: DineroObject,
  ): Promise<void> {
    const parameters = req.params;
    const id = parseInt(parameters.id, 10);
    this.logger.trace(`payout_request.${action}`, { id });

    try {
      const service = new PayoutRequestService();
      if (state === PayoutRequestState.CANCELLED) {
        const payoutRequest = await service.getSinglePayoutRequest(id);
        if (payoutRequest && payoutRequest.requestedBy.id !== req.token.user.id) {
          sendError<PayoutRequestErrorResponse>(res, 403, 'FORBIDDEN_STATE_CHANGE', 'You can only cancel your own payout requests.');
          return;
        }
      }

      const updatedPayoutRequest = await service.updateStatus(id, state, req.token.user, seenAmount);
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
      if (e instanceof PayoutAmountChangedError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'AMOUNT_CHANGED', 'The balance of the user is not the given amount anymore.');
        return;
      }
      if (e instanceof OpenDepositsError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'DEPOSIT_PENDING', e.message);
        return;
      }
      if (e instanceof ConflictError) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'USER_DELETED', 'Cannot approve the payout request of a deleted user.');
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

  /**
   * GET /payout-requests/{id}/pdf/download
   * @summary Download the pdf of an approved payout request.
   * @operationId downloadPayoutRequestPdf
   * @tags payoutRequests - Operations of the payout request controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the payout request to download
   * @returns {string} 200 - The requested payout request PDF - application/pdf
   * @return {PayoutRequestErrorResponse} 404 - Nonexistent payout request id
   * @return {PayoutRequestErrorResponse} 409 - The payout request is not approved (`PAYOUT_REQUEST_NOT_APPROVED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {PayoutRequestErrorResponse} 502 - PDF generation failed
   */
  public async downloadPayoutRequestPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const payoutRequestId = parseInt(id, 10);
    this.logger.trace('payout_request.download_pdf', { id });

    try {
      const payoutRequest = await new PayoutRequestService().getSinglePayoutRequest(payoutRequestId);
      if (!payoutRequest) {
        sendError<PayoutRequestErrorResponse>(res, 404, 'PAYOUT_REQUEST_NOT_FOUND', 'Unknown payout request ID.');
        return;
      }

      const pdfService = new PayoutRequestPdfService();
      // The document states that the money was paid out, so there is no draft to render.
      if (!pdfService.isIssued(payoutRequest)) {
        sendError<PayoutRequestErrorResponse>(res, 409, 'PAYOUT_REQUEST_NOT_APPROVED', 'Only an approved payout request has a PDF.');
        return;
      }

      const data = await pdfService.download(payoutRequest);
      sendPdfOrHtml(res, data, `payout-request-${payoutRequest.id}`, ReturnFileType.PDF);
    } catch (error) {
      this.logger.error('payout_request.download_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<PayoutRequestErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
