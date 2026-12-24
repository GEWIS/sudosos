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
 * @module transactions
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TransactionService, {
  InvalidTransactionError,
  InvoicedTransactionError,
  PaidOutTransactionError,
  TransactionVerificationFailureReason,
} from '../service/transaction-service';
import Transaction from '../entity/transactions/transaction';
import { parseGetTransactionsFilters } from './request/filters/transaction-filters';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { TransactionRequest } from './request/transaction-request';
import { asNumber } from '../helpers/validators';
import userTokenInOrgan from '../helpers/token-helper';
import UserService from '../service/user-service';
import InvoiceService from '../service/invoice-service';
import POSTokenVerifier from '../helpers/pos-token-verifier';
import { getRequestBody } from '../helpers/request-body';
import {
  IdempotencyKeyReusedError,
  InsufficientBalanceError,
  NotFoundError,
  PdfError,
  TerminalPaidTransactionError,
  TransactionDeletedError,
} from '../errors';
import TransactionPdfService from '../service/pdf/transaction-pdf-service';
import {
  InternalServerErrorResponse,
  sendError,
  TransactionErrorResponse,
} from './response/error-response';
import { sendValidationError } from './response/validation-response';
import { IDEMPOTENCY_KEY_PATTERN } from '../helpers/idempotency-key';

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
          body: { modelName: 'TransactionRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', await TransactionController.postRelation(req), 'Transaction', ['*']),
          handler: this.createTransaction.bind(this),
          // Kiosk purchases are made with the buyer's lesser (posId) token, which
          // must additionally pass the POSTokenVerifier check in the handler.
          restrictions: { lesser: true },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await TransactionController.getReadRelation(req), 'Transaction', ['*']),
          handler: this.getTransaction.bind(this),
          restrictions: { lesser: true },
        },
        PUT: {
          body: { modelName: 'TransactionRequest' },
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
          body: { modelName: 'TransactionRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', await TransactionController.postRelation(req), 'Transaction', ['*']),
          handler: this.validateTransaction.bind(this),
        },
      },
    };
  }

  /**
   * GET /transactions
   * @summary Get a list of all transactions
   * @operationId getAllTransactions
   * @tags transactions - Operations of the transaction controller
   * @security JWT
   * @param {integer} fromId.query - From-user for selected transactions
   * @param {integer} createdById.query - User that created selected transaction
   * @param {integer} toId.query - To-user for selected transactions
   * @param {integer} excludeById.query - Created by user to exclude from transactions
   * @param {integer} excludeFromId.query - From user to exclude from transactions
   * @param {integer} pointOfSaleId.query - Point of sale ID for selected transactions
   * @param {integer} productId.query - Product ID for selected transactions
   * @param {integer} productRevision.query - Product Revision for selected transactions. Requires ProductID
   * @param {integer} invoiceId.query - Only return transactions with rows on this invoice
   * @param {string} fromDate.query - Start date for selected transactions (inclusive)
   * @param {string} tillDate.query - End date for selected transactions (exclusive)
   * @param {integer} take.query - How many transactions the endpoint should return
   * @param {integer} skip.query - How many transactions should be skipped (for pagination)
   * @param {integer | Array<integer>} transactionId.query - Transaction ID(s) for selected transactions
   * @return {PaginatedBaseTransactionResponse} 200 - A list of all transactions
   * @return {TransactionErrorResponse} 400 - Invalid filter or pagination parameter (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getAllTransactions(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('transaction.list');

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

  /**
   * POST /transactions
   * @summary Creates a new transaction
   * @operationId createTransaction
   * @tags transactions - Operations of the transaction controller
   * @param {TransactionRequest} request.body.required -
   * The transaction which should be created
   * @param {string} Idempotency-Key.header - Optional key, 1 to 255 visible ASCII characters, unique per point of sale. A repeat with the same key and order returns the same transaction.
   * @security JWT
   * @return {TransactionResponse} 201 - The created or replayed transaction entity
   * @return {ValidationResponse|TransactionErrorResponse} 400 - Validation error, including an invalid Idempotency-Key (`INVALID_TRANSACTION`)
   * @return {TransactionErrorResponse} 403 - Invalid POS token or POS authorization error (`INVALID_POS_TOKEN`, `POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`)
   * @return {TransactionErrorResponse} 409 - Insufficient balance, the Idempotency-Key was used for another order, or the order's transaction was deleted (`INSUFFICIENT_BALANCE`, `IDEMPOTENCY_KEY_REUSED`, `TRANSACTION_DELETED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async createTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as TransactionRequest;
    this.logger.trace('transaction.create', { request: body });

    const idempotencyKey = req.get('Idempotency-Key');
    if (idempotencyKey !== undefined && !IDEMPOTENCY_KEY_PATTERN.test(idempotencyKey)) {
      sendValidationError(res, ['Invalid Idempotency-Key header.']);
      return;
    }

    try {
      // Verify POS token for lesser tokens
      if (req.token.posId) {
        if (!(await POSTokenVerifier.verify(req, body.pointOfSale.id))) {
          sendError<TransactionErrorResponse>(res, 403, 'INVALID_POS_TOKEN', 'Invalid POS token.');
          return;
        }
      }

      const transaction = await new TransactionService().purchase(
        body, req.token.user, req.token.posId, idempotencyKey,
      );
      // Only terminal payments create terminal-paid sales, on their own path: a sale created or
      // replayed by a purchase was never paid by a card terminal.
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
      if (error instanceof IdempotencyKeyReusedError) {
        sendError<TransactionErrorResponse>(
          res, 409, 'IDEMPOTENCY_KEY_REUSED', 'Idempotency-Key was already used for another order.',
        );
        return;
      }
      if (error instanceof TransactionDeletedError) {
        sendError<TransactionErrorResponse>(res, 409, 'TRANSACTION_DELETED', 'Transaction was deleted.');
        return;
      }
      this.logger.error('transaction.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /transactions/{id}
   * @summary Get a single transaction
   * @operationId getSingleTransaction
   * @tags transactions - Operations of the transaction controller
   * @param {integer} id.path.required - The id of the transaction which should be returned
   * @security JWT
   * @return {TransactionResponse} 200 - Single transaction with given id
   * @return {TransactionErrorResponse} 404 - Nonexistent transaction id (`TRANSACTION_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('transaction.get', { id: parameters.id });

    let transaction;
    try {
      const transactionService = new TransactionService();
      transaction = await transactionService.getSingleTransaction(parseInt(parameters.id, 10));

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

  /**
   * PUT /transactions/{id}
   * @summary Updates the requested transaction
   * @operationId updateTransaction
   * @tags transactions - Operations of the transaction controller
   * @param {integer} id.path.required - The id of the transaction which should be updated
   * @param {TransactionRequest} request.body.required -
   * The updated transaction
   * @security JWT
   * @return {TransactionResponse} 200 - The requested transaction entity
   * @return {TransactionErrorResponse} 400 - Validation error (`INVALID_TRANSACTION`)
   * @return {RestrictionErrorResponse} 403 - Lesser tokens cannot update transactions (`LESSER_TOKEN_FORBIDDEN`)
   * @return {TransactionErrorResponse} 404 - Not found error (`TRANSACTION_NOT_FOUND`)
   * @return {TransactionErrorResponse} 409 - Transaction has invoiced rows, is part of a seller payout, insufficient balance, or was paid by card terminal (`TRANSACTION_UPDATE_FAILED`, `INSUFFICIENT_BALANCE`, `TERMINAL_PAID_TRANSACTION`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async updateTransaction(req: RequestWithToken, res: Response): Promise<void> {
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
      if (this.sendModificationError(res, error)) return;
      if (error instanceof InsufficientBalanceError) {
        sendError<TransactionErrorResponse>(res, 409, 'INSUFFICIENT_BALANCE', 'Insufficient balance.');
        return;
      }
      this.logger.error('transaction.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /transactions/{id}
   * @summary Deletes a transaction
   * @operationId deleteTransaction
   * @tags transactions - Operations of the transaction controller
   * @param {integer} id.path.required - The id of the transaction which should be deleted
   * @security JWT
   * @return 204 - No content
   * @return {TransactionErrorResponse} 404 - Nonexistent transaction id (`TRANSACTION_NOT_FOUND`)
   * @return {TransactionErrorResponse} 409 - Transaction has invoiced rows, is part of a seller payout, or was paid by card terminal (`TRANSACTION_UPDATE_FAILED`, `TERMINAL_PAID_TRANSACTION`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async deleteTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('transaction.delete', { id });

    try {
      await new TransactionService().deleteTransaction(parseInt(id, 10), req.token.user);
      res.status(204).send();
    } catch (error) {
      if (this.sendModificationError(res, error)) return;
      this.logger.error('transaction.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Sends the response for a transaction that cannot be updated or deleted.
   * @returns false when the error is something else, in which case nothing is sent.
   */
  private sendModificationError(res: Response, error: unknown): boolean {
    if (error instanceof NotFoundError) {
      sendError<TransactionErrorResponse>(res, 404, 'TRANSACTION_NOT_FOUND', 'Transaction not found.');
      return true;
    }
    if (error instanceof TerminalPaidTransactionError) {
      sendError<TransactionErrorResponse>(
        res, 409, 'TERMINAL_PAID_TRANSACTION',
        'Transaction was paid by card terminal and cannot be modified.',
      );
      return true;
    }
    if (error instanceof InvoicedTransactionError) {
      sendError<TransactionErrorResponse>(
        res, 409, 'TRANSACTION_UPDATE_FAILED', 'Transaction has invoiced rows and cannot be modified.',
      );
      return true;
    }
    if (error instanceof PaidOutTransactionError) {
      sendError<TransactionErrorResponse>(
        res, 409, 'TRANSACTION_UPDATE_FAILED',
        'Transaction is part of a seller payout. Delete the payout first.',
      );
      return true;
    }
    return false;
  }

  /**
   * GET /transactions/{id}/invoices
   * @summary Get all invoices containing subtransaction rows from this transaction
   * @operationId getTransactionInvoices
   * @tags transactions - Operations of the transaction controller
   * @param {integer} id.path.required - The transaction ID
   * @security JWT
   * @return {Array<BaseInvoiceResponse>} 200 - List of invoices
   * @return {TransactionErrorResponse} 404 - Transaction not found (`TRANSACTION_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getTransactionInvoices(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * POST /transactions/validate
   * @summary Function to validate the transaction before creating it
   * @operationId validateTransaction
   * @tags transactions - Operations of the transaction controller
   * @param {TransactionRequest} request.body.required -
   * The transaction which should be validated
   * @return 204 - Transaction is valid
   * @security JWT
   * @return {ValidationResponse} 400 - Validation error
   * @return {TransactionErrorResponse} 400 - Validation error (`INVALID_TRANSACTION`)
   * @return {TransactionErrorResponse} 403 - Invalid POS token or POS authorization error (`INVALID_POS_TOKEN`, `POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async validateTransaction(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /transactions/{id}/pdf
   * @summary Get the PDF of the transaction
   * @operationId getTransactionPdf
   * @tags transactions - Operations of the transaction controller
   * @param {integer} id.path.required - The transaction ID
   * @security JWT
   * @returns {string} 200 - The requested pdf of the transaction - application/pdf
   * @return {TransactionErrorResponse} 404 - Transaction not found (`TRANSACTION_NOT_FOUND`)
   * @return {TransactionErrorResponse} 502 - PDF Generator service failed (`PDF_SERVICE_FAILED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getTransactionPdf(req: RequestWithToken, res: Response): Promise<void> {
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
   * Determines which relation the transaction in the request body has to the caller, for policy
   * checks: 'own' when the caller both created it and is its from user, 'organ' when a different
   * creator shares an organ with the caller, and 'all' otherwise.
   * @param req - Request with the TransactionRequest in its body.
   * @returns The relation to the requested transaction: `'own'`, `'organ'` or `'all'`.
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
   * Determines which relation the caller has to the transaction with the id in the request params,
   * for policy checks. Returns 'organ' when the from user, createdBy user, point of sale owner or
   * a sub-transaction's to user is an organ in the caller's token; otherwise 'own' when the caller
   * is the from user, createdBy user or a sub-transaction's to user; and 'all' otherwise.
   * @param req - Request with the transaction id as param.
   * @returns The relation to the transaction: `'organ'`, `'own'` or `'all'`.
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const id = asNumber(req.params.id);
    const transaction = id === undefined ? undefined
      : await new TransactionService().getSingleTransaction(id, { includePointOfSaleOwner: true });
    if (!transaction) return 'all';
    return TransactionController.relationTo(req, transaction);
  }

  /**
   * Determines the relation for reading a single transaction. Returns `'own'` for the account
   * of the sale's point of sale, and otherwise the same relation as {@link getRelation}.
   * @param req - Request with the transaction id as param.
   * @returns The relation to the transaction: `'organ'`, `'own'` or `'all'`.
   */
  static async getReadRelation(req: RequestWithToken): Promise<string> {
    const id = asNumber(req.params.id);
    const transaction = id === undefined ? undefined
      : await new TransactionService().getSingleTransaction(id, {
        includePointOfSaleOwner: true,
        includePointOfSaleUser: true,
      });
    if (!transaction) return 'all';
    if (transaction.pointOfSale?.pointOfSale?.user?.id === req.token.user.id) return 'own';
    return TransactionController.relationTo(req, transaction);
  }

  private static relationTo(req: RequestWithToken, transaction: Transaction): string {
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
