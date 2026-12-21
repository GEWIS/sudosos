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
 * This is the page of invoice-service.
 *
 * @module invoicing
 */

import Config from '../config';
import { lockRows } from '../helpers/lock-users';
import {
  EntityManager,
  FindManyOptions,
  FindOptionsRelations,
  FindOptionsWhere,
  In,
  IsNull,
  Raw,
} from 'typeorm';
import InvoiceStatus, { InvoiceState } from '../entity/invoices/invoice-status';
import {
  BaseInvoiceResponse,
  InvoiceDriftResponse,
  InvoiceEntryResponse,
  InvoiceResponse,
  InvoiceStatusResponse,
} from '../controller/response/invoice-response';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import Invoice from '../entity/invoices/invoice';
import DeletedInvoiceEntry from '../entity/invoices/deleted-invoice-entry';
import {
  CreateInvoiceParams, InvoiceTransactionsRequest,
  UpdateInvoiceParams,
} from '../controller/request/invoice-request';
import Transaction from '../entity/transactions/transaction';
import TransferService from './transfer-service';
import TransferRequest from '../controller/request/transfer-request';
import TransactionService from './transaction-service';
import { DineroObjectRequest } from '../controller/request/dinero-request';
import { TransactionResponse } from '../controller/response/transaction-response';
import { RequestWithToken } from '../middleware/token-middleware';
import { asBoolean, asDate, asInvoiceState, asNumber } from '../helpers/validators';
import { PaginationParameters } from '../helpers/pagination';
import User, { UserType } from '../entity/user/user';
import UserService from './user-service';
import SubTransactionRow from '../entity/transactions/sub-transaction-row';
import { parseUserToBaseResponse } from '../helpers/revision-to-response';
import SubTransaction from '../entity/transactions/sub-transaction';
import InvoiceUser, { InvoiceUserDefaults } from '../entity/user/invoice-user';
import { UpdateInvoiceUserRequest } from '../controller/request/user-request';
import Transfer from '../entity/transactions/transfer';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import { AppDataSource } from '../database/app-data-source';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import { Dinero } from 'dinero.js';
import InvoicePdf from '../entity/file/invoice-pdf';
import { ConflictError, InvalidInputError, InvalidStateTransitionError, InvariantViolationError, NotFoundError } from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

export interface InvoiceFilterParameters {
  /**
   * Filter based on to user.
   */
  toId?: number;
  /**
   * Filter based on InvoiceId
   */
  invoiceId?: number;
  /**
   * Filter based on the current invoice state
   */
  latestState?: InvoiceState
  /**
   * Boolean if the invoice entries should be added to the response.
   */
  returnInvoiceEntries?: boolean
  /**
   * Filter based on from date,
   */
  fromDate?: Date,
  /**
   * Filter based on till date,
   */
  tillDate?: Date
  /**
   * Filter based on a partial match of the invoice description.
   */
  description?: string;
}


export function parseInvoiceFilterParameters(req: RequestWithToken): InvoiceFilterParameters {
  return {
    toId: asNumber(req.query.toId),
    invoiceId: asNumber(req.query.invoiceId),
    latestState: asInvoiceState(req.query.currentState),
    returnInvoiceEntries: asBoolean(req.query.returnEntries),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    description: typeof req.query.description === 'string' ? req.query.description : undefined,
  };
}


export interface InvoiceDriftResult {
  invoice: Invoice;
  actualAmount: Dinero;
  expectedAmount: Dinero;
  deltaAmount: Dinero;
}

export default class InvoiceService extends WithManager {
  /**
   * Parses an invoiced row, or its copy on a deleted invoice, to a InvoiceEntryResponse
   * @param row
   */
  private static asInvoiceEntryResponse(row: SubTransactionRow | DeletedInvoiceEntry): InvoiceEntryResponse {
    return {
      description: row.product.name,
      amount: row.amount,
      priceInclVat: row.product.priceInclVat.toObject(),
      vatPercentage: row.product.vat.percentage,
      custom: false,
    };
  }

