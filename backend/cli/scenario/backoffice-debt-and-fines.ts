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

import { setTimeout as sleep } from 'node:timers/promises';
import type { Command } from 'commander';
import dinero from 'dinero.js';
import { In, MoreThan, type EntityManager } from 'typeorm';
import Config from '../../src/config';
import AuditLogEntry, { AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import NfcAuthenticator from '../../src/entity/authenticator/nfc-authenticator';
import Fine from '../../src/entity/fine/fine';
import FineHandoutEvent from '../../src/entity/fine/fineHandoutEvent';
import UserFineGroup from '../../src/entity/fine/userFineGroup';
import NotificationLog from '../../src/entity/notifications/notification-log';
import Task, { TaskStatus, TaskType } from '../../src/entity/task';
import InactiveAdministrativeCost from '../../src/entity/transactions/inactive-administrative-cost';
import Transaction from '../../src/entity/transactions/transaction';
import Transfer from '../../src/entity/transactions/transfer';
import WriteOff from '../../src/entity/transactions/write-off';
import User, { UserType } from '../../src/entity/user/user';
import AuthenticationService from '../../src/service/authentication-service';
import BalanceService from '../../src/service/balance-service';
import DebtorService from '../../src/service/debtor-service';
import InactiveAdministrativeCostService from '../../src/service/inactive-administrative-cost-service';
import FineReportPdfService from '../../src/service/pdf/fine-report-pdf-service';
import InactiveAdministrativeCostReportPdfService from '../../src/service/pdf/inactive-administrative-cost-report-pdf-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransferService from '../../src/service/transfer-service';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import WriteOffService from '../../src/service/write-off-service';
import {
  emitJson, findScenarioActor, findUserByEmail, getUserBalanceCents, parseIntOption, patchUser, setCreatedAt,
  withBackend,
} from './core';

/** The backend under test sends notifications in the background and logs each one afterwards. */
async function waitForNotifications(manager: EntityManager): Promise<void> {
  const deadline = Date.now() + 10_000;
  while (await manager.existsBy(Task, {
    type: TaskType.SendNotification, status: In([TaskStatus.Pending, TaskStatus.Processing]),
  })) {
    if (Date.now() > deadline) throw new Error('Notifications were not sent within 10 seconds.');
    await sleep(50);
  }
}

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const TIME_ZONE = 'Europe/Amsterdam';

type ReportKind = 'fines' | 'inactivity-fees';

interface BalancePoint {
  at: Date;
  cents: number;
}

interface AccountOptions {
  email: string;
  firstName: string;
  lastName: string;
  type: UserType;
  active: boolean;
}

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice debt and fines fixtures require NODE_ENV=test');
  }
}

/** Requires an offset, so a moment never depends on the timezone of the process, and refuses the future. */
function parseMoment(value: string, label: string): Date {
  const moment = new Date(value);
  if (!/T.*(Z|[+-]\d{2}:\d{2})$/.test(value) || Number.isNaN(moment.getTime())) {
    throw new Error(`${label} must be an ISO timestamp with an offset (received "${value}").`);
  }
  if (moment.getTime() > Date.now()) throw new Error(`${label} cannot be in the future (received "${value}").`);
  return moment;
}

function parseCount(value: string, label: string): number {
  const count = parseIntOption(value, label);
  if (count < 0) throw new Error(`${label} cannot be negative (received "${value}").`);
  return count;
}

function parseBalanceHistory(value: string): BalancePoint[] {
  const points = value.split(',').map((entry) => {
    const [at, cents, ...rest] = entry.trim().split('=');
    if (!at || !cents || rest.length > 0) {
      throw new Error(`--balance-history expects <iso>=<cents>,... (received "${entry}").`);
    }
    return { at: parseMoment(at, '--balance-history'), cents: parseIntOption(cents, '--balance-history') };
  });
  return points.sort((a, b) => a.at.getTime() - b.at.getTime());
}

function parseReportKind(value: string): ReportKind {
  if (value !== 'fines' && value !== 'inactivity-fees') {
    throw new Error(`Invalid --kind "${value}". Expected fines or inactivity-fees.`);
  }
  return value;
}

