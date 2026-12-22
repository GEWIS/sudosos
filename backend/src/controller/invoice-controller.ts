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
 * This is the page of invoice controller.
 *
 * @module invoicing
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { z } from 'zod';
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
import { PdfUrlResponse } from './response/simple-file-response';
import { sendValidationError, ValidationResponse } from './response/validation-response';
import InvoicePdfService from '../service/pdf/invoice-pdf-service';
import {
  InternalServerErrorResponse,
  InvoiceErrorResponse,
  sendError,
} from './response/error-response';
import {
  BaseInvoiceResponse,
  InvoiceResponse,
  InvoiceResponseTypes,
  PaginatedInvoiceDriftResponse,
  PaginatedInvoiceResponse,
} from './response/invoice-response';
import { PaginatedTransactionResponse } from './response/transaction-response';
import { InvoiceUserResponse } from './response/user-response';
import { FileContents, Operation } from '../openapi/operation';

/**
 * The Invoice controller.
 */
export default class InvoiceController extends BaseController {
  private logger: Logger = log4js.getLogger('InvoiceController');

  /**
    * Creates a new Invoice controller instance.
    * @param options - The options passed to the base controller.
    */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register(CreateInvoiceRequest, createInvoiceRequestSpec, async (req) => {
      const body = req.body as CreateInvoiceRequest;
      const defaults = typeof body.forId === 'number'
        ? await new InvoiceService().getDefaultInvoiceParams(body.forId)
        : undefined;
      return {
        ...defaults,
        ...body,
        byId: body.byId ?? req.token.user.id,
      };
    });
    globalAsyncValidatorRegistry.register(UpdateInvoiceRequest, updateInvoiceRequestSpec, (req) => ({
      ...req.body,
      invoiceId: parseInt(req.params.id, 10),
      state: asInvoiceState((req.body as UpdateInvoiceRequest).state),
      byId: (req.body as UpdateInvoiceRequest).byId ?? req.token.user.id,
    }));
    globalAsyncValidatorRegistry.register(UpdateInvoiceUserRequest, updateInvoiceUserRequestSpec);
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
          body: { schema: CreateInvoiceRequest },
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
          body: { schema: UpdateInvoiceUserRequest },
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
          body: { schema: UpdateInvoiceRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Invoice', ['*']),
          handler: this.updateInvoice.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Invoice', ['*']),
          handler: this.deleteInvoice.bind(this),
        },
      },
      '/:id(\\d+)/pdf': {
        GET: {
          // Forcing re-renders a frozen PDF, so only those who can see all invoices may do it.
          policy: async (req) => this.roleManager.can(req.token.roles, 'get',
            asBoolean(req.query.force) ? 'all' : await InvoiceController.getRelation(req), 'Invoice', ['*']),
          handler: this.getInvoicePDF.bind(this),
        },
      },
      '/:id(\\d+)/pdf/download': {
        GET: {
          // Forcing re-renders a frozen PDF, so only those who can see all invoices may do it.
          policy: async (req) => this.roleManager.can(req.token.roles, 'get',
            asBoolean(req.query.force) ? 'all' : await InvoiceController.getRelation(req), 'Invoice', ['*']),
          handler: this.downloadInvoicePDF.bind(this),
        },
      },
      '/preview': {
        POST: {
          body: { schema: CreateInvoiceRequest },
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

  @Operation({
    method: 'get',
    path: '/invoices',
    operationId: 'getAllInvoices',
    summary: 'Returns all invoices in the system.',
    tag: 'invoices',
    query: {
      toId: z.int().optional().meta({ description: 'Filter on Id of the debtor' }),
      invoiceId: z.number().optional().meta({ description: 'Filter on invoice ID' }),
      status: z.array(z.enum(['CREATED', 'SENT', 'PAID', 'DELETED'])).optional().meta({ description: 'Filter based on Invoice State (OR relation)' }),
      returnEntries: z.boolean().optional().meta({ description: 'Boolean if invoice entries should be returned' }),
      fromDate: z.string().optional().meta({ description: 'Only return invoices with an invoice date from this date (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'Only return invoices with an invoice date before this date (exclusive)' }),
      description: z.string().optional().meta({ description: 'Filter invoices by description (partial match)' }),
      search: z.string().optional().meta({ description: 'Filter invoices by reference or description (partial match)' }),
      take: z.int().optional().meta({ description: 'How many entries the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many entries should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedInvoiceResponse, 'All existing invoices'],
      400: [InvoiceErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllInvoices(req: RequestWithToken, res: Response<PaginatedInvoiceResponse>): Promise<void> {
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

    // Handle request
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

  @Operation({
    method: 'get',
    path: '/invoices/{id}',
    operationId: 'getSingleInvoice',
    summary: 'Returns a single invoice in the system.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the requested invoice' }),
    },
    query: {
      returnEntries: z.boolean().optional().meta({ description: 'Boolean if invoice entries should be returned, defaults to true.' }),
    },
    responses: {
      200: [InvoiceResponseTypes, 'All existing invoices'],
      404: [InvoiceErrorResponse, 'Invoice not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleInvoice(req: RequestWithToken, res: Response<InvoiceResponseTypes>): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.get', { id });

    // Handle request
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

  @Operation({
    method: 'post',
    path: '/invoices',
    operationId: 'createInvoice',
    summary: 'Adds an invoice to the system.',
    tag: 'invoices',
    body: { schema: CreateInvoiceRequest, description: 'The invoice which should be created' },
    responses: {
      201: [InvoiceResponse, 'The created invoice entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [InvoiceErrorResponse, 'Transaction not found (`TRANSACTION_NOT_FOUND`)'],
      409: [InvoiceErrorResponse, 'Transaction already invoiced (`INVOICE_CONFLICT`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createInvoice(req: RequestWithToken, res: Response<InvoiceResponse>): Promise<void> {
    const body = req.body as CreateInvoiceRequest;
    this.logger.trace('invoice.create', { forId: body.forId, byId: body.byId });

    // handle request
    try {
      const userDefinedDefaults = await new InvoiceService().getDefaultInvoiceParams(body.forId);

      // If no byId is provided we use the token user id.
      const params: CreateInvoiceParams = {
        ...userDefinedDefaults,
        ...body,
        byId: body.byId ?? req.token.user.id,
      };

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

  @Operation({
    method: 'post',
    path: '/invoices/preview',
    operationId: 'previewInvoice',
    summary: 'Compiles a draft invoice PDF without persisting anything.',
    tag: 'invoices',
    query: {
      fileType: z.enum(['PDF', 'HTML']).optional().meta({ description: 'The output format (default PDF)' }),
    },
    body: { schema: CreateInvoiceRequest, description: 'The invoice to preview' },
    responses: {
      200: [FileContents, 'The compiled draft invoice', 'application/pdf'],
      400: [InvoiceErrorResponse, 'Invalid file type'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [InvoiceErrorResponse, 'PDF Generator service failed'],
    },
  })
  public async previewInvoice(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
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
      const userDefinedDefaults = await new InvoiceService().getDefaultInvoiceParams(body.forId);
      const params: CreateInvoiceParams = {
        ...userDefinedDefaults,
        ...body,
        byId: body.byId ?? req.token.user.id,
        description: body.description ?? '',
      };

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

  @Operation({
    method: 'patch',
    path: '/invoices/{id}',
    operationId: 'updateInvoice',
    summary: 'Updates an invoice in the system.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the invoice which should be updated' }),
    },
    body: { schema: UpdateInvoiceRequest, description: 'The invoice update to process' },
    responses: {
      200: [BaseInvoiceResponse, 'The updated invoice entity'],
      400: [ValidationResponse, 'Validation error, including backward state changes'],
      404: [InvoiceErrorResponse, 'Invoice not found (`INVOICE_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateInvoice(req: RequestWithToken, res: Response<BaseInvoiceResponse>): Promise<void> {
    const body = req.body as UpdateInvoiceRequest;
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.update', { id, byId: body.byId, state: body.state });

    try {
      // Default byId to token user id.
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

  @Operation({
    method: 'delete',
    path: '/invoices/{id}',
    operationId: 'deleteInvoice',
    summary: 'Deletes an invoice.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the invoice which should be deleted' }),
    },
    responses: {
      204: 'Deletion success',
      404: [InvoiceErrorResponse, 'Invoice not found'],
      409: [InvoiceErrorResponse, 'The invoice is paid, already deleted, or its recipient is deleted (`INVOICE_CONFLICT`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteInvoice(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.delete', { id });

    try {
      const invoice = await new InvoiceService().deleteInvoice(invoiceId, req.token.user);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }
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

  @Operation({
    method: 'get',
    path: '/invoices/{id}/pdf',
    operationId: 'getInvoicePdf',
    summary: 'Get an invoice pdf.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the invoice to return' }),
    },
    query: {
      force: z.boolean().optional().meta({ description: 'Force creation of pdf' }),
    },
    responses: {
      200: [PdfUrlResponse, 'The pdf location information.'],
      404: [InvoiceErrorResponse, 'Invoice not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [InvoiceErrorResponse, 'PDF Generator service failed'],
    },
  })
  public async getInvoicePDF(req: RequestWithToken, res: Response<PdfUrlResponse>): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.get_pdf', { id });

    try {
      const invoice = await new InvoiceService().getSingleInvoice(invoiceId, true);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }

      const pdf = await new InvoicePdfService().getOrCreate(invoice, !!asBoolean(req.query.force));

      res.status(200).json({ pdf: pdf.downloadName } as PdfUrlResponse);
    } catch (error) {
      this.logger.error('invoice.get_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<InvoiceErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/invoices/{id}/pdf/download',
    operationId: 'downloadInvoicePdf',
    summary: 'Download an invoice pdf.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the invoice to download' }),
    },
    query: {
      force: z.boolean().optional().meta({ description: 'Force creation of pdf' }),
    },
    responses: {
      200: [FileContents, 'The requested invoice PDF', 'application/pdf'],
      404: [InvoiceErrorResponse, 'Invoice not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [InvoiceErrorResponse, 'PDF Generator service failed'],
    },
  })
  public async downloadInvoicePDF(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
    const { id } = req.params;
    const invoiceId = parseInt(id, 10);
    this.logger.trace('invoice.download_pdf', { id });

    try {
      const invoice = await new InvoiceService().getSingleInvoice(invoiceId, true);
      if (!invoice) {
        sendError<InvoiceErrorResponse>(res, 404, 'INVOICE_NOT_FOUND', 'Invoice not found.');
        return;
      }

      const { data } = await new InvoicePdfService().download(invoice, !!asBoolean(req.query.force));
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', attachmentDisposition(`invoice-${invoice.id}.pdf`));
      res.setHeader('Content-Length', data.byteLength.toString());
      res.status(200).send(data);
    } catch (error) {
      this.logger.error('invoice.download_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<InvoiceErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/invoices/users/{id}',
    operationId: 'deleteInvoiceUser',
    summary: 'Delete invoice user defaults.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the invoice user to delete.' }),
    },
    responses: {
      204: 'Success',
      400: [InvoiceErrorResponse, 'User is not of type INVOICE or ORGAN'],
      404: [InvoiceErrorResponse, 'User or Invoice User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteInvoiceUser(req: RequestWithToken, res: Response<never>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/invoices/users/{id}',
    operationId: 'getSingleInvoiceUser',
    summary: 'Get invoice user defaults.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the invoice user to return.' }),
    },
    responses: {
      200: [InvoiceUserResponse, 'The requested Invoice User'],
      400: [InvoiceErrorResponse, 'User is not of type INVOICE or ORGAN'],
      404: [InvoiceErrorResponse, 'Invoice User or User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleInvoiceUser(req: RequestWithToken, res: Response<InvoiceUserResponse>): Promise<void> {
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

  @Operation({
    method: 'put',
    path: '/invoices/users/{id}',
    operationId: 'putInvoiceUser',
    summary: 'Update or create invoice user defaults.',
    tag: 'invoices',
    params: {
      id: z.int().meta({ description: 'The id of the user to update' }),
    },
    body: { schema: UpdateInvoiceUserRequest, description: 'The invoice user which should be updated' },
    responses: {
      200: [InvoiceUserResponse, 'The updated / created Invoice User'],
      400: [InvoiceErrorResponse, 'User is not of type INVOICE or ORGAN'],
      404: [InvoiceErrorResponse, 'User not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateInvoiceUser(req: RequestWithToken, res: Response<InvoiceUserResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/invoices/eligible-transactions',
    operationId: 'getEligibleTransactions',
    summary: 'Get eligible transactions for invoice creation.',
    tag: 'invoices',
    query: {
      forId: z.int().meta({ description: 'Filter on Id of the debtor' }),
      fromDate: z.string().meta({ description: 'Start date for selected transactions (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transactions (exclusive)' }),
      take: z.int().optional().meta({ description: 'How many transactions the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transactions should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedTransactionResponse, 'The eligible transactions'],
      400: [InvoiceErrorResponse, 'Validation error (`INVALID_FILTER`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getEligibleTransactions(req: RequestWithToken, res: Response<PaginatedTransactionResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/invoices/drift',
    operationId: 'getInvoiceDrift',
    summary: 'Returns invoices with transfer amount drift: for active invoices transfer != row sum; for deleted invoices transfer != credit transfer.',
    tag: 'invoices',
    query: {
      take: z.int().optional().meta({ description: 'How many entries the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many entries should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedInvoiceDriftResponse, 'Paginated invoices with transfer amount drift'],
      400: [InvoiceErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getDriftedInvoices(req: RequestWithToken, res: Response<PaginatedInvoiceDriftResponse>): Promise<void> {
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
   * Function to determine which credentials are needed to get invoice.
   * A missing invoice counts as 'own', so a user with own-level permissions reaches
   * the handler and gets a 404 instead of a 403.
   * @param req
   * @return whether invoice is connected to used token
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const invoice = await new InvoiceService().getSingleInvoice(parseInt(req.params.id, 10));
    if (!invoice) return 'own';
    if (invoice.to.id === req.token.user.id) return 'own';
    return 'all';
  }
}
