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

import {
  FindManyOptions,
  FindOptionsRelations,
  FindOptionsWhere,
  IsNull,
  Not,
} from 'typeorm';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import SellerPayout from '../entity/transactions/payout/seller-payout';
import { PaginationParameters } from '../helpers/pagination';
import { UpdateSellerPayoutRequest } from '../controller/request/seller-payout-request';
import TransferService from './transfer-service';
import User, { UserType } from '../entity/user/user';
import UserService from './user-service';
import {
  SellerPayoutPreviewResponse,
  SellerPayoutReportResponse,
  SellerPayoutResponse,
} from '../controller/response/seller-payout-response';
import ReportService, {
  ReportTotals, SalesDay, SalesReportService, SellerPayoutReportService,
} from './report-service';
import { SalesReport } from '../entity/report/report';
import WithManager from '../database/with-manager';
import SubTransaction from '../entity/transactions/sub-transaction';
import {
  ConflictError, InvariantViolationError, NotFoundError, SellerPayoutNotAllowedError,
} from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { lockRows, runInTransactionWithLockedUsers } from '../helpers/lock-users';
import { toMySQLString } from '../helpers/timestamps';

const TRANSFER_DESCRIPTION_PREFIX = 'Seller payout: ';

export interface SellerPayoutFilterParameters {
  sellerPayoutId?: number;
  requestedById?: number;
  fromDate?: Date;
  tillDate?: Date;
  /** Text that the reference contains. */
  reference?: string;
  /** Only reversed (`true`) or active (`false`) payouts. */
  reversed?: boolean;
}

export interface SellerPayoutWindow {
  requestedById: number;
  startDate: Date;
  endDate: Date;
}

export interface CreateSellerPayoutParams extends SellerPayoutWindow {
  reference: string;
}

export interface SellerPayoutPreview {
  report: SalesReport;
  days: SalesDay[];
}

export interface SellerPayoutReport {
  /** All sales of the seller in the window of the payout, as they are now. */
  report: SalesReport;
  /** The sales that the payout paid out. */
  linkedSales: ReportTotals;
}

export default class SellerPayoutService extends WithManager {
  public static asSellerPayoutResponse(payout: SellerPayout): SellerPayoutResponse {
    return {
      id: payout.id,
      createdAt: payout.createdAt.toISOString(),
      updatedAt: payout.updatedAt.toISOString(),
      version: payout.version,
      requestedBy: UserService.asBaseUserResponse(payout.requestedBy, false),
      amount: payout.amount.toObject(),
      startDate: payout.startDate.toISOString(),
      endDate: payout.endDate.toISOString(),
      reference: payout.reference,
      reversedAt: payout.transfer?.reversedBy?.createdAt.toISOString() ?? null,
    };
  }

  public static asSellerPayoutPreviewResponse({ report, days }: SellerPayoutPreview): SellerPayoutPreviewResponse {
    return {
      ...ReportService.asReportResponse(report),
      days: days.map(({ date, paid, unpaid }) => ({
        date,
        paid: { ...paid, totalInclVat: paid.totalInclVat.toObject() },
        unpaid: { ...unpaid, totalInclVat: unpaid.totalInclVat.toObject() },
      })),
    };
  }

  public static asSellerPayoutReportResponse({ report, linkedSales }: SellerPayoutReport): SellerPayoutReportResponse {
    return {
      ...ReportService.asReportResponse(report),
      linkedSales: {
        transactionCount: linkedSales.transactionCount,
        totalExclVat: linkedSales.totalExclVat.toObject(),
        totalInclVat: linkedSales.totalInclVat.toObject(),
      },
    };
  }

  /**
   * Whether the payout was deleted, which reverses its transfer and keeps the payout.
   * @param payout - The payout, with `transfer.reversedBy` loaded.
   */
  public static isReversed(payout: SellerPayout): boolean {
    return payout.transfer?.reversedBy != null;
  }

  public async getSellerPayouts(
    params: SellerPayoutFilterParameters,
    pagination: PaginationParameters = {},
  ): Promise<[SellerPayout[], number]> {
    const { take, skip } = pagination;
    const [data, count] = await this.manager.findAndCount(SellerPayout, {
      ...(SellerPayoutService.getOptions(params)),
      take,
      skip,
    });

    return [data, count];
  }

