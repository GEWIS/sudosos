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

import log4js from 'log4js';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import AuditService from './audit-service';
import { lockRows, runInTransactionWithLockedUsers } from '../helpers/lock-users';
import WithManager, { runInSerialTransaction } from '../database/with-manager';
import UserService from './user-service';
import { EntityManager, FindManyOptions, FindOptionsRelations, In } from 'typeorm';
import InactiveAdministrativeCost from '../entity/transactions/inactive-administrative-cost';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import User, { EligibleInactiveUsers } from '../entity/user/user';
import BalanceService from './balance-service';
import TransferService from './transfer-service';
import {
  CreateInactiveAdministrativeCostRequest,
  HandoutInactiveAdministrativeCostsRequest,
} from '../controller/request/inactive-administrative-cost-request';
import TransferRequest from '../controller/request/transfer-request';
import dinero, { Dinero } from 'dinero.js';
import { DineroObject } from '../controller/response/dinero-object';
import Transfer from '../entity/transactions/transfer';
import Transaction from '../entity/transactions/transaction';
import { PaginationParameters } from '../helpers/pagination';
import { splitVat } from '../helpers/vat';
import {
  BaseInactiveAdministrativeCostResponse,
  InactiveAdministrativeCostReportPreviewResponse,
  InactiveAdministrativeCostReportResponse,
  InactiveAdministrativeCostResponse,
  UserToInactiveAdministrativeCostResponse,
} from '../controller/response/inactive-administrative-cost-response';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { ISettings } from '../entity/server-setting';
import Notifier from '../notifications';
import { NotificationTypes } from '../notifications/notification-types';
import {
  InactiveAdministrativeCostNotificationOptions,
  UserGotInactiveAdministrativeCostOptions,
} from '../notifications/notification-options';
import { InactiveAdministrativeCostReport } from '../entity/report/inactive-administrative-cost-report';
import VatGroup from '../entity/vat-group';
import {
  ConflictError,
  HighVatGroupNotConfiguredError,
  InsufficientBalanceError,
  InvalidInputError,
  ReportedRecordError,
} from '../errors';
import { toMySQLString, utcToDate } from '../helpers/timestamps';
import { runInTransactionWithLockedServerSetting } from '../helpers/lock-server-setting';

// Years without activity before a user is warned.
const ADMINISTRATIVE_COST_NOTIFY_YEARS = 2;
// Years without activity before a user is charged.
const ADMINISTRATIVE_COST_HANDOUT_YEARS = 3;
// Years between the warning and the first charge, and between two charges.
const ADMINISTRATIVE_COST_INTERVAL_YEARS = 1;

export interface EligibleInactiveUser {
  user: User;
  balance: Dinero;
  lastActivityAt: Date;
  /** What a handout deducts from the balance, always more than zero. */
  deduction: number;
}

export interface CreateInactiveAdministrativeCostReportParams {
  fromDate: Date;
  toDate: Date;
  reference: string;
}

export interface UpdateInactiveAdministrativeCostReportParams {
  reference: string;
}

export interface InactiveAdministrativeCostFilterParameters {
  fromId?: number;

  inactiveAdministrativeCostId?: number;
}

export default class InactiveAdministrativeCostService extends WithManager {

  // Number of whole calendar years between the given date and now.
  private static yearDifference(date: Date): number {
    const now = new Date();
    let years = now.getFullYear() - date.getFullYear();

    const anniversary = new Date(date);
    anniversary.setFullYear(date.getFullYear() + years);
    if (anniversary > now) years -= 1;

    return years;
  }

  /** The configured fee per user in cents, before it is capped to a balance. */
  public static getAdministrativeCostValue(): number {
    return ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as ISettings['administrativeCostValue'];
  }

  /**
   * Determines the amount that would actually be deducted from the given user for an
   * inactive administrative cost: the configured administrative cost value, capped to the
   * user's balance, and never negative.
   * @param currentBalance - The user's current balance.
   */
  private getDeductionAmount(currentBalance: Dinero): number {
    const administrativeCostValue = InactiveAdministrativeCostService.getAdministrativeCostValue();
    const balanceAmount = currentBalance.getAmount();

    return balanceAmount > 0
      ? Math.min(balanceAmount, administrativeCostValue)
      : 0;
  }

