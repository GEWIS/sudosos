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
 * This is the module page of the transaction-controller.
 *
 * @module transactions
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TransactionService, {
  InvalidTransactionError,
  InvoicedTransactionError,
  TransactionVerificationFailureReason,
} from '../service/transaction-service';
import { parseGetTransactionsFilters } from './request/filters/transaction-filters';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { TransactionRequest } from './request/transaction-request';
import { asNumber } from '../helpers/validators';
import userTokenInOrgan from '../helpers/token-helper';
import UserService from '../service/user-service';
import InvoiceService from '../service/invoice-service';
import POSTokenVerifier from '../helpers/pos-token-verifier';
import { getRequestBody } from '../helpers/request-body';
import { InsufficientBalanceError, NotFoundError, PdfError, TerminalPaidTransactionError } from '../errors';
import TransactionPdfService from '../service/pdf/transaction-pdf-service';
import {
  InternalServerErrorResponse,
  sendError,
  TransactionErrorResponse,
  RestrictionErrorResponse,
} from './response/error-response';
import { BaseInvoiceResponse } from './response/invoice-response';
import { PaginatedBaseTransactionResponse, TransactionResponse } from './response/transaction-response';
import { FileContents, Operation } from '../openapi/operation';

/**
 * Maps a {@link TransactionVerificationFailureReason} to the error message returned with HTTP 403.
 */
function verificationFailureMessage(reason: TransactionVerificationFailureReason): string {
  switch (reason) {
    case 'POS_REQUIRES_AUTHENTICATION':
      return 'This point of sale requires authentication at the point of sale.';
    case 'NOT_POS_CASHIER':
      return 'Not authorized to create transactions for other users on this point of sale.';
  }
}

/**
 * Controller for the `transactions` module. Exposes the buyer-facing CRUD for transactions,
 * a validate-before-create endpoint, the invoices-touching-this-transaction lookup, and a
 * PDF receipt. See the {@link transactions | module page} for how a transaction relates to
 * its sub-transactions.
 */
export default class TransactionController extends BaseController {
  private logger: Logger = log4js.getLogger('TransactionController');