  /**
   * Get the sales that a new payout of the seller over this window would settle, and on which
   * days they were made. Creates nothing, and does not check for overlapping payouts.
   * @throws NotFoundError when the seller does not exist or is deleted.
   * @throws SellerPayoutNotAllowedError when the seller is not an organ.
   */
  public async previewSellerPayout({ requestedById, startDate, endDate }: SellerPayoutWindow): Promise<SellerPayoutPreview> {
    const seller = await this.manager.findOne(User, UserService.getOptions({ id: requestedById }));
    if (!seller) throw new NotFoundError(`User with ID "${requestedById}" not found.`);
    if (seller.type !== UserType.ORGAN) {
      throw new SellerPayoutNotAllowedError('INVALID_USER_TYPE', 'Only organs can get a seller payout.');
    }

    const service = new SalesReportService(this.manager);
    const parameters = { forId: requestedById, fromDate: startDate, tillDate: endDate };
    return {
      report: await service.getReport(parameters),
      days: await service.getSalesDays(parameters),
    };
  }

  /**
   * Get the live sales report over the window of a payout, and the totals of the sales it paid out.
   * @param payout - The payout, with `requestedBy` and `transfer.reversedBy` loaded.
   * @throws ConflictError when the payout is reversed. Its sales are unlinked, and its window
   * can hold the sales of the payout that replaced it.
   */
  public async getSellerPayoutReport(payout: SellerPayout): Promise<SellerPayoutReport> {
    if (SellerPayoutService.isReversed(payout)) throw new ConflictError('Seller payout is reversed.');

    const { id, requestedBy, startDate, endDate } = payout;
    return {
      report: await new SalesReportService(this.manager)
        .getReport({ forId: requestedBy.id, fromDate: startDate, tillDate: endDate }),
      linkedSales: await new SellerPayoutReportService(id, this.manager)
        .getTotals(requestedBy.id, startDate, endDate),
    };
  }

  /**
   * Create a new seller payout, together with the audit entry for it. The seller is
   * locked first, so two payouts for overlapping windows cannot both pass the overlap check.
   * @param params - The seller, the reference and the period to settle
   * @param actor - The user creating the payout, recorded in the audit log
   * @throws NotFoundError when the seller does not exist or is deleted.
   * @throws SellerPayoutNotAllowedError when the seller is not an organ, or has no sales in the period.
   * @throws ConflictError when the window overlaps a payout of the seller that is not reversed.
   */
  public async createSellerPayout(params: CreateSellerPayoutParams, actor: User): Promise<SellerPayout> {
    return runInTransactionWithLockedUsers(this.manager, [params.requestedById], async (manager) => {
      const service = new SellerPayoutService(manager);
      const [payouts] = await service.getSellerPayouts({
        requestedById: params.requestedById, fromDate: params.startDate, tillDate: params.endDate,
      });
      const overlapping = payouts.filter((p) => !SellerPayoutService.isReversed(p));
      if (overlapping.length > 0) {
        throw new ConflictError(`New seller payout time window overlaps with the time windows of SellerPayouts ${overlapping.map((r) => `"${r.id}"`).join(', ')}.`);
      }

      const created = await service.insertSellerPayout(params);
      await new AuditService(manager).log(actor, {
        action: AuditAction.SELLER_PAYOUT_CREATE,
        entityType: AuditEntityType.SELLER_PAYOUT,
        entityId: created.id,
        changes: { requestedById: params.requestedById, amount: created.amount.toObject() },
      });
      return created;
    });
  }