  public static asBaseInactiveAdministrativeCostResponse(cost: InactiveAdministrativeCost): BaseInactiveAdministrativeCostResponse {
    return {
      id: cost.id,
      createdAt: cost.createdAt.toISOString(),
      updatedAt: cost.updatedAt.toISOString(),
      from: UserService.asBaseUserResponse(cost.from, false),
      amount: cost.amount.toObject(),
      reported: cost.reported,
    };
  }

  public static asInactiveAdministrativeCostResponse(cost: InactiveAdministrativeCost): InactiveAdministrativeCostResponse {
    return {
      ...InactiveAdministrativeCostService.asBaseInactiveAdministrativeCostResponse(cost),
      transfer: TransferService.asTransferResponse(cost.transfer),
    };
  }

  public static asUserToInactiveAdministrativeCostResponse(
    eligible: EligibleInactiveUser,
  ): UserToInactiveAdministrativeCostResponse {
    return {
      ...UserService.asBaseUserResponse(eligible.user, false),
      balance: eligible.balance.toObject(),
      lastActivityAt: eligible.lastActivityAt.toISOString(),
      chargeAmount: dinero({ amount: eligible.deduction }).toObject(),
    };
  }

  public static asInactiveAdministrativeCostReportPreviewResponse(
    report: InactiveAdministrativeCostReport,
  ): InactiveAdministrativeCostReportPreviewResponse {
    return {
      fromDate: report.fromDate.toISOString(),
      toDate: report.toDate.toISOString(),
      totalAmountInclVat: report.totalInclVat.toObject(),
      totalAmountExclVat: report.totalExclVat.toObject(),
      vatAmount: report.vatAmount.toObject(),
      vatPercentage: report.vatPercentage,
      count: report.count,
    };
  }

  public static asInactiveAdministrativeCostReportResponse(
    report: InactiveAdministrativeCostReport,
  ): InactiveAdministrativeCostReportResponse {
    return {
      id: report.id,
      createdAt: report.createdAt.toISOString(),
      updatedAt: report.updatedAt.toISOString(),
      version: report.version,
      fromDate: report.fromDate.toISOString(),
      toDate: report.toDate.toISOString(),
      reference: report.reference,
      createdBy: UserService.asBaseUserResponse(report.createdBy, false),
      totalAmountInclVat: report.totalInclVat.toObject(),
      totalAmountExclVat: report.totalExclVat.toObject(),
      vatAmount: report.vatAmount.toObject(),
      vatPercentage: report.vatPercentage,
      count: report.count,
      cancelledAt: report.cancelledAt?.toISOString() ?? null,
    };
  }

  /**
   * Whether the user should be warned about upcoming administrative costs: inactive for at
   * least ADMINISTRATIVE_COST_NOTIFY_YEARS, and not warned since their last activity.
   */
  private static isEligibleForNotification(user: User, lastActivity: Date): boolean {
    const warnedAt = user.inactiveNotificationSentAt;
    return InactiveAdministrativeCostService.yearDifference(lastActivity) >= ADMINISTRATIVE_COST_NOTIFY_YEARS
      && (!warnedAt || warnedAt <= lastActivity);
  }

  /**
   * Whether administrative costs should be handed out to the user: inactive for at least
   * ADMINISTRATIVE_COST_HANDOUT_YEARS, warned after the last activity at least
   * ADMINISTRATIVE_COST_INTERVAL_YEARS ago, and not charged within that interval.
   */
  private static isEligibleForHandout(user: User, lastActivity: Date, lastCostAt: Date | null): boolean {
    const { yearDifference } = InactiveAdministrativeCostService;

    const warnedAt = user.inactiveNotificationSentAt;
    if (!warnedAt || yearDifference(warnedAt) < ADMINISTRATIVE_COST_INTERVAL_YEARS) return false;

    // Activity after the warning starts the cycle over, so that warning no longer counts.
    if (warnedAt <= lastActivity) return false;
    if (yearDifference(lastActivity) < ADMINISTRATIVE_COST_HANDOUT_YEARS) return false;

    return !lastCostAt || yearDifference(lastCostAt) >= ADMINISTRATIVE_COST_INTERVAL_YEARS;
  }