  /**
   * Parses an invoiceStatus Object to a InvoiceStatusResponse
   * @param invoiceStatus - The invoiceStatus to parse
   */
  private static asInvoiceStatusResponse(invoiceStatus: InvoiceStatus): InvoiceStatusResponse {
    return {
      state: InvoiceState[invoiceStatus.state],
      changedBy: parseUserToBaseResponse(invoiceStatus.changedBy, false),
    } as InvoiceStatusResponse;
  }

  static getLatestInvoiceStatus(invoiceStatus: InvoiceStatus[]): InvoiceStatus {
    const sorted = [...invoiceStatus].sort((a, b) => {
      const diff = b.createdAt.getTime() - a.createdAt.getTime();
      if (diff !== 0) return diff;
      return b.id - a.id;
    });
    return sorted[0];
  }

  /**
   * Parses an Invoice Object to a BaseInvoiceResponse
   * @param invoice - The Invoice to parse
   */
  public static asBaseInvoiceResponse(invoice: Invoice): BaseInvoiceResponse {
    const latestStatus = InvoiceService.getLatestInvoiceStatus(invoice.invoiceStatus);
    return {
      id: invoice.id,
      createdAt: invoice.createdAt.toISOString(),
      updatedAt: invoice.updatedAt.toISOString(),
      date: invoice.date.toISOString(),
      to: parseUserToBaseResponse(invoice.to, false),
      addressee: invoice.addressee,
      reference: invoice.reference,
      attention: invoice.attention,
      transfer: invoice.transfer ? TransferService.asTransferResponse(invoice.transfer) : undefined,
      creditTransfer: latestStatus.state === InvoiceState.DELETED && invoice.creditTransfer ? TransferService.asTransferResponse(invoice.creditTransfer) : undefined,
      description: invoice.description,
      pdf: invoice.pdf ? invoice.pdf.downloadName : undefined,
      currentState: InvoiceService.asInvoiceStatusResponse(latestStatus),
      city: invoice.city,
      country: invoice.country,
      postalCode: invoice.postalCode,
      street: invoice.street,
      totalInclVat: invoice.transfer.amountInclVat.toObject(),
    };
  }

  /**
   * Parses an Invoice Object to a InvoiceResponse
   * @param invoice - The Invoice to parse
   */
  public static asInvoiceResponse(invoice: Invoice)
    : InvoiceResponse {
    const invoiceEntries = InvoiceService.isState(invoice, InvoiceState.DELETED)
      ? invoice.deletedEntries.map(InvoiceService.asInvoiceEntryResponse)
      : invoice.subTransactionRows.map(InvoiceService.asInvoiceEntryResponse);

    return {
      ...InvoiceService.asBaseInvoiceResponse(invoice),
      invoiceEntries,
    } as InvoiceResponse;
  }

  public static toArrayResponse(invoices: Invoice[]): InvoiceResponse[] {
    return invoices.map(invoice => InvoiceService.asInvoiceResponse(invoice));
  }

  public static toArrayWithoutEntriesResponse(invoices: Invoice[]): BaseInvoiceResponse[] {
    return invoices.map(invoice => InvoiceService.asBaseInvoiceResponse(invoice));
  }


  /**
   * Creates a Transfer for an Invoice from TransactionResponses
   * @param forId - The user which receives the Invoice/Transfer
   * @param transactions - The array of transactions which to create the Transfer for
   * @param amount - The amount to transfer
   */
  public async createTransfer(forId: number,
    transactions: Transaction[], amount: DineroObjectRequest): Promise<Transfer> {
    const transactionId = transactions.length > 0 ? transactions.map((t) => t.id) : null;
    const [baseTransactions] = await new TransactionService(this.manager).getTransactions({ transactionId });

    baseTransactions.forEach((t) => {
      if (t.from.id !== forId) throw new InvalidInputError(`Transaction from ${t.from.id} not from user ${forId}`);
    });

    const transferRequest: TransferRequest = {
      amount,
      description: 'Invoice Transfer',
      fromId: 0,
      toId: forId,
    };

    return new TransferService(this.manager).createTransfer(transferRequest);
  }

  static isState(invoice: Invoice, state: InvoiceState): boolean {
    return InvoiceService.getLatestInvoiceStatus(invoice.invoiceStatus).state === state;
  }

