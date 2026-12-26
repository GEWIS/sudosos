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

import Config from '../config';
import { lockRows } from '../helpers/lock-users';
import { getLatestStatus, latestStatusSubQuery } from '../helpers/latest-status';
import {
  And,
  EntityManager,
  FindManyOptions,
  FindOperator,
  FindOptionsRelations,
  FindOptionsWhere,
  In,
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
import { InvoiceUserResponse } from '../controller/response/user-response';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import Invoice from '../entity/invoices/invoice';
import DeletedInvoiceEntry from '../entity/invoices/deleted-invoice-entry';
import {
  CreateInvoiceParams,
  UpdateInvoiceParams,
} from '../controller/request/invoice-request';
import Transaction from '../entity/transactions/transaction';
import TransferService from './transfer-service';
import TransferRequest from '../controller/request/transfer-request';
import TransactionService from './transaction-service';
import { DineroObject } from '../controller/response/dinero-object';
import { PaginationParameters } from '../helpers/pagination';
import User, { UserType } from '../entity/user/user';
import UserService from './user-service';
import SubTransactionRow from '../entity/transactions/sub-transaction-row';
import SubTransaction from '../entity/transactions/sub-transaction';
import InvoiceUser, { InvoiceUserDefaults } from '../entity/user/invoice-user';
import { UpdateInvoiceUserRequest } from '../controller/request/user-request';
import Transfer from '../entity/transactions/transfer';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import { Dinero } from 'dinero.js';
import { currentPdf } from '../helpers/pdf';
import { ConflictError, InvalidInputError, InvalidStateTransitionError, InvariantViolationError, NotFoundError } from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

export const INVOICABLE_USER_TYPES: readonly UserType[] = [
  UserType.MEMBER,
  UserType.LOCAL_USER,
  UserType.LOCAL_ADMIN,
  UserType.INVOICE,
];

export interface InvoiceTransactionsRequest {
  forId: number,
  fromDate: Date,
  tillDate?: Date,
}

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
   * Filter based on the current invoice state(s) (OR relation)
   */
  latestState?: InvoiceState | InvoiceState[]
  /**
   * Boolean if the invoice entries should be added to the response.
   */
  returnInvoiceEntries?: boolean
  /**
   * Filter on the invoice date, inclusive
   */
  fromDate?: Date,
  /**
   * Filter on the invoice date, exclusive
   */
  tillDate?: Date
  /**
   * Filter based on a partial match of the invoice description.
   */
  description?: string;
  /**
   * Filter based on a partial match of the invoice reference or description.
   */
  search?: string;
}

export interface InvoiceDriftResult {
  invoice: Invoice;
  actualAmount: Dinero;
  expectedAmount: Dinero;
  deltaAmount: Dinero;
}

interface DriftedInvoiceRow {
  id: number;
  actual: number | string;
  expected: number | string;
}

const INVOICE_RELATIONS: FindOptionsRelations<Invoice> = {
  to: true,
  invoiceStatus: true,
  transfer: { to: true, from: true },
  creditTransfer: { to: true, from: true },
  pdfs: true,
};

export default class InvoiceService extends WithManager {
  /**
   * Parses an invoiced row, or its copy on a deleted invoice, to a InvoiceEntryResponse
   */
  private static asInvoiceEntryResponse(row: SubTransactionRow | DeletedInvoiceEntry): InvoiceEntryResponse {
    const transactionId = row instanceof SubTransactionRow
      ? row.subTransaction?.transaction?.id ?? null
      : row.transactionId ?? null;
    return {
      description: row.product.name,
      amount: row.amount,
      priceInclVat: row.product.priceInclVat.toObject(),
      vatPercentage: row.product.vat.percentage,
      custom: false,
      transactionId,
    };
  }

  private static asInvoiceStatusResponse(invoiceStatus: InvoiceStatus): InvoiceStatusResponse {
    return {
      createdAt: invoiceStatus.createdAt.toISOString(),
      state: InvoiceState[invoiceStatus.state],
      changedBy: UserService.asBaseUserResponse(invoiceStatus.changedBy, false),
    } as InvoiceStatusResponse;
  }

