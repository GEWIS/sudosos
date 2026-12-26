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
 * @module transfers
 */

import dinero, { Dinero } from 'dinero.js';
import {
  And, Equal, FindManyOptions, FindOperator, FindOptionsWhere, In, LessThan, Raw, SelectQueryBuilder,
} from 'typeorm';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import Transfer, { TransferCategory } from '../entity/transactions/transfer';
import { TransferResponse } from '../controller/response/transfer-response';
import TransferRequest from '../controller/request/transfer-request';
import User, { UserType } from '../entity/user/user';
import UserService from './user-service';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import { PaginationParameters } from '../helpers/pagination';
import InvoiceService from './invoice-service';
import StripeService from './stripe-service';
import PayoutRequestService from './payout-request-service';
import DebtorService from './debtor-service';
import VatGroup from '../entity/vat-group';
import { toMySQLString } from '../helpers/timestamps';
import WriteOffService from './write-off-service';
import SellerPayoutService from './seller-payout-service';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import { lockRows, lockUsers } from '../helpers/lock-users';
import Config from '../config';
import BalanceService from './balance-service';
import PaymentRequestService from './payment-request-service';
import InactiveAdministrativeCostService from './inactive-administrative-cost-service';
import InactiveAdministrativeCost from '../entity/transactions/inactive-administrative-cost';
import PaymentRequest from '../entity/payment-request/payment-request';
import Fine from '../entity/fine/fine';
import {
  FinancialMutationCursor, FinancialMutationKeyset, financialMutationKeyset,
} from '../helpers/financial-mutation-cursor';
import { InvalidInputError, NotFoundError, TransferNotReversibleError } from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

/**
 * The longest description a transfer can store: the length of the `transfer.description` column.
 */
export const TRANSFER_DESCRIPTION_MAX_LENGTH = 255;

/**
 * Why {@link TransferService.verifyTransferRequest} rejected a transfer request.
 */
export type TransferVerificationFailureReason =
  | 'MISSING_PARTY'
  | 'SAME_PARTY'
  | 'INVALID_AMOUNT'
  | 'USER_NOT_FOUND'
  | 'USER_TYPE_NOT_ALLOWED'
  | 'DESCRIPTION_REQUIRED'
  | 'DESCRIPTION_TOO_LONG'
  | 'VAT_GROUP_NOT_FOUND'
  | 'INVALID_CREATED_AT';

export interface TransferFilterParameters {
  id?: number;
  fromId?: number,
  toId?: number
  fromDate?: Date,
  tillDate?: Date,
  category?: TransferCategory | TransferCategory[],
}

export interface TransferAggregateResult {
  total: Dinero;
  count: number;
}

export interface TransferSummaryResult {
  total: TransferAggregateResult;
  deposits: TransferAggregateResult;
  payoutRequests: TransferAggregateResult;
  sellerPayouts: TransferAggregateResult;
  invoices: TransferAggregateResult;
  creditInvoices: TransferAggregateResult;
  fines: TransferAggregateResult;
  waivedFines: TransferAggregateResult;
  writeOffs: TransferAggregateResult;
  inactiveAdministrativeCosts: TransferAggregateResult;
  terminalPayments: TransferAggregateResult;
  paymentRequests: TransferAggregateResult;
  manualCreations: TransferAggregateResult;
  manualDeletions: TransferAggregateResult;
  reversalCreations: TransferAggregateResult;
  reversalDeletions: TransferAggregateResult;
}

export interface TransferAggregateFilterParameters {
  fromId?: number,
  toId?: number,
  fromDate?: Date,
  tillDate?: Date,
  category?: TransferCategory,
}

