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
 * @module seller-payouts
 */

import { runWithLockedUsers } from '../helpers/lock-users';
import BaseController, { BaseControllerOptions } from './base-controller';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import SellerPayoutService, { parseSellerPayoutFilters } from '../service/seller-payout-service';
import { CreateSellerPayoutRequest, UpdateSellerPayoutRequest } from './request/seller-payout-request';
import User from '../entity/user/user';
import UserService from '../service/user-service';
import ReportService, { SalesReportService } from '../service/report-service';
import { PdfError } from '../errors';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { AppDataSource } from '../database/app-data-source';
import { PdfUrlResponse } from './response/simple-file-response';
import userTokenInOrgan from '../helpers/token-helper';
import SellerPayoutPdfService from '../service/pdf/seller-payout-pdf-service';
import { InternalServerErrorResponse, SellerPayoutErrorResponse, sendError } from './response/error-response';
import { asBoolean } from '../helpers/validators';

/**
 * Controller for the `/seller-payouts` endpoints in the
 * {@link seller-payouts | seller-payouts} module. The amount is snapshotted from
 * {@link internal/reports!SalesReportService | SalesReportService} at creation time, so
 * `GET /seller-payouts/<id>/report` re-runs the report live for drift detection and
 * `PATCH /seller-payouts/<id>` is the lever for reconciling once drift is found.
 *
 * Members of the requesting organ (Seller role) may read that organ's payouts, reports and
 * PDFs; creating, updating, deleting and forcing a PDF re-render require the `all` relation.
 */