  public static asBaseInvoiceResponse(invoice: Invoice): BaseInvoiceResponse {
    const latestStatus = getLatestStatus(invoice.invoiceStatus);
    const history = [...invoice.invoiceStatus].sort((a, b) => (
      a.createdAt.getTime() - b.createdAt.getTime() || a.id - b.id
    ));
    return {
      id: invoice.id,
      createdAt: invoice.createdAt.toISOString(),
      updatedAt: invoice.updatedAt.toISOString(),
      date: invoice.date.toISOString(),
      to: UserService.asBaseUserResponse(invoice.to, false),
      addressee: invoice.addressee,
      reference: invoice.reference,
      attention: invoice.attention,
      transfer: invoice.transfer ? TransferService.asTransferResponse(invoice.transfer) : undefined,
      creditTransfer: latestStatus.state === InvoiceState.DELETED && invoice.creditTransfer ? TransferService.asTransferResponse(invoice.creditTransfer) : undefined,
      description: invoice.description,
      pdf: currentPdf(invoice.pdfs)?.downloadName,
      currentState: InvoiceService.asInvoiceStatusResponse(latestStatus),
      history: history.map(InvoiceService.asInvoiceStatusResponse),
      city: invoice.city,
      country: invoice.country,
      postalCode: invoice.postalCode,
      street: invoice.street,
      totalInclVat: invoice.transfer.amountInclVat.toObject(),
    };
  }

  public static asInvoiceResponse(invoice: Invoice)
  : InvoiceResponse {
    const rows: Array<SubTransactionRow | DeletedInvoiceEntry> = InvoiceService.isState(invoice, InvoiceState.DELETED)
      ? [...(invoice.deletedEntries ?? [])]
      : [...(invoice.subTransactionRows ?? [])];
    rows.sort((a, b) => (
      (a instanceof SubTransactionRow ? a.id : a.subTransactionRowId)
      - (b instanceof SubTransactionRow ? b.id : b.subTransactionRowId)
    ));
    const invoiceEntries = rows.map(InvoiceService.asInvoiceEntryResponse);

    return {
      ...InvoiceService.asBaseInvoiceResponse(invoice),
      invoiceEntries,
    } as InvoiceResponse;
  }

  public static asInvoiceUserResponse(invoiceUser: InvoiceUser): InvoiceUserResponse {
    return {
      automatic: invoiceUser.automatic,
      city: invoiceUser.city,
      country: invoiceUser.country,
      postalCode: invoiceUser.postalCode,
      street: invoiceUser.street,
      user: UserService.asBaseUserResponse(invoiceUser.user, false),
    };
  }


  /**
   * Creates an invoice transfer to the recipient, checking first that the given
   * transactions all originate from them.
   * @param forId - The user which receives the Invoice/Transfer
   * @param transactions - Transactions that must all originate from the recipient
   * @param amount - The amount to transfer
   */
  public async createTransfer(forId: number,
    transactions: Transaction[], amount: DineroObject): Promise<Transfer> {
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
    return getLatestStatus(invoice.invoiceStatus).state === state;
  }