export default class TransferService extends WithManager {
  public static asTransferResponse(transfer: Transfer) : TransferResponse {
    return {
      amountInclVat: transfer.amountInclVat.toObject(),
      from: UserService.asBaseUserResponse(transfer.from, false),
      to: UserService.asBaseUserResponse(transfer.to, false),
      id: transfer.id,
      description: transfer.description,
      createdAt: transfer.createdAt.toISOString(),
      updatedAt: transfer.updatedAt.toISOString(),
      invoice: transfer.invoice ? InvoiceService.asBaseInvoiceResponse(transfer.invoice) : null,
      deposit: transfer.deposit ? StripeService.asStripeDepositResponse(transfer.deposit) : null,
      payoutRequest: transfer.payoutRequest ? PayoutRequestService.asBasePayoutRequestResponse(transfer.payoutRequest) : null,
      fine: transfer.fine ? DebtorService.asFineResponse(transfer.fine) : null,
      waivedFines: transfer.waivedFines ? DebtorService.asUserFineGroupResponse(transfer.waivedFines) : null,
      writeOff: transfer.writeOff ? WriteOffService.asBaseWriteOffResponse(transfer.writeOff) : null,
      inactiveAdministrativeCost: transfer.inactiveAdministrativeCost
        ? InactiveAdministrativeCostService.asBaseInactiveAdministrativeCostResponse(transfer.inactiveAdministrativeCost) : null,
      sellerPayout: transfer.sellerPayout ? SellerPayoutService.asSellerPayoutResponse(transfer.sellerPayout) : null,
      vat: transfer.vat ? {
        id: transfer.vat.id,
        percentage: transfer.vat.percentage,
        hidden: transfer.vat.hidden,
      } : null,
      creditInvoice: transfer.creditInvoice ? InvoiceService.asBaseInvoiceResponse(transfer.creditInvoice) : null,
      terminalPayment: transfer.terminalPayment ? {
        id: transfer.terminalPayment.id,
        transactionId: transfer.terminalPayment.finalTransaction?.id ?? null,
      } : null,
      paymentRequest: transfer.paymentRequest ? PaymentRequestService.asBasePaymentRequestResponse(transfer.paymentRequest) : null,
      reversesId: transfer.reversesId ?? null,
      reversedById: transfer.reversedBy?.id ?? null,
    };
  }

  public async createTransfer(request: TransferRequest, paymentRequest?: PaymentRequest): Promise<Transfer> {
    const fromUser = request.fromId
      ? await this.manager.findOne(User, UserService.getOptions({ id: request.fromId, allowDeleted: true, allowPos: true }))
      : undefined;
    const toUser = request.toId
      ? await this.manager.findOne(User, UserService.getOptions({ id: request.toId, allowDeleted: true, allowPos: true }))
      : undefined;

    // The balance cache only adds transfers newer than its last transfer, so it would miss a
    // backdated one until the nightly recompute.
    const userIds = [fromUser?.id, toUser?.id].filter((id) => id !== undefined);
    if (request.createdAt && userIds.length > 0) {
      await new BalanceService(this.manager).clearBalanceCache(userIds);
    }

    return this.manager.getRepository(Transfer).save({
      createdAt: request.createdAt ? new Date(request.createdAt) : undefined,
      description: request.description,
      paymentRequest,
      amountInclVat: dinero(request.amount),
      from: fromUser,
      to: toUser,
      vat: request.vatId ? await this.getActiveVatGroup(request.vatId) : undefined,
    });
  }

  private async getActiveVatGroup(id: number): Promise<VatGroup> {
    const vat = await this.manager.findOne(VatGroup, { where: { id, deleted: false } });
    if (!vat) throw new Error(`VAT group ${id} does not exist or is deleted.`);
    return vat;
  }

