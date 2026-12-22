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
import { withSqliteTransactionLock } from '../helpers/database';
import { lockUsers, runInTransactionWithLockedUsers } from '../helpers/lock-users';
import WithManager, { runInTransaction } from '../database/with-manager';
import UserService from './user-service';
import { FindManyOptions, FindOptionsRelations } from 'typeorm';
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
import { ConfigurationError, ConflictError } from '../errors';

const ADMINISTRATIVE_COST_NOTIFY_YEARS = 2;
const ADMINISTRATIVE_COST_HANDOUT_YEARS = 3;

export interface InactiveAdministrativeCostFilterParameters {
  /**
   * Filter based on user id
   */
  fromId?: number;

  /**
   * Filter based on inactive administrative cost id
   */
  inactiveAdministrativeCostId?: number;

  /**
   * Filter on notification or fine
   */
  notification?: boolean;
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

  private static getAdministrativeCostValue(): number {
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

  private async lastTransferQuery(userId: number): Promise<Transfer | null> {
    return this.manager
      .createQueryBuilder(Transfer, 'transfer')
      .leftJoin(InactiveAdministrativeCost, 'inactiveAdministrativeCost', 'inactiveAdministrativeCost.transferId = transfer.id')
      .leftJoin('transfer.reversedBy', 'reversedBy')
      .where('inactiveAdministrativeCost.id IS NULL')
      .andWhere('transfer.reversesId IS NULL')
      .andWhere('reversedBy.id IS NULL')
      .andWhere('(transfer.fromId = :userId OR transfer.toId = :userId)', { userId })
      .orderBy('transfer.createdAt', 'DESC')
      .limit(1)
      .getOne();
  }

  private async lastTransactionQuery(userId: number): Promise<Transaction | null> {
    return this.manager
      .createQueryBuilder(Transaction, 'transaction')
      .where('transaction.fromId = :userId', { userId })
      .orderBy('transaction.createdAt', 'DESC')
      .limit(1)
      .getOne();
  }

  public static asBaseInactiveAdministrativeCostResponse(cost: InactiveAdministrativeCost): BaseInactiveAdministrativeCostResponse {
    return {
      id: cost.id,
      createdAt: cost.createdAt.toISOString(),
      updatedAt: cost.updatedAt.toISOString(),
      from: UserService.asBaseUserResponse(cost.from, false),
      amount: cost.amount.toObject(),
    };
  }

  public static asInactiveAdministrativeCostResponse(cost: InactiveAdministrativeCost): InactiveAdministrativeCostResponse {
    return {
      ...InactiveAdministrativeCostService.asBaseInactiveAdministrativeCostResponse(cost),
      transfer: TransferService.asTransferResponse(cost.transfer),
    };
  }

  public static asInactiveAdministrativeCostReportResponse(
    report: InactiveAdministrativeCostReport,
  ): InactiveAdministrativeCostReportResponse {
    return {
      fromDate: report.fromDate.toISOString(),
      toDate: report.toDate.toISOString(),
      totalAmountInclVat: report.totalAmountInclVat.toObject(),
      totalAmountExclVat: report.totalAmountExclVat.toObject(),
      vatAmount: report.vatAmount.toObject(),
      vatPercentage: report.vatPercentage,
      count: report.count,
    };
  }

  /**
   * Years since the user's most recent transfer or transaction. Inactive administrative
   * cost transfers, reversed transfers and their reversals do not count as activity.
   * Returns null if the user has no activity.
   * @param userId
   */
  private async yearsSinceLastActivity(userId: number): Promise<number | null> {
    const [lastTransfer, lastTransaction] = await Promise.all([
      this.lastTransferQuery(userId),
      this.lastTransactionQuery(userId),
    ]);

    const activityYears = [lastTransfer, lastTransaction]
      .filter((activity) => activity != null)
      .map((activity) => InactiveAdministrativeCostService.yearDifference(activity.createdAt));

    return activityYears.length > 0 ? Math.min(...activityYears) : null;
  }

  /**
   * Whether the user should be notified of upcoming administrative costs: inactive for at
   * least ADMINISTRATIVE_COST_NOTIFY_YEARS, but not yet long enough for a handout.
   * @param userId
   */
  private async isEligibleForNotification(userId: number): Promise<boolean> {
    const years = await this.yearsSinceLastActivity(userId);
    return years != null && years >= ADMINISTRATIVE_COST_NOTIFY_YEARS && years < ADMINISTRATIVE_COST_HANDOUT_YEARS;
  }

  /**
   * Whether administrative costs should be handed out to the user: inactive for at least
   * ADMINISTRATIVE_COST_HANDOUT_YEARS.
   * @param userId
   */
  private async isEligibleForHandout(userId: number): Promise<boolean> {
    const years = await this.yearsSinceLastActivity(userId);
    return years != null && years >= ADMINISTRATIVE_COST_HANDOUT_YEARS;
  }

  /**
   * Checks which users are eligible for either a notification or a fine.
   * @param params
   */
  public async checkInactiveUsers(params: InactiveAdministrativeCostFilterParameters)
  : Promise<UserToInactiveAdministrativeCostResponse[]> {
    const { notification } = params;

    const users = await this.manager.find(User, UserService.getOptions({ type: EligibleInactiveUsers }));
    const eligibleUserIds: number[] = [];

    // First, collect all users eligible based on date criteria and notification status
    for (const user of users) {
      if (notification && user.inactiveNotificationSend) continue;

      const isEligible = notification
        ? await this.isEligibleForNotification(user.id)
        : await this.isEligibleForHandout(user.id);

      if (isEligible) {
        eligibleUserIds.push(user.id);
      }
    }

    // Then, get balances for all eligible users in a single query
    if (eligibleUserIds.length === 0) {
      return [];
    }

    const [balanceRecords] = await new BalanceService(this.manager).getBalances({ ids: eligibleUserIds });
    const eligibleUsersWithPositiveBalance = balanceRecords
      .filter(balance => balance.amount.amount > 0)
      .map(balance => balance.id);

    if (eligibleUsersWithPositiveBalance.length === 0) {
      return [];
    }

    const mapped = await this.manager.find(User, UserService.getOptions({ id: eligibleUsersWithPositiveBalance }));
    return mapped
      .sort((a, b) => a.id - b.id)
      .map(user => UserService.asBaseUserResponse(user, false));
  }

  /**
   * Hard deletes the given InactiveAdministrativeCost and its linked Transfer, together
   * with the audit entry for it. The charged user is locked, so they cannot be deleted in
   * the meantime.
   * @param inactiveAdministrativeCostId
   * @param actor - The user deleting the cost, recorded in the audit log
   * @throws ConflictError when the charged user is deleted: the refund would credit a closed account.
   * @returns the deleted cost, or undefined when it did not exist.
   */
  public async deleteInactiveAdministrativeCost(
    inactiveAdministrativeCostId: number, actor: User,
  ): Promise<InactiveAdministrativeCost | undefined> {
    const existing = await this.manager.findOne(InactiveAdministrativeCost, InactiveAdministrativeCostService.getOptions({ inactiveAdministrativeCostId }));
    if (!existing) return undefined;

    return runInTransactionWithLockedUsers(this.manager, [existing.fromId], async (manager) => {
      const cost = await new InactiveAdministrativeCostService(manager).removeInactiveAdministrativeCost(inactiveAdministrativeCostId);
      if (!cost) return undefined;
      await new AuditService(manager).log(actor, {
        action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_DELETE,
        entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST,
        entityId: inactiveAdministrativeCostId,
        changes: { forId: cost.fromId, amount: cost.amount.toObject() },
      });
      return cost;
    });
  }

  private async removeInactiveAdministrativeCost(inactiveAdministrativeCostId: number): Promise<InactiveAdministrativeCost | undefined> {
    // Find inactive administrative cost entity with transfer relation
    const inactiveAdministrativeCost = await this.manager.findOne(InactiveAdministrativeCost, { ...InactiveAdministrativeCostService.getOptions({ inactiveAdministrativeCostId }) });
    if (!inactiveAdministrativeCost) return undefined;
    if (inactiveAdministrativeCost.from.deleted) throw new ConflictError(`User ${inactiveAdministrativeCost.fromId} is deleted.`);

    // Store transfer reference before deletion
    const transfer = inactiveAdministrativeCost.transfer;

    // Delete InactiveAdministrativeCost first to clear the reference from Transfer
    await this.manager.delete(InactiveAdministrativeCost, inactiveAdministrativeCostId);

    // Delete the linked Transfer
    await this.manager.delete(Transfer, transfer.id);

    // Invalidate balance caches for affected users
    await new TransferService(this.manager).invalidateBalanceCaches(transfer);
    return inactiveAdministrativeCost;
  }

  /**
   * Creates an InactiveAdministrativeCost from an InactiveAdministrativeCostRequest,
   * together with the audit entry for it.
   * @param inactiveAdministrativeCostRequest - The InactiveAdministrativeCost request to create
   * @param actor - The user creating the cost, recorded in the audit log
   */
  public async createInactiveAdministrativeCost(
    inactiveAdministrativeCostRequest: CreateInactiveAdministrativeCostRequest, actor: User,
  ): Promise<InactiveAdministrativeCost> {
    const { forId } = inactiveAdministrativeCostRequest;
    return runInTransaction(this.manager, async (manager) => {
      const user = await manager.findOne(User, UserService.getOptions({ id: forId }));
      if (!user) throw new Error(`User ${forId} does not exist.`);
      const userBalanceResponse = await new BalanceService(manager).getBalance(user.id);
      const service = new InactiveAdministrativeCostService(manager);
      const created = await service.deduct(user, service.getDeductionAmount(dinero(userBalanceResponse.amount)));
      await new AuditService(manager).log(actor, {
        action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_CREATE,
        entityType: AuditEntityType.INACTIVE_ADMINISTRATIVE_COST,
        entityId: created.id,
        changes: { forId, amount: created.amount.toObject() },
      });
      return created;
    });
  }

  private async deduct(user: User, monetaryAmount: number): Promise<InactiveAdministrativeCost> {
    const forId = user.id;
    const amount: DineroObject = {
      amount: monetaryAmount,
      currency: 'EUR',
      precision: 2,
    };

    // Create transfer request and create the linked transfer
    const transferRequest: TransferRequest = {
      amount,
      description: 'InactiveAdministrativeCost Transfer',
      fromId: forId,
      toId: 0,
    };

    const transfer = await new TransferService(this.manager).createTransfer(transferRequest);

    // Create a new inactive administrative cost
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
   * Users with nothing to deduct are skipped, and each user is charged at most once.
   * @param users - The users to charge
   * @param actor - The user handing out the costs, for the audit log
   */
  public async handOutInactiveAdministrativeCost(users: HandoutInactiveAdministrativeCostsRequest, actor: User)
  : Promise<InactiveAdministrativeCost[]> {
    const userIds = [...new Set(users.userIds)];
    const costs = await withSqliteTransactionLock(() => runInTransaction(this.manager, async (manager) => {
      await lockUsers(manager, userIds);
      const service = new InactiveAdministrativeCostService(manager);
      const created: InactiveAdministrativeCost[] = [];
      for (const userId of userIds) {
        const user = await manager.findOne(User, UserService.getOptions({ id: userId }));
        if (!user) throw new Error(`User ${userId} does not exist.`);
        const balance = await new BalanceService(manager).getBalance(user.id);
        const deduction = service.getDeductionAmount(dinero(balance.amount));
        if (deduction <= 0) continue;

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
    }));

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
   * Email all users with the given ids. These users will get notified that in a year time money will be deducted from their
   * account as they have been inactive for three years.
   * @param users
   */
  public async sendInactiveNotification(users: HandoutInactiveAdministrativeCostsRequest)
  : Promise<void> {

    await Promise.all(users.userIds.map(async (u) => {
      const user = await this.manager.findOne(User, UserService.getOptions({ id: u }));

      const userBalanceResponse = await new BalanceService(this.manager).getBalance(user.id);
      const monetaryAmount = this.getDeductionAmount(dinero(userBalanceResponse.amount));

      await this.manager.update(User, { id: user.id }, { inactiveNotificationSend: true });

      const currentUserBalance = dinero({ amount: userBalanceResponse.amount.amount });

      return Notifier.getInstance().notify({
        type: NotificationTypes.InactiveAdministrativeCostNotification,
        userId: user.id,
        params: new InactiveAdministrativeCostNotificationOptions(
          dinero({ amount: monetaryAmount }),
          currentUserBalance,
        ),
      });
    }),
    );
  }

  /**
   * Returns database entities based on the given filter params
   * @param params
   */
  public async getInactiveAdministrativeCosts(params: InactiveAdministrativeCostFilterParameters = {})
  : Promise<InactiveAdministrativeCost[]> {
    const options = { ...InactiveAdministrativeCostService.getOptions(params) };
    return this.manager.find(InactiveAdministrativeCost, { ...options });
  }

  /**
   * Function that returns all inactive administrative cost entitites based on given params.
   * @param params
   * @param pagination - The pagination params to apply
   */
  public async getPaginatedInactiveAdministrativeCosts(params: InactiveAdministrativeCostFilterParameters = {},
    pagination: PaginationParameters = {}): Promise<[InactiveAdministrativeCost[], number]> {
    const { take, skip } = pagination;
    const options = { ...InactiveAdministrativeCostService.getOptions(params), skip, take };

    const inactiveAdministrativeCosts = await this.manager.find(InactiveAdministrativeCost, { ...options, take });
    const count = await this.manager.count(InactiveAdministrativeCost, options);

    return [inactiveAdministrativeCosts, count];
  }

  public static getOptions(params: InactiveAdministrativeCostFilterParameters): FindManyOptions<InactiveAdministrativeCost> {
    const filterMapping: FilterMapping = {
      fromId: 'fromId',
      inactiveAdministrativeCostId: 'id',
    };

    const relations: FindOptionsRelations<InactiveAdministrativeCost> = {
      from: true,
      transfer: { to: true },
    };

    const options: FindManyOptions<InactiveAdministrativeCost> = {
      where: {
        ...QueryFilter.createFilterWhereClause(filterMapping, params),
      },
      order: { createdAt: 'DESC' },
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
    else throw new ConfigurationError('High vat group not found or deleted');
  }

  /**
   * Gets a report of inactive administrative costs within the given date range
   * @param fromDate - The start date of the report (inclusive)
   * @param toDate - The end date of the report (exclusive)
   */
  public async getInactiveAdministrativeCostReport(fromDate: Date, toDate: Date): Promise<InactiveAdministrativeCostReport> {
    // Query all inactive administrative costs within the date range
    const costs = await this.manager.find(InactiveAdministrativeCost, {
      where: {
        createdAt: QueryFilter.createFilterWhereDate(fromDate, toDate),
      },
    });

    // Sum all amounts (these are incl. VAT)
    let totalAmountInclVat = dinero({ amount: 0, currency: 'EUR', precision: 2 });
    for (const cost of costs) {
      totalAmountInclVat = totalAmountInclVat.add(cost.amount);
    }

    // Get high VAT percentage from server settings
    const highVatGroup = await this.getHighVATGroup();
    const vatPercentage = highVatGroup.percentage;

    // Split over the period total, so the report of a past period stays the same.
    const split = splitVat(totalAmountInclVat.getAmount(), vatPercentage);
    const totalAmountExclVat = dinero({ amount: split.exclVat, currency: 'EUR', precision: 2 });
    const vatAmount = dinero({ amount: split.vat, currency: 'EUR', precision: 2 });

    return new InactiveAdministrativeCostReport({
      fromDate,
      toDate,
      totalAmountInclVat,
      totalAmountExclVat,
      vatAmount,
      vatPercentage,
      count: costs.length,
    });
  }
}