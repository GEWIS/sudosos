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
 * The `debtors` module is the orchestrator over the {@link fines | fines} entities. A
 * "debtor" in SudoSOS is any user with a negative {@link balance!Balance | Balance},
 * just below zero, not specifically below the -5 EUR fine threshold. Whether a user can
 * become one in the first place is gated by
 * {@link users!User.canGoIntoDebt | User.canGoIntoDebt}, off by default, so most accounts
 * cannot purchase past zero. This module is the place where an admin or financial
 * responsible decides what to do about the ones that can and have.
 *
 * Fines are the main lever and they use a stricter cutoff than "debtor": only users below
 * -5 EUR persistently are eligible. See the lifecycle below.
 *
 * The merge target is {@link DebtorService}, which owns the full debtor-recovery
 * pipeline: identify candidates, warn them, hand out fines, waive them, undo them, and
 * report on the whole thing. Each method maps to one or more endpoints on
 * {@link DebtorController}, with
 * {@link users!UserController.waiveUserFines | waiveUserFines} as the one outlier living
 * on the user controller.
 *
 * ### Identify
 * {@link DebtorService.calculateFinesOnDate | calculateFinesOnDate} takes a list of
 * reference dates and returns only the users who were below -5 EUR on every single one of
 * them (including "now" if today is in the list). The double-check exists so a user who
 * just topped up does not get fined for a historical dip. The endpoint is
 * `GET /fines/eligible`.
 *
 * ### Warn
 * {@link DebtorService.sendFineWarnings | sendFineWarnings} reuses the same eligibility
 * filter and notifies each candidate that a fine is incoming. Users keep their grace
 * period; if they top up before the handout they drop off the list. The endpoint is
 * `POST /fines/notify`.
 *
 * A fine round combines both: users in debt on both the current and the previous
 * measurement date are fined, and the users who are only in debt now are warned. Nobody
 * gets both emails; see the "Fine round" section in the key workflows docs.
 *
 * ### Remind
 * {@link DebtorService.sendDebtNotifications | sendDebtNotifications} emails the given
 * users that their balance is negative, for any amount below zero. Unlike the fine warning,
 * this email does not mention fines, so it can be used in periods without fine rounds. The
 * endpoint is `POST /fines/notify/debt`.
 *
 * ### Hand out
 * {@link DebtorService.handOutFines | handOutFines} runs the whole batch in a single
 * database transaction: one {@link fines!FineHandoutEvent | FineHandoutEvent}, one
 * {@link fines!Fine | Fine} per eligible user, one debit
 * {@link transfers!Transfer | Transfer} per fine, and one `UserGotFined` notification per
 * fined user. The amount per fine caps at 5 EUR via the local `calculateFine` helper. The
 * given users are locked and checked again, so whoever paid since the list was made is
 * skipped. A batch covers the time from its reference date until now, and is refused when
 * another batch was handed out in that time: a double submit or a second admin would fine
 * everyone twice. The endpoint is `POST /fines/handouts`.
 *
 * ### Waive
 * {@link DebtorService.waiveFines | waiveFines} creates a credit transfer on the user's
 * {@link fines!UserFineGroup | UserFineGroup} as waiver transfers linked through
 * `Transfer.waivedFines`. Raising the waived amount adds a transfer for the difference;
 * lowering it keeps reported waivers and replaces unreported ones. Waiving the full
 * outstanding amount nulls {@link users!User | User.currentFines}. The endpoint is
 * `POST /users/{id}/fines/waive`.
 *
 * ### Undo
 * {@link DebtorService.deleteFine | deleteFine} and
 * {@link DebtorService.deleteFineHandout | deleteFineHandout} remove a fine (or a whole
 * batch) and its debit transfer outright. A waiver never exceeds the fines that are left:
 * it is lowered to their total, or deleted with the last one. Fines are the rare exception
 * to the rule that nothing on the ledger gets deleted; everywhere else, a compensating row
 * is preferred. Both are refused when a fined user has been deleted, because they would
 * credit a closed account; a batch is deleted completely or not at all.
 * Endpoints: `DELETE /fines/{id}`, `DELETE /fines/handouts/{id}`.
 *
 * ### Report
 * {@link DebtorService.getFineReport | getFineReport} previews handed-out and waived
 * totals over a date range for treasurer reconciliation (`GET /fines/report`). Stored
 * reports freeze those totals at creation time and use `POST /fines/reports`,
 * `GET /fines/reports`, `GET /fines/reports/{id}`, and `GET /fines/reports/{id}/pdf`
 * (going through {@link reports | reports}). `PATCH /fines/reports/{id}` corrects the
 * reference and `DELETE /fines/reports/{id}` cancels the report, both adding a PDF version
 * (`GET /fines/reports/{id}/pdfs`). A cancelled report stays visible, and what it covered
 * becomes unreported again.
 *
 * @module debtors
 * @mergeTarget
 */