  private async insertSellerPayout(params: CreateSellerPayoutParams): Promise<SellerPayout> {
    const requestedBy = await this.manager.findOne(User, UserService.getOptions({ id: params.requestedById }));
    if (!requestedBy) {
      throw new NotFoundError(`User with ID "${params.requestedById}" not found.`);
    }
    if (requestedBy.type !== UserType.ORGAN) {
      throw new SellerPayoutNotAllowedError('INVALID_USER_TYPE', 'Only organs can get a seller payout.');
    }

    const { totalInclVat: amount } = await new SalesReportService(this.manager).getTotals(
      params.requestedById, params.startDate, params.endDate,
    );
    if (amount.getAmount() <= 0) {
      throw new SellerPayoutNotAllowedError('EMPTY_WINDOW', 'The seller has no sales in this period.');
    }

    const reference = params.reference.trim();
    const transfer = await new TransferService(this.manager).createTransfer({
      createdAt: params.endDate.toISOString(),
      amount: amount.toObject(),
      description: `${TRANSFER_DESCRIPTION_PREFIX}${reference}`,
      fromId: params.requestedById,
      toId: null,
    });

    const payout = await this.manager.getRepository(SellerPayout).save({
      ...params,
      reference,
      requestedBy,
      amount,
      transfer,
    });
    await this.linkSales(payout);

    const [[dbPayout]] = await this.getSellerPayouts({ sellerPayoutId: payout.id });
    return dbPayout;
  }

  /**
   * Link the sales in the window of the payout that were not paid out yet. The seller has to
   * be locked, so no sale is corrected meanwhile.
   *
   * The sales are linked by id, because the ids come from the same snapshot as the amount: a
   * purchase that commits meanwhile ends up in neither.
   * @param payout - The payout, with `requestedBy` loaded.
   */
  private async linkSales(payout: SellerPayout): Promise<void> {
    const rows = await this.manager.createQueryBuilder(SubTransaction, 'subTransaction')
      .innerJoin('subTransaction.transaction', 'transaction')
      .select('subTransaction.id', 'id')
      .where('subTransaction.toId = :toId', { toId: payout.requestedBy.id })
      .andWhere('subTransaction.sellerPayoutId IS NULL')
      .andWhere('transaction.createdAt >= :fromDate', { fromDate: toMySQLString(payout.startDate) })
      .andWhere('transaction.createdAt < :tillDate', { tillDate: toMySQLString(payout.endDate) })
      .getRawMany<{ id: number }>();
    const ids = rows.map((row) => Number(row.id));

    let affected = 0;
    for (let i = 0; i < ids.length; i += 1000) {
      const chunk = ids.slice(i, i + 1000);
      const result = await this.manager.createQueryBuilder()
        .update(SubTransaction)
        .set({ sellerPayoutId: payout.id })
        .where('id IN (:...ids)', { ids: chunk })
        .execute();
      affected += result.affected ?? 0;
    }
    if (affected !== ids.length) {
      throw new InvariantViolationError(
        `Linked ${affected} sales to seller payout "${payout.id}", expected ${ids.length}.`,
      );
    }
  }

  /**
   * Run work on a payout that is about to change. The seller is locked before the payout is
   * read, as when a payout is created or a sale is corrected, so all of these run one after
   * another and a concurrent reversal is noticed.
   * @throws NotFoundError when the payout does not exist.
   * @throws ConflictError when the payout is reversed.
   */
  private async withLockedSellerPayout<T>(
    id: number, work: (service: SellerPayoutService, payout: SellerPayout) => Promise<T>,
  ): Promise<T> {
    const [[existing]] = await this.getSellerPayouts({ sellerPayoutId: id });
    if (!existing) throw new NotFoundError(`Payout with ID "${id}" not found.`);

    return runInTransactionWithLockedUsers(this.manager, [existing.requestedBy.id], async (manager) => {
      await lockRows(manager, SellerPayout, [id]);
      const service = new SellerPayoutService(manager);
      const [[payout]] = await service.getSellerPayouts({ sellerPayoutId: id });
      if (!payout) throw new NotFoundError(`Payout with ID "${id}" not found.`);
      if (SellerPayoutService.isReversed(payout)) throw new ConflictError('Seller payout is reversed.');
      return work(service, payout);
    });
  }

  /**
   * Reconcile an existing seller payout, together with the audit entry for it. Sales in its
   * window that were not paid out yet are linked, and the amount becomes the total of the
   * linked sales, so the payout, its transfer and its PDF always agree.
   * @param id - Database id of the payout
   * @param params - The new reference, if it changes; the period stays the same
   * @param actor - The user updating the payout, recorded in the audit log
   * @throws NotFoundError when the payout does not exist.
   * @throws ConflictError when the payout is reversed.
   * @throws SellerPayoutNotAllowedError when the seller is deleted, or the payout has no sales.
   */
  public async updateSellerPayout(id: number, params: UpdateSellerPayoutRequest, actor: User): Promise<SellerPayout> {
    return this.withLockedSellerPayout(id, (service, payout) => service.updateInTransaction(payout, params, actor));
  }