  /**
   * Last activity per user: the latest counted transfer or purchase. Inactive administrative
   * cost transfers, reversed transfers and their reversals do not count as activity.
   */
  private async getLastActivityByUser(ids: number[]): Promise<Map<number, Date>> {
    const lastActivity = new Map<number, Date>();
    const addRows = (rows: { userId: number, createdAt: string | Date }[]) => {
      for (const row of rows) {
        const createdAt = utcToDate(row.createdAt);
        const known = lastActivity.get(row.userId);
        if (!known || createdAt > known) lastActivity.set(row.userId, createdAt);
      }
    };

    // One query per side: a single join on `fromId OR toId` cannot use the index of either column.
    for (const side of ['transfer.fromId', 'transfer.toId']) {
      addRows(await this.manager.createQueryBuilder(Transfer, 'transfer')
        .leftJoin(InactiveAdministrativeCost, 'cost', 'cost.transferId = transfer.id')
        .leftJoin(Transfer, 'reversal', 'reversal.reversesId = transfer.id')
        .select(side, 'userId')
        .addSelect('MAX(transfer.createdAt)', 'createdAt')
        .where(`${side} IN (:...ids)`, { ids })
        .andWhere('cost.id IS NULL')
        .andWhere('transfer.reversesId IS NULL')
        .andWhere('reversal.id IS NULL')
        .groupBy(side)
        .getRawMany());
    }

    addRows(await this.manager.createQueryBuilder(Transaction, 'transaction')
      .select('transaction.fromId', 'userId')
      .addSelect('MAX(transaction.createdAt)', 'createdAt')
      .where('transaction.fromId IN (:...ids)', { ids })
      .groupBy('transaction.fromId')
      .getRawMany());
    return lastActivity;
  }

  private async getLastCostByUser(ids: number[]): Promise<Map<number, Date>> {
    const rows = await this.manager.createQueryBuilder(InactiveAdministrativeCost, 'cost')
      .select('cost.fromId', 'userId')
      .addSelect('MAX(cost.createdAt)', 'createdAt')
      .where('cost.fromId IN (:...ids)', { ids })
      .groupBy('cost.fromId')
      .getRawMany<{ userId: number, createdAt: string | Date }>();
    return new Map(rows.map((row) => [row.userId, utcToDate(row.createdAt)]));
  }

  /**
   * The users that can be warned or charged right now: eligible by type, dates and earlier
   * warnings and charges, with a balance to deduct from.
   * @param notification - Whether to return the users to warn instead of the users to charge.
   * @param ids - Only consider these users.
   */
  private async getEligibleUsers(notification: boolean, ids?: number[]): Promise<EligibleInactiveUser[]> {
    if (ids?.length === 0) return [];
    const users = await this.manager.find(User, UserService.getOptions({ id: ids, type: EligibleInactiveUsers }));
    if (users.length === 0) return [];

    const userIds = users.map((user) => user.id);
    const lastActivityByUser = await this.getLastActivityByUser(userIds);
    const lastCostByUser = notification ? new Map<number, Date>() : await this.getLastCostByUser(userIds);

    const eligibleUsers: { user: User, lastActivityAt: Date }[] = [];
    for (const user of users) {
      const lastActivityAt = lastActivityByUser.get(user.id);
      if (!lastActivityAt) continue;

      const isEligible = notification
        ? InactiveAdministrativeCostService.isEligibleForNotification(user, lastActivityAt)
        : InactiveAdministrativeCostService.isEligibleForHandout(
          user, lastActivityAt, lastCostByUser.get(user.id) ?? null,
        );
      if (isEligible) eligibleUsers.push({ user, lastActivityAt });
    }
    if (eligibleUsers.length === 0) return [];

    const [balances] = await new BalanceService(this.manager)
      .getBalances({ ids: eligibleUsers.map(({ user }) => user.id) });
    const balanceByUser = new Map(balances.map((b) => [b.id, dinero(b.amount)]));

    return eligibleUsers
      .map(({ user, lastActivityAt }) => {
        const balance = balanceByUser.get(user.id)!;
        return { user, balance, lastActivityAt, deduction: this.getDeductionAmount(balance) };
      })
      .filter(({ deduction }) => deduction > 0)
      .sort((a, b) => a.user.id - b.user.id);
  }

  /**
   * Checks which users are eligible for either a warning or a charge.
   * @param params - `notification` is true for users to warn, otherwise users to charge
   */
  public async checkInactiveUsers(params: { notification?: boolean })
  : Promise<EligibleInactiveUser[]> {
    return this.getEligibleUsers(params.notification ?? false);
  }