  /**
   * Creates a new transaction controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await TransactionController.filterRelation(req), 'Transaction', ['*']),
          handler: this.getAllTransactions.bind(this),
        },
        POST: {
          body: { schema: TransactionRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', await TransactionController.postRelation(req), 'Transaction', ['*']),
          handler: this.createTransaction.bind(this),
          // Kiosk purchases are made with the buyer's lesser (posId) token, which
          // must additionally pass the POSTokenVerifier check in the handler.
          restrictions: { lesser: true },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await TransactionController.getRelation(req), 'Transaction', ['*']),
          handler: this.getTransaction.bind(this),
          restrictions: { lesser: true },
        },
        PUT: {
          body: { schema: TransactionRequest },
          // The caller must be allowed to edit both the existing transaction and the transaction it becomes.
          policy: async (req) => (
            await this.roleManager.can(req.token.roles, 'update', await TransactionController.getRelation(req), 'Transaction', ['*'])
            && this.roleManager.can(req.token.roles, 'update', await TransactionController.postRelation(req), 'Transaction', ['*'])
          ),
          handler: this.updateTransaction.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', await TransactionController.getRelation(req), 'Transaction', ['*']),
          handler: this.deleteTransaction.bind(this),
        },
      },
      '/:id(\\d+)/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await TransactionController.getRelation(req), 'Transaction', ['*']),
          handler: this.getTransactionPdf.bind(this),
        },
      },
      '/:id(\\d+)/invoices': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Invoice', ['*']),
          handler: this.getTransactionInvoices.bind(this),
        },
      },
      '/validate': {
        POST: {
          body: { schema: TransactionRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', await TransactionController.postRelation(req), 'Transaction', ['*']),
          handler: this.validateTransaction.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/transactions',
    operationId: 'getAllTransactions',
    summary: 'Get a list of all transactions',
    tag: 'transactions',
    query: {
      fromId: z.int().optional().meta({ description: 'From-user for selected transactions' }),
      createdById: z.int().optional().meta({ description: 'User that created selected transaction' }),
      toId: z.int().optional().meta({ description: 'To-user for selected transactions' }),
      excludeById: z.int().optional().meta({ description: 'Created by user to exclude from transactions' }),
      excludeFromId: z.int().optional().meta({ description: 'From user to exclude from transactions' }),
      pointOfSaleId: z.int().optional().meta({ description: 'Point of sale ID for selected transactions' }),
      productId: z.int().optional().meta({ description: 'Product ID for selected transactions' }),
      productRevision: z.int().optional().meta({ description: 'Product Revision for selected transactions. Requires ProductID' }),
      invoiceId: z.int().optional().meta({ description: 'Only return transactions with rows on this invoice' }),
      fromDate: z.string().optional().meta({ description: 'Start date for selected transactions (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected transactions (exclusive)' }),
      take: z.int().optional().meta({ description: 'How many transactions the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transactions should be skipped (for pagination)' }),
      transactionId: z.xor([z.int(), z.array(z.int())]).optional().meta({ description: 'Transaction ID(s) for selected transactions' }),
    },
    responses: {
      200: [PaginatedBaseTransactionResponse, 'A list of all transactions'],
      400: [TransactionErrorResponse, 'Invalid filter or pagination parameter (`INVALID_FILTER`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async getAllTransactions(req: RequestWithToken, res: Response<PaginatedBaseTransactionResponse>): Promise<void> {
    this.logger.trace('transaction.list');

    // Parse the filters given in the query parameters. If there are any issues,
    // the parse method will throw an exception. We will then return a 400 error.
    let filters;
    let take;
    let skip;
    try {
      filters = parseGetTransactionsFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<TransactionErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [transactions, count] = await new TransactionService().getTransactions(filters, { take, skip });
      const records = transactions.map((t) => TransactionService.asBaseTransactionResponse(t));
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('transaction.list.failed', e);
    }
  }

  @Operation({
    method: 'post',
    path: '/transactions',
    operationId: 'createTransaction',
    summary: 'Creates a new transaction',
    tag: 'transactions',
    body: { schema: TransactionRequest, description: 'The transaction which should be created' },
    responses: {
      201: [TransactionResponse, 'The created transaction entity'],
      400: [TransactionErrorResponse, 'Validation error (`INVALID_TRANSACTION`)'],
      403: [TransactionErrorResponse, 'Invalid POS token or POS authorization error (`INVALID_POS_TOKEN`, `POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`)'],
      409: [TransactionErrorResponse, 'Insufficient balance (`INSUFFICIENT_BALANCE`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async createTransaction(req: RequestWithToken, res: Response<TransactionResponse>): Promise<void> {
    const body = req.body as TransactionRequest;
    this.logger.trace('transaction.create', { request: body });

    // handle request
    try {
      // Verify POS token for lesser tokens
      if (req.token.posId) {
        if (!(await POSTokenVerifier.verify(req, body.pointOfSale.id))) {
          sendError<TransactionErrorResponse>(res, 403, 'INVALID_POS_TOKEN', 'Invalid POS token.');
          return;
        }
      }

      const transaction = await new TransactionService().purchase(body, req.token.user, req.token.posId);
      res.status(201).json(TransactionService.asTransactionResponse(transaction, false));
    } catch (error) {
      if (error instanceof InvalidTransactionError) {
        if (error.reason) {
          sendError<TransactionErrorResponse>(res, 403, error.reason, verificationFailureMessage(error.reason));
        } else {
          sendError<TransactionErrorResponse>(res, 400, 'INVALID_TRANSACTION', 'Invalid transaction.');
        }
        return;
      }
      if (error instanceof InsufficientBalanceError) {
        sendError<TransactionErrorResponse>(res, 409, 'INSUFFICIENT_BALANCE', 'Insufficient balance.');
        return;
      }
      this.logger.error('transaction.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/transactions/{id}',
    operationId: 'getSingleTransaction',
    summary: 'Get a single transaction',
    tag: 'transactions',
    params: {
      id: z.int().meta({ description: 'The id of the transaction which should be returned' }),
    },
    responses: {
      200: [TransactionResponse, 'Single transaction with given id'],
      404: [TransactionErrorResponse, 'Nonexistent transaction id (`TRANSACTION_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async getTransaction(req: RequestWithToken, res: Response<TransactionResponse>): Promise<void> {
    const parameters = req.params;
    this.logger.trace('transaction.get', { id: parameters.id });

    let transaction;
    try {
      const transactionService = new TransactionService();
      transaction = await transactionService.getSingleTransaction(parseInt(parameters.id, 10));

      // If the transaction is undefined, there does not exist a transaction with the given ID
      if (transaction === undefined) {
        sendError<TransactionErrorResponse>(res, 404, 'TRANSACTION_NOT_FOUND', 'Unknown transaction ID.');
        return;
      }

      res.status(200).json(TransactionService.asTransactionResponse(
        transaction, await transactionService.isPaidByTerminal(transaction.id),
      ));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('transaction.get.failed', e);
    }
  }

  @Operation({
    method: 'put',
    path: '/transactions/{id}',
    operationId: 'updateTransaction',
    summary: 'Updates the requested transaction',
    tag: 'transactions',
    params: {
      id: z.int().meta({ description: 'The id of the transaction which should be updated' }),
    },
    body: { schema: TransactionRequest, description: 'The updated transaction' },
    responses: {
      200: [TransactionResponse, 'The requested transaction entity'],
      400: [TransactionErrorResponse, 'Validation error (`INVALID_TRANSACTION`)'],
      403: [RestrictionErrorResponse, 'Lesser tokens cannot update transactions (`LESSER_TOKEN_FORBIDDEN`)'],
      404: [TransactionErrorResponse, 'Not found error (`TRANSACTION_NOT_FOUND`)'],
      409: [TransactionErrorResponse, 'Transaction has invoiced rows, insufficient balance, or was paid by card terminal (`TRANSACTION_UPDATE_FAILED`, `INSUFFICIENT_BALANCE`, `TERMINAL_PAID_TRANSACTION`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async updateTransaction(req: RequestWithToken, res: Response<TransactionResponse>): Promise<void> {
    const body = req.body as TransactionRequest;
    const { id } = req.params;
    this.logger.trace('transaction.update', { id, request: body });

    const transactionId = parseInt(id, 10);
    try {
      const transaction = await new TransactionService().updateTransaction(transactionId, body, req.token.user);
      if (!transaction) {
        sendError<TransactionErrorResponse>(res, 400, 'INVALID_TRANSACTION', 'Invalid transaction.');
        return;
      }

      res.status(200).json(TransactionService.asTransactionResponse(transaction, false));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<TransactionErrorResponse>(res, 404, 'TRANSACTION_NOT_FOUND', 'Transaction not found.');
        return;
      }
      if (error instanceof TerminalPaidTransactionError) {
        sendError<TransactionErrorResponse>(
          res, 409, 'TERMINAL_PAID_TRANSACTION',
          'Transaction was paid by card terminal and cannot be modified.',
        );
        return;
      }
      if (error instanceof InvoicedTransactionError) {
        sendError<TransactionErrorResponse>(
          res, 409, 'TRANSACTION_UPDATE_FAILED', 'Transaction has invoiced rows and cannot be modified.',
        );
        return;
      }
      if (error instanceof InsufficientBalanceError) {
        sendError<TransactionErrorResponse>(res, 409, 'INSUFFICIENT_BALANCE', 'Insufficient balance.');
        return;
      }
      this.logger.error('transaction.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/transactions/{id}',
    operationId: 'deleteTransaction',
    summary: 'Deletes a transaction',
    tag: 'transactions',
    params: {
      id: z.int().meta({ description: 'The id of the transaction which should be deleted' }),
    },
    responses: {
      204: 'No content',
      404: [TransactionErrorResponse, 'Nonexistent transaction id (`TRANSACTION_NOT_FOUND`)'],
      409: [TransactionErrorResponse, 'Transaction has invoiced rows or was paid by card terminal (`TRANSACTION_UPDATE_FAILED`, `TERMINAL_PAID_TRANSACTION`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async deleteTransaction(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('transaction.delete', { id });

    // handle request
    try {
      await new TransactionService().deleteTransaction(parseInt(id, 10), req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<TransactionErrorResponse>(res, 404, 'TRANSACTION_NOT_FOUND', 'Transaction not found.');
        return;
      }
      if (error instanceof TerminalPaidTransactionError) {
        sendError<TransactionErrorResponse>(
          res, 409, 'TERMINAL_PAID_TRANSACTION',
          'Transaction was paid by card terminal and cannot be modified.',
        );
        return;
      }
      if (error instanceof InvoicedTransactionError) {
        sendError<TransactionErrorResponse>(
          res, 409, 'TRANSACTION_UPDATE_FAILED', 'Transaction has invoiced rows and cannot be modified.',
        );
        return;
      }
      this.logger.error('transaction.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/transactions/{id}/invoices',
    operationId: 'getTransactionInvoices',
    summary: 'Get all invoices containing subtransaction rows from this transaction',
    tag: 'transactions',
    params: {
      id: z.int().meta({ description: 'The transaction ID' }),
    },
    responses: {
      200: [z.array(BaseInvoiceResponse), 'List of invoices'],
      404: [TransactionErrorResponse, 'Transaction not found (`TRANSACTION_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async getTransactionInvoices(req: RequestWithToken, res: Response<BaseInvoiceResponse[]>): Promise<void> {
    const { id } = req.params;
    const transactionId = parseInt(id, 10);
    this.logger.trace('transaction.list_invoices', { id });

    try {
      const transaction = await new TransactionService().getSingleTransaction(transactionId);
      if (!transaction) {
        sendError<TransactionErrorResponse>(res, 404, 'TRANSACTION_NOT_FOUND', 'Transaction not found.');
        return;
      }

      const invoices = await new InvoiceService().getTransactionInvoices(transactionId);
      res.status(200).json(invoices.map((i) => InvoiceService.asBaseInvoiceResponse(i)));
    } catch (error) {
      this.logger.error('transaction.list_invoices.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/transactions/validate',
    operationId: 'validateTransaction',
    summary: 'Function to validate the transaction before creating it',
    tag: 'transactions',
    body: { schema: TransactionRequest, description: 'The transaction which should be validated' },
    responses: {
      204: 'Transaction is valid',
      400: [TransactionErrorResponse, 'Validation error (`INVALID_TRANSACTION`)'],
      403: [TransactionErrorResponse, 'Invalid POS token or POS authorization error (`INVALID_POS_TOKEN`, `POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async validateTransaction(req: RequestWithToken, res: Response<never>): Promise<void> {
    const body = req.body as TransactionRequest;
    this.logger.trace('transaction.validate', { request: body });

    try {
      // Verify POS token for lesser tokens
      if (req.token.posId) {
        if (!(await POSTokenVerifier.verify(req, body.pointOfSale.id))) {
          sendError<TransactionErrorResponse>(res, 403, 'INVALID_POS_TOKEN', 'Invalid POS token.');
          return;
        }
      }

      const verification = await new TransactionService().verifyTransaction(
        body, false, req.token.user, req.token.posId,
      );
      if (!verification.valid) {
        if (verification.reason) {
          sendError<TransactionErrorResponse>(
            res, 403, verification.reason, verificationFailureMessage(verification.reason),
          );
          return;
        }
        sendError<TransactionErrorResponse>(res, 400, 'INVALID_TRANSACTION', 'Transaction is invalid.');
        return;
      }
      res.status(204).send();
    } catch (error) {
      this.logger.error('transaction.validate.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/transactions/{id}/pdf',
    operationId: 'getTransactionPdf',
    summary: 'Get the PDF of the transaction',
    tag: 'transactions',
    params: {
      id: z.int().meta({ description: 'The transaction ID' }),
    },
    responses: {
      200: [FileContents, 'The requested pdf of the transaction', 'application/pdf'],
      404: [TransactionErrorResponse, 'Transaction not found (`TRANSACTION_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
      502: [TransactionErrorResponse, 'PDF Generator service failed (`PDF_SERVICE_FAILED`)'],
    },
  })
  public async getTransactionPdf(req: RequestWithToken, res: Response<Buffer>): Promise<void> {
    const { id } = req.params;
    const transactionId = parseInt(id, 10);
    this.logger.trace('transaction.get_pdf', { id });

    try {
      const transaction = await new TransactionService().getSingleTransaction(transactionId);
      if (!transaction) {
        sendError<TransactionErrorResponse>(res, 404, 'TRANSACTION_NOT_FOUND', 'Transaction not found.');
        return;
      }

      const pdf = await new TransactionPdfService().pdf(transaction);
      const fileName = `transaction-${transaction.id}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(pdf);
    } catch (error: any) {
      this.logger.error('transaction.get_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<TransactionErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Determines the relation between the user and the transaction (by filters in the request).
   * - Returns 'own' if user is from, to, or createdBy.
   * - Returns 'organ' if any of those users is an organ in the user's token.
   * - Returns 'all' otherwise.
   *
   * @param req - Express request with user token and filters in query params.
   * @returns 'own' | 'organ' | 'all'
   */
  static async filterRelation(
    req: RequestWithToken,
  ): Promise<'own' | 'organ' | 'all'> {
    try {
      const userId = req.token.user.id;
      const { fromId, toId, createdById } = parseGetTransactionsFilters(req);

      // Check direct involvement
      if (fromId === userId || toId === userId || createdById === userId) {
        return 'own';
      }

      // Sharing an organ with a user does not expose that user's personal purchases.
      if ([fromId, toId, createdById].some((id) => id && userTokenInOrgan(req, id))) {
        return 'organ';
      }

      return 'all';
    } catch (error) {
      return 'all';
    }
  }
  
