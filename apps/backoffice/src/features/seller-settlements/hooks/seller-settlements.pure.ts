import {
  ApiError,
  SELLER_PAYOUTS_PAGE_SIZE,
  type CanCheck,
  type SalesDayResponse,
  type SellerPayoutErrorCode,
  type SellerPayoutResponse,
  type SellerPayoutsListParams,
} from '@sudosos/api';
import { getApiErrorCode } from '../../../lib/api-error.pure';

export const SELLER_SETTLEMENT_PAGE_SIZES = [20, 50, 100] as const;
export const REFERENCE_MAX_LENGTH = 240;

const DAY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_PATTERN = /^(\d{4})-(0[1-9]|1[0-2])$/;
const USER_NAME_ATTRS = ['id', 'firstName', 'lastName'] as const;

const AMSTERDAM_PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Europe/Amsterdam',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

export type SellerSettlementTab = 'all' | 'ready';
export type SellerSettlementStatusFilter = 'all' | 'active' | 'reversed';

export interface SellerSettlementsSearch {
  tab: SellerSettlementTab;
  organId?: number;
  q: string;
  status: SellerSettlementStatusFilter;
  from: string;
  till: string;
  page: number;
  pageSize: number;
}

export type SettlementDetailTab = 'overview' | 'sales';

export interface SettlementDetailSearch {
  tab: SettlementDetailTab;
}

export interface SettlementWindow {
  startDate: string;
  endDate: string;
}

export interface SalesMonth {
  month: string;
  days: SalesDayResponse[];
}

export interface NewSettlementSearch {
  organId?: number;
}

export type SellerPayoutErrorKey =
  | 'invalidDate'
  | 'invalidDateRange'
  | 'invalidFilter'
  | 'invalidUserType'
  | 'emptyWindow'
  | 'userNotFound'
  | 'overlappingWindow'
  | 'notFound'
  | 'reversed'
  | 'userDeleted'
  | 'pdfNotFound'
  | 'pdfFailed'
  | 'forbidden'
  | 'maintenance'
  | 'generic';

const ERROR_CODE_MAP: Readonly<Record<SellerPayoutErrorCode, SellerPayoutErrorKey>> = {
  INVALID_DATE: 'invalidDate',
  INVALID_DATE_RANGE: 'invalidDateRange',
  INVALID_FILTER: 'invalidFilter',
  INVALID_USER_TYPE: 'invalidUserType',
  EMPTY_WINDOW: 'emptyWindow',
  USER_NOT_FOUND: 'userNotFound',
  OVERLAPPING_WINDOW: 'overlappingWindow',
  SELLER_PAYOUT_NOT_FOUND: 'notFound',
  SELLER_PAYOUT_REVERSED: 'reversed',
  USER_DELETED: 'userDeleted',
  PDF_NOT_FOUND: 'pdfNotFound',
  PDF_SERVICE_FAILED: 'pdfFailed',
};

export interface CreateSettlementValidationInput {
  organId?: number;
  reference: string;
  startDate?: string;
  endDate?: string;
  previewTotalCents?: number;
  hasOverlap: boolean;
  now?: Date;
}

export interface CreateSettlementFieldErrors {
  organ?: 'organRequired';
  reference?: 'referenceRequired' | 'referenceTooLong';
  period?: 'periodRequired' | 'periodInvalid' | 'periodFuture' | 'periodOverlap';
  amount?: 'emptyWindow';
}

export function formatSellerPayoutNumber(id: number): string {
  return `SDS-SP-${String(id).padStart(4, '0')}`;
}

export function formatEuroCents(cents: number, locale: string): string {
  return new Intl.NumberFormat(locale, {
    style: 'currency',
    currency: 'EUR',
  }).format(cents / 100);
}

export function formatOrganName(user: {
  id?: number;
  firstName?: string | null;
  lastName?: string | null;
}): string {
  const joined = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  if (joined) return joined;
  return user.id !== undefined ? `#${user.id}` : '-';
}

export function isDay(value: string): boolean {
  const match = DAY_PATTERN.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  return (
    probe.getUTCFullYear() === year &&
    probe.getUTCMonth() === month - 1 &&
    probe.getUTCDate() === day
  );
}

export function isMonth(value: string): boolean {
  return MONTH_PATTERN.test(value);
}