import User, { UserType } from '../entity/user/user';
import UserService from './user-service';
import BalanceService from './balance-service';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import dinero, { Dinero } from 'dinero.js';
import {
  BaseFineHandoutEventResponse,
  FineHandoutEventResponse,
  FineReportPreviewResponse,
  FineReportResponse,
  FineResponse,
  UserFineGroupResponse,
  UserToFineResponse,
} from '../controller/response/debtor-response';
import FineHandoutEvent from '../entity/fine/fineHandoutEvent';
import Fine from '../entity/fine/fine';
import TransferService from './transfer-service';
import { DineroObject } from '../controller/response/dinero-object';
import BalanceResponse from '../controller/response/balance-response';
import UserFineGroup from '../entity/fine/userFineGroup';
import { PaginationParameters } from '../helpers/pagination';
import Transfer from '../entity/transactions/transfer';
import FineReport from '../entity/report/fine-report';
import WithManager, { runInSerialTransaction } from '../database/with-manager';
import QueryFilter from '../helpers/query-filter';
import Notifier, { UserDebtReminderOptions, UserGotFinedOptions, UserWillGetFinedOptions } from '../notifications';
import { NotificationTypes } from '../notifications/notification-types';
import {
  ConflictError,
  HighVatGroupNotConfiguredError,
  InvalidInputError,
  InvariantViolationError,
  NotFoundError,
  ReportedRecordError,
  ReportedWaiverError,
} from '../errors';
import { lockRows, runInTransactionWithLockedUsers } from '../helpers/lock-users';
import AuditService, { AuditFieldChange } from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { EntityManager, In, IsNull, Not } from 'typeorm';
import VatGroup from '../entity/vat-group';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { splitVat } from '../helpers/vat';
import { toMySQLString } from '../helpers/timestamps';
import { runInTransactionWithLockedServerSetting } from '../helpers/lock-server-setting';

export interface CalculateFinesParams {
  userTypes?: UserType[];
  active?: boolean;
  userIds?: number[];
  referenceDates: Date[];
}

export interface HandOutFinesParams {
  referenceDate: Date;
  userIds: number[];
}

export interface SendDebtNotificationsParams {
  userIds: number[];
}

export interface WaiveFinesParams {
  amount: DineroObject;
}

interface RemovedFine {
  fine: Fine;
  /** Only present when deleting the fine lowered or deleted the waiver of its group. */
  waivedAmount?: AuditFieldChange;
}

interface FineNotification {
  userId: number;
  params: UserGotFinedOptions;
}

/** Only users with this balance or less, in cents, can be fined. */
const MAX_FINEABLE_BALANCE = -500;

export interface CreateFineReportParams {
  fromDate: Date;
  toDate: Date;
  reference: string;
}

export interface UpdateFineReportParams {
  reference: string;
}

/**
 * Calculate the fine given a (negative) balance between [0, 5.00] euros
 * @param balance - Balance in cents. Above -5.00 euros there is no fine.
 */
function calculateFine(balance: DineroObject): Dinero {
  return DineroTransformer.Instance.from(
    Math.max(
      Math.min(
      // Divide by 5, round to euros (/100, then floor), then multiply by 100 again
        Math.floor(-balance.amount / 500) * 100,
        500,
      ),
      0,
    ),
  );
}

function sumFines(fines: Fine[]): Dinero {
  return fines.reduce((sum, fine) => sum.add(fine.amount), dinero({ amount: 0 }));
}

/** The total of the transfers, in cents. */
function sumTransfers(transfers: Transfer[]): number {
  return transfers.reduce((sum, transfer) => sum + transfer.amountInclVat.getAmount(), 0);
}

export default class DebtorService extends WithManager {
  static asFineResponse(fine: Fine, handoutEvent?: FineHandoutEvent): FineResponse {
    const event = fine.fineHandoutEvent ?? handoutEvent;
    return {
      id: fine.id,
      createdAt: fine.createdAt.toISOString(),
      updatedAt: fine.updatedAt.toISOString(),
      user: UserService.asBaseUserResponse(fine.userFineGroup.user, false),
      amount: fine.amount.toObject(),
      ...(event ? {
        fineHandoutEventId: event.id,
        referenceDate: event.referenceDate.toISOString(),
      } : {}),
      ...(fine.referenceBalance ? { referenceBalance: fine.referenceBalance.toObject() } : {}),
      reported: fine.reported,
    };
  }

  static asFineReportPreviewResponse(report: FineReport): FineReportPreviewResponse {
    return {
      fromDate: report.fromDate.toISOString(),
      toDate: report.toDate.toISOString(),
      totalInclVat: report.totalInclVat.toObject(),
      totalExclVat: report.totalExclVat.toObject(),
      vatAmount: report.vatAmount.toObject(),
      vatPercentage: report.vatPercentage,
      count: report.count,
      handedOut: report.handedOut.toObject(),
      waivedCount: report.waivedCount,
      waived: report.waivedAmount.toObject(),
    };
  }

  static asFineReportResponse(report: FineReport): FineReportResponse {
    return {
      id: report.id,
      createdAt: report.createdAt.toISOString(),
      updatedAt: report.updatedAt.toISOString(),
      version: report.version,
      fromDate: report.fromDate.toISOString(),
      toDate: report.toDate.toISOString(),
      reference: report.reference,
      createdBy: UserService.asBaseUserResponse(report.createdBy, false),
      totalInclVat: report.totalInclVat.toObject(),
      totalExclVat: report.totalExclVat.toObject(),
      vatAmount: report.vatAmount.toObject(),
      vatPercentage: report.vatPercentage,
      count: report.count,
      handedOut: report.handedOut.toObject(),
      waivedCount: report.waivedCount,
      waived: report.waivedAmount.toObject(),
      cancelledAt: report.cancelledAt?.toISOString() ?? null,
    };
  }

  static asBaseFineHandoutEventResponse(e: FineHandoutEvent): BaseFineHandoutEventResponse {
    const fines = e.fines ?? [];
    return {
      id: e.id,
      createdAt: e.createdAt.toISOString(),
      updatedAt: e.updatedAt.toISOString(),
      referenceDate: e.referenceDate.toISOString(),
      createdBy: UserService.asBaseUserResponse(e.createdBy, false),
      count: fines.length,
      totalAmount: sumFines(fines).toObject(),
      reported: e.reported || fines.some((fine) => fine.reported),
    };
  }