  /**
   * Returns transfers matching the filters, newest first.
   * @param filters - Parameters to query the transfers with
   * @param pagination - Page to return; the count covers all pages.
   * @param user - Only return transfers from or to this user
   * @param after - Only return transfers that sort after this cursor; the count ignores it
   */
  public async getTransfers(filters: TransferFilterParameters = {},
    pagination: PaginationParameters = {}, user?: User, after?: FinancialMutationCursor)
  : Promise<[Transfer[], number]> {
    const { take, skip } = pagination;

    const filterMapping: FilterMapping = {
      id: 'id',
      fromId: 'fromId',
      toId: 'toId',
      type: 'type',
    };

    let whereClause: FindOptionsWhere<Transfer> = QueryFilter.createFilterWhereClause(filterMapping, filters);

    if (filters.fromDate && filters.tillDate) {
      whereClause = {
        ...whereClause,
        createdAt: Raw(
          (alias) => `${alias} >= :fromDate AND ${alias} < :tillDate`,
          { fromDate: toMySQLString(filters.fromDate), tillDate: toMySQLString(filters.tillDate) },
        ),
      };
    } else if (filters.fromDate) {
      whereClause = {
        ...whereClause,
        createdAt: Raw(
          (alias) => `${alias} >= :fromDate`,
          { fromDate: toMySQLString(filters.fromDate) },
        ),
      };
    } else if (filters.tillDate) {
      whereClause = {
        ...whereClause,
        createdAt: Raw(
          (alias) => `${alias} < :tillDate`,
          { tillDate: toMySQLString(filters.tillDate) },
        ),
      };
    }
    if (filters.category !== undefined) {
      const categories = Array.isArray(filters.category) ? filters.category : [filters.category];
      const subQueries = categories.map((c) => this.buildCategorySubQuery(c).getQuery());
      whereClause = {
        ...whereClause,
        id: Raw(alias => (subQueries.length === 0
          ? '1 = 0'
          : `(${subQueries.map((q) => `${alias} IN (${q})`).join(' OR ')})`)),
      };
    }

    let whereOptions: any = [];

    // Apparently this is how you make a and-or clause in typeorm without a query builder.
    if (user) {
      whereOptions = [{
        fromId: user.id,
        ...whereClause,
      }, {
        toId: user.id,
        ...whereClause,
      }];
    } else {
      whereOptions = whereClause;
    }

    const options: FindManyOptions<Transfer> = {
      where: after
        ? TransferService.applyKeyset(whereOptions, financialMutationKeyset(this.manager, 'transfer', after))
        : whereOptions,
      relations: {
        from: true, to: true, vat: true, writeOff: true,
        invoice: {
          to: true,
          invoiceStatus: true,
          transfer: { to: true, from: true },
          creditTransfer: { to: true, from: true },
          pdfs: true,
        },
        deposit: { stripePaymentIntent: { paymentIntentStatuses: true } },
        payoutRequest: { payoutRequestStatus: true, requestedBy: true },
        sellerPayout: { requestedBy: true },
        fine: { userFineGroup: { user: true }, fineHandoutEvent: true },
        waivedFines: { fines: { userFineGroup: true, fineHandoutEvent: true } },
        inactiveAdministrativeCost: {  transfer: true  },
        creditInvoice: {
          to: true,
          invoiceStatus: true,
          transfer: { to: true, from: true },
          creditTransfer: { to: true, from: true },
          pdfs: true,
        },
        terminalPayment: { finalTransaction: true },
        paymentRequest: { for: true, createdBy: true, cancelledBy: true, fulfilledBy: true },
      },
      take,
      skip,
      order: { createdAt: 'DESC', id: 'DESC' },
    };

    const [transfers, count] = await Promise.all([
      this.manager.find(Transfer, options),
      this.manager.count(Transfer, { ...options, where: whereOptions }),
    ]);
    await this.loadReversals(transfers);

    const fines: Fine[] = [];
    const inactiveCosts: InactiveAdministrativeCost[] = [];
    for (const transfer of transfers) {
      if (transfer.fine) {
        transfer.fine.transfer = transfer;
        fines.push(transfer.fine);
      }
      if (transfer.waivedFines?.fines) {
        fines.push(...transfer.waivedFines.fines);
      }
      if (transfer.inactiveAdministrativeCost) {
        transfer.inactiveAdministrativeCost.transfer = transfer;
        inactiveCosts.push(transfer.inactiveAdministrativeCost);
      }
    }
    if (fines.length > 0) {
      await new DebtorService(this.manager).markFinesReported(fines);
    }
    if (inactiveCosts.length > 0) {
      await new InactiveAdministrativeCostService(this.manager).markInactiveAdministrativeCostsReported(inactiveCosts);
    }

    return [transfers, count];
  }