  /**
   * Function to determine which credentials are needed to post transaction
   *    all if user is not connected to transaction
   *    other if transaction createdby is and linked via organ
   *    own if user is connected to transaction
   * @param req - Request with TransactionRequest in the body
   * @return whether transaction is connected to user token
   */
  static async postRelation(req: RequestWithToken): Promise<string> {
    const request = getRequestBody<TransactionRequest>(req);
    if (request.createdBy !== req.token.user.id) {
      if (await new UserService().areInSameOrgan(request.createdBy, req.token.user.id)) {
        return 'organ';
      }
      return 'all';
    }
    if (request.from === req.token.user.id) return 'own';
    return 'all';
  }

  /**
   * Function to determine which credentials are needed to get transactions
   *    all if user is not connected to transaction
   *    organ if user is not connected to transaction via organ
   *    own if user is connected to transaction
   * @param req - Request with transaction id as param
   * @return whether transaction is connected to user token
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const id = asNumber(req.params.id);
    const transaction = id === undefined ? undefined
      : await new TransactionService().getSingleTransaction(id, { includePointOfSaleOwner: true });
    if (!transaction) return 'all';
    const subTransactions = transaction.subTransactions ?? [];
    const posOwnerId = transaction.pointOfSale?.pointOfSale?.owner?.id;
    if (userTokenInOrgan(req, transaction.from.id)
        || userTokenInOrgan(req, transaction.createdBy.id)
        || (posOwnerId !== undefined && userTokenInOrgan(req, posOwnerId))
        || subTransactions.some((st) => st.to && userTokenInOrgan(req, st.to.id))) return 'organ';
    if (transaction.from.id === req.token.user.id
        || transaction.createdBy.id === req.token.user.id
        || subTransactions.some((st) => st.to?.id === req.token.user.id)) return 'own';
    return 'all';
  }
}