export default class SellerPayoutController extends BaseController {
  private logger: Logger = log4js.getLogger('SellerPayoutController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await SellerPayoutController.getRelation(req), 'SellerPayout', ['*']),
          handler: this.returnAllSellerPayouts.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'SellerPayout', ['*']),
          handler: this.createSellerPayout.bind(this),
          body: { modelName: 'CreateSellerPayoutRequest' },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await SellerPayoutController.getRelation(req), 'SellerPayout', ['*']),
          handler: this.returnSingleSellerPayout.bind(this),
        },
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'SellerPayout', ['*']),
          handler: this.updateSellerPayout.bind(this),
          body: { modelName: 'UpdateSellerPayoutRequest' },
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'SellerPayout', ['*']),
          handler: this.deleteSellerPayout.bind(this),
        },
      },
      '/:id(\\d+)/report': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await SellerPayoutController.getRelation(req), 'SellerPayout', ['*']),
          handler: this.getSellerPayoutReport.bind(this),
        },
      },
      '/:id(\\d+)/report/pdf': {
        GET: {
          // Forcing re-renders a stored PDF, so only those who can see all seller payouts may do it.
          policy: async (req) => this.roleManager.can(req.token.roles, 'get',
            asBoolean(req.query.force) ? 'all' : await SellerPayoutController.getRelation(req), 'SellerPayout', ['*']),
          handler: this.getSellerPayoutReportPdf.bind(this),
        },
      },
    };
  }

  /**
   * GET /seller-payouts
   * @summary Return all seller payouts
   * @operationId getAllSellerPayouts
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} requestedById.query - Requested by user ID
   * @param {string} fromDate.query - Only return seller payouts whose endDate is after this date (exclusive)
   * @param {string} tillDate.query - Only return seller payouts whose startDate is before this date (exclusive)
   * @param {integer} take.query - Number of write-offs to return
   * @param {integer} skip.query - Number of write-offs to skip
   * @return {PaginatedSellerPayoutResponse} 200 - Requested seller payouts
   * @return {SellerPayoutErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllSellerPayouts(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('seller_payout.list');

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const filters = parseSellerPayoutFilters(req);
      const service = new SellerPayoutService();
      const [records, count] = await service.getSellerPayouts(filters, { take, skip });

      res.json(toResponse(records.map(SellerPayoutService.asSellerPayoutResponse), count, { take, skip }));
    } catch (error) {
      this.logger.error('seller_payout.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /seller-payouts/{id}
   * @summary Get a single seller payout
   * @operationId getSingleSellerPayout
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout that should be returned
   * @return {SellerPayoutResponse} 200 - Single seller payout with given ID
   * @return {SellerPayoutErrorResponse} 404 - Seller payout not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSingleSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('seller_payout.get', { id: req.params.id });

    try {
      const id = Number(req.params.id);
      const service = new SellerPayoutService();
      const [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId: id });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      res.json(SellerPayoutService.asSellerPayoutResponse(sellerPayout));
    } catch (error) {
      this.logger.error('seller_payout.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /seller-payouts/{id}/report
   * @summary Get a single seller payout's sales report
   * @operationId getSellerPayoutReport
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout that should be returned
   * @return {ReportResponse} 200 - The sales report that belongs to the given seller payout
   * @return {SellerPayoutErrorResponse} 404 - SellerPayout not found.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async getSellerPayoutReport(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('seller_payout.get_report', { id });

    try {
      const sellerPayoutId = Number(req.params.id);
      const service = new SellerPayoutService();
      const [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      const report = await new SalesReportService().getReport({
        forId: sellerPayout.requestedBy.id,
        fromDate: sellerPayout.startDate,
        tillDate: sellerPayout.endDate,
      });
      res.json(ReportService.reportToResponse(report));
    } catch (error) {
      this.logger.error('seller_payout.get_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /seller-payouts/{id}/report/pdf
   * @summary Get a single seller payout's sales report as PDF
   * @operationId getSellerPayoutReportPdf
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout that should be returned
   * @param {boolean} force.query - Force the generation of the PDF
   * @return {PdfUrlResponse} 200 - The requested report
   * @return {SellerPayoutErrorResponse} 404 - SellerPayout not found.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   * @return {SellerPayoutErrorResponse} 502 - PDF generation failed.
   */
  public async getSellerPayoutReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('seller_payout.get_report_pdf', { id });

    try {
      const sellerPayoutId = Number(req.params.id);
      const force = !!asBoolean(req.query.force);
      const service = new SellerPayoutService();
      const [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      const pdf = await new SellerPayoutPdfService().getOrCreate(sellerPayout, force);
      res.status(200).json({ pdf: pdf.downloadName } as PdfUrlResponse);
    } catch (error) {
      this.logger.error('seller_payout.get_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<SellerPayoutErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /seller-payouts
   * @summary Create a new seller payout
   * @operationId createSellerPayout
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {CreateSellerPayoutRequest} request.body.required - New seller payout
   * @return {SellerPayoutResponse} 200 - The created seller payout
   * @return {SellerPayoutErrorResponse} 400 - Validation error.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async createSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateSellerPayoutRequest;
    this.logger.trace('seller_payout.create', { request: body });

    try {
      const requestedBy = await User.findOne(UserService.getOptions({ id: body.requestedById }));
      if (!requestedBy) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'USER_NOT_FOUND', 'RequestedBy user not found.');
        return;
      }

      const startDate = new Date(body.startDate);
      if (isNaN(startDate.getTime())) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_DATE', 'StartDate is not a valid date.');
        return;
      }
      const endDate = new Date(body.endDate);
      if (isNaN(endDate.getTime())) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_DATE', 'EndDate is not a valid date.');
        return;
      }
      if (startDate.getTime() > endDate.getTime()) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_DATE_RANGE', 'EndDate cannot be before startDate.');
        return;
      }
      if (startDate > new Date()) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_DATE_RANGE', 'StartDate cannot be in the future.');
        return;
      }
      if (endDate > new Date()) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_DATE_RANGE', 'EndDate cannot be in the future.');
        return;
      }

      // Lock the seller so two payouts for overlapping windows cannot both pass the overlap check.
      const outcome = await runWithLockedUsers([requestedBy.id], async (manager) => {
        const service = new SellerPayoutService(manager);
        const [requestedByPayouts] = await service.getSellerPayouts({
          requestedById: requestedBy.id, fromDate: startDate, tillDate: endDate,
        });
        if (requestedByPayouts.length > 0) return { overlapping: requestedByPayouts };

        const created = await service.createSellerPayout({
          requestedById: requestedBy.id,
          startDate,
          endDate,
          reference: body.reference,
        });
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.SELLER_PAYOUT_CREATE,
          entityType: AuditEntityType.SELLER_PAYOUT,
          entityId: created.id,
          changes: { requestedById: requestedBy.id, amount: created.amount.toObject() },
        });
        return { payout: created };
      });
      if ('overlapping' in outcome) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'OVERLAPPING_WINDOW', `New seller payout time window overlaps with the time windows of SellerPayouts ${outcome.overlapping.map((r) => `"${r.id}"`).join(', ')}.`);
        return;
      }
      const { payout } = outcome;

      res.json(SellerPayoutService.asSellerPayoutResponse(payout));
    } catch (error) {
      this.logger.error('seller_payout.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /seller-payouts/{id}
   * @summary Update an existing seller payout
   * @operationId updateSellerPayout
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout that should be updated
   * @param {UpdateSellerPayoutRequest} request.body.required - Updated seller payout
   * @return {SellerPayoutResponse} 200 - The updated seller payout
   * @return {ValidationResponse} 400 - Validation error.
   * @return {SellerPayoutErrorResponse} 404 - Seller payout not found.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async updateSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdateSellerPayoutRequest;
    const { id } = req.params;
    this.logger.trace('seller_payout.update', { id, request: body });

    try {
      const sellerPayoutId = Number(req.params.id);
      const service = new SellerPayoutService();
      let [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId: sellerPayoutId });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      sellerPayout = await AppDataSource.manager.transaction(async (manager) => {
        const updated = await new SellerPayoutService(manager).updateSellerPayout(sellerPayoutId, body);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.SELLER_PAYOUT_UPDATE,
          entityType: AuditEntityType.SELLER_PAYOUT,
          entityId: sellerPayoutId,
          changes: AuditService.diff(
            { amount: sellerPayout.amount.toObject() },
            { amount: updated.amount.toObject() },
          ),
        });
        return updated;
      });

      res.json(SellerPayoutService.asSellerPayoutResponse(sellerPayout));
    } catch (error) {
      this.logger.error('seller_payout.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /seller-payouts/{id}
   * @summary Delete an existing seller payout
   * @operationId deleteSellerPayout
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout that should be updated
   * @return 204 - Success
   * @return {SellerPayoutErrorResponse} 404 - Seller payout not found.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async deleteSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('seller_payout.delete', { id });

    try {
      const sellerPayoutId = Number(req.params.id);
      const service = new SellerPayoutService();
      let [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId: sellerPayoutId });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      await AppDataSource.manager.transaction(async (manager) => {
        await new SellerPayoutService(manager).deleteSellerPayout(sellerPayoutId);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.SELLER_PAYOUT_DELETE,
          entityType: AuditEntityType.SELLER_PAYOUT,
          entityId: sellerPayoutId,
          changes: { amount: sellerPayout.amount.toObject(), reference: sellerPayout.reference },
        });
      });

      res.status(204).send();
    } catch (error) {
      this.logger.error('seller_payout.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Determine the caller's relation to the requested seller payout(s).
   * - `/:id` routes: 'organ' if the caller is a member of the payout's `requestedBy` organ.
   * - `GET /`: 'organ' if the list is filtered on `requestedById` and the caller is a member
   *   of that organ. An unfiltered list stays 'all'.
   * @return 'organ' or 'all'
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    if (req.params.id !== undefined) {
      const [[payout]] = await new SellerPayoutService().getSellerPayouts({ sellerPayoutId: Number(req.params.id) });
      if (payout && userTokenInOrgan(req, payout.requestedBy.id)) return 'organ';
      return 'all';
    }

    const requestedById = Number(req.query.requestedById);
    if (Number.isInteger(requestedById) && userTokenInOrgan(req, requestedById)) return 'organ';
    return 'all';
  }
}