  /**
   * Sets `reversedBy` on the given transfers, and links their seller payouts back to them, which
   * need it to tell whether they are reversed. This is a separate query, because the query in
   * {@link getTransfers} already joins as many tables as MariaDB allows (61).
   */
  private async loadReversals(transfers: Transfer[]): Promise<void> {
    if (transfers.length === 0) return;
    const reversals = await this.manager.find(Transfer, { where: { reversesId: In(transfers.map((t) => t.id)) } });
    const byOriginalId = new Map(reversals.map((reversal) => [reversal.reversesId, reversal]));
    for (const transfer of transfers) {
      transfer.reversedBy = byOriginalId.get(transfer.id) ?? null;
      if (transfer.sellerPayout) transfer.sellerPayout.transfer = transfer;
    }
  }

  private static applyKeyset(
    where: FindOptionsWhere<Transfer> | FindOptionsWhere<Transfer>[],
    { createdAtSql, params, tie }: FinancialMutationKeyset,
  ): FindOptionsWhere<Transfer>[] {
    const createdAt = (op: string) => Raw((alias) => `${alias} ${op} (${createdAtSql})`, params);
    let keysets: { createdAt: FindOperator<Date>, id?: FindOperator<number> }[];
    if (tie === 'all') keysets = [{ createdAt: createdAt('<=') }];
    else if (tie === 'none') keysets = [{ createdAt: createdAt('<') }];
    else keysets = [{ createdAt: createdAt('<') }, { createdAt: createdAt('='), id: LessThan(tie) }];

    const and = <T>(existing: T | FindOperator<T> | undefined, extra: FindOperator<T>) => {
      if (existing === undefined) return extra;
      return And(existing instanceof FindOperator ? existing : Equal(existing), extra);
    };

    return (Array.isArray(where) ? where : [where]).flatMap((branch) => keysets.map((keyset) => ({
      ...branch,
      createdAt: and(branch.createdAt as Date | FindOperator<Date>, keyset.createdAt),
      ...(keyset.id ? { id: and(branch.id as number | FindOperator<number>, keyset.id) } : {}),
    })));
  }

  private static readonly CATEGORY_RELATION_MAP: Partial<Record<TransferCategory, string>> = {
    [TransferCategory.DEPOSIT]: 'deposit',
    [TransferCategory.PAYOUT_REQUEST]: 'payoutRequest',
    [TransferCategory.SELLER_PAYOUT]: 'sellerPayout',
    [TransferCategory.INVOICE]: 'invoice',
    [TransferCategory.CREDIT_INVOICE]: 'creditInvoice',
    [TransferCategory.FINE]: 'fine',
    [TransferCategory.WAIVED_FINES]: 'waivedFines',
    [TransferCategory.WRITE_OFF]: 'writeOff',
    [TransferCategory.INACTIVE_ADMINISTRATIVE_COST]: 'inactiveAdministrativeCost',
    [TransferCategory.TERMINAL_PAYMENT]: 'terminalPayment',
    [TransferCategory.PAYMENT_REQUEST]: 'paymentRequest',
  };

  private static applyCategoryFilter(
    query: SelectQueryBuilder<Transfer>,
    alias: string,
    category: TransferCategory,
  ): SelectQueryBuilder<Transfer> {
    const map = TransferService.CATEGORY_RELATION_MAP;
    switch (category) {
      case TransferCategory.MANUAL_CREATION:
      case TransferCategory.MANUAL_DELETION: {
        for (const rel of Object.values(map)) {
          query = query.leftJoin(`${alias}.${rel}`, rel).andWhere(`${rel}.id IS NULL`);
        }
        return query.andWhere(`${alias}.reversesId IS NULL`).andWhere(
          category === TransferCategory.MANUAL_CREATION ? `${alias}.fromId IS NULL` : `${alias}.toId IS NULL`,
        );
      }
      // A reversal of a transfer between two users has both sides set and matches neither
      // reversal category, just as an internal manual transfer matches neither manual category.
      case TransferCategory.REVERSAL_CREATION:
        return query.andWhere(`${alias}.reversesId IS NOT NULL`).andWhere(`${alias}.fromId IS NULL`);
      case TransferCategory.REVERSAL_DELETION:
        return query.andWhere(`${alias}.reversesId IS NOT NULL`).andWhere(`${alias}.toId IS NULL`);
      case TransferCategory.DEPOSIT:
        // Older payment requests also have a StripeDeposit. Count their credit once.
        return query.innerJoin(`${alias}.deposit`, 'deposit').andWhere(`${alias}.paymentRequestId IS NULL`);
      default: {
        const rel = map[category];
        if (!rel) throw new InvalidInputError(`Unsupported transfer category: ${category}`);
        return query.innerJoin(`${alias}.${rel}`, rel);
      }
    }
  }