  /**
   * The fields of an invoice recorded in the audit log when it is updated.
   */
  private static auditedFields(invoice: Invoice): Record<string, unknown> {
    return {
      state: InvoiceState[InvoiceService.getLatestInvoiceStatus(invoice.invoiceStatus).state],
      addressee: invoice.addressee,
      description: invoice.description,
      street: invoice.street,
      postalCode: invoice.postalCode,
      city: invoice.city,
      country: invoice.country,
      reference: invoice.reference,
      attention: invoice.attention,
      date: invoice.date?.toISOString(),
      amount: invoice.transfer?.amountInclVat.toObject(),
    };
  }

  /**
   * Deletes the given invoice and makes an undo transfer, together with the audit entry for it.
   * @param invoiceId
   * @param actor - The user deleting the invoice, recorded on its status and in the audit log
   * @returns the deleted invoice, or undefined when it does not exist.
   * @throws InvalidStateTransitionError when the invoice is already deleted.
   */
  public async deleteInvoice(invoiceId: number, actor: User): Promise<Invoice | undefined> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const deleted = await new InvoiceService(manager).removeInvoice(invoiceId, actor.id);
      if (deleted) await InvoiceService.logDeletion(manager, invoiceId, actor);
      return deleted;
    });
  }

  private static async logDeletion(manager: EntityManager, invoiceId: number, actor: User): Promise<void> {
    await new AuditService(manager).log(actor, {
      action: AuditAction.INVOICE_DELETE,
      entityType: AuditEntityType.INVOICE,
      entityId: invoiceId,
    });
  }

  private async removeInvoice(invoiceId: number, byId: number): Promise<Invoice | undefined> {
    // Two deletions of one invoice would each post a credit transfer: run them one after another.
    await lockRows(this.manager, Invoice, [invoiceId]);
    if (await this.isDeletedByCommittedStatus(invoiceId)) {
      throw new InvalidStateTransitionError(`Invoice ${invoiceId} is already deleted`);
    }

    // Find base invoice.
    const invoice = await this.manager.findOne(Invoice, { ...InvoiceService.getOptions({ invoiceId, returnInvoiceEntries: true }) });
    if (!invoice) return undefined;

    if (InvoiceService.isState(invoice, InvoiceState.DELETED)) {
      throw new InvalidStateTransitionError(`Invoice ${invoiceId} is already deleted`);
    }

    // Extract amount from transfer
    const amount: DineroObjectRequest = invoice.transfer.amountInclVat.toObject();

    // We create an undo transfer that sends the money back to the void.
    const undoTransfer: TransferRequest = {
      amount,
      description: 'Deletion of Invoice',
      fromId: invoice.to.id,
      toId: 0,
    };

    await new TransferService(this.manager).createTransfer(undoTransfer).then(async (response) => {
      const transfer = await this.manager.findOne(Transfer, { where: { id: response.id } });
      if (!transfer) throw new InvariantViolationError('Transfer not found during deletion of invoice, aborting');
      invoice.creditTransfer = transfer;
    });

    // Create a new InvoiceStatus
    const invoiceStatus: InvoiceStatus = Object.assign(new InvoiceStatus(), {
      invoice,
      changedBy: byId,
      state: InvoiceState.DELETED,
    });

    invoice.deletedEntries = invoice.subTransactionRows.map((row) => Object.assign(new DeletedInvoiceEntry(), {
      invoice,
      product: row.product,
      amount: row.amount,
      subTransactionRowId: row.id,
    }));
    await this.manager.save(DeletedInvoiceEntry, invoice.deletedEntries);
    await this.removeSubTransactionInvoice(invoice);

    // Add it to the invoice and save it.
    await this.manager.save(Invoice, invoice).then(async () => {
      invoice.invoiceStatus.push(invoiceStatus);
      await this.manager.save(InvoiceStatus, invoiceStatus);
    });

    const options = InvoiceService.getOptions({ invoiceId: invoice.id, returnInvoiceEntries: true });
    return this.manager.findOne(Invoice, options);
  }

  /**
   * Whether the invoice has a DELETED status, including one committed after this
   * transaction's MariaDB snapshot was taken: the read is a locking one, which
   * always sees the latest committed rows.
   */
  private async isDeletedByCommittedStatus(invoiceId: number): Promise<boolean> {
    const query = this.manager.createQueryBuilder(InvoiceStatus, 'status')
      .where('status.invoiceId = :invoiceId', { invoiceId })
      .andWhere('status.state = :state', { state: InvoiceState.DELETED });
    if (!Config.get().database.isSqlite) query.setLock('pessimistic_read');
    return (await query.getOne()) != null;
  }

  /**
   * Updates the Invoice, together with the audit entry for it. Updating the state to
   * DELETED deletes the invoice, see {@link deleteInvoice}.
   *
   * It is not possible to change the amount or details of the transfer itself.
   *
   * @param update
   * @param actor - The user updating the invoice, recorded in the audit log
   * @returns the updated invoice, or undefined when it does not exist or is deleted or paid.
   */
  public async updateInvoice(update: UpdateInvoiceParams, actor: User): Promise<Invoice | undefined> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const service = new InvoiceService(manager);
      const { invoiceId } = update;
      // Diff the invoice as it stood before and after this update, so the audit entry
      // records what actually changed rather than a copy of the request body.
      const [previous] = await service.getInvoices({ invoiceId });
      const updated = await service.applyInvoiceUpdate(update);
      if (!updated || !previous) return updated;

      if (update.state === InvoiceState.DELETED) {
        // A DELETED state deletes the invoice and applies none of the other fields,
        // so this is recorded the way DELETE /invoices/{id} is.
        await InvoiceService.logDeletion(manager, invoiceId, actor);
      } else {
        const [current] = await service.getInvoices({ invoiceId });
        await new AuditService(manager).log(actor, {
          action: AuditAction.INVOICE_UPDATE,
          entityType: AuditEntityType.INVOICE,
          entityId: invoiceId,
          changes: AuditService.diff(InvoiceService.auditedFields(previous), InvoiceService.auditedFields(current)),
        });
      }
      return updated;
    });
  }

  private async applyInvoiceUpdate(update: UpdateInvoiceParams): Promise<Invoice | undefined> {
    const { byId, invoiceId, state, amount,  ...props } = update;
    const base: Invoice = await this.manager.findOne(Invoice, InvoiceService.getOptions({ invoiceId }));

    // Return undefined if base does not exist.
    if (!base || InvoiceService.isState(base, InvoiceState.DELETED) || InvoiceService.isState(base, InvoiceState.PAID)) {
      return undefined;
    }

    if (state) {
      // Deleting is a special case of an update.
      if (state === InvoiceState.DELETED) return this.removeInvoice(base.id, byId);

      const invoiceStatus: InvoiceStatus = Object.assign(new InvoiceStatus(), {
        invoice: base,
        changedBy: byId,
        state,
      });

      // Add it to the invoice and save it.
      await this.manager.save(Invoice, base);
      base.invoiceStatus.push(invoiceStatus);
      await this.manager.save(InvoiceStatus, invoiceStatus);
    }

    if (amount) {
      await this.manager.update(Transfer, { id: base.transfer.id }, { amountInclVat: DineroTransformer.Instance.from(amount.amount) });
      await new TransferService(this.manager).invalidateBalanceCaches(base.transfer);
    }
    await this.manager.update(Invoice, { id: base.id }, { ...props, date: props.date ? new Date(props.date) : undefined });
    // The stored PDF is frozen and the amount and every prop are printed on it, so mark it stale to re-render it on the next request.
    if (base.pdf && (amount || Object.keys(props).length > 0)) await this.manager.update(InvoicePdf, { id: base.pdf.id }, { hash: '' });
    // Return the newly updated Invoice.

    const options = InvoiceService.getOptions({ invoiceId: base.id, returnInvoiceEntries: true });
    return this.manager.findOne(Invoice, options);
  }

  /**
   * Removes the invoice reference from all sub transaction rows
   * @param invoice
   */
  async removeSubTransactionInvoice(invoice: Invoice) {
    invoice.subTransactionRows = [];
    const subTransactionRows = await this.manager.find(SubTransactionRow, { where: { invoice: { id: invoice.id } } });
    // Sequential: one manager, possibly a transaction's, runs one query at a time.
    await this.manager.save(Invoice, invoice);
    for (const row of subTransactionRows) {
      row.invoice = null;
      // eslint-disable-next-line no-await-in-loop
      await this.manager.save(SubTransactionRow, row);
    }
  }

  /**
   * Set a reference to an Invoice for all given sub Transactions.
   * @param invoice
   * @param subTransactions
   */
  async setSubTransactionInvoice(invoice: Invoice,
    subTransactions: SubTransaction[]) {
    // Sequential: one manager, possibly a transaction's, runs one query at a time.
    for (const row of subTransactions.flatMap((tSub) => tSub.subTransactionRows)) {
      row.invoice = invoice;
      // eslint-disable-next-line no-await-in-loop
      await this.manager.save(SubTransactionRow, row);
    }
  }

  /**
   * The user, if it can have invoice defaults.
   * @throws NotFoundError when the user does not exist or is deleted.
   * @throws InvalidInputError when the user is not of type INVOICE or ORGAN.
   */
  private async getInvoiceableUser(userId: number): Promise<User> {
    const user = await this.manager.findOne(User, UserService.getOptions({ id: userId }));
    if (!user) throw new NotFoundError('User not found.');
    if (![UserType.INVOICE, UserType.ORGAN].includes(user.type)) {
      throw new InvalidInputError(`User is of type ${UserType[user.type]} and not of type INVOICE or ORGAN.`);
    }
    return user;
  }

  /**
   * @returns the invoice defaults of the user, or undefined when it has none.
   * @throws NotFoundError when the user does not exist or is deleted.
   * @throws InvalidInputError when the user is not of type INVOICE or ORGAN.
   */
  public async getInvoiceUser(userId: number): Promise<InvoiceUser | undefined> {
    await this.getInvoiceableUser(userId);
    return await this.manager.findOne(InvoiceUser, { where: { userId }, relations: { user: true } }) ?? undefined;
  }

  /**
   * The invoice user defaults recorded in the audit log when they are put or deleted.
   */
  private static invoiceUserAuditedFields(invoiceUser?: InvoiceUser): Record<string, unknown> {
    if (!invoiceUser) return {};
    return {
      street: invoiceUser.street,
      postalCode: invoiceUser.postalCode,
      city: invoiceUser.city,
      country: invoiceUser.country,
      automatic: invoiceUser.automatic,
    };
  }

  /**
   * Create or replace the invoice defaults of the user, together with the audit entry for it.
   * @param userId - The user whose defaults to replace.
   * @param defaults - The new billing address defaults.
   * @param actor - The user changing the defaults, recorded in the audit log.
   * @returns the stored invoice defaults.
   * @throws NotFoundError when the user does not exist or is deleted.
   * @throws InvalidInputError when the user is not of type INVOICE or ORGAN.
   */
  public async putInvoiceUser(
    userId: number, defaults: UpdateInvoiceUserRequest, actor: User,
  ): Promise<InvoiceUser> {
    return runInTransaction(this.manager, async (manager) => {
      const service = new InvoiceService(manager);
      const user = await service.getInvoiceableUser(userId);
      const previous = await manager.findOne(InvoiceUser, { where: { userId } });
      const saved = await manager.save(InvoiceUser, Object.assign(new InvoiceUser(), {
        street: defaults.street,
        postalCode: defaults.postalCode,
        city: defaults.city,
        country: defaults.country,
        automatic: defaults.automatic,
        userId: user.id,
        user,
      }));
      await new AuditService(manager).log(actor, {
        action: AuditAction.INVOICE_USER_UPDATE,
        entityType: AuditEntityType.INVOICE_USER,
        entityId: userId,
        changes: AuditService.diff(
          InvoiceService.invoiceUserAuditedFields(previous),
          InvoiceService.invoiceUserAuditedFields(saved),
        ),
      });
      return saved;
    });
  }

  /**
   * Delete the invoice defaults of the user, together with the audit entry for it.
   * @param userId - The user whose defaults to delete.
   * @param actor - The user deleting the defaults, recorded in the audit log.
   * @returns whether the user had invoice defaults.
   * @throws NotFoundError when the user does not exist or is deleted.
   * @throws InvalidInputError when the user is not of type INVOICE or ORGAN.
   */
  public async deleteInvoiceUser(userId: number, actor: User): Promise<boolean> {
    return runInTransaction(this.manager, async (manager) => {
      const service = new InvoiceService(manager);
      await service.getInvoiceableUser(userId);
      const invoiceUser = await manager.findOne(InvoiceUser, { where: { userId } });
      if (!invoiceUser) return false;
      await manager.delete(InvoiceUser, { userId });
      await new AuditService(manager).log(actor, {
        action: AuditAction.INVOICE_USER_DELETE,
        entityType: AuditEntityType.INVOICE_USER,
        entityId: userId,
        changes: AuditService.diff(InvoiceService.invoiceUserAuditedFields(invoiceUser), {}),
      });
      return true;
    });
  }

  /**
   * Returns the default Invoice Params for an invoice user.
   * @param userId
   */
  public async getDefaultInvoiceParams(userId: number): Promise<InvoiceUserDefaults> {
    const user = await this.manager.findOne(User, UserService.getOptions({ id: userId }));

    // Only load defaults for invoice and organ users.
    if (!user || ![UserType.INVOICE, UserType.ORGAN].includes(user.type)) return undefined;

    const invoiceUser = await this.manager.findOne(InvoiceUser, { where: { userId }, relations: {
      user: true,
    } });
    if (!invoiceUser) return undefined;

    const addressee = `${user.firstName} ${user.lastName}`.trim();

    const { city, country, postalCode, street } = invoiceUser;
    return {
      city,
      country,
      postalCode,
      street,
      addressee,
    };
  }

  /**
   * Checks if any of the transactions are already invoiced
   * @param transactions - The transactions to check
   */
  public async checkIfInvoiced(transactions: Transaction[]) {
    transactions.forEach((t) => {
      t.subTransactions.forEach((tSub) => {
        tSub.subTransactionRows.forEach((tSubRow) => {
          if (tSubRow.invoice) throw new ConflictError('Transaction already invoiced');
        });
      });
    });
  }

  /**
   * Gets all uninvoiced transactions for a given user
   * @param params
   */
  public async getEligibleTransactions(params: InvoiceTransactionsRequest): Promise<TransactionResponse[] | false> {
    const { forId, fromDate, tillDate } = params;
    const transactionService = new TransactionService(this.manager);

    const [tRecords] = await transactionService.getTransactions({ fromId: forId, fromDate, tillDate }, {});
    const tIds = tRecords.map((t) => t.id);
    if (tIds.length === 0) return [];

    const paidByTerminal = new Set(tRecords.filter((t) => t.paidByTerminal).map((t) => t.id));

    const transactions = await this.manager.find(Transaction, {
      where: {
        id: In(tIds),
        subTransactions: { subTransactionRows: { invoiceId: IsNull() } },
      },
      relations: TransactionService.getRelations(),
      withDeleted: true,
    });

    const response: Promise<TransactionResponse>[] = [];
    transactions.forEach((t) => response.push(
      transactionService.asTransactionResponse(t, undefined, undefined, paidByTerminal.has(t.id)),
    ));

    return Promise.all(response);
  }

  /**
   * Creates an Invoice from an CreateInvoiceRequest, together with the audit entry for it.
   * @param invoiceRequest - The Invoice request to create
   * @param actor - The user creating the invoice, recorded in the audit log
   */
  public async createInvoice(invoiceRequest: CreateInvoiceParams, actor: User): Promise<Invoice> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const created = await new InvoiceService(manager).insertInvoice(invoiceRequest);
      await new AuditService(manager).log(actor, {
        action: AuditAction.INVOICE_CREATE,
        entityType: AuditEntityType.INVOICE,
        entityId: created.id,
      });
      return created;
    });
  }

  private async insertInvoice(invoiceRequest: CreateInvoiceParams): Promise<Invoice> {
    const { forId, byId, transactionIDs } = invoiceRequest;

    // Lock the transactions first, so two invoices cannot both pass the already-invoiced check below.
    await lockRows(this.manager, Transaction, transactionIDs);
    const transactions = await this.manager.find(Transaction, {
      where: { id: In(transactionIDs) },
      relations: TransactionService.getRelations({ includeInvoice: true }),
    });
    if (transactions.length !== transactionIDs.length) throw new NotFoundError('Transaction not found');

    await this.checkIfInvoiced(transactions);

    const transfer = await this.createTransfer(forId, transactions, invoiceRequest.amount);

    // Create a new Invoice
    const newInvoice: Invoice = Object.assign(new Invoice(), {
      toId: forId,
      transfer: transfer.id,
      addressee: invoiceRequest.addressee,
      attention: invoiceRequest.attention,
      invoiceStatus: [],
      description: invoiceRequest.description,
      street: invoiceRequest.street,
      postalCode:invoiceRequest.postalCode,
      city: invoiceRequest.city,
      country: invoiceRequest.country,
      reference: invoiceRequest.reference,
      date: invoiceRequest.date,
    });

    // Create a new InvoiceStatus
    const invoiceStatus: InvoiceStatus = Object.assign(new InvoiceStatus(), {
      invoice: newInvoice,
      changedBy: byId,
      state: InvoiceState.CREATED,
    });

    // First save the Invoice, then the status.
    await this.manager.save(Invoice, newInvoice).then(async () => {
      newInvoice.invoiceStatus.push(invoiceStatus);
      await this.manager.save(InvoiceStatus, invoiceStatus);

      const subTransactions = transactions.flatMap((t) => t.subTransactions);
      await this.setSubTransactionInvoice(newInvoice, subTransactions);
    });

    const options = InvoiceService.getOptions({ invoiceId: newInvoice.id, returnInvoiceEntries: true });
    return this.manager.findOne(Invoice, options);
  }

  /**
   * @returns the invoice with its statuses, transfers and recipient, or undefined when it does not exist.
   * @param invoiceId
   * @param returnInvoiceEntries - Whether to load the invoiced rows too
   */
  public async getSingleInvoice(invoiceId: number, returnInvoiceEntries = false): Promise<Invoice | undefined> {
    return await this.manager.findOne(Invoice, InvoiceService.getOptions({ invoiceId, returnInvoiceEntries })) ?? undefined;
  }

  /**
   * Returns database entities based on the given filter params.
   * @param params - The filter params to apply
   */
  public async getInvoices(params: InvoiceFilterParameters = {})
    : Promise<Invoice[]> {
    const options = { ...InvoiceService.getOptions(params) };
    return this.manager.find(Invoice, { ...options });
  }

  /**
   * Function that returns all the invoices based on the given params.
   * @param params - The filter params to apply
   * @param pagination - The pagination params to apply
   */
  public async getPaginatedInvoices(params: InvoiceFilterParameters = {},
    pagination: PaginationParameters = {}): Promise<[Invoice[], number]> {
    const { take, skip } = pagination;
    const options = { ...InvoiceService.getOptions(params), skip, take };

    const invoices = await this.manager.find(Invoice, { ...options, take });
    const count = await this.manager.count(Invoice, options);

    return [invoices, count];
  }

  /**
   * The id of the latest status of an invoice, ordered like getLatestInvoiceStatus,
   * since createdAt alone can tie (MariaDB stores it with second precision).
   */
  public static stateSubQuery(): string {
    return AppDataSource.manager
      .createQueryBuilder(InvoiceStatus, 'latestStatus')
      .select('latestStatus.id')
      .where('latestStatus.invoiceId = `Invoice`.`id`')
      .orderBy('latestStatus.createdAt', 'DESC')
      .addOrderBy('latestStatus.id', 'DESC')
      .limit(1)
      .getSql();
  }

  public static getOptions(params: InvoiceFilterParameters): FindManyOptions<Invoice> {
    const filterMapping: FilterMapping = {
      currentState: 'currentState',
      toId: 'toId',
      invoiceId: 'id',
      description: '%description%',
    };

    let stateFilter: FindOptionsWhere<Invoice> = { };
    if (params.latestState) {
      stateFilter.invoiceStatus = {
        // Get the latest status
        id: Raw((raw) => `${raw} = (${this.stateSubQuery()})`),
        state: params.latestState,
      };
    }

    const relations: FindOptionsRelations<Invoice> = {
      to: true,
      invoiceStatus: true,
      transfer: { to: true, from: true },
      creditTransfer: { to: true, from: true },
      pdf: true,
    };

    if (params.returnInvoiceEntries) {
      relations.subTransactionRows = {
        product: {
          vat: true,
        },
      };
      relations.deletedEntries = {
        product: {
          vat: true,
        },
      };
    }

    const options: FindManyOptions<Invoice> = {
      where: {
        ...QueryFilter.createFilterWhereClause(filterMapping, params),
        ...stateFilter,
        createdAt: QueryFilter.createFilterWhereDate(params.fromDate, params.tillDate),
      },
      order: { createdAt: 'DESC' },
    };

    return { ...options, relations };
  }

  /**
   * Get all invoices that contain any subtransaction rows from the given transaction
   * @param transactionId - The transaction ID
   * @returns Array of invoices
   */
  public async getTransactionInvoices(transactionId: number): Promise<Invoice[]> {
    // Load transaction with all relations needed
    const transaction = await this.manager.findOne(Transaction, {
      where: { id: transactionId },
      relations: {
        subTransactions: {
          subTransactionRows: {
            invoice: {
              to: true,
              invoiceStatus: { changedBy: true },
              transfer: { to: true, from: true },
              pdf: true,
            },
          },
        },
      },
    });

    if (!transaction) return [];

    // Collect all unique invoices from subtransaction rows
    const invoiceMap = new Map<number, Invoice>();
    transaction.subTransactions.forEach((subTransaction) => {
      subTransaction.subTransactionRows.forEach((row) => {
        if (row.invoice && !invoiceMap.has(row.invoice.id)) {
          invoiceMap.set(row.invoice.id, row.invoice);
        }
      });
    });

    return Array.from(invoiceMap.values());
  }

  /**
   * Returns all invoices with a transfer amount drift:
   * - Non-deleted invoices: transfer.amountInclVat != sum(row.amount * row.product.priceInclVat)
   * - Deleted invoices: transfer.amountInclVat != creditTransfer.amountInclVat
   *   (the credit transfer should fully reverse the original)
   */
  public async findDriftedInvoices(): Promise<InvoiceDriftResult[]> {
    const invoices = await this.manager.find(Invoice, {
      relations: {
        to: true,
        invoiceStatus: true,
        transfer: { to: true, from: true },
        creditTransfer: { to: true, from: true },
        pdf: true,
        subTransactionRows: { product: true },
      },
    });

    const results: InvoiceDriftResult[] = [];

    for (const invoice of invoices) {
      if (!invoice.transfer) continue;

      const actualCents = invoice.transfer.amountInclVat.getAmount();
      let expectedCents: number;

      if (InvoiceService.isState(invoice, InvoiceState.DELETED)) {
        // For deleted invoices the credit transfer should fully reverse the original
        if (!invoice.creditTransfer) continue;
        expectedCents = invoice.creditTransfer.amountInclVat.getAmount();
      } else {
        expectedCents = invoice.subTransactionRows.reduce(
          (sum, row) => sum + row.amount * row.product.priceInclVat.getAmount(),
          0,
        );
      }

      const deltaCents = actualCents - expectedCents;

      if (deltaCents !== 0) {
        results.push({
          invoice,
          actualAmount: DineroTransformer.Instance.from(actualCents),
          expectedAmount: DineroTransformer.Instance.from(expectedCents),
          deltaAmount: DineroTransformer.Instance.from(deltaCents),
        });
      }
    }

    return results;
  }

  public static asInvoiceDriftResponse(result: InvoiceDriftResult): InvoiceDriftResponse {
    return {
      invoice: InvoiceService.asBaseInvoiceResponse(result.invoice),
      actualAmount: result.actualAmount.toObject(),
      expectedAmount: result.expectedAmount.toObject(),
      deltaAmount: result.deltaAmount.toObject(),
    };
  }
}