  /**
   * Hard deletes the given InactiveAdministrativeCost and its linked Transfer, and logs an
   * audit entry for the deletion. The charged user is locked, so they cannot be deleted in
   * the meantime.
   * @param inactiveAdministrativeCostId - Database id of the cost
   * @param actor - The user deleting the cost, recorded in the audit log
   * @throws ConflictError when the charged user is deleted: the refund would credit a closed account.
   * @returns the deleted cost, or undefined when it did not exist.
   */
  public async deleteInactiveAdministrativeCost(
    inactiveAdministrativeCostId: number, actor: User,
  ): Promise<InactiveAdministrativeCost | undefined> {
    const existing = await this.manager.findOne(InactiveAdministrativeCost, InactiveAdministrativeCostService.getOptions({ inactiveAdministrativeCostId }));
    if (!existing) return undefined;

    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (manager) => (
      runInTransactionWithLockedUsers(manager, [existing.fromId], async (lockedManager) => {
        const service = new InactiveAdministrativeCostService(lockedManager);
        const cost = await lockedManager.findOne(InactiveAdministrativeCost, {
          where: { id: inactiveAdministrativeCostId },
          relations: { transfer: true },
        });
        if (cost == null) return undefined;
        if (cost.transfer) {
          const reports = await service.getReportsCovering([cost.transfer]);
          if (InactiveAdministrativeCostService.isCoveredByReport(cost.transfer, reports)) {
            throw new ReportedRecordError('Inactive administrative cost is included in a stored report.');
          }
        }
        const deleted = await service.removeInactiveAdministrativeCost(inactiveAdministrativeCostId);
        if (!deleted) return undefined;
        await new AuditService(lockedManager).log(actor, {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_DELETE,
          entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST,
          entityId: inactiveAdministrativeCostId,
          changes: { forId: deleted.fromId, amount: deleted.amount.toObject() },
        });
        return deleted;
      })
    ));
  }

  private async removeInactiveAdministrativeCost(inactiveAdministrativeCostId: number): Promise<InactiveAdministrativeCost | undefined> {
    const inactiveAdministrativeCost = await this.manager.findOne(InactiveAdministrativeCost, { ...InactiveAdministrativeCostService.getOptions({ inactiveAdministrativeCostId }) });
    if (!inactiveAdministrativeCost) return undefined;
    if (inactiveAdministrativeCost.from.deleted) throw new ConflictError(`User ${inactiveAdministrativeCost.fromId} is deleted.`);

    const transfer = inactiveAdministrativeCost.transfer;

    // Delete InactiveAdministrativeCost first to clear the reference from Transfer
    await this.manager.delete(InactiveAdministrativeCost, inactiveAdministrativeCostId);

    await this.manager.delete(Transfer, transfer.id);

    await new TransferService(this.manager).invalidateBalanceCaches(transfer);
    return inactiveAdministrativeCost;
  }

  /**
   * Creates an InactiveAdministrativeCost from an InactiveAdministrativeCostRequest,
   * together with the audit entry for it. This charges one user by hand, so it does not
   * check whether they are inactive or were warned. It locks the high VAT setting first, so
   * a report created at the same time either includes the cost or ends before it.
   * @param inactiveAdministrativeCostRequest - The InactiveAdministrativeCost request to create
   * @param actor - The user creating the cost, recorded in the audit log
   * @throws InsufficientBalanceError when the user has no balance to deduct from.
   */
  public async createInactiveAdministrativeCost(
    inactiveAdministrativeCostRequest: CreateInactiveAdministrativeCostRequest, actor: User,
  ): Promise<InactiveAdministrativeCost> {
    const { forId } = inactiveAdministrativeCostRequest;
    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (settingManager) => (
      runInTransactionWithLockedUsers(settingManager, [forId], async (manager) => {
        const user = await manager.findOne(User, UserService.getOptions({ id: forId }));
        if (!user) throw new Error(`User ${forId} does not exist.`);
        const userBalanceResponse = await new BalanceService(manager).getBalance(user.id);
        const service = new InactiveAdministrativeCostService(manager);
        const deduction = service.getDeductionAmount(dinero(userBalanceResponse.amount));
        if (deduction <= 0) throw new InsufficientBalanceError(forId);

        const created = await service.deduct(user, deduction);
        await new AuditService(manager).log(actor, {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_CREATE,
          entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST,
          entityId: created.id,
          changes: { forId, amount: created.amount.toObject() },
        });
        return created;
      })
    ));
  }

  private async deduct(user: User, monetaryAmount: number): Promise<InactiveAdministrativeCost> {
    const forId = user.id;
    const amount: DineroObject = {
      amount: monetaryAmount,
      currency: 'EUR',
      precision: 2,
    };

    const transferRequest: TransferRequest = {
      amount,
      description: 'InactiveAdministrativeCost Transfer',
      fromId: forId,
      toId: 0,
    };

    const transfer = await new TransferService(this.manager).createTransfer(transferRequest);

    const newInactiveAdministrativeCost: InactiveAdministrativeCost = Object.assign(new InactiveAdministrativeCost(), {
      fromId: forId,
      from: user,
      amount: dinero(amount),
      transfer: transfer,
    });

    transfer.inactiveAdministrativeCost = newInactiveAdministrativeCost;

    await this.manager.save(Transfer, transfer);
    await this.manager.save(newInactiveAdministrativeCost);

    const options = InactiveAdministrativeCostService.getOptions({ inactiveAdministrativeCostId: newInactiveAdministrativeCost.id });
    return this.manager.findOne(InactiveAdministrativeCost, options);
  }

  /**
   * Deduct the administrative cost from each given user in one database transaction that
   * locks them, with an audit entry per cost, then email the users that were charged.
   * It locks the high VAT setting first, so a report created at the same time either
   * includes the costs or ends before them.
   * Users that are not eligible (any more) are skipped, so a repeated handout charges nobody twice.
   * @param users - The users to charge
   * @param actor - The user handing out the costs, for the audit log
   */
  public async handOutInactiveAdministrativeCost(users: HandoutInactiveAdministrativeCostsRequest, actor: User)
  : Promise<InactiveAdministrativeCost[]> {
    const userIds = [...new Set(users.userIds)];
    const costs = await runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (settingManager) => (
      runInTransactionWithLockedUsers(settingManager, userIds, async (manager) => {
        const service = new InactiveAdministrativeCostService(manager);
        const created: InactiveAdministrativeCost[] = [];
        for (const { user, deduction } of await service.getEligibleUsers(false, userIds)) {
          const cost = await service.deduct(user, deduction);
          await new AuditService(manager).log(actor, {
            action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_CREATE,
            entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST,
            entityId: cost.id,
            changes: { forId: user.id, amount: cost.amount.toObject() },
          });
          created.push(cost);
        }
        return created;
      })
    ));

    // The costs are committed by now, so a failed email must not fail the handout.
    for (const cost of costs) {
      try {
        const balance = await new BalanceService(this.manager).getBalance(cost.fromId);
        await Notifier.getInstance().notify({
          type: NotificationTypes.UserGotInactiveAdministrativeCost,
          userId: cost.fromId,
          params: new UserGotInactiveAdministrativeCostOptions(
            cost.amount,
            dinero({ amount: balance.amount.amount }),
          ),
        });
      } catch (error) {
        log4js.getLogger('InactiveAdministrativeCostService')
          .error('inactive_administrative_cost.handout.notify_failed', { userId: cost.fromId }, error);
      }
    }
    return costs;
  }

  /**
   * Warn the given users that administrative costs will be deducted from their balance if they
   * stay inactive for another year, and store when they were warned.
   * Users that are not eligible (any more) are skipped, so nobody is warned twice.
   * @param users - The users to warn
   */
  public async sendInactiveNotification(users: HandoutInactiveAdministrativeCostsRequest)
  : Promise<void> {
    const userIds = [...new Set(users.userIds)];
    const warned = await runInTransactionWithLockedUsers(this.manager, userIds, async (manager) => {
      const eligible = await new InactiveAdministrativeCostService(manager).getEligibleUsers(true, userIds);
      for (const { user } of eligible) {
        await manager.update(User, user.id, { inactiveNotificationSentAt: new Date() });
      }
      return eligible;
    });

    for (const { user, balance, deduction } of warned) {
      try {
        await Notifier.getInstance().notify({
          type: NotificationTypes.InactiveAdministrativeCostNotification,
          userId: user.id,
          params: new InactiveAdministrativeCostNotificationOptions(dinero({ amount: deduction }), balance),
        });
      } catch (error) {
        // Without the email the user was not warned, so they must not be charged in a year.
        await this.manager.update(User, user.id, { inactiveNotificationSentAt: null });
        log4js.getLogger('InactiveAdministrativeCostService')
          .error('inactive_administrative_cost.notify.failed', { userId: user.id }, error);
      }
    }
  }

  public async getInactiveAdministrativeCosts(params: InactiveAdministrativeCostFilterParameters = {})
  : Promise<InactiveAdministrativeCost[]> {
    const options = { ...InactiveAdministrativeCostService.getOptions(params) };
    const costs = await this.manager.find(InactiveAdministrativeCost, { ...options });
    await this.markInactiveAdministrativeCostsReported(costs);
    return costs;
  }

  /**
   * Returns a page of inactive administrative costs matching the filters, with the total count.
   * @param params - Filters to combine; without any, everything is returned.
   * @param pagination - The pagination params to apply
   */
  public async getPaginatedInactiveAdministrativeCosts(params: InactiveAdministrativeCostFilterParameters = {},
    pagination: PaginationParameters = {}): Promise<[InactiveAdministrativeCost[], number]> {
    const { take, skip } = pagination;
    const options = { ...InactiveAdministrativeCostService.getOptions(params), skip, take };

    const inactiveAdministrativeCosts = await this.manager.find(InactiveAdministrativeCost, { ...options, take });
    const count = await this.manager.count(InactiveAdministrativeCost, options);
    await this.markInactiveAdministrativeCostsReported(inactiveAdministrativeCosts);

    return [inactiveAdministrativeCosts, count];
  }

  private static isCoveredByReport(
    transfer: Transfer | null | undefined, reports: InactiveAdministrativeCostReport[],
  ): boolean {
    if (transfer?.createdAt == null) return false;
    return reports.some((report) => report.fromDate <= transfer.createdAt && transfer.createdAt < report.toDate);
  }

  private async getReportsCovering(transfers: Transfer[]): Promise<InactiveAdministrativeCostReport[]> {
    const times = transfers
      .map((transfer) => transfer?.createdAt?.getTime())
      .filter((time): time is number => time !== undefined && !Number.isNaN(time));
    if (times.length === 0) return [];
    const min = new Date(Math.min(...times));
    const max = new Date(Math.max(...times));
    return this.manager.createQueryBuilder(InactiveAdministrativeCostReport, 'report')
      .where('report.fromDate <= :max', { max: toMySQLString(max) })
      .andWhere('report.toDate > :min', { min: toMySQLString(min) })
      .andWhere('report.cancelledAt IS NULL')
      .getMany();
  }

  /**
   * Set the transient `reported` flag on each inactive administrative cost based on whether
   * a stored report that is not cancelled covers its transfer's creation date.
   */
  public async markInactiveAdministrativeCostsReported(costs: InactiveAdministrativeCost[]): Promise<void> {
    if (costs.length === 0) return;
    const unique = [...new Set(costs)];
    const missing = unique.filter((cost) => !cost.transfer);
    if (missing.length > 0) {
      const loaded = await this.manager.find(InactiveAdministrativeCost, {
        where: { id: In(missing.map((cost) => cost.id)) },
        relations: { transfer: true },
      });
      const byId = new Map(loaded.map((cost) => [cost.id, cost]));
      for (const cost of missing) {
        const loadedCost = byId.get(cost.id);
        if (loadedCost) cost.transfer = loadedCost.transfer;
      }
    }
    const transfers = unique
      .map((cost) => cost.transfer)
      .filter((transfer): transfer is Transfer => transfer != null);
    const reports = await this.getReportsCovering(transfers);
    for (const cost of unique) {
      cost.reported = InactiveAdministrativeCostService.isCoveredByReport(cost.transfer, reports);
    }
  }

  public static getOptions(params: InactiveAdministrativeCostFilterParameters): FindManyOptions<InactiveAdministrativeCost> {
    const filterMapping: FilterMapping = {
      fromId: 'fromId',
      inactiveAdministrativeCostId: 'id',
    };

    const relations: FindOptionsRelations<InactiveAdministrativeCost> = {
      from: true,
      transfer: { from: true, to: true },
    };

    const options: FindManyOptions<InactiveAdministrativeCost> = {
      where: {
        ...QueryFilter.createFilterWhereClause(filterMapping, params),
      },
      order: { createdAt: 'DESC', id: 'DESC' },
    };

    return { ...options, relations };
  }

  /**
   * Gets the high VAT group from server settings
   * @private
   */
  private async getHighVATGroup(): Promise<VatGroup> {
    const id = ServerSettingsStore.getInstance().getSetting('highVatGroupId') as ISettings['highVatGroupId'];
    const vatGroup = await this.manager.findOne(VatGroup, { where: { id, deleted: false } });
    if (vatGroup) return vatGroup;
    else throw new HighVatGroupNotConfiguredError();
  }

  /**
   * Gets a live preview report of inactive administrative costs within the given date range.
   * @param fromDate - The start date of the report (inclusive)
   * @param toDate - The end date of the report (exclusive)
   */
  public async getInactiveAdministrativeCostReport(fromDate: Date, toDate: Date): Promise<InactiveAdministrativeCostReport> {
    const highVatGroup = await this.getHighVATGroup();
    return this.calculateInactiveAdministrativeCostReport(fromDate, toDate, highVatGroup.percentage, this.manager);
  }

  private async calculateInactiveAdministrativeCostReport(
    fromDate: Date,
    toDate: Date,
    vatPercentage: number,
    manager: EntityManager,
  ): Promise<InactiveAdministrativeCostReport> {
    const costs = await manager.find(InactiveAdministrativeCost, {
      relations: { transfer: true },
      where: {
        transfer: {
          createdAt: QueryFilter.createFilterWhereDate(fromDate, toDate),
        },
      },
    });

    // The cost amounts include VAT.
    let totalAmountInclVat = dinero({ amount: 0, currency: 'EUR', precision: 2 });
    for (const cost of costs) {
      totalAmountInclVat = totalAmountInclVat.add(cost.amount);
    }

    // Split the period total rather than each cost, so VAT is rounded once and past-period reports stay unchanged.
    const split = splitVat(totalAmountInclVat.getAmount(), vatPercentage);
    const totalAmountExclVat = dinero({ amount: split.exclVat, currency: 'EUR', precision: 2 });
    const vatAmount = dinero({ amount: split.vat, currency: 'EUR', precision: 2 });

    return Object.assign(new InactiveAdministrativeCostReport(), {
      fromDate,
      toDate,
      totalInclVat: totalAmountInclVat,
      totalExclVat: totalAmountExclVat,
      vatAmount,
      vatPercentage,
      count: costs.length,
    });
  }

  /**
   * Get stored inactive administrative cost reports, newest first.
   */
  public async getInactiveAdministrativeCostReports(
    pagination: PaginationParameters = {},
  ): Promise<[InactiveAdministrativeCostReport[], number]> {
    const { take, skip } = pagination;
    return this.manager.findAndCount(InactiveAdministrativeCostReport, {
      take,
      skip,
      relations: { createdBy: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  /**
   * Get one stored inactive administrative cost report by id.
   */
  public async getInactiveAdministrativeCostReportById(id: number): Promise<InactiveAdministrativeCostReport | undefined> {
    const report = await this.manager.findOne(InactiveAdministrativeCostReport, {
      where: { id },
      relations: { createdBy: true },
    });
    return report ?? undefined;
  }

  /**
   * Store an inactive administrative cost report for the given period, together with an
   * audit entry. Runs in a transaction that locks the high VAT setting so concurrent
   * reports, charges and cost deletions see a consistent state.
   * @throws HighVatGroupNotConfiguredError if the high VAT group is not set or deleted.
   */
  public async createInactiveAdministrativeCostReport(
    params: CreateInactiveAdministrativeCostReportParams, actor: User,
  ): Promise<InactiveAdministrativeCostReport> {
    const { fromDate, toDate, reference } = params;
    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (manager, setting) => {
      if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) {
        throw new InvalidInputError('Report period is not a valid date range.');
      }
      if (fromDate >= toDate) {
        throw new InvalidInputError('From date must be before to date.');
      }
      if (toDate.getTime() > Date.now()) {
        throw new InvalidInputError('To date cannot be in the future.');
      }

      const overlap = await manager.createQueryBuilder(InactiveAdministrativeCostReport, 'report')
        .where('report.fromDate < :toDate', { toDate: toMySQLString(toDate) })
        .andWhere('report.toDate > :fromDate', { fromDate: toMySQLString(fromDate) })
        .andWhere('report.cancelledAt IS NULL')
        .getOne();
      if (overlap) throw new ConflictError('Report period overlaps an existing inactive administrative cost report.');

      const vatGroup = await manager.findOne(VatGroup, {
        where: { id: setting.value as number, deleted: false },
      });
      if (vatGroup == null) throw new HighVatGroupNotConfiguredError();

      const report = await this.calculateInactiveAdministrativeCostReport(
        fromDate, toDate, vatGroup.percentage, manager,
      );
      report.reference = reference;
      report.createdBy = actor;
      const saved = await manager.save(InactiveAdministrativeCostReport, report);
      await new AuditService(manager).log(actor, {
        action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_CREATE,
        entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT,
        entityId: saved.id,
        changes: {
          fromDate: fromDate.toISOString(),
          toDate: toDate.toISOString(),
          reference,
          count: saved.count,
          totalInclVat: saved.totalInclVat.toObject(),
          totalExclVat: saved.totalExclVat.toObject(),
          vatAmount: saved.vatAmount.toObject(),
          vatPercentage: saved.vatPercentage,
        },
      });
      return manager.findOneOrFail(InactiveAdministrativeCostReport, {
        where: { id: saved.id },
        relations: { createdBy: true },
      });
    });
  }

  /**
   * Correct the reference of a stored inactive administrative cost report, together with the
   * audit entry for it. Writing the same reference again changes nothing and records no audit
   * entry. The high VAT setting is not locked, because the reference does not affect which
   * costs are reported. The report row is locked first, so concurrent writes see each other's
   * committed state.
   * @param id - The id of the report to update
   * @param params - The new reference
   * @param actor - The user updating the report, recorded in the audit log
   * @returns the updated report, or undefined when it does not exist.
   * @throws ConflictError when the report is cancelled.
   */
  public async updateInactiveAdministrativeCostReport(
    id: number, params: UpdateInactiveAdministrativeCostReportParams, actor: User,
  ): Promise<InactiveAdministrativeCostReport | undefined> {
    return runInSerialTransaction(this.manager, async (manager) => {
      await lockRows(manager, InactiveAdministrativeCostReport, [id]);
      const report = await manager.findOne(InactiveAdministrativeCostReport, {
        where: { id }, relations: { createdBy: true },
      });
      if (report == null) return undefined;
      if (report.cancelledAt != null) throw new ConflictError('Inactive administrative cost report is cancelled.');
      if (report.reference === params.reference) return report;

      await manager.update(InactiveAdministrativeCostReport, id, { reference: params.reference });
      await new AuditService(manager).log(actor, {
        action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_UPDATE,
        entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT,
        entityId: id,
        changes: AuditService.diff(
          { reference: report.reference },
          { reference: params.reference },
        ),
      });
      return manager.findOneOrFail(InactiveAdministrativeCostReport, {
        where: { id }, relations: { createdBy: true },
      });
    });
  }

  /**
   * Cancel a stored inactive administrative cost report, together with an audit entry that
   * holds its figures. The report and its stored PDFs stay. The costs it covered are no longer
   * reported, and its period can be reported again under a new number. The high VAT setting is
   * locked first, because cancelling changes which costs are reported, then the report row,
   * because storing a PDF locks it.
   * @param id - The id of the report to cancel
   * @param actor - The user cancelling the report, recorded in the audit log
   * @returns the cancelled report, or undefined when it does not exist.
   * @throws ConflictError when the report is already cancelled.
   */
  public async deleteInactiveAdministrativeCostReport(
    id: number, actor: User,
  ): Promise<InactiveAdministrativeCostReport | undefined> {
    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (manager) => {
      await lockRows(manager, InactiveAdministrativeCostReport, [id]);
      const report = await manager.findOne(InactiveAdministrativeCostReport, {
        where: { id }, relations: { createdBy: true },
      });
      if (report == null) return undefined;
      if (report.cancelledAt != null) throw new ConflictError('Inactive administrative cost report is cancelled.');

      await manager.update(InactiveAdministrativeCostReport, id, { cancelledAt: new Date() });
      await new AuditService(manager).log(actor, {
        action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_DELETE,
        entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT,
        entityId: id,
        changes: {
          fromDate: report.fromDate.toISOString(),
          toDate: report.toDate.toISOString(),
          reference: report.reference,
          count: report.count,
          totalInclVat: report.totalInclVat.toObject(),
          totalExclVat: report.totalExclVat.toObject(),
          vatAmount: report.vatAmount.toObject(),
          vatPercentage: report.vatPercentage,
        },
      });
      return manager.findOneOrFail(InactiveAdministrativeCostReport, {
        where: { id }, relations: { createdBy: true },
      });
    });
  }
}