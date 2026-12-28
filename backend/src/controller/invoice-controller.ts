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
 * @module invoicing
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import InvoiceService, { InvoiceFilterParameters } from '../service/invoice-service';
import { parseInvoiceFilterParameters } from './request/filters/invoice-filters';
import TransactionService from '../service/transaction-service';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import {
  CreateInvoiceParams,
  CreateInvoiceRequest,
  UpdateInvoiceParams,
  UpdateInvoiceRequest,
} from './request/invoice-request';
import {
  createInvoiceRequestSpec,
  updateInvoiceRequestSpec,
  updateInvoiceUserRequestSpec,
} from './request/validators/invoice-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { asBoolean, asDate, asInvoiceState, asNumber, asReturnFileType } from '../helpers/validators';
import { ReturnFileType } from '../helpers/pdf';
import { sendPdfOrHtml } from '../helpers/express-pdf';
import { attachmentDisposition } from '../files/response';
import { UpdateInvoiceUserRequest } from './request/user-request';
import { ConflictError, InvalidInputError, InvalidStateTransitionError, NotFoundError, PdfError } from '../errors';
import { PdfVersionResponse } from './response/simple-file-response';
import { sendValidationError } from './response/validation-response';
import InvoicePdfService from '../service/pdf/invoice-pdf-service';
import {
  InternalServerErrorResponse,
  InvoiceErrorResponse,
  sendError,
} from './response/error-response';