  /**
   * The fields of an invoice recorded in the audit log when it is updated.
   */
  private static auditedFields(invoice: Invoice): Record<string, unknown> {
    return {
      state: InvoiceState[getLatestStatus(invoice.invoiceStatus).state],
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
   * @param invoiceId - Database id of the invoice, not its reference
   * @param actor - The user deleting the invoice, recorded on its status and in the audit log
   * @returns the deleted invoice, or undefined when it does not exist.
   * @throws InvalidStateTransitionError when the invoice is already deleted, is paid, or its recipient is deleted.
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

  /**
   * @throws InvalidStateTransitionError when an invoice in this state can no longer be deleted.
   */
  private static assertDeletable(state: InvoiceState | null): void {
    if (state === InvoiceState.DELETED) {
      throw new InvalidStateTransitionError('Invoice is deleted.');
    }
    if (state === InvoiceState.PAID) {
      throw new InvalidStateTransitionError('Invoice is paid.');
    }
  }

  /**
   * Locks the recipient of an invoice, so a concurrent soft-delete cannot race past this check.
   * @throws InvalidStateTransitionError when the recipient is deleted.
   */
  private async lockActiveRecipient(id: number): Promise<void> {
    await lockRows(this.manager, User, [id]);
    const query = this.manager.createQueryBuilder(User, 'user')
      .select('user.deleted')
      .where('user.id = :id', { id });
    if (!Config.get().database.isSqlite) query.setLock('pessimistic_read');
    const recipient = await query.getOne();
    if (!recipient || recipient.deleted) {
      throw new InvalidStateTransitionError('Invoice recipient is deleted.');
    }
  }

  private async removeInvoice(invoiceId: number, byId: number): Promise<Invoice | undefined> {
    // Two deletions of one invoice would each post a credit transfer: run them one after another.
    await lockRows(this.manager, Invoice, [invoiceId]);
    InvoiceService.assertDeletable(await this.getCommittedTerminalState(invoiceId));

    const options = InvoiceService.getOptions({ invoiceId, returnInvoiceEntries: true });
    const invoice = await this.manager.findOne(Invoice, options);
    if (!invoice) return undefined;
    InvoiceService.assertDeletable(getLatestStatus(invoice.invoiceStatus).state);

    await this.lockActiveRecipient(invoice.to.id);

    // We create an undo transfer that sends the money back to the void.
    const { id: undoTransferId } = await new TransferService(this.manager).createTransfer({
      amount: invoice.transfer.amountInclVat.toObject(),
      description: 'Deletion of Invoice',
      fromId: invoice.to.id,
      toId: 0,
    });
    const undoTransfer = await this.manager.findOne(Transfer, { where: { id: undoTransferId } });
    if (!undoTransfer) throw new InvariantViolationError('Transfer not found during deletion of invoice, aborting');
    invoice.creditTransfer = undoTransfer;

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
      transactionId: row.subTransaction?.transaction?.id ?? null,
    }));
    await this.manager.save(DeletedInvoiceEntry, invoice.deletedEntries);
    await this.removeSubTransactionInvoice(invoice);

    await this.manager.save(Invoice, invoice);
    invoice.invoiceStatus.push(invoiceStatus);
    await this.manager.save(InvoiceStatus, invoiceStatus);