  private buildCategorySubQuery(category: TransferCategory): SelectQueryBuilder<Transfer> {
    const query = this.manager.createQueryBuilder(Transfer, 'subTransfer')
      .select('subTransfer.id');
    return TransferService.applyCategoryFilter(query, 'subTransfer', category);
  }

  /**
   * @returns the transfer with its from and to users, or null when it does not exist.
   */
  public async getTransfer(id: number): Promise<Transfer | null> {
    return this.manager.findOne(Transfer, { where: { id }, relations: { from: true, to: true } });
  }

  /**
   * Create a manual transfer, together with the audit entry for it.
   * @param request - the transfer to create.
   * @param actor - the user creating the transfer, recorded in the audit log.
   */
  public async postTransfer(request: TransferRequest, actor: User) : Promise<Transfer> {
    return runInTransaction(this.manager, async (manager) => {
      const transfer = await new TransferService(manager).createTransfer({
        ...request,
        description: request.description?.trim(),
      });
      await new AuditService(manager).log(actor, {
        action: AuditAction.TRANSFER_CREATE,
        entityType: AuditEntityType.TRANSFER,
        entityId: transfer.id,
        changes: {
          fromId: request.fromId,
          toId: request.toId,
          amount: request.amount,
          description: transfer.description,
          vatId: request.vatId ?? null,
          createdAt: request.createdAt ?? null,
        },
      });
      return transfer;
    });
  }

  /**
   * Checks whether a transfer request may be created. See {@link TransferVerificationFailureReason}
   * for the rules. An unset side (no id, or 0) is the void.
   */
  public async verifyTransferRequest(request: TransferRequest)
  : Promise<{ valid: true } | { valid: false; reason: TransferVerificationFailureReason }> {
    const reject = (reason: TransferVerificationFailureReason) => ({ valid: false as const, reason });

    if (!request.fromId && !request.toId) return reject('MISSING_PARTY');
    if (request.fromId && request.fromId === request.toId) return reject('SAME_PARTY');
    if (!request.amount || !Number.isInteger(request.amount.amount) || request.amount.amount <= 0
      || request.amount.precision !== dinero.defaultPrecision
      || request.amount.currency !== dinero.defaultCurrency) return reject('INVALID_AMOUNT');

    for (const id of [request.fromId, request.toId]) {
      if (!id) continue;
      const user = await this.manager.findOne(User, UserService.getOptions({ id, allowPos: true }));
      if (!user) return reject('USER_NOT_FOUND');
      // Point of sale and integration users are system accounts that never hold money.
      const allowedTypes = [UserType.MEMBER, UserType.ORGAN, UserType.LOCAL_USER, UserType.LOCAL_ADMIN, UserType.INVOICE];
      if (!allowedTypes.includes(user.type)) return reject('USER_TYPE_NOT_ALLOWED');
    }

    const description = typeof request.description === 'string' ? request.description.trim() : '';
    if (!description) return reject('DESCRIPTION_REQUIRED');
    if (description.length > TRANSFER_DESCRIPTION_MAX_LENGTH) return reject('DESCRIPTION_TOO_LONG');

    if (request.vatId && !(await this.manager.exists(VatGroup, { where: { id: request.vatId, deleted: false } }))) {
      return reject('VAT_GROUP_NOT_FOUND');
    }

    if (request.createdAt != null) {
      const createdAt = typeof request.createdAt === 'string' ? new Date(request.createdAt) : undefined;
      if (!createdAt || Number.isNaN(createdAt.getTime()) || createdAt > new Date()) {
        return reject('INVALID_CREATED_AT');
      }
    }

    return { valid: true };
  }

