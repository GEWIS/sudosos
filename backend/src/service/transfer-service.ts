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
 * This is the module page of transfer-service.
 *
 * @module transfers
 */

import dinero, { Dinero } from 'dinero.js';
import {
  And, EntityManager, Equal, FindManyOptions, FindOperator, FindOptionsWhere, LessThan, Raw, SelectQueryBuilder,
} from 'typeorm';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import Transfer from '../entity/transactions/transfer';
import { TransferResponse } from '../controller/response/transfer-response';
import TransferRequest from '../controller/request/transfer-request';
import User from '../entity/user/user';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import { PaginationParameters } from '../helpers/pagination';
import { RequestWithToken } from '../middleware/token-middleware';
import { asDate, asNumber } from '../helpers/validators';
import { parseUserToBaseResponse, parseVatGroupToResponse } from '../helpers/revision-to-response';
import InvoiceService from './invoice-service';
import StripeService from './stripe-service';
import PayoutRequestService from './payout-request-service';
import DebtorService from './debtor-service';
import VatGroup from '../entity/vat-group';
import { toMySQLString } from '../helpers/timestamps';
import WriteOffService from './write-off-service';
import SellerPayoutService from './seller-payout-service';
import WithManager from '../database/with-manager';
import BalanceService from './balance-service';
import PaymentRequestService from './payment-request-service';
import PaymentRequest from '../entity/payment-request/payment-request';
import {
  FinancialMutationCursor, FinancialMutationKeyset, financialMutationKeyset,
} from '../helpers/financial-mutation-cursor';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors';

export interface TransferFilterParameters {
  id?: number;
  fromId?: number,
  toId?: number
  fromDate?: Date,
  tillDate?: Date,
  category?: TransferCategory | TransferCategory[],
}

export enum TransferCategory {
  DEPOSIT = 'deposit',
  PAYOUT_REQUEST = 'payoutRequest',
  SELLER_PAYOUT = 'sellerPayout',
  INVOICE = 'invoice',
  CREDIT_INVOICE = 'creditInvoice',
  FINE = 'fine',
  WAIVED_FINES = 'waivedFines',
  WRITE_OFF = 'writeOff',
  INACTIVE_ADMINISTRATIVE_COST = 'inactiveAdministrativeCost',
  TERMINAL_PAYMENT = 'terminalPayment',
  PAYMENT_REQUEST = 'paymentRequest',
  /**
   * Orphaned transfer with no entity attached where fromId IS NULL — money entering the system
   * without a linked deposit, invoice, etc.
   */
  MANUAL_CREATION = 'manualCreation',
  /**
   * Orphaned transfer with no entity attached where toId IS NULL — money leaving the system
   * without a linked payout request, invoice, etc.
   */
  MANUAL_DELETION = 'manualDeletion',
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
}

export interface TransferAggregateFilterParameters {
  fromId?: number,
  toId?: number,
  fromDate?: Date,
  tillDate?: Date,
  category?: TransferCategory,
}

export function parseGetTransferFilters(req: RequestWithToken): TransferFilterParameters {
  const { category } = req.query;
  if (category !== undefined && !Object.values(TransferCategory).includes(category as TransferCategory)) {
    throw new InvalidInputError(`Invalid category '${category}'. Must be one of: ${Object.values(TransferCategory).join(', ')}`);
  }
  return {
    id: asNumber(req.query.id),
    fromId: asNumber(req.query.fromId),
    toId: asNumber(req.query.toId),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    category: category as TransferCategory | undefined,
  };
}

export function parseGetTransferSummaryFilters(req: RequestWithToken): Omit<TransferAggregateFilterParameters, 'category'> {
  return {
    fromId: asNumber(req.query.fromId),
    toId: asNumber(req.query.toId),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
  };
}

export function parseGetTransferAggregateFilters(req: RequestWithToken): TransferAggregateFilterParameters {
  const { category } = req.query;
  if (category !== undefined && !Object.values(TransferCategory).includes(category as TransferCategory)) {
    throw new InvalidInputError(`Invalid category '${category}'. Must be one of: ${Object.values(TransferCategory).join(', ')}`);
  }
  return {
    fromId: asNumber(req.query.fromId),
    toId: asNumber(req.query.toId),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    category: category as TransferCategory | undefined,
  };
}

export default class TransferService extends WithManager {
  public static asTransferResponse(transfer: Transfer) : TransferResponse {
    return {
      amountInclVat: transfer.amountInclVat.toObject(),
      from: parseUserToBaseResponse(transfer.from, false),
      to: parseUserToBaseResponse(transfer.to, false),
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
      inactiveAdministrativeCost: transfer.inactiveAdministrativeCost ? transfer.inactiveAdministrativeCost.toBaseResponse() : null,
      sellerPayout: transfer.sellerPayout ? SellerPayoutService.asSellerPayoutResponse(transfer.sellerPayout) : null,
      vat: transfer.vat ? parseVatGroupToResponse(transfer.vat) : null,
      creditInvoice: transfer.creditInvoice ? InvoiceService.asBaseInvoiceResponse(transfer.creditInvoice) : null,
      terminalPayment: transfer.terminalPayment ? {
        id: transfer.terminalPayment.id,
        transactionId: transfer.terminalPayment.finalTransaction?.id ?? null,
      } : null,
      paymentRequest: transfer.paymentRequest ? PaymentRequestService.asBasePaymentRequestResponse(transfer.paymentRequest) : null,
    };
  }

  /**
   * A transfer counts as activity, so a user that was warned about inactive administrative
   * costs should be warned again the next time they become inactive.
   * @param user
   */
  private async resetInactiveNotification(user?: User): Promise<void> {
    if (!user?.inactiveNotificationSend) return;
    user.inactiveNotificationSend = false;
    await this.manager.update(User, user.id, { inactiveNotificationSend: false });
  }

