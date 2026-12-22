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

import BaseController, { BaseControllerOptions } from './base-controller';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import SellerPayoutService from '../service/seller-payout-service';
import { parseSellerPayoutFilters } from './request/filters/seller-payout-filters';
import { CreateSellerPayoutRequest, UpdateSellerPayoutRequest } from './request/seller-payout-request';
import ReportService, { SalesReportService } from '../service/report-service';
import { ConflictError, NotFoundError, PdfError } from '../errors';
import { PdfUrlResponse } from './response/simple-file-response';
import userTokenInOrgan from '../helpers/token-helper';
import SellerPayoutPdfService from '../service/pdf/seller-payout-pdf-service';
import { InternalServerErrorResponse, SellerPayoutErrorResponse, sendError } from './response/error-response';
import { asBoolean } from '../helpers/validators';
import { ReportResponse } from './response/report-response';
import { PaginatedSellerPayoutResponse, SellerPayoutResponse } from './response/seller-payout-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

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
          body: { schema: CreateSellerPayoutRequest },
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
          body: { schema: UpdateSellerPayoutRequest },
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

  @Operation({
    method: 'get',
    path: '/seller-payouts',
    operationId: 'getAllSellerPayouts',
    summary: 'Return all seller payouts',
    tag: 'sellerPayouts',
    query: {
      requestedById: z.int().optional().meta({ description: 'Requested by user ID' }),
      fromDate: z.string().optional().meta({ description: 'Only return seller payouts whose endDate is after this date (exclusive)' }),
      tillDate: z.string().optional().meta({ description: 'Only return seller payouts whose startDate is before this date (exclusive)' }),
      take: z.int().optional().meta({ description: 'Number of write-offs to return' }),
      skip: z.int().optional().meta({ description: 'Number of write-offs to skip' }),
    },
    responses: {
      200: [PaginatedSellerPayoutResponse, 'Requested seller payouts'],
      400: [SellerPayoutErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllSellerPayouts(req: RequestWithToken, res: Response<PaginatedSellerPayoutResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/seller-payouts/{id}',
    operationId: 'getSingleSellerPayout',
    summary: 'Get a single seller payout',
    tag: 'sellerPayouts',
    params: {
      id: z.int().meta({ description: 'ID of the seller payout that should be returned' }),
    },
    responses: {
      200: [SellerPayoutResponse, 'Single seller payout with given ID'],
      404: [SellerPayoutErrorResponse, 'Seller payout not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSingleSellerPayout(req: RequestWithToken, res: Response<SellerPayoutResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/seller-payouts/{id}/report',
    operationId: 'getSellerPayoutReport',
    summary: 'Get a single seller payout\'s sales report',
    tag: 'sellerPayouts',
    params: {
      id: z.int().meta({ description: 'ID of the seller payout that should be returned' }),
    },
    responses: {
      200: [ReportResponse, 'The sales report that belongs to the given seller payout'],
      404: [SellerPayoutErrorResponse, 'SellerPayout not found.'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
    },
  })
  public async getSellerPayoutReport(req: RequestWithToken, res: Response<ReportResponse>): Promise<void> {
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
      res.json(ReportService.asReportResponse(report));
    } catch (error) {
      this.logger.error('seller_payout.get_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/seller-payouts/{id}/report/pdf',
    operationId: 'getSellerPayoutReportPdf',
    summary: 'Get a single seller payout\'s sales report as PDF',
    tag: 'sellerPayouts',
    params: {
      id: z.int().meta({ description: 'ID of the seller payout that should be returned' }),
    },
    query: {
      force: z.boolean().optional().meta({ description: 'Force the generation of the PDF' }),
    },
    responses: {
      200: [PdfUrlResponse, 'The requested report'],
      404: [SellerPayoutErrorResponse, 'SellerPayout not found.'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
      502: [SellerPayoutErrorResponse, 'PDF generation failed.'],
    },
  })
  public async getSellerPayoutReportPdf(req: RequestWithToken, res: Response<PdfUrlResponse>): Promise<void> {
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
      res.status(200).json({ pdf: pdf.downloadName });
    } catch (error) {
      this.logger.error('seller_payout.get_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<SellerPayoutErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/seller-payouts',
    operationId: 'createSellerPayout',
    summary: 'Create a new seller payout',
    tag: 'sellerPayouts',
    body: { schema: CreateSellerPayoutRequest, description: 'New seller payout' },
    responses: {
      201: [SellerPayoutResponse, 'The created seller payout'],
      400: [SellerPayoutErrorResponse, 'Validation error.'],
      409: [SellerPayoutErrorResponse, 'The time window overlaps an existing seller payout (`OVERLAPPING_WINDOW`)'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
    },
  })
  public async createSellerPayout(req: RequestWithToken, res: Response<SellerPayoutResponse>): Promise<void> {
    const body = req.body as CreateSellerPayoutRequest;
    this.logger.trace('seller_payout.create', { request: body });

    try {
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

      const payout = await new SellerPayoutService().createSellerPayout({
        requestedById: body.requestedById,
        startDate,
        endDate,
        reference: body.reference,
      }, req.token.user);

      res.status(201).json(SellerPayoutService.asSellerPayoutResponse(payout));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'USER_NOT_FOUND', 'RequestedBy user not found.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<SellerPayoutErrorResponse>(res, 409, 'OVERLAPPING_WINDOW', error.message);
        return;
      }
      this.logger.error('seller_payout.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'patch',
    path: '/seller-payouts/{id}',
    operationId: 'updateSellerPayout',
    summary: 'Update an existing seller payout',
    tag: 'sellerPayouts',
    params: {
      id: z.int().meta({ description: 'ID of the seller payout that should be updated' }),
    },
    body: { schema: UpdateSellerPayoutRequest, description: 'Updated seller payout' },
    responses: {
      200: [SellerPayoutResponse, 'The updated seller payout'],
      400: [ValidationResponse, 'Validation error.'],
      404: [SellerPayoutErrorResponse, 'Seller payout not found.'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
    },
  })
  public async updateSellerPayout(req: RequestWithToken, res: Response<SellerPayoutResponse>): Promise<void> {
    const body = req.body as UpdateSellerPayoutRequest;
    const { id } = req.params;
    this.logger.trace('seller_payout.update', { id, request: body });

    try {
      const sellerPayout = await new SellerPayoutService().updateSellerPayout(Number(id), body, req.token.user);
      res.json(SellerPayoutService.asSellerPayoutResponse(sellerPayout));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }
      this.logger.error('seller_payout.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/seller-payouts/{id}',
    operationId: 'deleteSellerPayout',
    summary: 'Delete an existing seller payout',
    tag: 'sellerPayouts',
    params: {
      id: z.int().meta({ description: 'ID of the seller payout that should be updated' }),
    },
    responses: {
      204: 'Success',
      404: [SellerPayoutErrorResponse, 'Seller payout not found.'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
    },
  })
  public async deleteSellerPayout(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('seller_payout.delete', { id });

    try {
      await new SellerPayoutService().deleteSellerPayout(Number(id), req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }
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