  /**
   * Returns the aggregate (SUM and COUNT) of transfers matching the given filters.
   * The aggregation is performed entirely on the database side.
   * @param filters - Optional filters to narrow the set of transfers
   */
  public async getTransferAggregate(filters: TransferAggregateFilterParameters = {}): Promise<TransferAggregateResult> {
    let query = this.manager.createQueryBuilder(Transfer, 'transfer');

    if (filters.category !== undefined) {
      query = TransferService.applyCategoryFilter(query, 'transfer', filters.category);
    }

    if (filters.fromId !== undefined) {
      query = query.andWhere('transfer.fromId = :fromId', { fromId: filters.fromId });
    }
    if (filters.toId !== undefined) {
      query = query.andWhere('transfer.toId = :toId', { toId: filters.toId });
    }
    if (filters.fromDate) {
      query = query.andWhere('transfer.createdAt >= :fromDate', { fromDate: toMySQLString(filters.fromDate) });
    }
    if (filters.tillDate) {
      query = query.andWhere('transfer.createdAt < :tillDate', { tillDate: toMySQLString(filters.tillDate) });
    }

    const result = await query
      .select('COALESCE(SUM(transfer.amountInclVat), 0)', 'total')
      .addSelect('COUNT(transfer.id)', 'count')
      .getRawOne();

    return {
      total: DineroTransformer.Instance.from(parseInt(result?.total ?? '0', 10)),
      count: parseInt(result?.count ?? '0', 10),
    };
  }

