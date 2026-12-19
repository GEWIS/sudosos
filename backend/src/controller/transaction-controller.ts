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
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TransactionService, {
  parseGetTransactionsFilters,
  TerminalPaidTransactionError,
  TransactionVerificationFailureReason,
} from '../service/transaction-service';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { TransactionRequest } from './request/transaction-request';
import { TransactionErrorResponse } from './response/transaction-response';
import Transaction from '../entity/transactions/transaction';
import { asNumber } from '../helpers/validators';
import userTokenInOrgan from '../helpers/token-helper';
import UserService from '../service/user-service';
import InvoiceService from '../service/invoice-service';
import POSTokenVerifier from '../helpers/pos-token-verifier';
import { PdfError } from '../errors';
import TransactionPdfService from '../service/pdf/transaction-pdf-service';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { AppDataSource } from '../database/database';

/**
 * Maps a {@link TransactionVerificationFailureReason} to the error message returned with HTTP 403.
 */
function verificationFailureMessage(reason: TransactionVerificationFailureReason): string {
  switch (reason) {
    case 'POS_REQUIRES_AUTHENTICATION':
      return 'This point of sale requires buyer authentication.';
    case 'NOT_POS_CASHIER':
      return 'Not authorized to create transactions for other users on this point of sale.';
  }
}

/**
 * The fields of a transaction recorded in the audit log when it is changed or deleted.
 * @param service - the service to price the transaction with.
 * @param transaction - the transaction, with its sub transactions loaded.
 */
