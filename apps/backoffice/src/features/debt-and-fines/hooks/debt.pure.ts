import {
  ApiError,
  type BaseUserResponse,
  type DebtErrorCode,
  type DebtReportKind,
  type DineroObject,
} from '@sudosos/api';
import { getApiErrorCode } from '../../../lib/api-error.pure';

const TIME_ZONE = 'Europe/Amsterdam';
const EARLIEST_DAY = '1900-01-01';

const AMSTERDAM_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

function amsterdamWallClock(instant: number): number {
  const parts = new Map(
    AMSTERDAM_PARTS.formatToParts(new Date(instant)).map(({ type, value }) => [
      type,
      Number(value),
    ]),
  );
  const part = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? 0;
  return Date.UTC(
    part('year'),
    part('month') - 1,
    part('day'),
    part('hour'),
    part('minute'),
    part('second'),
  );
}

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (value < EARLIEST_DAY) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

export function addDays(day: string, count: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

export function amsterdamLocalToIso(local: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local) || !isDay(local.slice(0, 10))) return null;
  const wallClock = Date.parse(`${local}:00.000Z`);
  if (Number.isNaN(wallClock)) return null;
  const firstGuess = wallClock - (amsterdamWallClock(wallClock) - wallClock);
  const offset = amsterdamWallClock(firstGuess) - firstGuess;
  const instant = wallClock - offset;
  const iso = new Date(instant).toISOString();
  if (isoToAmsterdamLocal(iso) !== local) return null;
  const earlier = new Date(instant - 3_600_000).toISOString();
  return isoToAmsterdamLocal(earlier) === local ? earlier : iso;
}

export function isoToAmsterdamLocal(iso: string): string {
  return new Date(amsterdamWallClock(Date.parse(iso))).toISOString().slice(0, 16);
}

export function amsterdamDay(iso: string): string {
  return isoToAmsterdamLocal(iso).slice(0, 10);
}

export function dayStartIso(day: string): string {
  return amsterdamLocalToIso(`${day}T00:00`)!;
}

export function dayEndExclusiveIso(day: string): string {
  return dayStartIso(addDays(day, 1));
}

export function moneyLocale(language: string): string {
  return language === 'nl' ? 'nl-NL' : 'en-NL';
}

export function formatDate(iso: string | null | undefined, locale: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: TIME_ZONE,
  }).format(new Date(iso));
}

export function formatDateTime(iso: string | null | undefined, locale: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
    timeZone: TIME_ZONE,
  }).format(new Date(iso));
}

function isAmsterdamMidnight(iso: string): boolean {
  return dayStartIso(amsterdamDay(iso)) === new Date(iso).toISOString();
}

export function formatPeriod(fromIso: string, exclusiveEndIso: string, locale: string): string {
  const from = isAmsterdamMidnight(fromIso)
    ? formatDate(fromIso, locale)
    : formatDateTime(fromIso, locale);
  const until = isAmsterdamMidnight(exclusiveEndIso)
    ? formatDate(new Date(Date.parse(exclusiveEndIso) - 1).toISOString(), locale)
    : formatDateTime(exclusiveEndIso, locale);
  return `${from} – ${until}`;
}

export function formatUserName(
  user: Pick<BaseUserResponse, 'id' | 'firstName' | 'lastName' | 'nickname'> | null | undefined,
): string {
  if (!user) return '-';
  const full = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return full || user.nickname?.trim() || `#${user.id}`;
}

export function unpaidFinesCents(balance: {
  fine?: DineroObject;
  fineWaived?: DineroObject;
}): number {
  return (balance.fine?.amount ?? 0) - (balance.fineWaived?.amount ?? 0);
}

export function sumCents(amounts: readonly DineroObject[]): number {
  return amounts.reduce((total, { amount }) => total + amount, 0);
}

export function formatReportNumber(kind: DebtReportKind, id: number): string {
  return `${kind === 'fines' ? 'SDS-FR' : 'SDS-IC'}-${String(id).padStart(4, '0')}`;
}

export function parseId(raw: unknown): number | null {
  if (typeof raw !== 'string' || !/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

export const DEBT_ERROR_CODES = [
  'INVALID_FILTER',
  'FINE_HANDOUT_EVENT_NOT_FOUND',
  'FINE_NOT_FOUND',
  'USER_DELETED',
  'FINES_ALREADY_HANDED_OUT',
  'REPORTED_FINE',
  'REPORTED_FINE_HANDOUT',
  'REPORTED_WAIVER',
  'REPORTED_COST',
  'INVALID_DATE_RANGE',
  'OVERLAPPING_REPORT',
  'VAT_GROUP_NOT_CONFIGURED',
  'FINE_REPORT_NOT_FOUND',
  'FINE_REPORT_CANCELLED',
  'COST_NOT_FOUND',
  'COST_REPORT_NOT_FOUND',
  'COST_REPORT_CANCELLED',
  'PDF_NOT_FOUND',
  'PDF_SERVICE_FAILED',
  'WRITE_OFF_NOT_FOUND',
  'USER_NOT_FOUND',
  'CANNOT_WRITE_OFF_SELF',
  'INVALID_USER_TYPE',
  'USER_HAS_BALANCE',
  'DEPOSIT_PENDING',
] as const satisfies readonly DebtErrorCode[];

export type DebtErrorKey =
  | (typeof DEBT_ERROR_CODES)[number]
  | 'validation'
  | 'forbidden'
  | 'maintenance'
  | 'network'
  | 'generic';

export function debtErrorKey(error: unknown): DebtErrorKey {
  if (!(error instanceof ApiError) || error.status === 0) return 'network';
  if (error.status === 503) return 'maintenance';
  if (error.status === 403) return 'forbidden';
  const code = getApiErrorCode(error);
  const known = DEBT_ERROR_CODES.find((candidate) => candidate === code);
  if (known) return known;
  if (error.status === 502 || error.status === 504) return 'network';
  return error.status === 400 ? 'validation' : 'generic';
}
