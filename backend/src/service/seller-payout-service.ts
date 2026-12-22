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
 * This is the module page of the seller-payout-service.
 *
 * @module seller-payouts
 */

import {
  FindManyOptions,
  FindOptionsRelations,
  FindOptionsWhere,
} from 'typeorm';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import SellerPayout from '../entity/transactions/payout/seller-payout';
import { PaginationParameters } from '../helpers/pagination';
import { UpdateSellerPayoutRequest } from '../controller/request/seller-payout-request';
import Dinero from 'dinero.js';
import TransferService from './transfer-service';
import User from '../entity/user/user';
import UserService from './user-service';
import { SellerPayoutResponse } from '../controller/response/seller-payout-response';
import { SalesReportService } from './report-service';
import WithManager from '../database/with-manager';
import SellerPayoutPdf from '../entity/file/seller-payout-pdf';
import SubTransaction from '../entity/transactions/sub-transaction';
import { ConflictError, InvariantViolationError, NotFoundError } from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { lockRows, runInTransactionWithLockedUsers } from '../helpers/lock-users';
import { toMySQLString } from '../helpers/timestamps';

export interface SellerPayoutFilterParameters {
  sellerPayoutId?: number;
  requestedById?: number;
  fromDate?: Date;
  tillDate?: Date;
  returnTransfer?: boolean;
}

export interface CreateSellerPayoutParams {
  requestedById: number;
  reference: string;
  startDate: Date;
  endDate: Date;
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
    };
  }

  /**
   * Get seller payouts from database
   * @param params
   * @param pagination
   */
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
   * Create a new seller payout, together with the audit entry for it. The seller is
   * locked first, so two payouts for overlapping windows cannot both pass the overlap check.
   * @param params
   * @param actor - The user creating the payout, recorded in the audit log
   * @throws NotFoundError when the seller does not exist or is deleted.
   * @throws ConflictError when the window overlaps an existing payout of the seller.
   */
  public async createSellerPayout(params: CreateSellerPayoutParams, actor: User): Promise<SellerPayout> {
    return runInTransactionWithLockedUsers(this.manager, [params.requestedById], async (manager) => {
      const service = new SellerPayoutService(manager);
      const [overlapping] = await service.getSellerPayouts({
        requestedById: params.requestedById, fromDate: params.startDate, tillDate: params.endDate,
      });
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

    const report = await new SalesReportService(this.manager).getReport({
      forId: params.requestedById,
      fromDate: params.startDate,
      tillDate:params.endDate,
    });
    const amount = report.totalInclVat;

    const transfer = await new TransferService(this.manager).createTransfer({
      createdAt: params.endDate.toISOString(),
      amount: amount.toObject(),
      description: `Seller payout: ${params.reference}`,
      fromId: params.requestedById,
      toId: null,
    });

    const payout = await this.manager.getRepository(SellerPayout).save({
      ...params,
      requestedBy,
      amount,
      transfer,
    });
    await this.linkSales(payout);

    const [[dbPayout]] = await this.getSellerPayouts({ sellerPayoutId: payout.id, returnTransfer: true });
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
   * Update an existing seller payout, together with the audit entry for it. The new amount
   * settles the whole window, so sales in it that were not paid out yet are linked too.
   * @param id
   * @param params
   * @param actor - The user updating the payout, recorded in the audit log
   * @throws NotFoundError when the payout does not exist.
   */
  public async updateSellerPayout(id: number, params: UpdateSellerPayoutRequest, actor: User): Promise<SellerPayout> {
    const [[existing]] = await this.getSellerPayouts({ sellerPayoutId: id });
    if (!existing) throw new NotFoundError(`Payout with ID "${id}" not found.`);

    return runInTransactionWithLockedUsers(this.manager, [existing.requestedBy.id],
      (manager) => new SellerPayoutService(manager).updateInTransaction(id, params, actor));
  }

  private async updateInTransaction(id: number, params: UpdateSellerPayoutRequest, actor: User): Promise<SellerPayout> {
    let [[payout]] = await this.getSellerPayouts({ sellerPayoutId: id, returnTransfer: true });
    if (!payout) {
      throw new NotFoundError(`Payout with ID "${id}" not found.`);
    }

    const before = { amount: payout.amount.toObject() };
    const { amount: amountReq, ...rest } = params;
    const amount = Dinero(amountReq);
    await this.manager.getRepository(SellerPayout).update(id, {
      amount,
      ...rest,
    });

    const { transfer } = payout;
    transfer.amountInclVat = amount;
    await this.manager.save(transfer);
    await new TransferService(this.manager).invalidateBalanceCaches(transfer);
    await this.linkSales(payout);

    [[payout]] = await this.getSellerPayouts({ sellerPayoutId: id, returnTransfer: true });
    await new AuditService(this.manager).log(actor, {
      action: AuditAction.SELLER_PAYOUT_UPDATE,
      entityType: AuditEntityType.SELLER_PAYOUT,
      entityId: id,
      changes: AuditService.diff(before, { amount: payout.amount.toObject() }),
    });
    return payout;
  }

  /**
   * Delete an existing seller payout (with its corresponding transfer), together with
   * the audit entry for it. Its sales are unlinked, so they can then be corrected and
   * paid out again; the stored PDFs are kept.
   * @param id
   * @param actor - The user deleting the payout, recorded in the audit log
   * @throws NotFoundError when the payout does not exist.
   */
  public async deleteSellerPayout(id: number, actor: User): Promise<void> {
    const [[existing]] = await this.getSellerPayouts({ sellerPayoutId: id });
    if (!existing) {
      throw new NotFoundError(`Payout with ID "${id}" not found.`);
    }

    await runInTransactionWithLockedUsers(this.manager, [existing.requestedBy.id], async (manager) => {
      await lockRows(manager, SellerPayout, [id]);
      const [[payout]] = await new SellerPayoutService(manager).getSellerPayouts({ sellerPayoutId: id, returnTransfer: true });
      if (!payout) {
        throw new NotFoundError(`Payout with ID "${id}" not found.`);
      }

      const pdfs = await manager.find(SellerPayoutPdf, {
        where: { sellerPayout: { id } },
        order: { documentVersion: 'ASC' },
      });
      await manager.update(SubTransaction, { sellerPayoutId: id }, { sellerPayoutId: null });

      const { amount, reference, transfer } = payout;
      await manager.remove(payout);
      await manager.remove(transfer);
      await new TransferService(manager).invalidateBalanceCaches(transfer);
      await new AuditService(manager).log(actor, {
        action: AuditAction.SELLER_PAYOUT_DELETE,
        entityType: AuditEntityType.SELLER_PAYOUT,
        entityId: id,
        changes: {
          amount: amount.toObject(),
          reference,
          ...(pdfs.length > 0 ? { pdfs: pdfs.map((pdf) => pdf.downloadName) } : {}),
        },
      });
    });
  }

  /**
   * Create filter options object
   * @param params
   */
  public static getOptions(params: SellerPayoutFilterParameters): FindManyOptions<SellerPayout> {
    const filterMapping: FilterMapping = {
      sellerPayoutId: 'id',
      requestedById: 'requestedBy.id',
    };

    const relations: FindOptionsRelations<SellerPayout> = {
      requestedBy: true,
      transfer: params.returnTransfer ? { from: true, to: true } : false,
    };

    const whereOptions: FindOptionsWhere<SellerPayout> = QueryFilter.createFilterWhereClause(filterMapping, params);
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
      order: { endDate: 'DESC' },
    };
  }
}
