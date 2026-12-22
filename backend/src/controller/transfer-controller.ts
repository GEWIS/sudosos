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
 * This is the module page of the transfer-controller.
 *
 * @module transfers
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TransferService, {
  TRANSFER_DESCRIPTION_MAX_LENGTH,
  TransferVerificationFailureReason,
} from '../service/transfer-service';
import {
  parseGetTransferAggregateFilters,
  parseGetTransferFilters,
  parseGetTransferSummaryFilters,
} from './request/filters/transfer-filters';
import TransferRequest from './request/transfer-request';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import userTokenInOrgan from '../helpers/token-helper';
import { ConflictError, DecoratedTransferError, NotFoundError, PdfError } from '../errors';
import TransferPdfService from '../service/pdf/transfer-pdf-service';
import { InternalServerErrorResponse, TransferErrorResponse, sendError } from './response/error-response';
import {
  PaginatedTransferResponse,
  TransferAggregateResponse,
  TransferResponse,
  TransferSummaryResponse,
} from './response/transfer-response';
import { FileContents, Operation } from '../openapi/operation';

/**
 * Maps a {@link TransferVerificationFailureReason} to the error message returned with HTTP 400.
 */
function verificationFailureMessage(reason: TransferVerificationFailureReason): string {
  switch (reason) {
    case 'MISSING_PARTY':
      return 'A transfer needs a sender, a receiver or both.';
    case 'SAME_PARTY':
      return 'A transfer cannot go from a user to that same user.';
    case 'INVALID_AMOUNT':
      return 'The amount must be a positive whole number of cents in the default currency.';
    case 'USER_NOT_FOUND':
      return 'The sender or receiver does not exist or is deleted.';
    case 'USER_TYPE_NOT_ALLOWED':
      return 'The sender or receiver is a user type that cannot hold money.';
    case 'DESCRIPTION_REQUIRED':
      return 'A transfer needs a description.';
    case 'DESCRIPTION_TOO_LONG':
      return `The description can be at most ${TRANSFER_DESCRIPTION_MAX_LENGTH} characters.`;
    case 'VAT_GROUP_NOT_FOUND':
      return 'The VAT group does not exist or is deleted.';
    case 'INVALID_CREATED_AT':
      return 'The creation date must be a valid date that is not in the future.';
  }
}

/**
 * Controller for the `transfers` module. Exposes CRUD over transfers, aggregate and per-category
 * summary endpoints used by treasurer dashboards, and a PDF receipt. Direct POST is reserved for
 * privileged users; most transfers are created indirectly by the domain that owns the movement
 * (deposits, payouts, fines, invoices, write-offs). See the {@link transfers | module page} for
 * the full list of back-references.
 */
export default class TransferController extends BaseController {
  private logger: Logger = log4js.getLogger('TransferController');