  /**
   * Returns an aggregate breakdown of transfers for every category plus an overall total.
   * All filters except `category` are forwarded to each per-category query.
   * @param filters - Optional filters (fromId, toId, fromDate, tillDate)
   */
  public async getTransferSummary(filters: Omit<TransferAggregateFilterParameters, 'category'> = {}): Promise<TransferSummaryResult> {
    const [total, deposits, payoutRequests, sellerPayouts, invoices, creditInvoices, fines, waivedFines, writeOffs, inactiveAdministrativeCosts, terminalPayments, paymentRequests, manualCreations, manualDeletions, reversalCreations, reversalDeletions] = await Promise.all([
      this.getTransferAggregate(filters),
      this.getTransferAggregate({ ...filters, category: TransferCategory.DEPOSIT }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.PAYOUT_REQUEST }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.SELLER_PAYOUT }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.INVOICE }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.CREDIT_INVOICE }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.FINE }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.WAIVED_FINES }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.WRITE_OFF }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.INACTIVE_ADMINISTRATIVE_COST }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.TERMINAL_PAYMENT }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.PAYMENT_REQUEST }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.MANUAL_CREATION }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.MANUAL_DELETION }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.REVERSAL_CREATION }),
      this.getTransferAggregate({ ...filters, category: TransferCategory.REVERSAL_DELETION }),
    ]);

    return { total, deposits, payoutRequests, sellerPayouts, invoices, creditInvoices, fines, waivedFines, writeOffs, inactiveAdministrativeCosts, terminalPayments, paymentRequests, manualCreations, manualDeletions, reversalCreations, reversalDeletions };
  }

  /**
   * Undoes a manual transfer by reversing it, together with the audit entry for it. The
   * transfer itself is kept.
   * @param id - the id of the transfer to undo.
   * @param actor - the user undoing the transfer, recorded in the audit log.
   * @returns the reversal.
   * @throws NotFoundError when the transfer does not exist.
   * @throws TransferNotReversibleError when another entity references the transfer, or
   * {@link reverseTransfer} refuses it.
   */
  public async deleteTransfer(id: number, actor: User): Promise<Transfer> {
    return runInSerialTransaction(this.manager, async (manager) => {
      await lockRows(manager, Transfer, [id]);
      const service = new TransferService(manager);
      if (await service.isLinked(id)) throw new TransferNotReversibleError('TRANSFER_REFERENCED');

      const { transfer, reversal } = await service.reverseTransfer(id);
      await new AuditService(manager).log(actor, {
        action: AuditAction.TRANSFER_DELETE,
        entityType: AuditEntityType.TRANSFER,
        entityId: id,
        changes: {
          fromId: transfer.fromId ?? undefined,
          toId: transfer.toId ?? undefined,
          amount: transfer.amountInclVat.toObject(),
          description: transfer.description,
          reversedById: reversal.id,
        },
      });
      return reversal;
    });
  }

  /**
   * Whether the transfer belongs to another record, such as an invoice or a fine.
   */
  private async isLinked(id: number): Promise<boolean> {
    const links = Object.values(TransferService.CATEGORY_RELATION_MAP);
    const query = this.manager.createQueryBuilder(Transfer, 'transfer')
      .select('transfer.id', 'id')
      .where('transfer.id = :id', { id })
      .limit(1);
    for (const link of links) {
      query.leftJoin(`transfer.${link}`, link).addSelect(`${link}.id`, link);
    }
    const row = await query.getRawOne<Record<string, number | null>>();
    return row != null && links.some((link) => row[link] != null);
  }

  /**
   * Posts the opposite of a transfer, dated now and linked to it, and keeps the original.
   * Unlike {@link createTransfer}, a reversal does not count as activity for the users
   * involved; the transfer it reverses stops counting too, so reversing can make them
   * inactive again.
   *
   * Call it inside a transaction started with `runInSerialTransaction` that, before its first
   * read, locked the transfer, or the user whose lock guards its record. Otherwise a concurrent reversal can
   * go unnoticed until the insert fails on the unique `reversesId`.
   * @param id - the id of the transfer to reverse.
   * @returns the original transfer and its reversal.
   * @throws NotFoundError when the transfer does not exist.
   * @throws TransferNotReversibleError when the transfer is a reversal, is already reversed,
   * or one of its users is deleted.
   */
  public async reverseTransfer(id: number): Promise<{ transfer: Transfer, reversal: Transfer }> {
    const transfer = await this.manager.findOne(Transfer, {
      where: { id },
      relations: { vat: true, reversedBy: true },
    });
    if (!transfer) throw new NotFoundError('Transfer not found');
    if (transfer.reversesId != null) throw new TransferNotReversibleError('TRANSFER_IS_REVERSAL');
    if (transfer.reversedBy) throw new TransferNotReversibleError('TRANSFER_ALREADY_REVERSED');

    const partyIds = [...new Set([transfer.fromId, transfer.toId].filter((uid): uid is number => uid != null))];
    if (partyIds.length > 0) {
      // Lock the involved users so a concurrent deleteUser or write-off cannot race past the check below.
      await lockUsers(this.manager, partyIds);
      const partiesQuery = this.manager.createQueryBuilder(User, 'user')
        .select(['user.id', 'user.deleted'])
        .where('user.id IN (:...ids)', { ids: partyIds });
      if (!Config.get().database.isSqlite) partiesQuery.setLock('pessimistic_read');
      const parties = await partiesQuery.getMany();
      if (parties.length !== partyIds.length || parties.some((u) => u.deleted)) {
        throw new TransferNotReversibleError('USER_DELETED');
      }
      // The reversal is dated now, so the cache would miss it when its last transfer is dated
      // later, such as a seller payout whose window is still open.
      await new BalanceService(this.manager).clearBalanceCache(partyIds);
    }

    const reversal = await this.manager.save(Transfer, Object.assign(new Transfer(), {
      fromId: transfer.toId,
      toId: transfer.fromId,
      amountInclVat: transfer.amountInclVat,
      vat: transfer.vat,
      description: `Reversal of transfer ${id}`,
      reversesId: id,
    }));
    return { transfer, reversal };
  }

  /**
   * Invalidates the balance cache of both sides of a transfer.
   * @param transfer - the transfer whose users to invalidate.
   */
  public async invalidateBalanceCaches(transfer: Transfer): Promise<void> {
    const userIds: number[] = [];
    if (transfer.from?.id !== undefined) {
      userIds.push(transfer.from.id);
    }
    if (transfer.to?.id !== undefined) {
      userIds.push(transfer.to.id);
    }

    if (userIds.length > 0) {
      await new BalanceService(this.manager).clearBalanceCache(userIds);
    }
  }
}