  private async updateInTransaction(
    payout: SellerPayout, params: UpdateSellerPayoutRequest, actor: User,
  ): Promise<SellerPayout> {
    const { id, transfer, requestedBy, startDate, endDate } = payout;
    if (requestedBy.deleted) throw new SellerPayoutNotAllowedError('USER_DELETED', 'The seller is deleted.');

    await this.linkSales(payout);
    const { totalInclVat: amount } = await new SellerPayoutReportService(id, this.manager)
      .getTotals(requestedBy.id, startDate, endDate);
    if (amount.getAmount() <= 0) {
      throw new SellerPayoutNotAllowedError('EMPTY_WINDOW', 'The seller payout has no sales.');
    }

    const before = { amount: payout.amount.toObject(), reference: payout.reference };
    const reference = params.reference?.trim() ?? payout.reference;
    await this.manager.getRepository(SellerPayout).update(id, { amount, reference });

    transfer.amountInclVat = amount;
    transfer.description = `${TRANSFER_DESCRIPTION_PREFIX}${reference}`;
    await this.manager.save(transfer);
    await new TransferService(this.manager).invalidateBalanceCaches(transfer);

    const [[updated]] = await this.getSellerPayouts({ sellerPayoutId: id });
    await new AuditService(this.manager).log(actor, {
      action: AuditAction.SELLER_PAYOUT_UPDATE,
      entityType: AuditEntityType.SELLER_PAYOUT,
      entityId: id,
      changes: AuditService.diff(before, { amount: updated.amount.toObject(), reference: updated.reference }),
    });
    return updated;
  }

  /**
   * Undo a seller payout by reversing its transfer, together with the audit entry for it.
   * The payout, its transfer and its stored PDFs are kept. Its sales are unlinked, so they
   * can be corrected, and its window can be paid out again with a new payout.
   * @param id - Database id of the payout
   * @param actor - The user deleting the payout, recorded in the audit log
   * @throws NotFoundError when the payout does not exist.
   * @throws ConflictError when the payout is already reversed.
   * @throws TransferNotReversibleError when the seller is deleted.
   */
  public async deleteSellerPayout(id: number, actor: User): Promise<void> {
    await this.withLockedSellerPayout(id, async ({ manager }, { amount, reference, transfer }) => {
      const { reversal } = await new TransferService(manager).reverseTransfer(transfer.id);
      await manager.update(SubTransaction, { sellerPayoutId: id }, { sellerPayoutId: null });
      await new AuditService(manager).log(actor, {
        action: AuditAction.SELLER_PAYOUT_DELETE,
        entityType: AuditEntityType.SELLER_PAYOUT,
        entityId: id,
        changes: { amount: amount.toObject(), reference, reversedById: reversal.id },
      });
    });
  }

  public static getOptions(params: SellerPayoutFilterParameters): FindManyOptions<SellerPayout> {
    const filterMapping: FilterMapping = {
      sellerPayoutId: 'id',
      requestedById: 'requestedBy.id',
      reference: '%reference%',
    };

    const relations: FindOptionsRelations<SellerPayout> = {
      requestedBy: true,
      transfer: { from: true, to: true, reversedBy: true },
    };

    const whereOptions: FindOptionsWhere<SellerPayout> = QueryFilter.createFilterWhereClause(filterMapping, params);
    if (params.reversed !== undefined) {
      whereOptions.transfer = { reversedBy: { id: params.reversed ? Not(IsNull()) : IsNull() } };
    }
    const whereOptionsDates = QueryFilter.createFilterWhereDateRange<SellerPayout>('startDate', 'endDate', params.fromDate, params.tillDate);

    let where: FindOptionsWhere<SellerPayout>[];
    if (whereOptionsDates.length > 0) {
      where = whereOptionsDates.map((w) => ({
        ...w,
        ...whereOptions,
      }));
    } else {
      where = [whereOptions];
    }

    return {
      where,
      relations,
      order: { endDate: 'DESC', id: 'DESC' },
    };
  }
}
