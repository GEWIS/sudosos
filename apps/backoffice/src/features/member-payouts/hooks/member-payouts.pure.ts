import {
  payoutBankAccountFields,
  type BaseUserResponse,
  type CanCheck,
  type PayoutRequestsListParams,
  type PayoutRequestState,
} from '@sudosos/api';
import { z } from 'zod';

export const PAYOUT_STATES: readonly PayoutRequestState[] = [
  'CREATED',
  'APPROVED',
  'DENIED',
  'CANCELLED',
];

export const PAYOUT_PAGE_SIZES = [5, 10, 20, 50, 100] as const;
export type MemberPayoutsPageSize = (typeof PAYOUT_PAGE_SIZES)[number];

export const USER_LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

const EARLIEST_DAY = '1900-01-01';

const AMSTERDAM = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Europe/Amsterdam',
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

export interface MemberPayoutsSearch {
  status: PayoutRequestState[];
  requestedById?: number;
  approvedById?: number;
  from: string;
  till: string;
  page: number;
  pageSize: MemberPayoutsPageSize;
}

function amsterdamWallClock(instant: Date): number {
  const parts = new Map(
    AMSTERDAM.formatToParts(instant).map((part) => [part.type, Number(part.value)]),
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

function amsterdamInstantIso(day: string, hour: number): string {
  const wallClock = Date.parse(`${day}T00:00:00.000Z`) + hour * 3_600_000;
  const offset = amsterdamWallClock(new Date(wallClock)) - wallClock;
  return new Date(wallClock - offset).toISOString();
}

function utcDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  if (value < EARLIEST_DAY) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return !Number.isNaN(date.getTime()) && utcDay(date) === value;
}

export function addDays(day: string, n: number): string {
  const date = new Date(`${day}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + n);
  return utcDay(date);
}

export function dayStartIso(day: string): string {
  return amsterdamInstantIso(day, 0);
}

export function tillDayToExclusiveIso(day: string): string {
  return dayStartIso(addDays(day, 1));
}

export function formatDate(iso: string | undefined, locale: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    timeZone: 'Europe/Amsterdam',
  }).format(new Date(iso));
}

export function formatDateTime(iso: string | undefined, locale: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat(locale, {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: 'Europe/Amsterdam',
  }).format(new Date(iso));
}

export function formatUserName(
  user: Pick<BaseUserResponse, 'id' | 'firstName' | 'lastName' | 'nickname'> | null | undefined,
): string {
  if (!user) return '';
  const full = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  if (full) return full;
  if (user.nickname?.trim()) return user.nickname.trim();
  return `#${user.id}`;
}

export function parsePayoutId(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const parsed = Number(raw);
  return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
}

function parsePositiveInt(value: unknown): number | undefined {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 1
    ? parsed
    : undefined;
}

function parseStatusParam(raw: unknown): PayoutRequestState[] {
  const list = Array.isArray(raw) ? raw : typeof raw === 'string' ? [raw] : [];
  const unique: PayoutRequestState[] = [];
  for (const item of list) {
    if (
      typeof item === 'string' &&
      (PAYOUT_STATES as readonly string[]).includes(item) &&
      !unique.includes(item as PayoutRequestState)
    ) {
      unique.push(item as PayoutRequestState);
    }
  }
  return unique;
}

export function parseMemberPayoutsSearch(raw: Record<string, unknown>): MemberPayoutsSearch {
  const pageSize = parsePositiveInt(raw.pageSize);
  return {
    status: parseStatusParam(raw.status),
    requestedById: parsePositiveInt(raw.requestedById),
    approvedById: parsePositiveInt(raw.approvedById),
    from: isDay(raw.from) ? raw.from : '',
    till: isDay(raw.till) ? raw.till : '',
    page: parsePositiveInt(raw.page) ?? 1,
    pageSize: PAYOUT_PAGE_SIZES.find((size) => size === pageSize) ?? 20,
  };
}

export function toMemberPayoutsSearchParams(
  search: MemberPayoutsSearch,
): Record<string, string | string[] | undefined> {
  return {
    status: search.status.length > 0 ? [...search.status] : undefined,
    requestedById: search.requestedById === undefined ? undefined : String(search.requestedById),
    approvedById: search.approvedById === undefined ? undefined : String(search.approvedById),
    from: search.from || undefined,
    till: search.till || undefined,
    page: search.page > 1 ? String(search.page) : undefined,
    pageSize: search.pageSize === 20 ? undefined : String(search.pageSize),
  };
}

export function toPayoutRequestsListParams(search: MemberPayoutsSearch): PayoutRequestsListParams {
  return {
    page: search.page,
    pageSize: search.pageSize,
    status: search.status.length > 0 ? search.status : undefined,
    requestedById: search.requestedById,
    approvedById: search.approvedById,
    fromDate: search.from ? dayStartIso(search.from) : undefined,
    tillDate: search.till ? tillDayToExclusiveIso(search.till) : undefined,
  };
}

export function hasActivePayoutFilters(search: MemberPayoutsSearch): boolean {
  return (
    search.status.length > 0 ||
    search.requestedById !== undefined ||
    search.approvedById !== undefined ||
    search.from !== '' ||
    search.till !== ''
  );
}

export function togglePayoutStatus(
  current: readonly PayoutRequestState[],
  target: PayoutRequestState,
): PayoutRequestState[] {
  if (current.includes(target)) {
    return current.filter((state) => state !== target);
  }
  return PAYOUT_STATES.filter((state) => current.includes(state) || state === target);
}

export function canLookUpPayoutUsers(can: CanCheck): boolean {
  return USER_LOOKUP_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute));
}

export function canReadRequester(
  can: CanCheck,
  sessionUserId: number | undefined,
  requestedById: number | undefined,
): boolean {
  const relation =
    sessionUserId !== undefined && sessionUserId === requestedById
      ? (['own', 'all'] as const)
      : 'all';
  return USER_LOOKUP_ATTRIBUTES.every((attribute) => can('get', relation, 'User', attribute));
}

export interface PayoutActionEligibilityInput {
  status: PayoutRequestState | undefined;
  canUpdateAll: boolean;
  canUpdateOwn: boolean;
  isOwnRequest: boolean;
  requesterDeleted?: boolean;
  amountCents: number;
}

export interface PayoutActionEligibility {
  canApprove: boolean;
  canDeny: boolean;
  canCancel: boolean;
  canDownloadPdf: boolean;
  nothingToPayOut: boolean;
}

export function getPayoutActionEligibility({
  status,
  canUpdateAll,
  canUpdateOwn,
  isOwnRequest,
  requesterDeleted = false,
  amountCents,
}: PayoutActionEligibilityInput): PayoutActionEligibility {
  const isPending = status === 'CREATED';
  const nothingToPayOut = isPending && amountCents <= 0;
  return {
    canApprove: isPending && canUpdateAll && !requesterDeleted && !nothingToPayOut,
    canDeny: isPending && canUpdateAll,
    canCancel: isPending && isOwnRequest && (canUpdateOwn || canUpdateAll),
    canDownloadPdf: status === 'APPROVED',
    nothingToPayOut,
  };
}

export const createPayoutFormSchema = z.object({
  forId: z
    .number({ message: 'requesterRequired' })
    .int()
    .positive({ message: 'requesterRequired' }),
  ...payoutBankAccountFields,
});

export type CreatePayoutFormInput = z.input<typeof createPayoutFormSchema>;
export type CreatePayoutFormValues = z.output<typeof createPayoutFormSchema>;
