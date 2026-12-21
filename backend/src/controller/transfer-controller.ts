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
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TransferService, {
  parseGetTransferAggregateFilters,
  parseGetTransferFilters,
  parseGetTransferSummaryFilters,
  TRANSFER_DESCRIPTION_MAX_LENGTH,
  TransferVerificationFailureReason,
} from '../service/transfer-service';
import TransferRequest from './request/transfer-request';
import Transfer from '../entity/transactions/transfer';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import userTokenInOrgan from '../helpers/token-helper';
import { ConflictError, NotFoundError, PdfError } from '../errors';
import TransferPdfService from '../service/pdf/transfer-pdf-service';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { InternalServerErrorResponse, TransferErrorResponse, sendError } from './response/error-response';
import { AppDataSource } from '../database/app-data-source';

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
          body: { modelName: 'TransferRequest' },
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
    const transfer = await Transfer.findOne({ where: { id: parseInt(req.params.id, 10) }, relations: {
      to: true,
      from: true,
    } });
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

  /**
   * GET /transfers/aggregate
   * @summary Returns the aggregate (sum and count) of transfers matching the given filters
   * @operationId getTransferAggregate
   * @tags transfers - Operations of transfer controller
   * @security JWT
   * @param {string} fromDate.query - Start date for selected transfers (inclusive)
   * @param {string} tillDate.query - End date for selected transfers (exclusive)
   * @param {integer} fromId.query - Filter transfers from this user ID
   * @param {integer} toId.query - Filter transfers to this user ID
   * @param {string} category.query - Restrict to a specific transfer category: deposit, payoutRequest, sellerPayout, invoice, creditInvoice, fine, waivedFines, writeOff, terminalPayment, paymentRequest, inactiveAdministrativeCost
   * @return {TransferAggregateResponse} 200 - Aggregate sum and count of matching transfers
   * @return {TransferErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnTransferAggregate(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /transfers/summary
   * @summary Returns an aggregate breakdown of transfers for every category plus an overall total
   * @operationId getTransferSummary
   * @tags transfers - Operations of transfer controller
   * @security JWT
   * @param {string} fromDate.query - Start date for selected transfers (inclusive)
   * @param {string} tillDate.query - End date for selected transfers (exclusive)
   * @param {integer} fromId.query - Filter transfers from this user ID
   * @param {integer} toId.query - Filter transfers to this user ID
   * @return {TransferSummaryResponse} 200 - Per-category aggregate sums and counts
   * @return {TransferErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnTransferSummary(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /transfers
   * @summary Returns all existing transfers
   * @operationId getAllTransfers
   * @tags transfers - Operations of transfer controller
   * @security JWT
   * @param {string} fromDate.query - Start date for selected transfers (inclusive)
   * @param {string} tillDate.query - End date for selected transfers (exclusive)
   * @param {integer} fromId.query - Filter transfers from this user ID
   * @param {integer} toId.query - Filter transfers to this user ID
   * @param {string} category.query - Restrict to a specific transfer category: deposit, payoutRequest, sellerPayout, invoice, creditInvoice, fine, waivedFines, writeOff, terminalPayment, paymentRequest, inactiveAdministrativeCost, manualCreation, manualDeletion
   * @param {integer} take.query - How many transfers the endpoint should return
   * @param {integer} skip.query - How many transfers should be skipped (for pagination)
   * @return {PaginatedTransferResponse} 200 - All existing transfers
   * @return {TransferErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllTransfers(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /transfers/{id}
   * @summary Returns the requested transfer
   * @operationId getSingleTransfer
   * @tags transfers - Operations of transfer controller
   * @param {integer} id.path.required - The id of the transfer which should be returned
   * @security JWT
   * @return {TransferResponse} 200 - The requested transfer entity
   * @return {TransferErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnTransfer(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * POST /transfers
   * @summary Post a new transfer.
   * @operationId createTransfer
   * @tags transfers - Operations of transfer controller
   * @param {TransferRequest} request.body.required
   * - The transfer which should be created
   * @security JWT
   * @return {TransferResponse} 200 - The created transfer entity
   * @return {TransferErrorResponse} 400 - Validation error. A manual transfer needs at least one side,
   * two different sides, members, organs, local users or invoice accounts as sides, a non-blank description
   * and a `createdAt` that is not in the future.
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async postTransfer(req: RequestWithToken, res: Response) : Promise<void> {
    const request = req.body as TransferRequest;
    this.logger.trace('transfer.create', { request });

    try {
      const verification = await new TransferService().verifyTransferRequest(request);
      if (verification.valid === false) {
        sendError<TransferErrorResponse>(res, 400, verification.reason, verificationFailureMessage(verification.reason));
        return;
      }

      // Mutation and audit entry commit together: a failed audit write rolls back the
      // transfer instead of leaving a committed transfer with no matching row.
      const transfer = await AppDataSource.manager.transaction(async (manager) => {
        const created = await new TransferService(manager).postTransfer(request);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.TRANSFER_CREATE,
          entityType: AuditEntityType.TRANSFER,
          entityId: created.id,
          changes: {
            fromId: request.fromId,
            toId: request.toId,
            amount: request.amount,
            description: created.description,
            vatId: request.vatId ?? null,
            createdAt: request.createdAt ?? null,
          },
        });
        return created;
      });

      res.json(TransferService.asTransferResponse(transfer));
    } catch (error) {
      this.logger.error('transfer.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
     * DELETE /transfers/{id}
     * @summary Deletes a transfer.
     * @operationId deleteTransfer
     * @tags transfers - Operations of transfer controller
     * @param {integer} id.path.required - The id of the transfer which should be deleted
     * @security JWT
     * @return 204 - Transfer successfully deleted
     * @return {TransferErrorResponse} 400 - Cannot delete transfer because it is referenced by another entity
     * @return {TransferErrorResponse} 404 - Not found error
     * @return {InternalServerErrorResponse} 500 - Internal server error
     */
  public async deleteTransfer(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('transfer.delete', { id });

    try {
      const transferId = parseInt(id);
      await AppDataSource.manager.transaction(async (manager) => {
        const deleted = await new TransferService(manager).deleteTransfer(transferId);
        // The transfer row is gone after this, so keep what it was on the entry.
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.TRANSFER_DELETE,
          entityType: AuditEntityType.TRANSFER,
          entityId: transferId,
          changes: {
            fromId: deleted.from?.id,
            toId: deleted.to?.id,
            amount: deleted.amountInclVat.toObject(),
            description: deleted.description,
          },
        });
      });

      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<TransferErrorResponse>(res, 404, 'TRANSFER_NOT_FOUND', 'Transfer not found.');
      } else if (error instanceof ConflictError) {
        sendError<TransferErrorResponse>(res, 400, 'TRANSFER_REFERENCED', 'Cannot delete transfer because it is referenced by another entity.');
      } else {
        this.logger.error('transfer.delete.failed', error);
        sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      }
    }
  }

  /**
   * GET /transfers/{id}/pdf
   * @summary Get the PDF of the transfer
   * @operationId getTransferPdf
   * @tags transfers - Operations of the transfer controller
   * @param {integer} id.path.required - The transfer ID
   * @security JWT
   * @returns {string} 200 - The requested pdf of the transfer - application/pdf
   * @return {TransferErrorResponse} 400 - Transfer is decorated and has its own PDF service
   * @return {TransferErrorResponse} 404 - Transfer not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getTransferPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const transferId = parseInt(id, 10);
    this.logger.trace('transfer.get_pdf', { id });

    try {
      const transfer = await Transfer.findOne({
        where: { id: transferId },
      });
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
      if (error instanceof PdfError) {
        sendError<TransferErrorResponse>(res, 400, 'PDF_GENERATION_FAILED', error.message);
        return;
      }
      this.logger.error('transfer.get_pdf.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