  static asFineHandoutEventResponse(e: FineHandoutEvent): FineHandoutEventResponse {
    return {
      ...this.asBaseFineHandoutEventResponse(e),
      fines: e.fines.map((fine) => this.asFineResponse(fine, e)),
    };
  }

  static asUserFineGroupResponse(e: UserFineGroup): UserFineGroupResponse {
    return {
      fines: e.fines.map((f) => this.asFineResponse(f)),
    };
  }

  /**
   * Get a list of all fine handout events in reverse chronological order
   */
  public async getFineHandoutEvents(pagination: PaginationParameters = {}): Promise<[FineHandoutEvent[], number]> {
    const { take, skip } = pagination;

    const events = await this.manager.find(FineHandoutEvent, { take, skip,
      relations: { createdBy: true, fines: { transfer: true } },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
    const count = await this.manager.count(FineHandoutEvent);
    await this.annotateFineHandoutEvents(events);

    return [events, count];
  }

  /**
   * Return the fine handout event with the given id. Includes all its fines with the corresponding user
   */
  public async getSingleFineHandoutEvent(id: number): Promise<FineHandoutEvent | undefined> {
    const event = await this.manager.findOne(FineHandoutEvent, {
      where: { id },
      relations: { createdBy: true, fines: { transfer: true, userFineGroup: { user: true } } },
      order: { createdAt: 'DESC' },
    });
    if (event) await this.annotateFineHandoutEvents([event]);
    return event ?? undefined;
  }

  private async annotateFineHandoutEvents(events: FineHandoutEvent[]): Promise<void> {
    const fines = events.flatMap((event) => event.fines ?? []);
    await this.markFinesReported(fines);
    for (const event of events) {
      event.reported = (event.fines ?? []).some((fine) => fine.reported);
    }
  }

  private static isCoveredByReport(transfer: Transfer | null | undefined, reports: FineReport[]): boolean {
    if (transfer?.createdAt == null) return false;
    return reports.some((report) => report.fromDate <= transfer.createdAt && transfer.createdAt < report.toDate);
  }

  private async getReportsCovering(transfers: Transfer[]): Promise<FineReport[]> {
    const times = transfers
      .map((transfer) => transfer?.createdAt?.getTime())
      .filter((time): time is number => time !== undefined && !Number.isNaN(time));
    if (times.length === 0) return [];
    const min = new Date(Math.min(...times));
    const max = new Date(Math.max(...times));
    return this.manager.createQueryBuilder(FineReport, 'report')
      .where('report.fromDate <= :max', { max: toMySQLString(max) })
      .andWhere('report.toDate > :min', { min: toMySQLString(min) })
      .andWhere('report.cancelledAt IS NULL')
      .getMany();
  }

  /**
   * Set the transient `reported` flag on each fine based on whether a stored fine report
   * covers its transfer's creation date.
   */
  public async markFinesReported(fines: Fine[]): Promise<void> {
    if (fines.length === 0) return;
    const unique = [...new Set(fines)];
    const missing = unique.filter((fine) => !fine.transfer);
    if (missing.length > 0) {
      const loaded = await this.manager.find(Fine, {
        where: { id: In(missing.map((fine) => fine.id)) },
        relations: { transfer: true },
      });
      const byId = new Map(loaded.map((fine) => [fine.id, fine]));
      for (const fine of missing) {
        const loadedFine = byId.get(fine.id);
        if (loadedFine) fine.transfer = loadedFine.transfer;
      }
    }
    const transfers = unique
      .map((fine) => fine.transfer)
      .filter((transfer): transfer is Transfer => transfer != null);
    const reports = await this.getReportsCovering(transfers);
    for (const fine of unique) {
      fine.reported = DebtorService.isCoveredByReport(fine.transfer, reports);
    }
  }

  /**
   * Return all users that had at most -5 euros balance on every reference date, with their
   * fine based on the first reference date.
   * @param params - the filter fields (see {@link CalculateFinesParams}): `userTypes`, `active` and `userIds`
   * narrow which users are considered; `referenceDates` lists the dates on which the user must
   * have a balance of at most -5 euros (the first date determines the size of the fine).
   */
  public async calculateFinesOnDate({ userTypes, active, userIds, referenceDates }: CalculateFinesParams): Promise<UserToFineResponse[]> {
    if (referenceDates.length === 0) throw new InvalidInputError('No reference dates given.');

    const balances = await Promise.all(referenceDates.map((date) => new BalanceService().getBalances({
      maxBalance: DineroTransformer.Instance.from(MAX_FINEABLE_BALANCE),
      date,
      userTypes,
      active,
      ids: userIds,
    })));

    const [debtorsOnReferenceDate, ...debtors] = balances;
    const userBalancesToFine = debtorsOnReferenceDate[0]
      .filter((d1) => debtors.every((b) => b[0]
        .some((d2) => d1.id === d2.id)))
      .sort((a, b) => a.id - b.id);

    return userBalancesToFine.map((u) => {
      const fine = calculateFine(u.amount);
      return {
        id: u.id,
        fineAmount: fine.toObject(),
        balances: balances.map((balance) => balance[0].find((b) => b.id === u.id)),
      };
    });
  }

  /**
   * Write fines in a single database transaction to database for the given user ids,
   * together with the audit entry for the handout. The high VAT setting is locked first,
   * then the users. Users who did not have at most -5 euros balance both now and on the
   * reference date are skipped.
   * @param params - see {@link HandOutFinesParams}: `referenceDate` is the date the fines are
   * based on; `userIds` are the users to fine.
   * @param createdBy - user handing out the fines, recorded in the audit log.
   * @throws InvalidInputError when the reference date is in the future.
   * @throws ConflictError when fines were already handed out after the reference date.
   */
  public async handOutFines({
    referenceDate, userIds,
  }: HandOutFinesParams, createdBy: User): Promise<FineHandoutEvent> {
    // No handout is ever created after a future date, so the check for a duplicate would always pass.
    if (referenceDate.getTime() > Date.now()) throw new InvalidInputError('The reference date cannot be in the future.');

    // Lock the high VAT setting first, like reports do. Otherwise a report stored during a
    // handout misses fines that are not committed yet but fall in its period.
    // The creator is locked as well. Saving the event locks their row anyway, which can deadlock when it
    // happens out of order, and a double submit without any users to fine has no other row to wait for.
    const { fineHandoutEvent, notifications } = await runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (settingManager) => (
      runInTransactionWithLockedUsers(settingManager, [createdBy.id, ...userIds], async (manager) => (
        new DebtorService(manager).handOutFinesInTransaction({ referenceDate, userIds }, createdBy)
      ))
    ));

    await Promise.all(notifications.map(({ userId, params }) => Notifier.getInstance().notify({
      type: NotificationTypes.UserGotFined,
      userId,
      params,
    })));

    return fineHandoutEvent;
  }

  private async handOutFinesInTransaction(
    { referenceDate, userIds }: HandOutFinesParams, createdBy: User,
  ): Promise<{ fineHandoutEvent: FineHandoutEvent, notifications: FineNotification[] }> {
    const [previousHandout] = await this.manager.find(FineHandoutEvent, { order: { id: 'desc' }, take: 1 });
    // A new round may start exactly when the previous one was handed out.
    if (previousHandout && previousHandout.createdAt.getTime() > referenceDate.getTime()) {
      throw new ConflictError(`Fines were already handed out after the reference date, in fine handout event ${previousHandout.id}.`);
    }

    const balanceService = new BalanceService(this.manager);
    const maxBalance = DineroTransformer.Instance.from(MAX_FINEABLE_BALANCE);
    const [currentDebtors] = await balanceService.getBalances({ ids: userIds, maxBalance });
    const [balances] = await balanceService.getBalances({
      date: referenceDate,
      ids: currentDebtors.map((b) => b.id),
      maxBalance,
    });

    const fineHandoutEvent = await this.manager.save(Object.assign(new FineHandoutEvent(), {
      referenceDate,
      createdBy,
    }));

    // Runs sequentially because the transaction's manager handles one query at a time.
    const fines: Fine[] = [];
    const notifications: FineNotification[] = [];
    for (const balance of balances) {
      const { fine, notification } = await this.prepareFine(fineHandoutEvent, balance);
      fines.push(fine);
      notifications.push(notification);
    }
    const savedFines = await this.manager.save(fines);
    await new AuditService(this.manager).log(createdBy, {
      action: AuditAction.FINE_HANDOUT,
      entityType: AuditEntityType.FINE_HANDOUT_EVENT,
      entityId: fineHandoutEvent.id,
      changes: {
        userIds: savedFines.map((f) => f.userFineGroup.userId),
        referenceDate: referenceDate.toISOString(),
      },
    });

    fineHandoutEvent.fines = savedFines;
    return { fineHandoutEvent, notifications };
  }

  /**
   * Debits the fine of one user and adds it to their open fine group, or to a new group when
   * they have none. The caller saves the fine itself and sends the notification.
   * @param fineHandoutEvent - the saved handout the fine is part of
   * @param balance - the balance of the user on the reference date
   */
  private async prepareFine(
    fineHandoutEvent: FineHandoutEvent, balance: BalanceResponse,
  ): Promise<{ fine: Fine, notification: FineNotification }> {
    const { referenceDate } = fineHandoutEvent;
    const amount = calculateFine(balance.amount);
    const referenceBalance = DineroTransformer.Instance.from(balance.amount.amount);

    const user = await this.manager.findOne(User, {
      ...UserService.getOptions({ id: balance.id, allowDeleted: true }),
      relations: { currentFines: { user: true, fines: true } },
    });
    if (user.currentFines == null) {
      user.currentFines = await this.manager.save(UserFineGroup, Object.assign(new UserFineGroup(), {
        userId: user.id,
        user,
        fines: [],
      }));
      await this.manager.save(User, user);
    }
    const userFineGroup = user.currentFines;

    const transfer = await new TransferService(this.manager).createTransfer({
      amount: amount.toObject(),
      fromId: user.id,
      description: `Fine for balance of ${referenceBalance.toFormat()} on ${referenceDate.toLocaleDateString()}.`,
      toId: undefined,
    });

    const totalFine = sumFines(userFineGroup.fines).add(amount);
    return {
      fine: Object.assign(new Fine(), {
        fineHandoutEvent,
        userFineGroup,
        amount,
        referenceBalance,
        transfer,
      }),
      notification: {
        userId: user.id,
        params: new UserGotFinedOptions(referenceDate, amount, totalFine, referenceBalance),
      },
    };
  }

  /**
   * Deletes a fine handout event, all its associated fines, and the transfers linked to those fines,
   * together with the audit entry for it. Waivers are lowered to the fines that are left.
   * The fined users are locked, so none of them can be deleted in the meantime.
   * @param id - The id of the fine handout event to delete
   * @param actor - The user deleting the handout, recorded in the audit log
   * @throws ConflictError when one of the fined users is deleted. Nothing is deleted then.
   * @returns the fines that were deleted, or undefined when the handout does not exist.
   */
  public async deleteFineHandout(id: number, actor: User): Promise<Fine[] | undefined> {
    const existing = await this.manager.findOne(FineHandoutEvent, { where: { id }, relations: { fines: { userFineGroup: true } } });
    if (existing == null) return undefined;

    const userIds = existing.fines.map((f) => f.userFineGroup.userId);
    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (manager) => (
      runInTransactionWithLockedUsers(manager, userIds, async (lockedManager) => {
        const service = new DebtorService(lockedManager);
        const fineHandoutEvent = await lockedManager.findOne(FineHandoutEvent, {
          where: { id },
          relations: { fines: { transfer: true } },
        });
        if (fineHandoutEvent == null) return undefined;

        const transfers = fineHandoutEvent.fines
          .map((fine) => fine.transfer)
          .filter((transfer): transfer is Transfer => transfer != null);
        const reports = await service.getReportsCovering(transfers);
        if (transfers.some((transfer) => DebtorService.isCoveredByReport(transfer, reports))) {
          throw new ReportedRecordError('Fine handout event is included in a stored fine report.');
        }

        const deleted: RemovedFine[] = [];
        for (const fine of fineHandoutEvent.fines) {
          const removed = await service.removeFine(fine.id);
          if (removed) deleted.push(removed);
        }
        await lockedManager.remove(FineHandoutEvent, fineHandoutEvent);
        // The handout and its fines are gone after this, so keep who was fined for how much.
        await new AuditService(lockedManager).log(actor, {
          action: AuditAction.FINE_HANDOUT_DELETE,
          entityType: AuditEntityType.FINE_HANDOUT_EVENT,
          entityId: id,
          changes: {
            referenceDate: fineHandoutEvent.referenceDate.toISOString(),
            fines: deleted.map(({ fine, waivedAmount }) => ({
              fineId: fine.id,
              userId: fine.userFineGroup.userId,
              amount: fine.amount.toObject(),
              ...(waivedAmount ? { waivedAmount } : {}),
            })),
          },
        });
        return deleted.map(({ fine }) => fine);
      })
    ));
  }