async function auditedTransactionFields(
  service: TransactionService, transaction: Transaction,
): Promise<Record<string, unknown>> {
  const response = await service.asTransactionResponse(transaction);
  return {
    fromId: transaction.from?.id,
    createdById: transaction.createdBy?.id,
    pointOfSaleId: transaction.pointOfSale?.pointOfSaleId,
    totalPriceInclVat: response?.totalPriceInclVat,
    // Sorted, because an update recreates the rows and their order is not guaranteed.
    rows: transaction.subTransactions?.flatMap((sub) => sub.subTransactionRows.map((row) => ({
      toId: sub.to?.id,
      productId: row.product?.productId,
      revision: row.product?.revision,
      amount: row.amount,
    }))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  };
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
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await TransactionController.getRelation(req), 'Transaction', ['*']),
          handler: this.getTransaction.bind(this),
          restrictions: { lesser: true },
        },
        PATCH: {
          body: { modelName: 'TransactionRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await TransactionController.postRelation(req), 'Transaction', ['*']),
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
   * @param {string} fromDate.query - Start date for selected transactions (inclusive)
   * @param {string} tillDate.query - End date for selected transactions (exclusive)
   * @param {integer} take.query - How many transactions the endpoint should return
   * @param {integer} skip.query - How many transactions should be skipped (for pagination)
   * @return {PaginatedBaseTransactionResponse} 200 - A list of all transactions
   */
  public async getAllTransactions(req: RequestWithToken, res: Response): Promise<void> {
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
      res.status(400).json(e.message);
      return;
    }

    try {
      const [records, count] = await new TransactionService().getTransactions(filters, { take, skip });
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (e) {
      res.status(500).send();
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
   * @security JWT
   * @return {TransactionResponse} 200 - The created transaction entity
   * @return {string} 400 - Validation error
   * @return {TransactionErrorResponse} 403 - POS authorization error (`POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`); insufficient balance and invalid POS token still return plain strings
   * @return {string} 500 - Internal server error
   */
  public async createTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as TransactionRequest;
    this.logger.trace('transaction.create', { request: body });

    // handle request
    try {
      // Verify POS token for lesser tokens
      if (req.token.posId) {
        if (!(await POSTokenVerifier.verify(req, body.pointOfSale.id))) {
          res.status(403).end('Invalid POS token.');
          return;
        }
      }

      const transactionService = new TransactionService();
      
      // Verify transaction and get context with loaded entities
      const verification = await transactionService.verifyTransaction(body, false, req.token.user);
      
      if (!verification.valid || !verification.context) {
        if (verification.reason) {
          res.status(403).json({
            code: verification.reason,
            message: verificationFailureMessage(verification.reason),
          } satisfies TransactionErrorResponse);
          return;
        }
        res.status(400).json('Invalid transaction.');
        return;
      }

      const { context } = verification;
      const fromUser = context.users.get(body.from)!;

      // verify balance if user cannot have negative balance, using cached total cost
      if (!fromUser.canGoIntoDebt && !(await transactionService.verifyBalance(body, context.totalCost))) {
        res.status(403).json('Insufficient balance.');
        return;
      }

      // create the transaction using context
      const transaction = await transactionService.createTransaction(body, context);

      res.json(await transactionService.asTransactionResponse(transaction, undefined, undefined, false));
    } catch (error) {
      this.logger.error('transaction.create.failed', error);
      res.status(500).json('Internal server error.');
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
   * @return {string} 404 - Nonexistent transaction id
   */
  public async getTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const parameters = req.params;
    this.logger.trace('transaction.get', { id: parameters.id });

    let transaction;
    try {
      const transactionService = new TransactionService();
      transaction = await transactionService.getSingleTransaction(parseInt(parameters.id, 10));

      // If the transaction is undefined, there does not exist a transaction with the given ID
      if (transaction === undefined) {
        res.status(404).json('Unknown transaction ID.');
        return;
      }

      res.status(200).json(await transactionService.asTransactionResponse(transaction));
    } catch (e) {
      res.status(500).send();
      this.logger.error('transaction.get.failed', e);
    }
  }

  /**
   * PATCH /transactions/{id}
   * @summary Updates the requested transaction
   * @operationId updateTransaction
   * @tags transactions - Operations of transaction controller
   * @param {integer} id.path.required - The id of the transaction which should be updated
   * @param {TransactionRequest} request.body.required -
   * The updated transaction
   * @security JWT
   * @return {TransactionResponse} 200 - The requested transaction entity
   * @return {string} 400 - Validation error
   * @return {string} 403 - Lesser tokens cannot update transactions
   * @return {string} 404 - Not found error
   * @return {string} 409 - Transaction was paid by card terminal
   * @return {string} 500 - Internal server error
   */
  public async updateTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as TransactionRequest;
    const { id } = req.params;
    this.logger.trace('transaction.update', { id, request: body });

    // handle request
    try {
      if (await Transaction.findOne({ where: { id: parseInt(id, 10) } })) {
        const transactionService = new TransactionService();
        const verification = await transactionService.verifyTransaction(body, true);
        if (!verification.valid || !verification.context) {
          res.status(400).json('Invalid transaction.');
          return;
        }
        const transaction = await AppDataSource.manager.transaction(async (manager) => {
          const service = new TransactionService(manager);
          const previous = await service.getSingleTransaction(parseInt(id, 10));
          const updated = await service.updateTransaction(parseInt(id, 10), body);
          if (updated) {
            await new AuditService(manager).log(req.token.user, {
              action: AuditAction.TRANSACTION_UPDATE,
              entityType: AuditEntityType.TRANSACTION,
              entityId: updated.id,
              changes: AuditService.diff(
                await auditedTransactionFields(service, previous),
                await auditedTransactionFields(service, updated),
              ),
            });
          }
          return updated;
        });
        if (!transaction) {
          res.status(400).json('Could not update transaction.');
          return;
        }

        res.status(200).json(await transactionService.asTransactionResponse(transaction, undefined, undefined, false));
      } else {
        res.status(404).json('Transaction not found.');
      }
    } catch (error) {
      if (error instanceof TerminalPaidTransactionError) {
        res.status(409).json('Transaction was paid by card terminal and cannot be modified.');
        return;
      }
      this.logger.error('transaction.update.failed', error);
      res.status(500).json('Internal server error.');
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
   * @return {string} 404 - Nonexistent transaction id
   * @return {string} 409 - Transaction was paid by card terminal
   */
  // eslint-disable-next-line class-methods-use-this
  public async deleteTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('transaction.delete', { id });

    // handle request
    try {
      if (await Transaction.findOne({ where: { id: parseInt(id, 10) } })) {
        const transactionId = parseInt(id, 10);
        await AppDataSource.manager.transaction(async (manager) => {
          const service = new TransactionService(manager);
          const deleted = await service.deleteTransaction(transactionId);
          // A deleted transaction leaves nothing to look up later, so keep what it
          // was on the entry itself.
          await new AuditService(manager).log(req.token.user, {
            action: AuditAction.TRANSACTION_DELETE,
            entityType: AuditEntityType.TRANSACTION,
            entityId: transactionId,
            changes: await auditedTransactionFields(service, deleted),
          });
        });

        res.status(204).json();
      } else {
        res.status(404).json('Transaction not found.');
      }
    } catch (error) {
      if (error instanceof TerminalPaidTransactionError) {
        res.status(409).json('Transaction was paid by card terminal and cannot be modified.');
        return;
      }
      this.logger.error('transaction.delete.failed', error);
      res.status(500).json('Internal server error.');
    }
  }

  /**
   * GET /transactions/{id}/invoices
   * @summary Get all invoices containing subtransaction rows from this transaction
   * @operationId getTransactionInvoices
   * @tags transactions - Operations of the transaction controller
   * @param {integer} id.path.required - The transaction ID
   * @security JWT
   * @return {Array<BaseInvoiceResponse>} 200 - List of invoices
   * @return {string} 404 - Transaction not found
   * @return {string} 500 - Internal server error
   */
  public async getTransactionInvoices(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const transactionId = parseInt(id, 10);
    this.logger.trace('transaction.list_invoices', { id });

    try {
      const transaction = await Transaction.findOne({ where: { id: transactionId } });
      if (!transaction) {
        res.status(404).json('Transaction not found.');
        return;
      }

      const invoices = await new InvoiceService().getTransactionInvoices(transactionId);
      res.status(200).json(InvoiceService.toArrayWithoutEntriesResponse(invoices));
    } catch (error) {
      this.logger.error('transaction.list_invoices.failed', error);
      res.status(500).json('Internal server error.');
    }
  }

  /**
   * POST /transactions/validate
   * @summary Function to validate the transaction before creating it
   * @operationId validateTransaction
   * @tags transactions - Operations of the transaction controller
   * @param {TransactionRequest} request.body.required -
   * The transaction which should be validated
   * @return {boolean} 200 - Transaction validated
   * @security JWT
   * @return {string} 400 - Validation error
   * @return {TransactionErrorResponse} 403 - POS authorization error (`POS_REQUIRES_AUTHENTICATION`, `NOT_POS_CASHIER`); insufficient permissions and invalid POS token still return plain strings
   * @return {string} 500 - Internal server error
   */
  public async validateTransaction(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as TransactionRequest;
    this.logger.trace('transaction.validate', { request: body });

    try {
      // Verify POS token for lesser tokens
      if (req.token.posId) {
        if (!(await POSTokenVerifier.verify(req, body.pointOfSale.id))) {
          res.status(403).end('Invalid POS token.');
          return;
        }
      }

      const verification = await new TransactionService().verifyTransaction(body, false, req.token.user);
      if (!verification.valid) {
        if (verification.reason) {
          res.status(403).json({
            code: verification.reason,
            message: verificationFailureMessage(verification.reason),
          } satisfies TransactionErrorResponse);
          return;
        }
        res.status(400).json('Transaction is invalid');
        return;
      }
      res.status(200).json(true);
    } catch (error) {
      this.logger.error('transaction.validate.failed', error);
      res.status(500).json('Internal server error');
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
   * @return {string} 404 - Transaction not found
   * @return {string} 400 - PDF generation failed
   * @return {string} 500 - Internal server error
   */
  public async getTransactionPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const transactionId = parseInt(id, 10);
    this.logger.trace('transaction.get_pdf', { id });

    try {
      const transaction = await Transaction.findOne({ where: { id: transactionId }, relations: {
        from: true,
        createdBy: true,
      }  });
      if (!transaction) {
        res.status(404).json('Transaction not found.');
        return;
      }

      const pdf = await new TransactionPdfService().pdf(transaction);
      const fileName = `transaction-${transaction.id}.pdf`;
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
      res.status(200).send(pdf);
    } catch (error: any) {
      if (error instanceof PdfError) {
        res.status(400).json(error.message);
        return;
      }
      this.logger.error('transaction.get_pdf.failed', error);
      res.status(500).json('Internal server error.');
    }
  }

  /**
   * Determines the relation between the user and the transaction (by filters in the request).
   * - Returns 'own' if user is from, to, or createdBy.
   * - Returns 'organ' if user shares an organ with any of those users.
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

      // Check organ relation
      if (
        (fromId && (userTokenInOrgan(req, fromId) || (await UserService.areInSameOrgan(userId, fromId)))) ||
          (toId && (userTokenInOrgan(req, toId) || (await UserService.areInSameOrgan(userId, toId)))) ||
          (createdById && (userTokenInOrgan(req, createdById) || (await UserService.areInSameOrgan(userId, createdById))))
      ) {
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
    const request = req.body as TransactionRequest;
    if (request.createdBy !== req.token.user.id) {
      if (await UserService.areInSameOrgan(request.createdBy, req.token.user.id)) {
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
    const transaction = await Transaction.findOne({
      where: { id: asNumber(req.params.id) },
      relations: {
        from: true,
        createdBy: true,
        subTransactions: {
          to: true,
        },
        pointOfSale: {
          pointOfSale: {
            owner: true,
          },
        },
      },
    });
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