function getAmsterdamWallParts(date: Date) {
  const map: Record<string, string> = {};
  for (const part of AMSTERDAM_PARTS.formatToParts(date)) {
    if (part.type !== 'literal') map[part.type] = part.value;
  }
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour: Number(map.hour),
    minute: Number(map.minute),
    second: Number(map.second),
  };
}

export function amsterdamDayStartIso(day: string): string {
  const match = DAY_PATTERN.exec(day);
  if (!match) return '';
  const year = Number(match[1]);
  const month = Number(match[2]);
  const d = Number(match[3]);
  const targetUtcMs = Date.UTC(year, month - 1, d, 0, 0, 0);
  let guess = targetUtcMs - 3600_000;
  for (let i = 0; i < 3; i += 1) {
    const wall = getAmsterdamWallParts(new Date(guess));
    const wallUtcMs = Date.UTC(wall.year, wall.month - 1, wall.day, wall.hour, wall.minute, wall.second);
    const diff = targetUtcMs - wallUtcMs;
    if (diff === 0) break;
    guess += diff;
  }
  return new Date(guess).toISOString();
}

export function shiftDay(day: string, deltaDays: number): string {
  const match = DAY_PATTERN.exec(day);
  if (!match) return day;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]) + deltaDays));
  const y = String(dt.getUTCFullYear()).padStart(4, '0');
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function toAmsterdamDay(input: Date | string): string {
  const date = typeof input === 'string' ? new Date(input) : input;
  if (Number.isNaN(date.getTime())) return '';
  const wall = getAmsterdamWallParts(date);
  return `${String(wall.year).padStart(4, '0')}-${String(wall.month).padStart(2, '0')}-${String(wall.day).padStart(2, '0')}`;
}

export function toAmsterdamMonth(input: Date | string): string {
  const day = toAmsterdamDay(input);
  return day ? day.slice(0, 7) : '';
}