  /**
   * Delete a fine with its transfer, but keep the FineHandoutEvent (they can be empty),
   * together with the audit entry for it. A waiver is lowered to the fines that are left.
   * The fined user is locked, so they cannot be deleted in the meantime.
   * @param id - The id of the fine to delete
   * @param actor - The user deleting the fine, recorded in the audit log
   * @throws ConflictError when the fined user is deleted.
   * @returns the deleted fine, or undefined when it did not exist.
   */
  public async deleteFine(id: number, actor: User): Promise<Fine | undefined> {
    const existing = await this.manager.findOne(Fine, { where: { id }, relations: { userFineGroup: true } });
    if (existing == null) return undefined;

    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (manager) => (
      runInTransactionWithLockedUsers(manager, [existing.userFineGroup.userId], async (lockedManager) => {
        const service = new DebtorService(lockedManager);
        const fine = await lockedManager.findOne(Fine, {
          where: { id },
          relations: { transfer: true },
        });
        if (fine == null) return undefined;
        if (fine.transfer) {
          const reports = await service.getReportsCovering([fine.transfer]);
          if (DebtorService.isCoveredByReport(fine.transfer, reports)) {
            throw new ReportedRecordError('Fine is included in a stored fine report.');
          }
        }
        const removed = await service.removeFine(id);
        if (!removed) return undefined;
        const { fine: deletedFine, waivedAmount } = removed;
        await new AuditService(lockedManager).log(actor, {
          action: AuditAction.FINE_DELETE,
          entityType: AuditEntityType.FINE,
          entityId: id,
          changes: {
            userId: deletedFine.userFineGroup.userId,
            amount: deletedFine.amount.toObject(),
            ...(waivedAmount ? { waivedAmount } : {}),
          },
        });
        return deletedFine;
      })
    ));
  }

  private async removeFine(id: number): Promise<RemovedFine | undefined> {
    const fine = await this.manager.findOne(Fine, { where: { id }, relations: {
      transfer: { from: true, to: true },

      userFineGroup: {
        user: true,
        fines: true,
        waivedTransfers: true,
      },
    } });
    if (fine == null) return undefined;

    const { transfer, userFineGroup } = fine;
    if (userFineGroup.user.deleted) throw new ConflictError(`User ${userFineGroup.userId} is deleted.`);
    // Removing the fine clears its id, so find out first which fines are left.
    const remainingFines = userFineGroup.fines.filter((f) => f.id !== id);

    await this.manager.remove(Fine, fine);
    // TypeORM's `remove` clears the primary key, but callers still need to know which fine this was.
    Object.assign(fine, { id });
    await this.manager.remove(Transfer, transfer);
    const waivedAmount = await this.limitWaiver(userFineGroup, sumFines(remainingFines).getAmount());
    // Clear before the balance check below, which would otherwise still count the fine and
    // the old waiver. Both belong to the same user, so this covers the waiver too.
    await new TransferService(this.manager).invalidateBalanceCaches(transfer);
    if (remainingFines.length === 0) {
      await this.manager.remove(UserFineGroup, userFineGroup);
    } else {
      await this.clearSettledFines([userFineGroup.userId]);
    }
    return { fine, waivedAmount };
  }

  /**
   * Lowers the waiver of a fine group to the total of the fines it has left, or deletes it when
   * nothing is left to waive. Unreported waivers are changed in place or removed, so earlier
   * waivers keep their date and reported waivers are never touched.
   * The caller must invalidate the balance cache of the user.
   * @param userFineGroup - the group, with its `waivedTransfers` loaded
   * @param remainingAmount - the total of the fines left in the group, in cents
   * @returns the change in the waived amount, or undefined when the waiver stays as it was.
   */
  private async limitWaiver(userFineGroup: UserFineGroup, remainingAmount: number): Promise<AuditFieldChange | undefined> {
    const waivedTransfers = userFineGroup.waivedTransfers ?? [];
    if (waivedTransfers.length === 0) return undefined;

    const waivedAmount = sumTransfers(waivedTransfers);
    if (waivedAmount < remainingAmount) return undefined;

    // The remaining fines are now waived in full, so close the group like waiveFines does.
    // The user may already have a newer group open, which must stay.
    await this.manager.update(User, { id: userFineGroup.userId, currentFines: { id: userFineGroup.id } }, { currentFines: null });
    if (waivedAmount === remainingAmount) return undefined;

    const reports = await this.getReportsCovering(waivedTransfers);
    const isReported = (transfer: Transfer) => DebtorService.isCoveredByReport(transfer, reports);
    if (remainingAmount < sumTransfers(waivedTransfers.filter(isReported))) {
      throw new ReportedWaiverError('Cannot lower waivers below the reported amount.');
    }

    let excess = waivedAmount - remainingAmount;
    const unreported = waivedTransfers
      .filter((transfer) => !isReported(transfer))
      .sort((a, b) => (b.createdAt?.getTime() ?? 0) - (a.createdAt?.getTime() ?? 0) || b.id - a.id);
    for (const transfer of unreported) {
      if (excess === 0) break;
      const amount = transfer.amountInclVat.getAmount();
      if (amount <= excess) {
        excess -= amount;
        await this.manager.remove(Transfer, transfer);
      } else {
        transfer.amountInclVat = DineroTransformer.Instance.from(amount - excess);
        await this.manager.save(Transfer, transfer);
        excess = 0;
      }
    }
    if (excess !== 0) {
      throw new ReportedWaiverError('Cannot lower waivers below the reported amount.');
    }
    return {
      before: DineroTransformer.Instance.from(waivedAmount).toObject(),
      after: DineroTransformer.Instance.from(remainingAmount).toObject(),
    };
  }

  /**
   * Clears {@link users!User | User.currentFines} for each of the given users whose
   * balance is at or above zero, whatever moved the balance there. Call it after
   * the balance caches of these users have been invalidated, so the check sees
   * the new balance.
   * @param userIds - users whose balance may have gone up
   */
  public async clearSettledFines(userIds: number[]): Promise<void> {
    if (userIds.length === 0) return;
    const users = await this.manager.find(User, {
      ...UserService.getOptions({ id: userIds, allowDeleted: true, allowPos: true }),
      relations: { currentFines: true },
    });
    const balanceService = new BalanceService(this.manager);
    for (const user of users.filter((u) => u.currentFines != null)) {
      const balance = await balanceService.getBalance(user.id);
      // Users excluded from balance reporting (e.g. point of sale users) have no balance.
      if (balance?.amount && balance.amount.amount >= 0) {
        await this.manager.update(User, user.id, { currentFines: null });
      }
    }
  }

  /**
   * Waive a user's unpaid fines (partially) by creating a transfer which puts some money
   * back into the user's account. Raising an existing waiver adds a transfer for the
   * difference; lowering it keeps reported waivers and replaces unreported ones.
   * Runs in one locked database transaction, together with the audit entry for it.
   * @param userId - User to waive fines for
   * @param params - The total amount to waive, at most the sum of the current fines
   * @param actor - The user waiving the fines, recorded in the audit log
   */
  public async waiveFines(userId: number, params: WaiveFinesParams, actor: User): Promise<UserFineGroup> {
    return runInTransactionWithLockedServerSetting(
      this.manager,
      'highVatGroupId',
      (manager) => new DebtorService(manager).waiveFinesInTransaction(userId, params, actor),
    );
  }

  private async createWaiverTransfer(userFineGroup: UserFineGroup, userId: number, amount: Dinero): Promise<Transfer> {
    const transfer = await new TransferService(this.manager).createTransfer({
      amount: amount.toObject(),
      toId: userId,
      description: 'Waived fines',
      fromId: undefined,
    });
    transfer.waivedFines = userFineGroup;
    await this.manager.save(Transfer, transfer);
    return transfer;
  }

  private async waiveFinesInTransaction(userId: number, params: WaiveFinesParams, actor: User): Promise<UserFineGroup> {
    const user: User = await this.manager.findOne(User, {
      ...UserService.getOptions({ id: userId, allowDeleted: true }),
      relations: { currentFines: { fines: true, waivedTransfers: { from: true, to: true } } },
    });
    if (user == null) throw new NotFoundError(`User with ID ${userId} does not exist`);
    if (user.currentFines == null) return;

    const userFineGroup = user.currentFines;
    const amount = sumFines(userFineGroup.fines);
    const target = params.amount.amount;

    if (target <= 0) throw new InvalidInputError('Amount to waive cannot be zero or negative.');
    if (target > amount.getAmount()) throw new InvalidInputError('Amount to waive cannot be greater than the total amount of fines.');

    const waivedTransfers = userFineGroup.waivedTransfers ?? [];
    const existing = sumTransfers(waivedTransfers);
    const reports = await this.getReportsCovering(waivedTransfers);
    const isReported = (transfer: Transfer) => DebtorService.isCoveredByReport(transfer, reports);
    const reportedTotal = sumTransfers(waivedTransfers.filter(isReported));

    if (target > existing) {
      const difference = DineroTransformer.Instance.from(target - existing);
      waivedTransfers.push(await this.createWaiverTransfer(userFineGroup, user.id, difference));
      userFineGroup.waivedTransfers = waivedTransfers;
    } else if (target < existing) {
      if (target < reportedTotal) {
        throw new ReportedWaiverError('Amount to waive cannot be lower than the already reported waived amount.');
      }
      const unreported = waivedTransfers.filter((transfer) => !isReported(transfer));
      for (const transfer of unreported) {
        await this.manager.remove(Transfer, transfer);
        await new TransferService(this.manager).invalidateBalanceCaches(transfer);
      }
      const remaining = waivedTransfers.filter(isReported);
      const remainder = target - reportedTotal;
      if (remainder > 0) {
        remaining.push(await this.createWaiverTransfer(
          userFineGroup,
          user.id,
          DineroTransformer.Instance.from(remainder),
        ));
      }
      userFineGroup.waivedTransfers = remaining;
    }

    if (target === amount.getAmount()) {
      // Must be done manually, because the user can still have a
      // negative balance when the fine is waived.
      await this.manager.update(User, { id: user.id }, { currentFines: null });
    }

    await new AuditService(this.manager).log(actor, {
      action: AuditAction.FINE_WAIVE,
      entityType: AuditEntityType.USER_FINE_GROUP,
      entityId: userFineGroup.id,
      changes: { userId, amount: params.amount },
    });
    return userFineGroup;
  }

  /**
   * Send an email to all users with the given ID, notifying them that they will get fined a certain amount. The fine
   * amount and the balance in the email are based on the reference date.
   * Users who are not at or below -5 EUR on the reference date are skipped and not sent an email. Users who are
   * fined in the same round should not be passed here: the fined email already warns about future fines.
   * @param params - see {@link HandOutFinesParams} for `referenceDate` and `userIds`.
   */
  public async sendFineWarnings({
    referenceDate, userIds,
  }: HandOutFinesParams): Promise<void> {
    const fines = await this.calculateFinesOnDate({ userIds, referenceDates: [referenceDate] });

    await Promise.all(fines.map(async (f) => {
      const user = await this.manager.findOne(User, UserService.getOptions({ id: f.id, allowDeleted: true }));
      const balance = f.balances[0];
      if (balance == null) throw new InvariantViolationError('Missing balance');

      return Notifier.getInstance().notify({
        type: NotificationTypes.UserWillGetFined,
        userId: user.id,
        params: new UserWillGetFinedOptions(
          referenceDate,
          dinero(f.fineAmount as any),
          dinero(balance.amount as any),
        ),
      });
    }));
  }

  /**
   * Email all users with the given IDs that their balance is currently negative. The email
   * does not mention fines. Users who are not in debt (anymore) are skipped.
   * @param params - see {@link SendDebtNotificationsParams}: `userIds` are the users to remind.
   */
  public async sendDebtNotifications({ userIds }: SendDebtNotificationsParams): Promise<void> {
    if (userIds.length === 0) return;

    const [debtors] = await new BalanceService().getBalances({
      ids: userIds,
      maxBalance: DineroTransformer.Instance.from(-1),
    });

    await Promise.all(debtors.map((b) => Notifier.getInstance().notify({
      type: NotificationTypes.UserDebtReminder,
      userId: b.id,
      params: new UserDebtReminderOptions('', dinero(b.amount as any)),
    })));
  }

  /**
   * Get a live preview of the fine report for the given period, using the currently
   * configured high VAT group.
   * @param fromDate - Inclusive start of the report
   * @param toDate - Exclusive end of the report
   */
  public async getFineReport(fromDate: Date, toDate: Date): Promise<FineReport> {
    const vatGroupId = ServerSettingsStore.getInstance().getSetting('highVatGroupId') as number;
    const vatGroup = await this.manager.findOne(VatGroup, { where: { id: vatGroupId, deleted: false } });
    if (vatGroup == null) throw new HighVatGroupNotConfiguredError();
    return this.calculateFineReport(fromDate, toDate, vatGroup.percentage, this.manager);
  }

  private async calculateFineReport(
    fromDate: Date,
    toDate: Date,
    vatPercentage: number,
    manager: EntityManager,
  ): Promise<FineReport> {
    let handedOut = dinero({ amount: 0 });
    let waivedAmount = dinero({ amount: 0 });
    let count = 0;
    const waivedGroups = new Set<number>();

    const transfers = await manager.find(Transfer, {
      relations: { fine: true, waivedFines: true },
      where: [
        { fine: { id: Not(IsNull()) }, createdAt: QueryFilter.createFilterWhereDate(fromDate, toDate) },
        { waivedFines: { id: Not(IsNull()) }, createdAt: QueryFilter.createFilterWhereDate(fromDate, toDate) },
      ],
    });

    transfers.forEach((transfer) => {
      if (transfer.fine != null && transfer.waivedFines != null) throw new InvariantViolationError('Transfer has both fine and waived fine');
      if (transfer.fine != null) {
        handedOut = handedOut.add(transfer.fine.amount);
        count++;
      }
      if (transfer.waivedFines != null) {
        waivedAmount = waivedAmount.add(transfer.amountInclVat);
        waivedGroups.add(transfer.waivedFines.id);
      }
    });

    const totalInclVat = handedOut.subtract(waivedAmount);
    const split = splitVat(totalInclVat.getAmount(), vatPercentage);
    return Object.assign(new FineReport(), {
      fromDate,
      toDate,
      count,
      waivedCount: waivedGroups.size,
      handedOut,
      waivedAmount,
      totalInclVat,
      totalExclVat: DineroTransformer.Instance.from(split.exclVat),
      vatAmount: DineroTransformer.Instance.from(split.vat),
      vatPercentage,
    });
  }

  private static fineReportAuditChanges(report: FineReport): Record<string, unknown> {
    return {
      fromDate: report.fromDate.toISOString(),
      toDate: report.toDate.toISOString(),
      reference: report.reference,
      count: report.count,
      handedOut: report.handedOut.toObject(),
      waivedCount: report.waivedCount,
      waivedAmount: report.waivedAmount.toObject(),
      totalInclVat: report.totalInclVat.toObject(),
      totalExclVat: report.totalExclVat.toObject(),
      vatAmount: report.vatAmount.toObject(),
      vatPercentage: report.vatPercentage,
    };
  }

  /**
   * Get stored fine reports, newest first.
   */
  public async getFineReports(pagination: PaginationParameters = {}): Promise<[FineReport[], number]> {
    const { take, skip } = pagination;
    return this.manager.findAndCount(FineReport, {
      take,
      skip,
      relations: { createdBy: true },
      order: { createdAt: 'DESC', id: 'DESC' },
    });
  }

  /**
   * Get one stored fine report by id.
   */
  public async getFineReportById(id: number): Promise<FineReport | undefined> {
    const report = await this.manager.findOne(FineReport, {
      where: { id },
      relations: { createdBy: true },
    });
    return report ?? undefined;
  }

  /**
   * Store a fine report for the given period, together with an audit entry.
   * Runs in a transaction that locks the high VAT setting so concurrent reports and
   * fine/handout deletions see a consistent state.
   */
  public async createFineReport(params: CreateFineReportParams, actor: User): Promise<FineReport> {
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

      const overlap = await manager.createQueryBuilder(FineReport, 'report')
        .where('report.fromDate < :toDate', { toDate: toMySQLString(toDate) })
        .andWhere('report.toDate > :fromDate', { fromDate: toMySQLString(fromDate) })
        .andWhere('report.cancelledAt IS NULL')
        .getOne();
      if (overlap) throw new ConflictError('Report period overlaps an existing fine report.');

      const vatGroup = await manager.findOne(VatGroup, {
        where: { id: setting.value as number, deleted: false },
      });
      if (vatGroup == null) throw new HighVatGroupNotConfiguredError();

      const report = await this.calculateFineReport(fromDate, toDate, vatGroup.percentage, manager);
      report.reference = reference;
      report.createdBy = actor;
      const saved = await manager.save(FineReport, report);
      await new AuditService(manager).log(actor, {
        action: AuditAction.FINE_REPORT_CREATE,
        entityType: AuditEntityType.FINE_REPORT,
        entityId: saved.id,
        changes: DebtorService.fineReportAuditChanges(saved),
      });
      return manager.findOneOrFail(FineReport, {
        where: { id: saved.id },
        relations: { createdBy: true },
      });
    });
  }

  /**
   * Correct the reference of a stored fine report, together with the audit entry for
   * it. Writing the same reference again changes nothing and records no audit entry.
   * The high VAT setting is not locked, because the reference does not affect which
   * fines are reported. The report row is locked first, so concurrent writes see each
   * other's committed state.
   * @param id - The id of the stored fine report to update
   * @param params - The new reference
   * @param actor - The user updating the report, recorded in the audit log
   * @returns the updated report, or undefined when it does not exist.
   * @throws ConflictError when the report is cancelled.
   */
  public async updateFineReport(
    id: number,
    params: UpdateFineReportParams,
    actor: User,
  ): Promise<FineReport | undefined> {
    return runInSerialTransaction(this.manager, async (manager) => {
      await lockRows(manager, FineReport, [id]);
      const report = await manager.findOne(FineReport, {
        where: { id },
        relations: { createdBy: true },
      });
      if (report == null) return undefined;
      if (report.cancelledAt != null) throw new ConflictError('Fine report is cancelled.');
      if (report.reference === params.reference) return report;

      await manager.update(FineReport, id, { reference: params.reference });
      await new AuditService(manager).log(actor, {
        action: AuditAction.FINE_REPORT_UPDATE,
        entityType: AuditEntityType.FINE_REPORT,
        entityId: id,
        changes: AuditService.diff(
          { reference: report.reference },
          { reference: params.reference },
        ),
      });
      return manager.findOneOrFail(FineReport, {
        where: { id },
        relations: { createdBy: true },
      });
    });
  }

  /**
   * Cancel a stored fine report, together with the audit entry for it. The report and
   * its stored PDFs stay, and what it covered becomes unreported again. The high VAT
   * setting is locked first, because cancelling changes which fines are reported, then
   * the report row, because storing a PDF locks it.
   * @param id - The id of the stored fine report to cancel
   * @param actor - The user cancelling the report, recorded in the audit log
   * @returns the cancelled report, or undefined when it does not exist.
   * @throws ConflictError when the report is already cancelled.
   */
  public async deleteFineReport(id: number, actor: User): Promise<FineReport | undefined> {
    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', async (manager) => {
      await lockRows(manager, FineReport, [id]);
      const report = await manager.findOne(FineReport, {
        where: { id },
        relations: { createdBy: true },
      });
      if (report == null) return undefined;
      if (report.cancelledAt != null) throw new ConflictError('Fine report is cancelled.');

      await manager.update(FineReport, id, { cancelledAt: new Date() });
      await new AuditService(manager).log(actor, {
        action: AuditAction.FINE_REPORT_DELETE,
        entityType: AuditEntityType.FINE_REPORT,
        entityId: id,
        changes: DebtorService.fineReportAuditChanges(report),
      });
      return manager.findOneOrFail(FineReport, {
        where: { id },
        relations: { createdBy: true },
      });
    });
  }
}
