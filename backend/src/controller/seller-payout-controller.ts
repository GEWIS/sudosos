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
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import SellerPayoutService, { SellerPayoutFilterParameters, SellerPayoutWindow } from '../service/seller-payout-service';
import { parseSellerPayoutFilters, parseSellerPayoutWindow } from './request/filters/seller-payout-filters';
import { CreateSellerPayoutRequest, UpdateSellerPayoutRequest } from './request/seller-payout-request';
import { sellerPayoutRequestSpec } from './request/validators/seller-payout-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import {
  ConflictError, NotFoundError, PdfError, SellerPayoutNotAllowedError, TransferNotReversibleError,
} from '../errors';
import { PdfVersionResponse } from './response/simple-file-response';
import userTokenInOrgan from '../helpers/token-helper';
import SellerPayoutPdfService from '../service/pdf/seller-payout-pdf-service';
import { InternalServerErrorResponse, SellerPayoutErrorResponse, sendError } from './response/error-response';
import { attachmentDisposition } from '../files/response';
import { ReturnFileType } from '../helpers/pdf';
import { sendPdfOrHtml } from '../helpers/express-pdf';

/**
 * Controller for the `/seller-payouts` endpoints in the
 * {@link seller-payouts | seller-payouts} module. The amount is snapshotted from
 * {@link internal/reports!SalesReportService | SalesReportService} at creation time, so
 * `GET /seller-payouts/<id>/report` re-runs the report live for drift detection and
 * `PATCH /seller-payouts/<id>` is the lever for reconciling once drift is found.
 *
 * Members of the requesting organ (Seller role) may read that organ's payouts, reports and
 * PDFs; previewing, creating, updating and deleting require the `all` relation.
 */