export function nextCalendarMonth(month: string): string {
  const match = MONTH_PATTERN.exec(month);
  if (!match) return month;
  const dt = new Date(Date.UTC(Number(match[1]), Number(match[2]), 1));
  return `${String(dt.getUTCFullYear()).padStart(4, '0')}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function monthDaySpan(month: string): { fromDay: string; tillDay: string } {
  return {
    fromDay: `${month}-01`,
    tillDay: shiftDay(`${nextCalendarMonth(month)}-01`, -1),
  };
}

export function unsettledSalesDays(days: readonly SalesDayResponse[]): SalesDayResponse[] {
  return days.filter((day) => day.unpaid.transactionCount > 0);
}

export function groupDaysByMonth(days: readonly SalesDayResponse[]): SalesMonth[] {
  const months: SalesMonth[] = [];
  for (const day of days) {
    const month = day.date.slice(0, 7);
    const current = months.at(-1);
    if (current?.month === month) current.days.push(day);
    else months.push({ month, days: [day] });
  }
  return months;
}

export function daySpanWindowIso(
  fromDay: string,
  tillDay: string,
  now = new Date(),
): SettlementWindow | null {
  if (!isDay(fromDay) || !isDay(tillDay) || fromDay > tillDay) return null;
  const startDate = amsterdamDayStartIso(fromDay);
  const rawEnd = amsterdamDayStartIso(shiftDay(tillDay, 1));
  if (new Date(startDate).getTime() >= now.getTime()) return null;
  if (new Date(rawEnd).getTime() > now.getTime()) {
    return { startDate, endDate: now.toISOString() };
  }
  return { startDate, endDate: rawEnd };
}

export function resumeAfterPayout(
  window: SettlementWindow,
  lastPayoutEnd: string,
  firstUnsettledDay: string,
): SettlementWindow {
  const end = new Date(lastPayoutEnd).getTime();
  const endsInside =
    end > new Date(window.startDate).getTime() && end < new Date(window.endDate).getTime();
  if (!endsInside || firstUnsettledDay < toAmsterdamDay(lastPayoutEnd)) return window;
  return { ...window, startDate: lastPayoutEnd };
}

export function isAmsterdamMidnight(iso: string): boolean {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return false;
  const wall = getAmsterdamWallParts(date);
  return wall.hour === 0 && wall.minute === 0 && wall.second === 0;
}

export function formatSettlementPeriod(startIso: string, endIso: string, locale: string): string {
  const start = new Date(startIso);
  const end = new Date(endIso);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return '-';
  const dateFmt = new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Amsterdam',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
  if (isAmsterdamMidnight(startIso) && isAmsterdamMidnight(endIso)) {
    const startDay = toAmsterdamDay(start);
    const inclusiveEndDay = shiftDay(toAmsterdamDay(end), -1);
    const startLabel = dateFmt.format(new Date(amsterdamDayStartIso(startDay)));
    if (inclusiveEndDay <= startDay) return startLabel;
    const endLabel = dateFmt.format(new Date(amsterdamDayStartIso(inclusiveEndDay)));
    return `${startLabel} - ${endLabel}`;
  }
  const dtFmt = new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Amsterdam',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
  return `${dtFmt.format(start)} - ${dtFmt.format(end)}`;
}

export function formatDateTime(iso: string, locale: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '-';
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Amsterdam',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatDayShort(day: string, locale: string): string {
  if (!isDay(day)) return day;
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'Europe/Amsterdam',
    day: 'numeric',
    month: 'short',
  }).format(new Date(amsterdamDayStartIso(day)));
}

export function formatMonth(month: string, locale: string): string {
  if (!isMonth(month)) return month;
  const [yearStr, monthStr] = month.split('-');
  const probe = new Date(Date.UTC(Number(yearStr), Number(monthStr) - 1, 15, 12, 0, 0));
  return new Intl.DateTimeFormat(locale, {
    timeZone: 'UTC',
    month: 'long',
    year: 'numeric',
  }).format(probe);
}

export function suggestMonthlyReference(month: string, locale: 'en' | 'nl'): string {
  if (!isMonth(month)) return '';
  const monthName = formatMonth(month, locale === 'nl' ? 'nl-NL' : 'en-GB');
  return locale === 'nl' ? `Uitbetaling ${monthName}` : `Payout ${monthName}`;
}

function parsePositiveInt(raw: unknown): number | undefined {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw > 0) return raw;
  if (typeof raw === 'string' && /^\d+$/.test(raw)) {
    const num = Number(raw);
    if (Number.isSafeInteger(num) && num > 0) return num;
  }
  return undefined;
}

export function parseSellerSettlementsSearch(raw: Record<string, unknown>): SellerSettlementsSearch {
  const tab: SellerSettlementTab = raw.tab === 'ready' ? 'ready' : 'all';
  const organId = parsePositiveInt(raw.organId);
  const q = typeof raw.q === 'string' ? raw.q : '';
  const status: SellerSettlementStatusFilter =
    raw.status === 'active' || raw.status === 'reversed' ? raw.status : 'all';
  const from = typeof raw.from === 'string' && isDay(raw.from) ? raw.from : '';
  const till = typeof raw.till === 'string' && isDay(raw.till) ? raw.till : '';
  const page = parsePositiveInt(raw.page) ?? 1;
  const parsedPageSize = parsePositiveInt(raw.pageSize);
  const pageSize =
    parsedPageSize &&
    (SELLER_SETTLEMENT_PAGE_SIZES as readonly number[]).includes(parsedPageSize)
      ? parsedPageSize
      : SELLER_PAYOUTS_PAGE_SIZE;

  return {
    tab,
    organId,
    q,
    status,
    from,
    till,
    page,
    pageSize,
  };
}

export function toSellerSettlementsSearchParams(
  search: SellerSettlementsSearch,
): Record<string, string | number | undefined> {
  return {
    tab: search.tab === 'ready' ? 'ready' : undefined,
    organId: search.organId,
    q: search.q || undefined,
    status: search.status !== 'all' ? search.status : undefined,
    from: search.from || undefined,
    till: search.till || undefined,
    page: search.page > 1 ? search.page : undefined,
    pageSize: search.pageSize !== SELLER_PAYOUTS_PAGE_SIZE ? search.pageSize : undefined,
  };
}

export function parseNewSettlementSearch(raw: Record<string, unknown>): NewSettlementSearch {
  return { organId: parsePositiveInt(raw.organId) };
}

export function parseSettlementDetailSearch(raw: Record<string, unknown>): SettlementDetailSearch {
  return { tab: raw.tab === 'sales' ? 'sales' : 'overview' };
}

export function toSettlementDetailSearchParams(
  search: SettlementDetailSearch,
): Record<string, string | undefined> {
  return { tab: search.tab === 'overview' ? undefined : search.tab };
}

export function toSellerPayoutsListParams(
  search: SellerSettlementsSearch,
  forcedOrganId?: number,
): SellerPayoutsListParams {
  const requestedById = forcedOrganId ?? search.organId;
  const fromDate = search.from ? amsterdamDayStartIso(search.from) : undefined;
  const tillDate = search.till ? amsterdamDayStartIso(shiftDay(search.till, 1)) : undefined;
  const reference = search.q.trim() || undefined;
  const reversed =
    search.status === 'reversed' ? true : search.status === 'active' ? false : undefined;
  return {
    page: search.page,
    pageSize: search.pageSize,
    requestedById,
    fromDate,
    tillDate,
    reference,
    reversed,
  };
}

export function hasActiveDirectoryFilters(
  search: SellerSettlementsSearch,
  isOrganScoped: boolean,
): boolean {
  if (
    search.q.trim() !== '' ||
    search.status !== 'all' ||
    search.from !== '' ||
    search.till !== ''
  ) {
    return true;
  }
  return !isOrganScoped && search.organId !== undefined;
}

export function isReversedPayout(payout: Pick<SellerPayoutResponse, 'reversedAt'>): boolean {
  return Boolean(payout.reversedAt);
}

export function latestActivePayout(
  payouts: readonly SellerPayoutResponse[],
): SellerPayoutResponse | undefined {
  return payouts.find((p) => !isReversedPayout(p));
}

export function activeOverlaps(
  payouts: readonly SellerPayoutResponse[],
): SellerPayoutResponse[] {
  return payouts.filter((p) => !isReversedPayout(p));
}

export function settlementDriftCents(payoutAmountCents: number, liveTotalCents: number): number {
  return liveTotalCents - payoutAmountCents;
}

export function canReadOrganUsers(can: CanCheck): boolean {
  return USER_NAME_ATTRS.every((attr) => can('get', 'all', 'User', attr));
}

export function canReadOrganBalance(can: CanCheck, isOwnOrgan: boolean): boolean {
  if (can('get', 'all', 'Balance', '*')) return true;
  return isOwnOrgan && can('get', 'organ', 'Balance', '*');
}

export function canPreviewOrganSales(can: CanCheck): boolean {
  return can('get', 'all', 'SellerPayout', '*') || can('create', 'all', 'SellerPayout', '*');
}

export function sellerPayoutErrorKey(error: unknown): SellerPayoutErrorKey {
  if (error instanceof ApiError) {
    if (error.status === 503) return 'maintenance';
    if (error.status === 403) return 'forbidden';
    const code = getApiErrorCode(error);
    if (code && code in ERROR_CODE_MAP) {
      return ERROR_CODE_MAP[code as SellerPayoutErrorCode];
    }
    if (error.status === 404) return 'notFound';
  }
  return 'generic';
}

export function validateCreateSettlementForm(
  input: CreateSettlementValidationInput,
): CreateSettlementFieldErrors {
  const errors: CreateSettlementFieldErrors = {};
  const now = input.now ?? new Date();

  if (!input.organId || input.organId <= 0) {
    errors.organ = 'organRequired';
  }

  const trimmedRef = input.reference.trim();
  if (!trimmedRef) {
    errors.reference = 'referenceRequired';
  } else if (trimmedRef.length > REFERENCE_MAX_LENGTH) {
    errors.reference = 'referenceTooLong';
  }

  if (!input.startDate || !input.endDate) {
    errors.period = 'periodRequired';
  } else {
    const start = new Date(input.startDate);
    const end = new Date(input.endDate);
    if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime()) || start.getTime() >= end.getTime()) {
      errors.period = 'periodInvalid';
    } else if (start.getTime() > now.getTime() || end.getTime() > now.getTime() + 60_000) {
      errors.period = 'periodFuture';
    } else if (input.hasOverlap) {
      errors.period = 'periodOverlap';
    }
  }

  if (input.previewTotalCents !== undefined && input.previewTotalCents <= 0) {
    errors.amount = 'emptyWindow';
  }

  return errors;
}