/** The moment a day starts in Europe/Amsterdam, whatever timezone the process runs in. */
function amsterdamDayStart(day: string, label: string, addDays = 0): Date {
  const utcMidnight = new Date(`${day}T00:00:00.000Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(utcMidnight.getTime())
    || utcMidnight.toISOString().slice(0, 10) !== day) {
    throw new Error(`${label} must be a date like 2025-03-31 (received "${day}").`);
  }
  const hour = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, hour: '2-digit', hourCycle: 'h23' });
  const start = [1, 2]
    .map((offset) => new Date(utcMidnight.getTime() + addDays * DAY - offset * HOUR))
    .find((candidate) => Number(hour.format(candidate)) === 0);
  if (!start) throw new Error(`Could not find the start of ${day} in ${TIME_ZONE}.`);
  return start;
}

async function requireUser(manager: EntityManager, email: string): Promise<User> {
  const user = await findUserByEmail(manager, email);
  if (!user) throw new Error(`User not found (${email}).`);
  return user;
}

/** Creates or reuses an account that accepted the terms and may go into debt. */
async function arrangeAccount(manager: EntityManager, options: AccountOptions): Promise<User> {
  const actor = await findScenarioActor(manager);
  const service = new UserService();
  const existing = await findUserByEmail(manager, options.email);
  if (existing && existing.type !== options.type) {
    throw new Error(`${options.email} already exists with type ${existing.type}, not ${options.type}.`);
  }
  const account = existing ?? await service.createUser({
    firstName: options.firstName,
    lastName: options.lastName,
    email: options.email,
    type: options.type,
    ofAge: true,
    canGoIntoDebt: true,
  }, actor);
  const user = await patchUser(manager, account.id, { active: options.active, canGoIntoDebt: true }, actor);
  if (user.tosRequired) {
    const version = await TermsOfServiceService.getCurrentVersion();
    const result = await service.acceptToS(user.id, { version, extensiveDataProcessing: true });
    if (result !== AcceptTosResult.SUCCESS && result !== AcceptTosResult.ALREADY_ACCEPTED) {
      throw new Error(`Failed to accept ToS for user ${user.id}: ${result}`);
    }
  }
  return user;
}

/** Moves the balance by the given amount at the given moment. Clears the balance cache of the user. */
async function moveBalance(manager: EntityManager, userId: number, cents: number, at: Date): Promise<void> {
  await new TransferService(manager).createTransfer({
    fromId: cents < 0 ? userId : undefined,
    toId: cents > 0 ? userId : undefined,
    amount: dinero({ amount: Math.abs(cents) }).toObject(),
    description: 'Scenario balance adjustment',
    createdAt: at.toISOString(),
  });
}

/**
 * A cached balance only adds transfers newer than its last transfer. Once a transfer is moved
 * back in time it can be older than that, so the cache has to go.
 */
async function clearBalances(manager: EntityManager, userIds: number[]): Promise<void> {
  if (userIds.length > 0) await new BalanceService(manager).clearBalanceCache(userIds);
}

/**
 * Moves every round after the reference date to just before it. A handout refuses a reference
 * date before the last round.
 */
async function moveLaterRounds(manager: EntityManager, referenceDate: Date): Promise<number[]> {
  const rounds = await manager.find(FineHandoutEvent, { order: { id: 'ASC' } });
  const later = rounds.filter((round) => round.createdAt > referenceDate);
  for (const round of later) {
    await setCreatedAt(manager, FineHandoutEvent, round.id, new Date(referenceDate.getTime() - 1000));
  }
  return later.map((round) => round.id);
}

/**
 * Moves a round with its fines, their transfers and the fine groups it opened to `at`. There are
 * no emails to move: the CLI has no mailer, so the handout logs no notifications.
 */
async function moveRound(manager: EntityManager, eventId: number, at: Date): Promise<Fine[]> {
  await setCreatedAt(manager, FineHandoutEvent, eventId, at);
  const fines = await manager.find(Fine, {
    where: { fineHandoutEvent: { id: eventId } },
    relations: { transfer: true, userFineGroup: { fines: true, user: true } },
    order: { id: 'ASC' },
  });
  for (const fine of fines) {
    await setCreatedAt(manager, Fine, fine.id, at);
    await setCreatedAt(manager, Transfer, fine.transfer.id, at);
    // The debtor list shows this date as "fined since".
    if (fine.userFineGroup.fines.length === 1) {
      await setCreatedAt(manager, UserFineGroup, fine.userFineGroup.id, at);
    }
  }
  await clearBalances(manager, fines.map((fine) => fine.userFineGroup.userId));
  return fines;
}

async function findAudits(manager: EntityManager, entityType: AuditEntityType, entityId: string) {
  const entries = await manager.find(AuditLogEntry, { where: { entityType, entityId }, order: { id: 'ASC' } });
  return entries.map((entry) => ({
    id: entry.id,
    createdAt: entry.createdAt.toISOString(),
    action: entry.action,
    actorId: entry.actor?.id ?? null,
    actorName: entry.actorName,
    changes: entry.changes ?? null,
  }));
}

function describeFine(fine: Fine) {
  return {
    id: fine.id,
    createdAt: fine.createdAt.toISOString(),
    amountCents: fine.amount.getAmount(),
    referenceBalanceCents: fine.referenceBalance?.getAmount() ?? null,
    transferId: fine.transfer?.id ?? null,
    reported: fine.reported,
  };
}

async function describeReport(manager: EntityManager, kind: ReportKind, id: number) {
  if (kind === 'fines') {
    const service = new DebtorService(manager);
    const report = await service.getFineReportById(id);
    if (!report) return null;
    const response = DebtorService.asFineReportResponse(report);
    return {
      id,
      fromDate: response.fromDate,
      toDate: response.toDate,
      reference: response.reference,
      createdById: response.createdBy.id,
      cancelledAt: response.cancelledAt,
      count: response.count,
      handedOutCents: response.handedOut.amount,
      waivedCount: response.waivedCount,
      waivedCents: response.waived.amount,
      totalInclVatCents: response.totalInclVat.amount,
      totalExclVatCents: response.totalExclVat.amount,
      vatCents: response.vatAmount.amount,
      vatPercentage: response.vatPercentage,
    };
  }
  const report = await new InactiveAdministrativeCostService(manager).getInactiveAdministrativeCostReportById(id);
  if (!report) return null;
  const response = InactiveAdministrativeCostService.asInactiveAdministrativeCostReportResponse(report);
  return {
    id,
    fromDate: response.fromDate,
    toDate: response.toDate,
    reference: response.reference,
    createdById: response.createdBy.id,
    cancelledAt: response.cancelledAt,
    count: response.count,
    totalInclVatCents: response.totalAmountInclVat.amount,
    totalExclVatCents: response.totalAmountExclVat.amount,
    vatCents: response.vatAmount.amount,
    vatPercentage: response.vatPercentage,
  };
}

async function findPdfVersions(manager: EntityManager, kind: ReportKind, id: number) {
  const service = kind === 'fines'
    ? new FineReportPdfService(manager)
    : new InactiveAdministrativeCostReportPdfService(manager);
  const versions = await service.getVersions(id);
  return versions.map((pdf) => ({
    id: pdf.id, createdAt: pdf.createdAt.toISOString(), documentVersion: pdf.documentVersion,
  }));
}

/** Backoffice debt-and-fines slice fixtures. */
export function register(program: Command): void {
  program
    .command('arrange-debtor')
    .description('Create or reuse a user whose balance is exactly each value at each moment, through backdated transfers')
    .requiredOption('--email <email>', 'User email address')
    .option('--first-name <name>', 'First name of a new user', 'Scenario')
    .option('--last-name <name>', 'Last name of a new user', 'Debtor')
    .requiredOption('--type <type>', 'UserType, such as MEMBER, LOCAL_USER or INVOICE')
    .requiredOption('--balance-history <points>', 'Comma-separated <iso>=<cents>, such as 2025-03-01T12:00:00Z=-700')
    .option('--inactive', 'Leave the user inactive (active: false)', false)
    .option('--nfc', 'Link an NFC card', false)
    .option('--deleted', 'Mark the user deleted afterwards. The service refuses that for a user in debt', false)
    .action(async (opts: {
      email: string;
      firstName: string;
      lastName: string;
      type: string;
      balanceHistory: string;
      inactive: boolean;
      nfc: boolean;
      deleted: boolean;
    }) => {
      requireTest();
      const type = UserType[opts.type as keyof typeof UserType];
      if (!type) throw new Error(`Invalid --type "${opts.type}".`);
      const history = parseBalanceHistory(opts.balanceHistory);

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await arrangeAccount(manager, { ...opts, type, active: !opts.inactive });
        const balances = new BalanceService(manager);
        // Oldest first, so the subscriber that settles fines sees the balance as it was at each moment.
        for (const { at, cents } of history) {
          const delta = cents - (await balances.getBalance(user.id, at)).amount.amount;
          if (delta !== 0) await moveBalance(manager, user.id, delta, at);
        }

        const authentication = new AuthenticationService(manager);
        if (opts.nfc && !await authentication.hasNfcAuthenticator(user.id)) {
          await authentication.setUserAuthenticationNfc(
            user, `scenario-${user.id}`, NfcAuthenticator, await findScenarioActor(manager),
          );
        }
        if (opts.deleted) {
          await manager.update(User, user.id, { deleted: true, active: false, canGoIntoDebt: false });
        }

        const balanceHistory: Array<{ at: string; balanceCents: number }> = [];
        for (const { at } of history) {
          const balance = await balances.getBalance(user.id, at);
          balanceHistory.push({ at: at.toISOString(), balanceCents: balance.amount.amount });
        }
        return {
          ok: true,
          user: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            type: user.type,
            active: user.active && !opts.deleted,
            deleted: opts.deleted,
          },
          balanceHistory,
          balanceCents: await getUserBalanceCents(manager, user.id),
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-fine-round')
    .description('Hand out fines through DebtorService and move the round to a past moment. Arrange rounds oldest first')
    .requiredOption('--at <iso>', 'When the round was handed out')
    .requiredOption('--reference-date <iso>', 'The previous measurement date; later rounds are moved to just before it')
    .option('--user <email...>', 'Users to fine, at or below -5 euros both on the reference date and now', [])
    .action(async (opts: { at: string; referenceDate: string; user: string[] }) => {
      requireTest();
      const at = parseMoment(opts.at, '--at');
      const referenceDate = parseMoment(opts.referenceDate, '--reference-date');
      if (at < referenceDate) throw new Error('--at cannot be before --reference-date.');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const users: User[] = [];
        for (const email of new Set(opts.user)) users.push(await requireUser(manager, email));
        const userIds = users.map((user) => user.id);

        const service = new DebtorService(manager);
        if (userIds.length > 0) {
          const eligible = await service.calculateFinesOnDate({ userIds, referenceDates: [referenceDate, new Date()] });
          const skipped = users.filter((user) => !eligible.some(({ id }) => id === user.id));
          if (skipped.length > 0) {
            throw new Error(`Not at or below -5 euros on both dates: ${skipped.map((user) => user.email).join(', ')}.`);
          }
        }

        const movedRoundIds = await moveLaterRounds(manager, referenceDate);
        const round = await service.handOutFines({ referenceDate, userIds }, await findScenarioActor(manager));
        const fines = await moveRound(manager, round.id, at);
        return {
          ok: true,
          roundId: round.id,
          createdAt: at.toISOString(),
          referenceDate: referenceDate.toISOString(),
          fines: fines.map((fine) => ({
            id: fine.id,
            userId: fine.userFineGroup.userId,
            email: fine.userFineGroup.user.email,
            amountCents: fine.amount.getAmount(),
            transferId: fine.transfer.id,
          })),
          movedRoundIds,
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-waiver')
    .description('Raise the waived total of a user through DebtorService and move the added transfer to a past moment')
    .requiredOption('--email <email>', 'User with unpaid fines')
    .requiredOption('--total-cents <cents>', 'The new waived total, higher than what is already waived')
    .requiredOption('--at <iso>', 'When the waiver was given')
    .action(async (opts: { email: string; totalCents: string; at: string }) => {
      requireTest();
      const totalCents = parseIntOption(opts.totalCents, '--total-cents');
      const at = parseMoment(opts.at, '--at');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const [lastTransfer] = await manager.find(Transfer, { order: { id: 'DESC' }, take: 1 });
        const group = await new DebtorService(manager).waiveFines(
          user.id, { amount: dinero({ amount: totalCents }).toObject() }, await findScenarioActor(manager),
        );
        if (!group) throw new Error(`${opts.email} has no unpaid fines to waive.`);
        const [transfer] = await manager.find(Transfer, {
          where: { id: MoreThan(lastTransfer?.id ?? 0), waivedFines: { id: group.id } },
        });
        if (!transfer) throw new Error(`--total-cents must be higher than what is already waived for ${opts.email}.`);
        await setCreatedAt(manager, Transfer, transfer.id, at);
        await clearBalances(manager, [user.id]);
        return {
          ok: true,
          userId: user.id,
          fineGroupId: group.id,
          transferId: transfer.id,
          amountCents: transfer.amountInclVat.getAmount(),
          totalCents,
          balanceCents: await getUserBalanceCents(manager, user.id),
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-idle-user')
    .description('Create a member whose last activity is n years ago, optionally warned about and charged an inactivity fee')
    .requiredOption('--email <email>', 'Email address of a user without any transfer or purchase')
    .option('--first-name <name>', 'First name of a new user', 'Scenario')
    .option('--last-name <name>', 'Last name of a new user', 'Idle')
    .requiredOption('--balance-cents <cents>', 'The balance now, after the fee')
    .requiredOption('--idle-years <n>', 'Completed years since the last transfer')
    .option('--warned-at <iso>', 'When the user was warned, after the last transfer')
    .option('--charged-at <iso>', 'When the user was charged, after the last transfer')
    .option('--fee-cents <cents>', 'Expected fee. Lower than the configured fee only with --balance-cents 0')
    .action(async (opts: {
      email: string;
      firstName: string;
      lastName: string;
      balanceCents: string;
      idleYears: string;
      warnedAt?: string;
      chargedAt?: string;
      feeCents?: string;
    }) => {
      requireTest();
      const balanceCents = parseCount(opts.balanceCents, '--balance-cents');
      const idleYears = parseCount(opts.idleYears, '--idle-years');
      const warnedAt = opts.warnedAt ? parseMoment(opts.warnedAt, '--warned-at') : undefined;
      const chargedAt = opts.chargedAt ? parseMoment(opts.chargedAt, '--charged-at') : undefined;
      if (opts.feeCents !== undefined && !chargedAt) throw new Error('--fee-cents needs --charged-at.');
      // Two days extra, so the anniversary has passed also when the last activity lands on a leap day.
      const lastActivity = new Date(Date.now() - 2 * DAY);
      lastActivity.setFullYear(lastActivity.getFullYear() - idleYears);
      if (warnedAt && warnedAt <= lastActivity) throw new Error('--warned-at must be after the last transfer.');
      if (chargedAt && chargedAt <= lastActivity) throw new Error('--charged-at must be after the last transfer.');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const configuredFee = InactiveAdministrativeCostService.getAdministrativeCostValue();
        const feeCents = opts.feeCents === undefined ? configuredFee : parseIntOption(opts.feeCents, '--fee-cents');
        if (feeCents <= 0 || feeCents > configuredFee || (feeCents < configuredFee && balanceCents > 0)) {
          throw new Error(`The service cannot charge ${feeCents} cents and leave ${balanceCents}: the fee is ${configuredFee}, or the whole balance.`);
        }

        const user = await arrangeAccount(manager, { ...opts, type: UserType.MEMBER, active: true });
        if (await manager.existsBy(Transfer, [{ fromId: user.id }, { toId: user.id }])
          || await manager.existsBy(Transaction, { from: { id: user.id } })) {
          throw new Error(`${opts.email} already has transfers or purchases, so they cannot be made idle.`);
        }

        const before = balanceCents + (chargedAt ? feeCents : 0);
        if (before > 0) {
          await moveBalance(manager, user.id, before, lastActivity);
        } else {
          await moveBalance(manager, user.id, 1000, new Date(lastActivity.getTime() - HOUR));
          await moveBalance(manager, user.id, -1000, lastActivity);
        }
        if (warnedAt) await manager.update(User, user.id, { inactiveNotificationSentAt: warnedAt });

        let fee: InactiveAdministrativeCost | undefined;
        if (chargedAt) {
          fee = await new InactiveAdministrativeCostService(manager)
            .createInactiveAdministrativeCost({ forId: user.id }, await findScenarioActor(manager));
          await setCreatedAt(manager, InactiveAdministrativeCost, fee.id, chargedAt);
          await setCreatedAt(manager, Transfer, fee.transfer.id, chargedAt);
          await clearBalances(manager, [user.id]);
        }
        return {
          ok: true,
          user: { id: user.id, email: user.email, firstName: user.firstName, lastName: user.lastName },
          lastActivity: lastActivity.toISOString(),
          warnedAt: warnedAt?.toISOString() ?? null,
          fee: fee && chargedAt ? {
            id: fee.id,
            amountCents: fee.amount.getAmount(),
            transferId: fee.transfer.id,
            createdAt: chargedAt.toISOString(),
          } : null,
          balanceCents: await getUserBalanceCents(manager, user.id),
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-write-off')
    .description('Write off the debt of a user and close the account through WriteOffService, optionally at a past moment')
    .requiredOption('--email <email>', 'User in debt')
    .option('--at <iso>', 'When the debt was written off')
    .action(async (opts: { email: string; at?: string }) => {
      requireTest();
      const at = opts.at ? parseMoment(opts.at, '--at') : undefined;

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const user = await requireUser(manager, opts.email);
        const writeOff = await new WriteOffService(manager)
          .createWriteOffAndCloseUser(user, await findScenarioActor(manager));
        if (at) {
          await setCreatedAt(manager, WriteOff, writeOff.id, at);
          await setCreatedAt(manager, Transfer, writeOff.transfer.id, at);
          await clearBalances(manager, [user.id]);
        }
        return {
          ok: true,
          writeOffId: writeOff.id,
          userId: user.id,
          amountCents: writeOff.amount.getAmount(),
          transferId: writeOff.transfer.id,
          balanceCents: await getUserBalanceCents(manager, user.id),
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-debt-report')
    .description('Store a fine or inactivity fee report with its PDF, as the controllers do')
    .requiredOption('--kind <kind>', 'fines|inactivity-fees')
    .requiredOption('--from <date>', 'First day, in Europe/Amsterdam')
    .requiredOption('--to <date>', 'Last day, in Europe/Amsterdam (inclusive)')
    .requiredOption('--reference <text>', 'Reference of the report')
    .action(async (opts: { kind: string; from: string; to: string; reference: string }) => {
      requireTest();
      const kind = parseReportKind(opts.kind);
      const params = {
        fromDate: amsterdamDayStart(opts.from, '--from'),
        toDate: amsterdamDayStart(opts.to, '--to', 1),
        reference: opts.reference,
      };

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const actor = await findScenarioActor(manager);
        let id: number;
        if (kind === 'fines') {
          const report = await new DebtorService(manager).createFineReport(params, actor);
          await new FineReportPdfService(manager).storeIssued(report);
          id = report.id;
        } else {
          const report = await new InactiveAdministrativeCostService(manager)
            .createInactiveAdministrativeCostReport(params, actor);
          await new InactiveAdministrativeCostReportPdfService(manager).storeIssued(report);
          id = report.id;
        }
        return {
          ok: true,
          kind,
          report: await describeReport(manager, kind, id),
          pdfVersions: await findPdfVersions(manager, kind, id),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-debt-report')
    .description('Inspect a stored report: figures, reference, cancellation, PDF versions and audit entries')
    .requiredOption('--id <id>', 'Report ID')
    .requiredOption('--kind <kind>', 'fines|inactivity-fees')
    .action(async (opts: { id: string; kind: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');
      const kind = parseReportKind(opts.kind);

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const entityType = kind === 'fines'
          ? AuditEntityType.FINE_REPORT
          : AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT;
        return {
          ok: true,
          kind,
          report: await describeReport(manager, kind, id),
          pdfVersions: await findPdfVersions(manager, kind, id),
          audits: await findAudits(manager, entityType, String(id)),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-debt')
    .description('Inspect the balance, fines, waivers, write-offs, inactivity fees and emails of a user, also a deleted one')
    .requiredOption('--email <email>', 'User email address')
    .action(async (opts: { email: string }) => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        await waitForNotifications(manager);
        const user = await manager.findOne(User, {
          where: { email: opts.email }, relations: { currentFines: true }, order: { id: 'DESC' },
        });
        if (!user) throw new Error(`User not found (${opts.email}).`);

        const fines = await manager.find(Fine, {
          where: { userFineGroup: { userId: user.id } },
          relations: { transfer: true, userFineGroup: true, fineHandoutEvent: true },
          order: { id: 'ASC' },
        });
        await new DebtorService(manager).markFinesReported(fines);
        const waivers = await manager.find(Transfer, {
          where: { waivedFines: { userId: user.id } }, relations: { waivedFines: true }, order: { id: 'ASC' },
        });
        const writeOffs = await manager.find(WriteOff, {
          where: { to: { id: user.id } }, relations: { transfer: { vat: true } }, order: { id: 'ASC' },
        });
        const fees = await new InactiveAdministrativeCostService(manager)
          .getInactiveAdministrativeCosts({ fromId: user.id });
        const notifications = await manager.find(NotificationLog, {
          where: { user: { id: user.id } }, order: { id: 'ASC' },
        });

        const fineRows = fines.map((fine) => ({
          ...describeFine(fine), fineGroupId: fine.userFineGroup.id, roundId: fine.fineHandoutEvent.id,
        }));
        const waiverRows = waivers.map((transfer) => ({
          transferId: transfer.id,
          createdAt: transfer.createdAt.toISOString(),
          amountCents: transfer.amountInclVat.getAmount(),
          fineGroupId: transfer.waivedFines.id,
        }));
        const current = user.currentFines;
        return {
          ok: true,
          user: {
            id: user.id,
            email: user.email,
            firstName: user.firstName,
            lastName: user.lastName,
            type: user.type,
            active: user.active,
            deleted: user.deleted,
            canGoIntoDebt: user.canGoIntoDebt,
          },
          balanceCents: await getUserBalanceCents(manager, user.id),
          inactiveNotificationSentAt: user.inactiveNotificationSentAt?.toISOString() ?? null,
          hasNfc: await new AuthenticationService(manager).hasNfcAuthenticator(user.id),
          currentFines: current ? {
            id: current.id,
            createdAt: current.createdAt.toISOString(),
            fines: fineRows.filter((fine) => fine.fineGroupId === current.id),
            waivers: waiverRows.filter((waiver) => waiver.fineGroupId === current.id),
          } : null,
          fines: fineRows,
          waivers: waiverRows,
          writeOffs: writeOffs.map((writeOff) => ({
            id: writeOff.id,
            createdAt: writeOff.createdAt.toISOString(),
            amountCents: writeOff.amount.getAmount(),
            transfer: writeOff.transfer ? {
              id: writeOff.transfer.id,
              createdAt: writeOff.transfer.createdAt.toISOString(),
              fromId: writeOff.transfer.fromId ?? null,
              toId: writeOff.transfer.toId ?? null,
              amountCents: writeOff.transfer.amountInclVat.getAmount(),
              vatGroup: writeOff.transfer.vat
                ? { id: writeOff.transfer.vat.id, percentage: writeOff.transfer.vat.percentage }
                : null,
            } : null,
          })),
          inactivityFees: fees.map((fee) => ({
            id: fee.id,
            createdAt: fee.createdAt.toISOString(),
            amountCents: fee.amount.getAmount(),
            transferId: fee.transfer.id,
            reported: fee.reported,
          })),
          notifications: notifications.map((row) => ({
            type: row.type, handler: row.handler, createdAt: row.createdAt.toISOString(),
          })),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-fine-rounds')
    .description('Inspect every fine round with its creator and fines, newest first')
    .action(async () => {
      requireTest();
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const rounds = await manager.find(FineHandoutEvent, {
          relations: { createdBy: true, fines: { transfer: true, userFineGroup: { user: true } } },
          order: { createdAt: 'DESC', id: 'DESC' },
        });
        await new DebtorService(manager).markFinesReported(rounds.flatMap((round) => round.fines));
        return {
          ok: true,
          rounds: rounds.map((round) => ({
            id: round.id,
            referenceDate: round.referenceDate.toISOString(),
            createdAt: round.createdAt.toISOString(),
            createdBy: round.createdBy
              ? { id: round.createdBy.id, name: User.fullName(round.createdBy) }
              : null,
            reported: round.fines.some((fine) => fine.reported),
            fines: round.fines.map((fine) => ({
              ...describeFine(fine),
              userId: fine.userFineGroup.userId,
              email: fine.userFineGroup.user.email,
            })),
          })),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-debt-audit')
    .description('Inspect the audit entries of one record, also after it was deleted')
    .requiredOption('--entity-type <type>', 'AuditEntityType, such as Fine, FineHandoutEvent or WriteOff')
    .requiredOption('--entity-id <id>', 'ID of the record')
    .action(async (opts: { entityType: string; entityId: string }) => {
      requireTest();
      const entityType = Object.values(AuditEntityType).find((type) => type === opts.entityType);
      if (!entityType) throw new Error(`Invalid --entity-type "${opts.entityType}".`);
      const entityId = String(parseIntOption(opts.entityId, '--entity-id'));

      const result = await withBackend(async (connection) => ({
        ok: true,
        entityType,
        entityId,
        audits: await findAudits(connection.manager, entityType, entityId),
      }));
      emitJson(result);
    });
}