    return this.manager.findOne(Invoice, options);
  }

  /**
   * Returns DELETED or PAID when the invoice already has a committed terminal status,
   * including one committed after this transaction's MariaDB snapshot was taken.
   */
  private async getCommittedTerminalState(invoiceId: number): Promise<InvoiceState | null> {
    const query = this.manager.createQueryBuilder(InvoiceStatus, 'status')
      .where('status.invoiceId = :invoiceId', { invoiceId })
      .andWhere('status.state IN (:...states)', { states: [InvoiceState.DELETED, InvoiceState.PAID] });
    if (!Config.get().database.isSqlite) query.setLock('pessimistic_read');
    const status = await query.getOne();
    return status?.state ?? null;
  }

  /**
   * Updates the Invoice, together with the audit entry for it.
   *
   * It is not possible to change the amount or details of the transfer itself.
   *
   * @param update - The fields to change, and optionally the state to move to
   * @param actor - The user updating the invoice, recorded in the audit log
   * @returns the updated invoice, or undefined when it does not exist.
   * @throws InvalidInputError when the invoice is deleted or paid, the requested state is DELETED or
   * equals the current state, or the requested state moves backwards.
   */
  public async updateInvoice(update: UpdateInvoiceParams, actor: User): Promise<Invoice | undefined> {
    return runInSerialTransaction(this.manager, async (manager) => {
      const { invoiceId } = update;
      // Lock the invoice first, so concurrent updates see each other's committed state.
      await lockRows(manager, Invoice, [invoiceId]);
      const service = new InvoiceService(manager);
      // Diff the invoice as it stood before and after this update, so the audit entry
      // records what actually changed rather than a copy of the request body.
      const [previous] = await service.getInvoices({ invoiceId });
      const updated = await service.applyInvoiceUpdate(update);
      if (!updated || !previous) return updated;

      const [current] = await service.getInvoices({ invoiceId });
      await new AuditService(manager).log(actor, {
        action: AuditAction.INVOICE_UPDATE,
        entityType: AuditEntityType.INVOICE,
        entityId: invoiceId,
        changes: AuditService.diff(InvoiceService.auditedFields(previous), InvoiceService.auditedFields(current)),
      });
      return updated;
    });
  }

  private static parseDate(value: string | Date): Date {
    const parsed = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      throw new InvalidInputError('Invalid invoice date.');
    }
    return parsed;
  }

  /**
   * Checks whether an invoice may be updated.
   * @param current - The current state of the invoice
   * @param requested - The state to move to, or undefined when only other fields change
   * @throws InvalidInputError when the update is not allowed.
   */
  private static assertUpdatable(current: InvoiceState, requested?: InvoiceState): void {
    if (requested === InvoiceState.DELETED) {
      throw new InvalidInputError('Invoice state cannot be set to DELETED; delete the invoice instead.');
    }
    if (requested && requested === current) {
      throw new InvalidInputError('Update state is same as current state.');
    }
    if (current === InvoiceState.DELETED) {
      throw new InvalidInputError('Invoice is deleted.');
    }
    if (current === InvoiceState.PAID) {
      throw new InvalidInputError('Invoice is paid.');
    }
    if (requested && requested < current) {
      throw new InvalidInputError('Invoice state can only move forward.');
    }
  }

  private async applyInvoiceUpdate(update: UpdateInvoiceParams): Promise<Invoice | undefined> {
    const { byId, invoiceId, state, ...props } = update;
    const base: Invoice = await this.manager.findOne(Invoice, InvoiceService.getOptions({ invoiceId }));

    if (!base) return undefined;
    InvoiceService.assertUpdatable(getLatestStatus(base.invoiceStatus).state, state);

    if (state) {
      const invoiceStatus: InvoiceStatus = Object.assign(new InvoiceStatus(), {
        invoice: base,
        changedBy: byId,
        state,
      });

      await this.manager.save(InvoiceStatus, invoiceStatus);
    }

    // Writing the invoice raises its version, which makes the stored PDF outdated.
    // The state is not printed, so an update of only the state must not write it.
    if (Object.values(props).some((value) => value !== undefined)) {
      await this.manager.update(
        Invoice,
        { id: base.id },
        { ...props, date: props.date ? InvoiceService.parseDate(props.date) : undefined },
      );
    }
    const options = InvoiceService.getOptions({ invoiceId: base.id, returnInvoiceEntries: true });
    return this.manager.findOne(Invoice, options);
  }

  /**
   * Removes the invoice reference from all sub transaction rows
   */
  async removeSubTransactionInvoice(invoice: Invoice) {
    invoice.subTransactionRows = [];
    const subTransactionRows = await this.manager.find(SubTransactionRow, { where: { invoice: { id: invoice.id } } });
    // Sequential: one manager, possibly a transaction's, runs one query at a time.
    await this.manager.save(Invoice, invoice);
    for (const row of subTransactionRows) {
      row.invoice = null;
      await this.manager.save(SubTransactionRow, row);
    }
  }

  /**
   * Set a reference to an Invoice for all given sub Transactions.
   * @param invoice - The saved invoice to link the rows to
   * @param subTransactions - Sub transactions with their rows loaded
   */
  async setSubTransactionInvoice(invoice: Invoice,
    subTransactions: SubTransaction[]) {
    // Sequential: one manager, possibly a transaction's, runs one query at a time.
    for (const row of subTransactions.flatMap((tSub) => tSub.subTransactionRows)) {
      row.invoice = invoice;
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
   * @param userId - An invoice or organ user. Any other type gives `undefined`.
   */
  public async getDefaultInvoiceParams(userId: number): Promise<InvoiceUserDefaults | undefined> {
    const user = await this.manager.findOne(User, UserService.getOptions({ id: userId }));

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
   * Throws a ConflictError when any sub-transaction row is already invoiced.
   * @param transactions - Transactions with their sub-transaction rows and invoices loaded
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
   * The total incl. VAT of the given transactions' rows, in cents.
   * @param transactions - transactions with their sub-transaction rows and products loaded
   */
  public static calculateTransactionsTotal(transactions: Transaction[]): number {
    return transactions.reduce((total, transaction) => total
      + transaction.subTransactions.reduce((subTotal, subTransaction) => subTotal
        + subTransaction.subTransactionRows.reduce(
          (rowTotal, row) => rowTotal + row.amount * row.product.priceInclVat.getAmount(),
          0,
        ), 0), 0);
  }

  /**
   * Whether the requested amount equals the given total in the default currency and precision.
   * @param amount - the requested amount
   * @param totalCents - the expected total in cents
   */
  public static amountMatchesTotal(amount: DineroObject | undefined, totalCents: number): boolean {
    if (!amount) return false;
    const expected = DineroTransformer.Instance.from(totalCents).toObject();
    return amount.amount === expected.amount
      && amount.currency === expected.currency
      && amount.precision === expected.precision;
  }

  /**
   * Gets the transactions of a user that can be invoiced, newest first. Leaves out transactions
   * with an invoiced row and those paid by card terminal.
   * @param params - The user and the date range
   * @param pagination - Page to return; the count covers all pages.
   */
  public async getEligibleTransactions(
    params: InvoiceTransactionsRequest, pagination: PaginationParameters = {},
  ): Promise<[Transaction[], number]> {
    const { forId, fromDate, tillDate } = params;
    if (forId === undefined || !fromDate || Number.isNaN(fromDate.getTime())) {
      throw new InvalidInputError('forId and fromDate are required.');
    }

    const rowsOf = (transactionId: string, alias: string) => this.manager
      .createQueryBuilder(SubTransactionRow, alias)
      .innerJoin(`${alias}.subTransaction`, `${alias}Sub`)
      .select('1')
      .where(`${alias}Sub.transactionId = ${transactionId}`);
    const terminalPaymentsOf = (transactionId: string) => this.manager
      .createQueryBuilder('TerminalPayment', 'terminalPayment')
      .select('1')
      .where(`terminalPayment.finalTransactionId = ${transactionId}`);

    return this.manager.findAndCount(Transaction, {
      where: {
        from: { id: forId },
        createdAt: QueryFilter.createFilterWhereDate(fromDate, tillDate),
        // A transaction can only be invoiced as a whole, so exclude it as soon as any row is invoiced.
        id: Raw((id) => [
          `EXISTS (${rowsOf(id, 'eligibleRow').getQuery()})`,
          `NOT EXISTS (${rowsOf(id, 'invoicedRow').andWhere('invoicedRow.invoiceId IS NOT NULL').getQuery()})`,
          `NOT EXISTS (${terminalPaymentsOf(id).getQuery()})`,
        ].join(' AND ')),
      },
      relations: TransactionService.getOptions().relations,
      order: { createdAt: 'DESC', id: 'DESC' },
      withDeleted: true,
      take: pagination.take,
      skip: pagination.skip,
    });
  }

  /**
   * The fields of a new invoice that come straight from the request.
   */
  private static requestedFields(request: CreateInvoiceParams): Partial<Invoice> {
    return {
      toId: request.forId,
      addressee: request.addressee,
      attention: request.attention,
      description: request.description,
      street: request.street,
      postalCode: request.postalCode,
      city: request.city,
      country: request.country,
      reference: request.reference,
      date: request.date ? InvoiceService.parseDate(request.date) : new Date(),
    };
  }

  /**
   * Builds an unsaved invoice for a PDF preview, without creating a transfer or
   * writing any rows or files.
   * @param invoiceRequest - The invoice request to preview
   */
  public async previewInvoice(invoiceRequest: CreateInvoiceParams): Promise<Invoice> {
    const transactions = await this.manager.find(Transaction, {
      where: { id: In(invoiceRequest.transactionIDs) },
      relations: {
        subTransactions: {
          subTransactionRows: {
            product: { vat: true },
          },
        },
      },
    });

    const rows = transactions
      .flatMap((transaction) => transaction.subTransactions)
      .flatMap((subTransaction) => subTransaction.subTransactionRows)
      .sort((a, b) => a.id - b.id);
    const rowsTotal = rows.reduce((sum, row) => sum + row.amount * row.product.priceInclVat.getAmount(), 0);

    return Object.assign(new Invoice(), {
      ...InvoiceService.requestedFields(invoiceRequest),
      invoiceStatus: [Object.assign(new InvoiceStatus(), {
        state: InvoiceState.CREATED,
        createdAt: new Date(),
      })],
      subTransactionRows: rows,
      transfer: Object.assign(new Transfer(), {
        amountInclVat: DineroTransformer.Instance.from(invoiceRequest.amount?.amount ?? rowsTotal),
      }),
    });
  }

  /**
   * Creates an Invoice from the given parameters, together with the audit entry for it.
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

  /**
   * Loads the transactions of an invoice request, and checks that they can be invoiced
   * for the requested amount.
   * @throws NotFoundError when a transaction does not exist.
   * @throws ConflictError when a transaction is already invoiced.
   * @throws InvalidInputError when a transaction was paid by card terminal, or the amount is wrong.
   */
  private async getTransactionsToInvoice(
    { transactionIDs, amount }: CreateInvoiceParams,
  ): Promise<Transaction[]> {
    const transactions = await this.manager.find(Transaction,
      TransactionService.getOptions({ id: transactionIDs, includeInvoice: true }));
    if (transactions.length !== transactionIDs.length) throw new NotFoundError('Transaction not found');

    await this.checkIfInvoiced(transactions);

    const paidByTerminal = await new TransactionService(this.manager)
      .getTransactionsPaidByTerminal(transactionIDs);
    if (paidByTerminal.size > 0) {
      throw new InvalidInputError(`Transactions ${[...paidByTerminal].join(', ')} were paid by card terminal.`);
    }
    if (!InvoiceService.amountMatchesTotal(amount, InvoiceService.calculateTransactionsTotal(transactions))) {
      throw new InvalidInputError('The amount must equal the sum of the selected transactions.');
    }
    return transactions;
  }

  private async insertInvoice(invoiceRequest: CreateInvoiceParams): Promise<Invoice> {
    const { forId, byId, transactionIDs } = invoiceRequest;

    if (typeof forId !== 'number' || Number.isNaN(forId)) {
      throw new InvalidInputError('User not found.');
    }
    if (!Array.isArray(transactionIDs) || transactionIDs.length === 0) {
      throw new InvalidInputError('No transaction IDs provided.');
    }

    // Lock the transactions first, so two invoices cannot both pass the already-invoiced check below.
    await lockRows(this.manager, Transaction, transactionIDs);

    const recipient = await this.manager.findOne(User, UserService.getOptions({ id: forId }));
    if (!recipient) throw new InvalidInputError('User not found.');
    if (!INVOICABLE_USER_TYPES.includes(recipient.type)) {
      throw new InvalidInputError('User type cannot be invoiced.');
    }

    const transactions = await this.getTransactionsToInvoice(invoiceRequest);
    const transfer = await this.createTransfer(forId, transactions, invoiceRequest.amount);

    const newInvoice: Invoice = Object.assign(new Invoice(), {
      ...InvoiceService.requestedFields(invoiceRequest),
      transfer: transfer.id,
      invoiceStatus: [],
    });

    const invoiceStatus: InvoiceStatus = Object.assign(new InvoiceStatus(), {
      invoice: newInvoice,
      changedBy: byId,
      state: InvoiceState.CREATED,
    });

    // The status rows need the invoice id, so save the invoice before its statuses.
    await this.manager.save(Invoice, newInvoice);
    newInvoice.invoiceStatus.push(invoiceStatus);
    await this.manager.save(InvoiceStatus, invoiceStatus);
    await this.setSubTransactionInvoice(newInvoice, transactions.flatMap((t) => t.subTransactions));

    const options = InvoiceService.getOptions({ invoiceId: newInvoice.id, returnInvoiceEntries: true });
    return this.manager.findOne(Invoice, options);
  }

  /**
   * @returns the invoice with its statuses, transfers and recipient, or undefined when it does not exist.
   * @param invoiceId - Database id of the invoice, not its reference
   * @param returnInvoiceEntries - Whether to load the invoiced rows too
   */
  public async getSingleInvoice(invoiceId: number, returnInvoiceEntries = false): Promise<Invoice | undefined> {
    return await this.manager.findOne(Invoice, InvoiceService.getOptions({ invoiceId, returnInvoiceEntries })) ?? undefined;
  }

  public async getInvoices(params: InvoiceFilterParameters = {})
  : Promise<Invoice[]> {
    const options = { ...InvoiceService.getOptions(params) };
    return this.manager.find(Invoice, { ...options });
  }

  /**
   * Returns a page of invoices matching the filter, together with the total count.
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

  private static stateSubQuery(): string {
    return latestStatusSubQuery(InvoiceStatus, 'invoiceId', '`Invoice`.`id`');
  }

  public static getOptions(params: InvoiceFilterParameters): FindManyOptions<Invoice> {
    const filterMapping: FilterMapping = {
      toId: 'toId',
      invoiceId: 'id',
      description: '%description%',
    };

    const where: FindOptionsWhere<Invoice> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      ...(params.latestState !== undefined ? {
        invoiceStatus: {
          // Only match the latest status of each invoice.
          id: Raw((raw) => `${raw} = (${this.stateSubQuery()})`),
          state: In([params.latestState].flat()),
        },
      } : {}),
      date: QueryFilter.createFilterWhereDate(params.fromDate, params.tillDate),
    };

    const options: FindManyOptions<Invoice> = {
      where,
      relations: {
        ...INVOICE_RELATIONS,
        ...(params.returnInvoiceEntries ? {
          subTransactionRows: { product: { vat: true }, subTransaction: { transaction: true } },
          deletedEntries: { product: { vat: true } },
        } : {}),
      },
      order: { createdAt: 'DESC', id: 'DESC' },
    };
    if (params.search === undefined) return options;

    // An array of conditions is an OR.
    const matchesSearch = QueryFilter.contains('search', params.search);
    return {
      ...options,
      where: [
        { ...where, reference: matchesSearch },
        {
          ...where,
          description: where.description === undefined
            ? matchesSearch
            : And(where.description as FindOperator<string>, matchesSearch),
        },
      ],
    };
  }

  /**
   * Get all invoices that contain any subtransaction rows from the given transaction
   */
  public async getTransactionInvoices(transactionId: number): Promise<Invoice[]> {
    const transaction = await this.manager.findOne(Transaction, {
      where: { id: transactionId },
      relations: {
        subTransactions: {
          subTransactionRows: {
            invoice: { ...INVOICE_RELATIONS, invoiceStatus: { changedBy: true } },
          },
        },
      },
    });

    if (!transaction) return [];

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
   * Returns drifted invoice rows with their expected and actual amounts, and the total count.
   * A deleted invoice without a credit transfer counts as drifted with an expected amount of 0:
   * its original transfer was never reversed.
   */
  private async queryDriftedInvoiceRows(
    pagination?: PaginationParameters,
  ): Promise<{ rows: DriftedInvoiceRow[], count: number }> {
    const builder = this.manager.createQueryBuilder(Invoice, 'Invoice')
      .innerJoin('Invoice.transfer', 'transfer')
      .leftJoin(InvoiceStatus, 'status', `status.id = (${InvoiceService.stateSubQuery()})`)
      .leftJoin('Invoice.creditTransfer', 'creditTransfer')
      .leftJoin('Invoice.subTransactionRows', 'row')
      .leftJoin('row.product', 'product')
      .select('Invoice.id', 'id')
      .addSelect('transfer.amountInclVat', 'actual')
      .addSelect(
        'CASE WHEN status.state = :deletedState THEN COALESCE(creditTransfer.amountInclVat, 0) '
        + 'ELSE COALESCE(SUM(row.amount * product.priceInclVat), 0) END',
        'expected',
      )
      .addSelect('Invoice.createdAt', 'invoiceCreatedAt')
      .groupBy('Invoice.id')
      .addGroupBy('Invoice.createdAt')
      .addGroupBy('transfer.id')
      .addGroupBy('transfer.amountInclVat')
      .addGroupBy('status.state')
      .addGroupBy('creditTransfer.id')
      .addGroupBy('creditTransfer.amountInclVat')
      .setParameter('deletedState', InvoiceState.DELETED);

    const [baseSql, baseParams] = builder.getQueryAndParameters();
    const driftedSql = `SELECT * FROM (${baseSql}) AS drift WHERE drift.actual <> drift.expected`;
    const [{ total }] = await this.manager.query(
      `SELECT COUNT(*) AS total FROM (${driftedSql}) AS drifted`,
      baseParams,
    );

    const { take, skip } = pagination ?? {};
    let pageSql = `${driftedSql} ORDER BY drift.invoiceCreatedAt DESC, drift.id DESC`;
    const pageParams = [...baseParams];
    if (take !== undefined || skip !== undefined) {
      pageSql += ' LIMIT ? OFFSET ?';
      pageParams.push(take ?? Number(total), skip ?? 0);
    }
    const rows = await this.manager.query(pageSql, pageParams) as DriftedInvoiceRow[];
    return { rows, count: Number(total) };
  }

  private async hydrateDriftedInvoices(rows: DriftedInvoiceRow[]): Promise<InvoiceDriftResult[]> {
    if (rows.length === 0) return [];

    const invoices = await this.manager.find(Invoice, {
      where: { id: In(rows.map((row) => Number(row.id))) },
      relations: INVOICE_RELATIONS,
    });
    const byId = new Map(invoices.map((invoice) => [invoice.id, invoice]));

    return rows.flatMap((row) => {
      const invoice = byId.get(Number(row.id));
      if (!invoice) return [];
      const actualCents = Number(row.actual);
      const expectedCents = Number(row.expected);
      return [{
        invoice,
        actualAmount: DineroTransformer.Instance.from(actualCents),
        expectedAmount: DineroTransformer.Instance.from(expectedCents),
        deltaAmount: DineroTransformer.Instance.from(actualCents - expectedCents),
      }];
    });
  }

  /**
   * Returns all invoices with a transfer amount drift:
   * - Non-deleted invoices: transfer.amountInclVat != sum(row.amount * row.product.priceInclVat)
   * - Deleted invoices: transfer.amountInclVat != creditTransfer.amountInclVat
   *   (the credit transfer should fully reverse the original)
   * A deleted invoice without a credit transfer is reported with an expected amount of 0.
   */
  public async findDriftedInvoices(): Promise<InvoiceDriftResult[]> {
    const { rows } = await this.queryDriftedInvoiceRows();
    return this.hydrateDriftedInvoices(rows);
  }

  public async getPaginatedDriftedInvoices(
    pagination: PaginationParameters = {},
  ): Promise<[InvoiceDriftResult[], number]> {
    const { rows, count } = await this.queryDriftedInvoiceRows(pagination);
    return [await this.hydrateDriftedInvoices(rows), count];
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