export default class InvoiceController extends BaseController {
  private logger: Logger = log4js.getLogger('InvoiceController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register(
      'CreateInvoiceRequest',
      createInvoiceRequestSpec,
      async (req) => ({
        ...await InvoiceController.asCreateInvoiceParams(req),
        byId: InvoiceController.otherThanCaller(req),
      }),
    );
    globalAsyncValidatorRegistry.register('UpdateInvoiceRequest', updateInvoiceRequestSpec, (req) => ({
      ...req.body,
      invoiceId: parseInt(req.params.id, 10),
      state: asInvoiceState((req.body as UpdateInvoiceRequest).state),
      byId: InvoiceController.otherThanCaller(req),
    }));
    globalAsyncValidatorRegistry.register('UpdateInvoiceUserRequest', updateInvoiceUserRequestSpec);
  }

  /**
   * The `byId` of the request, or undefined when it is the caller. The token already proves that the
   * caller exists, and the specifications do not find the account of an API key.
   */
  private static otherThanCaller(req: RequestWithToken): number | undefined {
    const { byId } = req.body as { byId?: number };
    return byId === req.token.user.id ? undefined : byId;
  }

  /**
   * Completes a {@link CreateInvoiceRequest} with the invoice defaults of the recipient,
   * and with the requester as creator. The request may not be validated yet.
   */
  private static async asCreateInvoiceParams(req: RequestWithToken): Promise<CreateInvoiceParams> {
    const body = req.body as CreateInvoiceRequest;
    const defaults = typeof body.forId === 'number'
      ? await new InvoiceService().getDefaultInvoiceParams(body.forId)
      : undefined;
    return {
      ...defaults,
      ...body,
      byId: body.byId ?? req.token.user.id,
    };
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Invoice', ['*']),
          handler: this.getAllInvoices.bind(this),
        },
        POST: {
          body: { modelName: 'CreateInvoiceRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Invoice', ['*']),
          handler: this.createInvoice.bind(this),
        },
      },
      '/users/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Invoice', ['*']),
          handler: this.getSingleInvoiceUser.bind(this),
        },
        PUT : {
          body: { modelName: 'UpdateInvoiceUserRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Invoice', ['*']),
          handler: this.updateInvoiceUser.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Invoice', ['*']),
          handler: this.deleteInvoiceUser.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await InvoiceController.getRelation(req), 'Invoice', ['*']),
          handler: this.getSingleInvoice.bind(this),
        },
        PATCH: {
          body: { modelName: 'UpdateInvoiceRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Invoice', ['*']),
          handler: this.updateInvoice.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Invoice', ['*']),
          handler: this.deleteInvoice.bind(this),
        },
      },
      '/:id(\\d+)/pdf/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await InvoiceController.getRelation(req), 'Invoice', ['*']),
          handler: this.downloadInvoicePDF.bind(this),
        },
      },
      '/:id(\\d+)/pdfs': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await InvoiceController.getRelation(req), 'Invoice', ['*']),
          handler: this.getInvoicePdfs.bind(this),
        },
      },
      '/:id(\\d+)/pdfs/:pdfId(\\d+)/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await InvoiceController.getRelation(req), 'Invoice', ['*']),
          handler: this.downloadInvoicePdfVersion.bind(this),
        },
      },
      '/preview': {
        POST: {
          body: { modelName: 'CreateInvoiceRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Invoice', ['*']),
          handler: this.previewInvoice.bind(this),
        },
      },
      '/eligible-transactions': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Invoice', ['*']),
          handler: this.getEligibleTransactions.bind(this),
        },
      },
      '/drift': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Invoice', ['*']),
          handler: this.getDriftedInvoices.bind(this),
        },
      },
    };
  }

  /**
   * GET /invoices
   * @summary Returns all invoices in the system.
   * @operationId getAllInvoices
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} toId.query - Filter on Id of the debtor
   * @param {number} invoiceId.query - Filter on invoice ID
   * @param {Array<string|number>} status.query - enum:CREATED,SENT,PAID,DELETED - Filter based on Invoice State (OR relation)
   * @param {boolean} returnEntries.query - Boolean if invoice entries should be returned
   * @param {string} fromDate.query - Only return invoices with an invoice date from this date (inclusive)
   * @param {string} tillDate.query - Only return invoices with an invoice date before this date (exclusive)
   * @param {string} description.query - Filter invoices by description (partial match)
   * @param {string} search.query - Filter invoices by reference or description (partial match)
   * @param {integer} take.query - How many entries the endpoint should return
   * @param {integer} skip.query - How many entries should be skipped (for pagination)
   * @return {PaginatedInvoiceResponse} 200 - All existing invoices
   * @return {InvoiceErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllInvoices(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('invoice.list', { query: req.query });

    let take;
    let skip;
    let filters: InvoiceFilterParameters;
    try {
      const pagination = parseRequestPagination(req);
      filters = parseInvoiceFilterParameters(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<InvoiceErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [invoices, count] = await new InvoiceService().getPaginatedInvoices(
        filters, { take, skip },
      );

      const records = filters.returnInvoiceEntries
        ? invoices.map((i) => InvoiceService.asInvoiceResponse(i))
        : invoices.map((i) => InvoiceService.asBaseInvoiceResponse(i));

      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('invoice.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /invoices/{id}
   * @summary Returns a single invoice in the system.
   * @operationId getSingleInvoice
   * @param {integer} id.path.required - The id of the requested invoice
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {boolean} returnEntries.query -
   * Boolean if invoice entries should be returned, defaults to true.
   * @return {InvoiceResponse} 200 - All existing invoices
   * @return {InvoiceErrorResponse} 404 - Invoice not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleInvoice(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.get', { id });

    try {
      const returnInvoiceEntries = asBoolean(req.query.returnEntries) ?? true;

      const invoices = await new InvoiceService().getInvoices(
        { invoiceId, returnInvoiceEntries },
      );

      const invoice = invoices[0];
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Unknown invoice ID.');
        return;
      }
      const response = returnInvoiceEntries
        ? InvoiceService.asInvoiceResponse(invoice)
        : InvoiceService.asBaseInvoiceResponse(invoice);

      res.json(response);
    } catch (error) {
      this.logger.error('invoice.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /invoices
   * @summary Adds an invoice to the system.
   * @operationId createInvoice
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {CreateInvoiceRequest} request.body.required -
   * The invoice which should be created
   * @return {InvoiceResponse} 201 - The created invoice entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {InvoiceErrorResponse} 404 - Transaction not found (`TRANSACTION_NOT_FOUND`)
   * @return {InvoiceErrorResponse} 409 - Transaction already invoiced (`INVOICE_CONFLICT`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createInvoice(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateInvoiceRequest;
    this.logger.trace('invoice.create', { forId: body.forId, byId: body.byId });

    try {
      const params = await InvoiceController.asCreateInvoiceParams(req);
      const invoice = await new InvoiceService().createInvoice(params, req.token.user);
      res.status(201).json(InvoiceService.asInvoiceResponse(invoice));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendValidationError(res, [error.message]);
        return;
      }
      if (error instanceof NotFoundError) {
        sendError<InvoiceErrorResponse>(res, 404, 'TRANSACTION_NOT_FOUND', 'Transaction not found.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<InvoiceErrorResponse>(res, 409, 'INVOICE_CONFLICT', error.message);
        return;
      }
      this.logger.error('invoice.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /invoices/preview
   * @summary Compiles a draft invoice PDF without persisting anything.
   * @operationId previewInvoice
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {CreateInvoiceRequest} request.body.required - The invoice to preview
   * @param {string} fileType.query - enum:PDF,HTML - The output format (default PDF)
   * @returns {string} 200 - The compiled draft invoice - application/pdf
   * @return {ValidationResponse} 400 - Validation error
   * @return {InvoiceErrorResponse} 400 - Invalid file type
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {InvoiceErrorResponse} 502 - PDF Generator service failed
   */
  public async previewInvoice(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateInvoiceRequest;
    this.logger.trace('invoice.preview', { forId: body.forId });

    let fileType: ReturnFileType;
    try {
      fileType = asReturnFileType(req.query.fileType);
    } catch (e) {
      sendError<InvoiceErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const params = await InvoiceController.asCreateInvoiceParams(req);
      const invoice = await new InvoiceService().previewInvoice(params);
      const buffer = await new InvoicePdfService().output(invoice, fileType);
      sendPdfOrHtml(res, buffer, `invoice-preview-${params.reference || 'draft'}`, fileType);
    } catch (error) {
      this.logger.error('invoice.preview.failed', error);
      if (error instanceof PdfError) {
        sendError<InvoiceErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /invoices/{id}
   * @summary Updates an invoice in the system.
   * @operationId updateInvoice
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the invoice which should be updated
   * @param {UpdateInvoiceRequest} request.body.required -
   * The invoice update to process
   * @return {BaseInvoiceResponse} 200 - The updated invoice entity
   * @return {ValidationResponse} 400 - Validation error, including backward state changes
   * @return {InvoiceErrorResponse} 404 - Invoice not found (`INVOICE_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateInvoice(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdateInvoiceRequest;
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.update', { id, byId: body.byId, state: body.state });

    try {
      const params: UpdateInvoiceParams = {
        ...body,
        invoiceId,
        state: asInvoiceState(body.state),
        byId: body.byId ?? req.token.user.id,
      };

      const invoice = await new InvoiceService().updateInvoice(params, req.token.user);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }

      // Keep what was sent, even when nobody opens the PDF before the next change.
      await new InvoicePdfService().storeIssued(invoice);
      res.json(InvoiceService.asBaseInvoiceResponse(invoice));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendValidationError(res, [error.message]);
        return;
      }
      if (error instanceof NotFoundError) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }
      this.logger.error('invoice.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /invoices/{id}
   * @summary Deletes an invoice.
   * @operationId deleteInvoice
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the invoice which should be deleted
   * @return {InvoiceErrorResponse} 404 - Invoice not found
   * @return {InvoiceErrorResponse} 409 - The invoice is paid, already deleted, or its recipient is deleted (`INVOICE_CONFLICT`)
   * @return 204 - Deletion success
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteInvoice(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.delete', { id });

    try {
      const invoice = await new InvoiceService().deleteInvoice(invoiceId, req.token.user);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }
      await new InvoicePdfService().storeIssued(invoice);
      res.status(204).send();
    } catch (error) {
      if (error instanceof InvalidStateTransitionError) {
        sendError<InvoiceErrorResponse>(res, 409, 'INVOICE_CONFLICT', error.message);
        return;
      }
      this.logger.error('invoice.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /invoices/{id}/pdf/download
   * @summary Download an invoice pdf. A draft invoice is rendered live and not stored.
   * @operationId downloadInvoicePdf
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the invoice to download
   * @returns {string} 200 - The requested invoice PDF - application/pdf
   * @return {InvoiceErrorResponse} 404 - Invoice not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {InvoiceErrorResponse} 502 - PDF Generator service failed
   */
  public async downloadInvoicePDF(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.download_pdf', { id });

    try {
      const invoice = await new InvoiceService().getSingleInvoice(invoiceId, true);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }

      const data = await new InvoicePdfService().download(invoice);
      this.sendPdf(res, data, `invoice-${invoice.id}.pdf`);
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }
      this.logger.error('invoice.download_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<InvoiceErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /invoices/{id}/pdfs
   * @summary List the stored pdf versions of an invoice, newest first.
   * @operationId getInvoicePdfs
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the invoice to list the pdfs of
   * @return {Array<PdfVersionResponse>} 200 - The stored pdf versions
   * @return {InvoiceErrorResponse} 404 - Invoice not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getInvoicePdfs(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.get_pdfs', { id });

    try {
      const invoice = await new InvoiceService().getSingleInvoice(invoiceId, false);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }

      const versions = await new InvoicePdfService().getVersions(invoice.id);
      res.status(200).json(versions.map(InvoicePdfService.asPdfVersionResponse) as PdfVersionResponse[]);
    } catch (error) {
      this.logger.error('invoice.get_pdfs.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /invoices/{id}/pdfs/{pdfId}/download
   * @summary Download a stored pdf version of an invoice.
   * @operationId downloadInvoicePdfVersion
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the invoice
   * @param {integer} pdfId.path.required - The id of the stored pdf version
   * @returns {string} 200 - The requested invoice PDF - application/pdf
   * @return {InvoiceErrorResponse} 404 - Invoice not found or pdf not found (`PDF_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async downloadInvoicePdfVersion(req: RequestWithToken, res: Response): Promise<void> {
    const { id, pdfId } = req.params;
    const invoiceId = parseInt(id, 10);
    const versionId = parseInt(pdfId, 10);
    this.logger.trace('invoice.download_pdf_version', { id, pdfId });

    try {
      const invoice = await new InvoiceService().getSingleInvoice(invoiceId, false);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }

      const service = new InvoicePdfService();
      const pdf = await service.getVersion(invoice.id, versionId);
      if (!pdf) {
        sendError<InvoiceErrorResponse>(res, 404, 'PDF_NOT_FOUND', 'Invoice PDF not found.');
        return;
      }

      const data = await service.readVersion(pdf);
      this.sendPdf(res, data, `invoice-${invoice.id}-${pdf.id}.pdf`);
    } catch (error) {
      this.logger.error('invoice.download_pdf_version.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Write the headers and body of a PDF response.
   */
  private sendPdf(res: Response, data: Buffer, fileName: string): void {
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', attachmentDisposition(fileName));
    res.setHeader('Content-Length', data.byteLength.toString());
    res.status(200).send(data);
  }

  /**
   * DELETE /invoices/users/{id}
   * @summary Delete invoice user defaults.
   * @operationId deleteInvoiceUser
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the invoice user to delete.
   * @return {InvoiceErrorResponse} 404 - User or Invoice User not found
   * @return {InvoiceErrorResponse} 400 - User is not of type INVOICE or ORGAN
   * @return 204 - Success
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteInvoiceUser(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const userId = parseInt(id, 10);
    this.logger.trace('invoice_user.delete', { id });

    try {
      if (!(await new InvoiceService().deleteInvoiceUser(userId, req.token.user))) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_USER_NOT_FOUND', 'Invoice User not found.');
        return;
      }
      res.status(204).send();
    } catch (error) {
      if (this.sendInvoiceUserError(res, error)) return;
      this.logger.error('invoice_user.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /invoices/users/{id}
   * @summary Get invoice user defaults.
   * @operationId getSingleInvoiceUser
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the invoice user to return.
   * @return {InvoiceErrorResponse} 404 - Invoice User or User not found
   * @return {InvoiceErrorResponse} 400 - User is not of type INVOICE or ORGAN
   * @return {InvoiceUserResponse} 200 - The requested Invoice User
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleInvoiceUser(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const userId = parseInt(id, 10);
    this.logger.trace('invoice_user.get', { id });

    try {
      const invoiceUser = await new InvoiceService().getInvoiceUser(userId);
      if (!invoiceUser) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_USER_NOT_FOUND', 'Invoice User not found.');
        return;
      }

      res.status(200).json(InvoiceService.asInvoiceUserResponse(invoiceUser));
    } catch (error) {
      if (this.sendInvoiceUserError(res, error)) return;
      this.logger.error('invoice_user.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /invoices/users/{id}
   * @summary Update or create invoice user defaults.
   * @operationId putInvoiceUser
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} id.path.required - The id of the user to update
   * @param {UpdateInvoiceUserRequest} request.body.required - The invoice user which should be updated
   * @return {InvoiceErrorResponse} 404 - User not found
   * @return {InvoiceErrorResponse} 400 - User is not of type INVOICE or ORGAN
   * @return {InvoiceUserResponse} 200 - The updated / created Invoice User
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateInvoiceUser(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const body = req.body as UpdateInvoiceUserRequest;
    const userId = parseInt(id, 10);
    this.logger.trace('invoice_user.update', { id });

    try {
      const invoiceUser = await new InvoiceService().putInvoiceUser(userId, body, req.token.user);
      res.status(200).json(InvoiceService.asInvoiceUserResponse(invoiceUser));
    } catch (error) {
      if (this.sendInvoiceUserError(res, error)) return;
      this.logger.error('invoice_user.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /invoices/eligible-transactions
   * @summary Get eligible transactions for invoice creation.
   * @operationId getEligibleTransactions
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} forId.query.required - Filter on Id of the debtor
   * @param {string} fromDate.query.required - Start date for selected transactions (inclusive)
   * @param {string} tillDate.query - End date for selected transactions (exclusive)
   * @param {integer} take.query - How many transactions the endpoint should return
   * @param {integer} skip.query - How many transactions should be skipped (for pagination)
   * @return {PaginatedTransactionResponse} 200 - The eligible transactions
   * @return {InvoiceErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getEligibleTransactions(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('invoice.list_eligible_transactions', { query: req.query });

    let fromDate: Date;
    let tillDate: Date | undefined;
    let forId: number;
    let pagination;
    try {
      const parsedForId = asNumber(req.query.forId);
      const parsedFromDate = asDate(req.query.fromDate);
      if (parsedForId === undefined) throw new InvalidInputError('forId is required.');
      if (parsedFromDate === undefined) throw new InvalidInputError('fromDate is required.');
      forId = parsedForId;
      fromDate = parsedFromDate;
      tillDate = req.query.tillDate ? asDate(req.query.tillDate) : undefined;
      pagination = parseRequestPagination(req);
    } catch (e) {
      sendError<InvoiceErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [transactions, count] = await new InvoiceService().getEligibleTransactions({
        forId,
        fromDate,
        tillDate,
      }, pagination);
      const records = transactions.map((transaction) => TransactionService.asTransactionResponse(transaction, false));
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendError<InvoiceErrorResponse>(res, 400, 'INVALID_FILTER', error.message);
        return;
      }
      this.logger.error('invoice.list_eligible_transactions.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }


  /**
   * GET /invoices/drift
   * @summary Returns invoices with transfer amount drift: for active invoices transfer != row sum; for deleted invoices transfer != credit transfer.
   * @operationId getInvoiceDrift
   * @tags invoices - Operations of the invoice controller
   * @security JWT
   * @param {integer} take.query - How many entries the endpoint should return
   * @param {integer} skip.query - How many entries should be skipped (for pagination)
   * @return {PaginatedInvoiceDriftResponse} 200 - Paginated invoices with transfer amount drift
   * @return {InvoiceErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getDriftedInvoices(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('invoice.list_drifted');

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<InvoiceErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [results, count] = await new InvoiceService().getPaginatedDriftedInvoices({ take, skip });
      res.json(toResponse(
        results.map(InvoiceService.asInvoiceDriftResponse), count, { take, skip },
      ));
    } catch (error) {
      this.logger.error('invoice.list_drifted.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Answer the errors {@link InvoiceService.getInvoiceUser},
   * {@link InvoiceService.putInvoiceUser}, and {@link InvoiceService.deleteInvoiceUser}
   * throw for a user that cannot have invoice defaults.
   * @returns whether the error was answered.
   */
  private sendInvoiceUserError(res: Response, error: unknown): boolean {
    if (error instanceof NotFoundError) {
      sendError<InvoiceErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
      return true;
    }
    if (error instanceof InvalidInputError) {
      sendError<InvoiceErrorResponse>(res, 400, 'INVALID_USER_TYPE', error.message);
      return true;
    }
    return false;
  }

  /**
   * Determines which credentials are needed to get invoice.
   * A missing invoice counts as 'own', so a user with own-level permissions reaches
   * the handler and gets a 404 instead of a 403.
   * @param req - Request with invoice id as param
   * @returns whether invoice is connected to used token
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const invoice = await new InvoiceService().getSingleInvoice(parseInt(req.params.id, 10));
    if (!invoice) return 'own';
    if (invoice.to.id === req.token.user.id) return 'own';
    return 'all';
  }
}