export default class SellerPayoutController extends BaseController {
  private logger: Logger = log4js.getLogger('SellerPayoutController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register('CreateSellerPayoutRequest', sellerPayoutRequestSpec);
    globalAsyncValidatorRegistry.register('UpdateSellerPayoutRequest', sellerPayoutRequestSpec);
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
      '/preview': {
        GET: {
          policy: async (req) => await this.roleManager.can(req.token.roles, 'get', 'all', 'SellerPayout', ['*'])
            || this.roleManager.can(req.token.roles, 'create', 'all', 'SellerPayout', ['*']),
          handler: this.previewSellerPayout.bind(this),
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
          body: { modelName: 'UpdateSellerPayoutRequest', allowBlankTarget: true },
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
      '/:id(\\d+)/report/pdf/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await SellerPayoutController.getRelation(req), 'SellerPayout', ['*']),
          handler: this.downloadSellerPayoutReportPdf.bind(this),
        },
      },
      '/:id(\\d+)/report/pdfs': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await SellerPayoutController.getRelation(req), 'SellerPayout', ['*']),
          handler: this.getSellerPayoutReportPdfs.bind(this),
        },
      },
      '/:id(\\d+)/report/pdfs/:pdfId(\\d+)/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await SellerPayoutController.getRelation(req), 'SellerPayout', ['*']),
          handler: this.downloadSellerPayoutReportPdfVersion.bind(this),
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
   * @param {string} reference.query - Only return seller payouts whose reference contains this text
   * @param {boolean} reversed.query - Only return reversed (`true`) or active (`false`) seller payouts
   * @param {integer} take.query - Number of seller payouts to return
   * @param {integer} skip.query - Number of seller payouts to skip
   * @return {PaginatedSellerPayoutResponse} 200 - Requested seller payouts
   * @return {SellerPayoutErrorResponse} 400 - A filter or pagination parameter is invalid, or `fromDate` is after `tillDate` (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllSellerPayouts(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('seller_payout.list');

    let filters: SellerPayoutFilterParameters;
    let take;
    let skip;
    try {
      filters = parseSellerPayoutFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const service = new SellerPayoutService();
      const [records, count] = await service.getSellerPayouts(filters, { take, skip });

      res.json(toResponse(records.map(SellerPayoutService.asSellerPayoutResponse), count, { take, skip }));
    } catch (error) {
      this.logger.error('seller_payout.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /seller-payouts/preview
   * @summary Preview the sales a new seller payout would settle, in total and per day. Creates nothing.
   * @operationId previewSellerPayout
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} requestedById.query.required - The seller to preview the payout of
   * @param {string} startDate.query.required - Start of the window (inclusive)
   * @param {string} endDate.query.required - End of the window (exclusive), which may be in the future
   * @return {SellerPayoutPreviewResponse} 200 - The sales report of the window, and the days with sales
   * @return {SellerPayoutErrorResponse} 400 - A parameter is missing or invalid (`INVALID_FILTER`), the window is empty (`INVALID_DATE_RANGE`), the seller does not exist or is deleted (`USER_NOT_FOUND`), or the seller is not an organ (`INVALID_USER_TYPE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async previewSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('seller_payout.preview', { query: req.query });

    let window: SellerPayoutWindow;
    try {
      window = parseSellerPayoutWindow(req);
    } catch (e) {
      sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }
    if (window.startDate >= window.endDate) {
      sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_DATE_RANGE', 'EndDate must be after startDate.');
      return;
    }

    try {
      const preview = await new SellerPayoutService().previewSellerPayout(window);
      res.json(SellerPayoutService.asSellerPayoutPreviewResponse(preview));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'USER_NOT_FOUND', 'RequestedBy user not found.');
        return;
      }
      if (error instanceof SellerPayoutNotAllowedError) {
        sendError<SellerPayoutErrorResponse>(res, 400, error.code, error.message);
        return;
      }
      this.logger.error('seller_payout.preview.failed', error);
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
   * @summary Get the live sales report over the window of a seller payout, and the totals of the sales it paid out
   * @operationId getSellerPayoutReport
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout whose report should be returned
   * @return {SellerPayoutReportResponse} 200 - The sales report that belongs to the given seller payout
   * @return {SellerPayoutErrorResponse} 404 - SellerPayout not found.
   * @return {SellerPayoutErrorResponse} 409 - The seller payout is reversed, so it has no sales anymore (`SELLER_PAYOUT_REVERSED`)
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

      const report = await service.getSellerPayoutReport(sellerPayout);
      res.json(SellerPayoutService.asSellerPayoutReportResponse(report));
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<SellerPayoutErrorResponse>(res, 409, 'SELLER_PAYOUT_REVERSED', error.message);
        return;
      }
      this.logger.error('seller_payout.get_report.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /seller-payouts/{id}/report/pdf/download
   * @summary Download the current pdf of a seller payout report.
   * @operationId downloadSellerPayoutReportPdf
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout whose report should be returned
   * @returns {string} 200 - The requested seller payout report PDF - application/pdf
   * @return {SellerPayoutErrorResponse} 404 - SellerPayout not found.
   * @return {SellerPayoutErrorResponse} 409 - The seller payout was reversed before it got a PDF (`SELLER_PAYOUT_REVERSED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   * @return {SellerPayoutErrorResponse} 502 - PDF generation failed.
   */
  public async downloadSellerPayoutReportPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('seller_payout.download_report_pdf', { id });

    try {
      const sellerPayoutId = Number(req.params.id);
      const service = new SellerPayoutService();
      const [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      const data = await new SellerPayoutPdfService().download(sellerPayout);
      sendPdfOrHtml(res, data, `seller-payout-${sellerPayoutId}`, ReturnFileType.PDF);
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<SellerPayoutErrorResponse>(res, 409, 'SELLER_PAYOUT_REVERSED', error.message);
        return;
      }
      this.logger.error('seller_payout.download_report_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<SellerPayoutErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /seller-payouts/{id}/report/pdfs
   * @summary List the stored pdf versions of a seller payout report, newest first.
   * @operationId getSellerPayoutReportPdfs
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - The id of the seller payout to list the pdfs of
   * @return {Array<PdfVersionResponse>} 200 - The stored pdf versions
   * @return {SellerPayoutErrorResponse} 404 - SellerPayout not found.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async getSellerPayoutReportPdfs(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('seller_payout.get_report_pdfs', { id });

    try {
      const sellerPayoutId = Number(id);
      const service = new SellerPayoutService();
      const [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      const versions = await new SellerPayoutPdfService().getVersions(sellerPayoutId);
      res.status(200).json(versions.map(SellerPayoutPdfService.asPdfVersionResponse) as PdfVersionResponse[]);
    } catch (error) {
      this.logger.error('seller_payout.get_report_pdfs.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /seller-payouts/{id}/report/pdfs/{pdfId}/download
   * @summary Download a stored pdf version of a seller payout report.
   * @operationId downloadSellerPayoutReportPdfVersion
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - The id of the seller payout
   * @param {integer} pdfId.path.required - The id of the stored pdf version
   * @returns {string} 200 - The requested seller payout report PDF - application/pdf
   * @return {SellerPayoutErrorResponse} 404 - SellerPayout not found or pdf not found (`PDF_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async downloadSellerPayoutReportPdfVersion(req: RequestWithToken, res: Response): Promise<void> {
    const { id, pdfId } = req.params;
    const sellerPayoutId = Number(id);
    const versionId = Number(pdfId);
    this.logger.trace('seller_payout.download_report_pdf_version', { id, pdfId });

    try {
      const service = new SellerPayoutService();
      const [[sellerPayout]] = await service.getSellerPayouts({ sellerPayoutId });
      if (!sellerPayout) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }

      const pdfService = new SellerPayoutPdfService();
      const pdf = await pdfService.getVersion(sellerPayoutId, versionId);
      if (!pdf) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'PDF_NOT_FOUND', 'Seller Payout PDF not found.');
        return;
      }

      const data = await pdfService.readVersion(pdf);
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', attachmentDisposition(`seller-payout-${sellerPayoutId}-${pdf.id}.pdf`));
      res.setHeader('Content-Length', data.byteLength.toString());
      res.status(200).send(data);
    } catch (error) {
      this.logger.error('seller_payout.download_report_pdf_version.failed', error);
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
   * @return {SellerPayoutResponse} 201 - The created seller payout
   * @return {ValidationResponse|SellerPayoutErrorResponse} 400 - Validation error, the seller does not exist or is deleted (`USER_NOT_FOUND`) or is not an organ (`INVALID_USER_TYPE`), a date is invalid (`INVALID_DATE`), the window is empty, reversed or in the future (`INVALID_DATE_RANGE`), or it has no sales (`EMPTY_WINDOW`)
   * @return {SellerPayoutErrorResponse} 409 - The time window overlaps an existing seller payout (`OVERLAPPING_WINDOW`)
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async createSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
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
      if (startDate.getTime() >= endDate.getTime()) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'INVALID_DATE_RANGE', 'EndDate must be after startDate.');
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
      await new SellerPayoutPdfService().storeIssued(payout);

      res.status(201).json(SellerPayoutService.asSellerPayoutResponse(payout));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<SellerPayoutErrorResponse>(res, 400, 'USER_NOT_FOUND', 'RequestedBy user not found.');
        return;
      }
      if (error instanceof SellerPayoutNotAllowedError) {
        sendError<SellerPayoutErrorResponse>(res, 400, error.code, error.message);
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

  /**
   * PATCH /seller-payouts/{id}
   * @summary Reconcile a seller payout, and optionally change its reference. Sales in the window that are not paid
   * out yet are added to the payout, and the amount becomes the total of its sales.
   * @operationId updateSellerPayout
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout that should be updated
   * @param {UpdateSellerPayoutRequest} request.body.required - Updated seller payout
   * @return {SellerPayoutResponse} 200 - The updated seller payout
   * @return {ValidationResponse|SellerPayoutErrorResponse} 400 - Validation error, or the payout has no sales (`EMPTY_WINDOW`)
   * @return {SellerPayoutErrorResponse} 404 - Seller payout not found.
   * @return {SellerPayoutErrorResponse} 409 - The seller payout is reversed (`SELLER_PAYOUT_REVERSED`), or its seller is deleted (`USER_DELETED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async updateSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdateSellerPayoutRequest;
    const { id } = req.params;
    this.logger.trace('seller_payout.update', { id, request: body });

    try {
      const sellerPayout = await new SellerPayoutService().updateSellerPayout(Number(id), body, req.token.user);
      await new SellerPayoutPdfService().storeIssued(sellerPayout);
      res.json(SellerPayoutService.asSellerPayoutResponse(sellerPayout));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<SellerPayoutErrorResponse>(res, 404, 'SELLER_PAYOUT_NOT_FOUND', 'Seller Payout not found.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<SellerPayoutErrorResponse>(res, 409, 'SELLER_PAYOUT_REVERSED', error.message);
        return;
      }
      if (error instanceof SellerPayoutNotAllowedError) {
        sendError<SellerPayoutErrorResponse>(res, error.code === 'USER_DELETED' ? 409 : 400, error.code, error.message);
        return;
      }
      this.logger.error('seller_payout.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /seller-payouts/{id}
   * @summary Undo a seller payout. The payout is kept, and a transfer that returns the money to the seller is added.
   * @operationId deleteSellerPayout
   * @tags sellerPayouts - Operations of the seller payout controller
   * @security JWT
   * @param {integer} id.path.required - ID of the seller payout that should be undone
   * @return 204 - Success
   * @return {SellerPayoutErrorResponse} 404 - Seller payout not found.
   * @return {SellerPayoutErrorResponse} 409 - The seller payout is already reversed (`SELLER_PAYOUT_REVERSED`), or its seller is deleted (`USER_DELETED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async deleteSellerPayout(req: RequestWithToken, res: Response): Promise<void> {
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
      if (error instanceof ConflictError) {
        sendError<SellerPayoutErrorResponse>(res, 409, 'SELLER_PAYOUT_REVERSED', error.message);
        return;
      }
      if (error instanceof TransferNotReversibleError && error.code === 'USER_DELETED') {
        sendError<SellerPayoutErrorResponse>(res, 409, 'USER_DELETED', 'The seller is deleted.');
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
   * @returns 'organ' or 'all'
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