  public async createTransfer(request: TransferRequest, paymentRequest?: PaymentRequest): Promise<Transfer> {
    const fromUser = request.fromId ? await this.manager.findOne(User, { where: { id: request.fromId } }) : undefined;
    const toUser = request.toId ? await this.manager.findOne(User, { where: { id: request.toId } }) : undefined;

    // The handout transfer itself also resets the flag. That's fine: handout transfers don't count as activity,
    // so the user stays in the 3y+ window and never falls back into the notification window.
    await this.resetInactiveNotification(fromUser);
    await this.resetInactiveNotification(toUser);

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
   * Query to return transfers from the database
   * @param filters - Parameters to query the transfers with
   * @param pagination
   * @param user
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

    // Apply from/till date filters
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
        invoice: { invoiceStatus: true, transfer: true },
        deposit: { stripePaymentIntent: { paymentIntentStatuses: true } },
        payoutRequest: { payoutRequestStatus: true, requestedBy: true },
        sellerPayout: { requestedBy: true },
        fine: { userFineGroup: { user: true }, fineHandoutEvent: true },
        waivedFines: { fines: { userFineGroup: true, fineHandoutEvent: true } },
        inactiveAdministrativeCost: {  transfer: true  },
        creditInvoice: { invoiceStatus: true, transfer: true },
        terminalPayment: { finalTransaction: true },
        paymentRequest: { for: true, createdBy: true, cancelledBy: true, fulfilledBy: true },
      },
      take,
      skip,
      order: { createdAt: 'DESC', id: 'DESC' },
    };

    return Promise.all([
      this.manager.find(Transfer, options),
      this.manager.count(Transfer, { ...options, where: whereOptions }),
    ]);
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
        return query.andWhere(
          category === TransferCategory.MANUAL_CREATION ? `${alias}.fromId IS NULL` : `${alias}.toId IS NULL`,
        );
      }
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

  public async postTransfer(request: TransferRequest) : Promise<Transfer> {
    const transfer = await this.createTransfer(request);
    return transfer;
  }

  /**
   * Whether a transfer request may be created: a positive whole amount in the
   * default currency, at least one side set, every side that is set an existing
   * user who is not deleted, and any VAT group existing and not deleted.
   * An unset side (no id, or 0) is the void.
   */
  public async verifyTransferRequest(request: TransferRequest) : Promise<boolean> {
    if (!request.fromId && !request.toId) return false;
    if (!request.amount || !Number.isInteger(request.amount.amount) || request.amount.amount <= 0
      || request.amount.precision !== dinero.defaultPrecision
      || request.amount.currency !== dinero.defaultCurrency) return false;

    const isActiveUser = async (id?: number) => !id
      || this.manager.exists(User, { where: { id, deleted: false } });
    if (!(await isActiveUser(request.fromId)) || !(await isActiveUser(request.toId))) return false;

    if (request.vatId && !(await this.manager.exists(VatGroup, { where: { id: request.vatId, deleted: false } }))) {
      return false;
    }
    return true;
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
    const [total, deposits, payoutRequests, sellerPayouts, invoices, creditInvoices, fines, waivedFines, writeOffs, inactiveAdministrativeCosts, terminalPayments, paymentRequests, manualCreations, manualDeletions] = await Promise.all([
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
    ]);

    return { total, deposits, payoutRequests, sellerPayouts, invoices, creditInvoices, fines, waivedFines, writeOffs, inactiveAdministrativeCosts, terminalPayments, paymentRequests, manualCreations, manualDeletions };
  }

  /**
   * Hard deletes a manual transfer.
   * @param id - the id of the transfer to delete.
   * @returns the deleted transfer, with its from and to users loaded.
   * @throws {NotFoundError} when the transfer does not exist.
   * @throws {ConflictError} when another entity references the transfer.
   */
  public async deleteTransfer(id: number): Promise<Transfer> {
    const transfer = await this.manager.findOne(Transfer, {
      where: { id },
      relations: {
        from: true,
        to: true,
        payoutRequest: true,
        sellerPayout: true,
        deposit: true,
        invoice: true,
        creditInvoice: true,
        fine: true,
        writeOff: true,
        waivedFines: true,
        terminalPayment: true,
        paymentRequest: true,
        inactiveAdministrativeCost: true,
      },
    });

    if (!transfer) {
      throw new NotFoundError('Transfer not found');
    }

    if (transfer.paymentRequest || transfer.terminalPayment || transfer.payoutRequest || transfer.sellerPayout || transfer.deposit || transfer.invoice || transfer.creditInvoice || transfer.fine || transfer.writeOff || transfer.waivedFines || transfer.inactiveAdministrativeCost) {
      throw new ConflictError('Cannot delete transfer because it is referenced by another entity');
    }

    await this.manager.delete(Transfer, id);

    await TransferService.invalidateBalanceCaches(transfer, this.manager);
    return transfer;
  }

  /**
   * Invalidates the balance cache of both sides of a transfer.
   * @param transfer - the transfer whose users to invalidate.
   * @param manager - the manager to clear the cache with, so that a caller running in a
   * database transaction does not wait on its own locks from a second connection.
   */
  public static async invalidateBalanceCaches(transfer: Transfer, manager?: EntityManager): Promise<void> {
    // both the from and to users' balances are affected by a transfer
    const userIds: number[] = [];
    if (transfer.from?.id !== undefined) {
      userIds.push(transfer.from.id);
    }
    if (transfer.to?.id !== undefined) {
      userIds.push(transfer.to.id);
    }

    if (userIds.length > 0) {
      await new BalanceService(manager).clearBalanceCache(userIds);
    }
  }
}