  /**
   * Creates a new transfer controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  public getPolicy(): Policy {
    return {
      '/aggregate': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Transfer', ['*']),
          handler: this.returnTransferAggregate.bind(this),
        },
      },
      '/summary': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Transfer', ['*']),
          handler: this.returnTransferSummary.bind(this),
        },
      },
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Transfer', ['*']),
          handler: this.returnAllTransfers.bind(this),
        },
        POST: {
          body: { schema: TransferRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Transfer', ['*']),
          handler: this.postTransfer.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await TransferController.getRelation(req), 'Transfer', ['*']),
          handler: this.returnTransfer.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', await TransferController.getRelation(req), 'Transfer', ['*']),
          handler: this.deleteTransfer.bind(this),
        },
      },
      '/:id(\\d+)/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await TransferController.getRelation(req), 'Transfer', ['*']),
          handler: this.getTransferPdf.bind(this),
        },
      },
    };
  }

  /**
   * Function to determine which credentials are needed to get transaction
   *        all if user is not connected to transaction
   *        own if user is connected to transaction
   *        organ if user is connected to transaction via organ
   * @param req
   * @return whether transaction is connected to used token
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const transfer = await new TransferService().getTransfer(parseInt(req.params.id, 10));
    if (!transfer) return 'all';
    const fromId = transfer.from != null ? transfer.from.id : undefined;
    const toId = transfer.to != null ? transfer.to.id : undefined;
    if (userTokenInOrgan(req, fromId) || userTokenInOrgan(req, toId)) return 'organ';
    if (transfer
      && (fromId === req.token.user.id
      || toId === req.token.user.id)) {
      return 'own';
    }
    return 'all';
  }

  @Operation({
    method: 'get',
    path: '/transfers/aggregate',
    operationId: 'getTransferAggregate',
    summary: 'Returns the aggregate (sum and count) of transfers matching the given filters',
    tag: 'transfers',
    query: {
      fromDate: z.string().optional().meta({ description: 'Start date for selected transfers (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transfers (exclusive)' }),
      fromId: z.int().optional().meta({ description: 'Filter transfers from this user ID' }),
      toId: z.int().optional().meta({ description: 'Filter transfers to this user ID' }),
      category: z.string().optional().meta({ description: 'Restrict to a specific transfer category: deposit, payoutRequest, sellerPayout, invoice, creditInvoice, fine, waivedFines, writeOff, terminalPayment, paymentRequest, inactiveAdministrativeCost' }),
    },
    responses: {
      200: [TransferAggregateResponse, 'Aggregate sum and count of matching transfers'],
      400: [TransferErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnTransferAggregate(req: RequestWithToken, res: Response<TransferAggregateResponse>): Promise<void> {
    this.logger.trace('transfer.get_aggregate');

    let filters;
    try {
      filters = parseGetTransferAggregateFilters(req);
    } catch (e) {
      sendError<TransferErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const { total, count } = await new TransferService().getTransferAggregate(filters);
      res.json({ total: total.toObject(), count });
    } catch (error) {
      this.logger.error('transfer.get_aggregate.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/transfers/summary',
    operationId: 'getTransferSummary',
    summary: 'Returns an aggregate breakdown of transfers for every category plus an overall total',
    tag: 'transfers',
    query: {
      fromDate: z.string().optional().meta({ description: 'Start date for selected transfers (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transfers (exclusive)' }),
      fromId: z.int().optional().meta({ description: 'Filter transfers from this user ID' }),
      toId: z.int().optional().meta({ description: 'Filter transfers to this user ID' }),
    },
    responses: {
      200: [TransferSummaryResponse, 'Per-category aggregate sums and counts'],
      400: [TransferErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnTransferSummary(req: RequestWithToken, res: Response<TransferSummaryResponse>): Promise<void> {
    this.logger.trace('transfer.get_summary');

    let filters;
    try {
      filters = parseGetTransferSummaryFilters(req);
    } catch (e) {
      sendError<TransferErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const summary = await new TransferService().getTransferSummary(filters);
      res.json({
        total: { total: summary.total.total.toObject(), count: summary.total.count },
        deposits: { total: summary.deposits.total.toObject(), count: summary.deposits.count },
        payoutRequests: { total: summary.payoutRequests.total.toObject(), count: summary.payoutRequests.count },
        sellerPayouts: { total: summary.sellerPayouts.total.toObject(), count: summary.sellerPayouts.count },
        invoices: { total: summary.invoices.total.toObject(), count: summary.invoices.count },
        creditInvoices: { total: summary.creditInvoices.total.toObject(), count: summary.creditInvoices.count },
        fines: { total: summary.fines.total.toObject(), count: summary.fines.count },
        waivedFines: { total: summary.waivedFines.total.toObject(), count: summary.waivedFines.count },
        writeOffs: { total: summary.writeOffs.total.toObject(), count: summary.writeOffs.count },
        inactiveAdministrativeCosts: { total: summary.inactiveAdministrativeCosts.total.toObject(), count: summary.inactiveAdministrativeCosts.count },
        terminalPayments: { total: summary.terminalPayments.total.toObject(), count: summary.terminalPayments.count },
        paymentRequests: { total: summary.paymentRequests.total.toObject(), count: summary.paymentRequests.count },
        manualCreations: { total: summary.manualCreations.total.toObject(), count: summary.manualCreations.count },
        manualDeletions: { total: summary.manualDeletions.total.toObject(), count: summary.manualDeletions.count },
      });
    } catch (error) {
      this.logger.error('transfer.get_summary.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/transfers',
    operationId: 'getAllTransfers',
    summary: 'Returns all existing transfers',
    tag: 'transfers',
    query: {
      fromDate: z.string().optional().meta({ description: 'Start date for selected transfers (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transfers (exclusive)' }),
      fromId: z.int().optional().meta({ description: 'Filter transfers from this user ID' }),
      toId: z.int().optional().meta({ description: 'Filter transfers to this user ID' }),
      category: z.string().optional().meta({ description: 'Restrict to a specific transfer category: deposit, payoutRequest, sellerPayout, invoice, creditInvoice, fine, waivedFines, writeOff, terminalPayment, paymentRequest, inactiveAdministrativeCost, manualCreation, manualDeletion' }),
      take: z.int().optional().meta({ description: 'How many transfers the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transfers should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedTransferResponse, 'All existing transfers'],
      400: [TransferErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllTransfers(req: RequestWithToken, res: Response<PaginatedTransferResponse>): Promise<void> {
    const { body } = req;
    this.logger.trace('transfer.list', { filters: body });

    let filters;
    let take;
    let skip;
    try {
      filters = parseGetTransferFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<TransferErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [transfers, count] = await new TransferService().getTransfers(filters, { take, skip });
      const records = transfers.map((t) => TransferService.asTransferResponse(t));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('transfer.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/transfers/{id}',
    operationId: 'getSingleTransfer',
    summary: 'Returns the requested transfer',
    tag: 'transfers',
    params: {
      id: z.int().meta({ description: 'The id of the transfer which should be returned' }),
    },
    responses: {
      200: [TransferResponse, 'The requested transfer entity'],
      404: [TransferErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnTransfer(req: RequestWithToken, res: Response<TransferResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('transfer.get', { id });
    try {
      const parsedId = parseInt(id, 10);
      const [transfers] = await new TransferService().getTransfers({ id: parsedId }, {});
      if (transfers.length > 0) {
        res.json(TransferService.asTransferResponse(transfers[0]));
      } else {
        sendError<TransferErrorResponse>(res, 404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
      }
    } catch (error) {
      this.logger.error('transfer.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/transfers',
    operationId: 'createTransfer',
    summary: 'Post a new transfer.',
    tag: 'transfers',
    body: { schema: TransferRequest, description: 'The transfer which should be created' },
    responses: {
      201: [TransferResponse, 'The created transfer entity'],
      400: [TransferErrorResponse, 'Validation error. A manual transfer needs at least one side, two different sides, members, organs, local users or invoice accounts as sides, a non-blank description and a `createdAt` that is not in the future.'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async postTransfer(req: RequestWithToken, res: Response<TransferResponse>) : Promise<void> {
    const request = req.body as TransferRequest;
    this.logger.trace('transfer.create', { request });

    try {
      const verification = await new TransferService().verifyTransferRequest(request);
      if (verification.valid === false) {
        sendError<TransferErrorResponse>(res, 400, verification.reason, verificationFailureMessage(verification.reason));
        return;
      }

      const transfer = await new TransferService().postTransfer(request, req.token.user);

      res.status(201).json(TransferService.asTransferResponse(transfer));
    } catch (error) {
      this.logger.error('transfer.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/transfers/{id}',
    operationId: 'deleteTransfer',
    summary: 'Deletes a transfer.',
    tag: 'transfers',
    params: {
      id: z.int().meta({ description: 'The id of the transfer which should be deleted' }),
    },
    responses: {
      204: 'Transfer successfully deleted',
      404: [TransferErrorResponse, 'Not found error'],
      409: [TransferErrorResponse, 'Cannot delete transfer because it is referenced by another entity (`TRANSFER_REFERENCED`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteTransfer(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('transfer.delete', { id });

    try {
      const transferId = parseInt(id);
      await new TransferService().deleteTransfer(transferId, req.token.user);

      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<TransferErrorResponse>(res, 404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
      } else if (error instanceof ConflictError) {
        sendError<TransferErrorResponse>(res, 409, 'TRANSFER_REFERENCED', 'Cannot delete transfer because it is referenced by another entity.');
      } else {
        this.logger.error('transfer.delete.failed', error);
        sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      }
    }
  }

  @Operation({
    method: 'get',
    path: '/transfers/{id}/pdf',
    operationId: 'getTransferPdf',
    summary: 'Get the PDF of the transfer',
    tag: 'transfers',
    params: {
      id: z.int().meta({ description: 'The transfer ID' }),
    },
    responses: {
      200: [FileContents, 'The requested pdf of the transfer', 'application/pdf'],
      400: [TransferErrorResponse, 'Transfer is decorated and has its own PDF service (`DECORATED_TRANSFER`)'],
      404: [TransferErrorResponse, 'Transfer not found (`TRANSFER_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [TransferErrorResponse, 'PDF Generator service failed (`PDF_SERVICE_FAILED`)'],
    },
  })
  public async getTransferPdf(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
    const { id } = req.params;
    const transferId = parseInt(id, 10);
    this.logger.trace('transfer.get_pdf', { id });

    try {
      const transfer = await new TransferService().getTransfer(transferId);
      if (!transfer) {
        sendError<TransferErrorResponse>(res, 404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
        return;
      }

      const pdf = await new TransferPdfService().pdf(transfer);
      const fileName = `transfer-${transfer.id}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(pdf);
    } catch (error: any) {
      if (error instanceof DecoratedTransferError) {
        sendError<TransferErrorResponse>(res, 400, 'DECORATED_TRANSFER', error.message);
        return;
      }
      if (error instanceof PdfError) {
        this.logger.error('transfer.get_pdf.failed', error);
        sendError<TransferErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      this.logger.error('transfer.get_pdf.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
