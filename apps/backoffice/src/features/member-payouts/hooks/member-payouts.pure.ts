import {
  ApiError,
  type BaseUserResponse,
  type CanCheck,
  type PayoutRequestErrorCode,
  type PayoutRequestsListParams,
  type PayoutRequestState,
  type PayoutRequestStatusResponse,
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
const MAX_COLUMN_LENGTH = 255;

const IBAN_LENGTHS: Readonly<Record<string, number>> = {
  AD: 24, AE: 23, AL: 28, AT: 20, AZ: 28, BA: 20, BE: 16, BG: 22, BH: 22, BR: 29,
  BY: 28, CH: 21, CR: 22, CY: 28, CZ: 24, DE: 22, DK: 18, DO: 28, EE: 20, EG: 29,
  ES: 24, FI: 18, FO: 18, FR: 27, GB: 22, GE: 22, GI: 23, GL: 18, GR: 27, GT: 28,
  HR: 21, HU: 28, IE: 22, IL: 23, IQ: 23, IS: 26, IT: 27, JO: 30, KW: 30, KZ: 20,
  LB: 28, LC: 32, LI: 21, LT: 20, LU: 20, LV: 21, MC: 27, MD: 24, ME: 22, MK: 19,
  MR: 27, MT: 31, MU: 30, NL: 18, NO: 15, PK: 24, PL: 28, PS: 29, PT: 25, QA: 29,
  RO: 24, RS: 22, SA: 24, SC: 31, SE: 24, SI: 19, SK: 24, SM: 27, ST: 25, SV: 28,
  TL: 23, TN: 24, TR: 26, UA: 29, VA: 22, VG: 24, XK: 20,
};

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

export type PayoutErrorKey =
  | 'invalidFilter'
  | 'invalidAmount'
  | 'notFound'
  | 'notApproved'
  | 'userNotFound'
  | 'invalidUserType'
  | 'userDeleted'
  | 'insufficientBalance'
  | 'forbiddenStateChange'
  | 'invalidStateTransition'
  | 'pdfFailed'
  | 'validation'
  | 'forbidden'
  | 'maintenance'
  | 'generic';

const ERROR_CODE_MAP: Readonly<Record<PayoutRequestErrorCode, PayoutErrorKey>> = {
  INVALID_FILTER: 'invalidFilter',
  INVALID_AMOUNT: 'invalidAmount',
  PAYOUT_REQUEST_NOT_FOUND: 'notFound',
  PAYOUT_REQUEST_NOT_APPROVED: 'notApproved',
  USER_NOT_FOUND: 'userNotFound',
  INVALID_USER_TYPE: 'invalidUserType',
  USER_DELETED: 'userDeleted',
  INSUFFICIENT_BALANCE: 'insufficientBalance',
  FORBIDDEN_STATE_CHANGE: 'forbiddenStateChange',
  INVALID_STATE_TRANSITION: 'invalidStateTransition',
  PDF_SERVICE_FAILED: 'pdfFailed',
};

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

export function formatPayoutReference(id: number): string {
  return `SDS-PR-${String(id).padStart(4, '0')}`;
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

export function sortStatusHistory(
  statuses: readonly PayoutRequestStatusResponse[],
): PayoutRequestStatusResponse[] {
  return [...statuses].sort((a, b) => {
    const diff = Date.parse(a.createdAt ?? '') - Date.parse(b.createdAt ?? '');
    return diff !== 0 ? diff : a.id - b.id;
  });
}

export function normalizeIban(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function isValidIban(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_COLUMN_LENGTH) return false;
  const compact = normalizeIban(trimmed);
  if (!/^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/.test(compact)) return false;
  const country = compact.slice(0, 2);
  const expectedLength = IBAN_LENGTHS[country];
  if (expectedLength !== undefined && compact.length !== expectedLength) return false;
  const rearranged = `${compact.slice(4)}${compact.slice(0, 4)}`;
  let remainder = 0;
  for (const ch of rearranged) {
    const code = ch.charCodeAt(0);
    if (code >= 48 && code <= 57) {
      remainder = (remainder * 10 + (code - 48)) % 97;
    } else {
      const value = code - 55;
      remainder = (remainder * 100 + value) % 97;
    }
  }
  return remainder === 1;
}

export function parseEuroCents(raw: string): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const normalized = trimmed.replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [eurosPart, centsPart = ''] = normalized.split('.');
  const cents = Number(eurosPart) * 100 + Number(centsPart.padEnd(2, '0'));
  if (!Number.isSafeInteger(cents) || cents < 1) return null;
  return cents;
}

export function formatCentsForInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function isEligiblePayoutRequesterType(type: string | undefined): boolean {
  return type === 'MEMBER' || type === 'LOCAL_USER';
}

export function canLookUpPayoutUsers(can: CanCheck): boolean {
  return USER_LOOKUP_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute));
}

export function detailSecondaryAccess(
  can: CanCheck,
  sessionUserId: number | undefined,
  requestedById: number | undefined,
): { canReadUser: boolean; canReadBalance: boolean } {
  const relation =
    sessionUserId !== undefined && requestedById !== undefined && sessionUserId === requestedById
      ? (['own', 'all'] as const)
      : 'all';
  return {
    canReadUser: USER_LOOKUP_ATTRIBUTES.every((attribute) =>
      can('get', relation, 'User', attribute),
    ),
    canReadBalance: can('get', relation, 'Balance', '*'),
  };
}

export interface PayoutActionEligibilityInput {
  status: PayoutRequestState | undefined;
  canUpdateAll: boolean;
  canUpdateOwn: boolean;
  isOwnRequest: boolean;
  requesterDeleted?: boolean;
  liveBalanceCents?: number;
  amountCents: number;
}

export interface PayoutActionEligibility {
  canApprove: boolean;
  approveDisabled: boolean;
  canDeny: boolean;
  canCancel: boolean;
  canDownloadPdf: boolean;
  insufficientBalance: boolean;
  requesterDeleted: boolean;
}

export function getPayoutActionEligibility(
  input: PayoutActionEligibilityInput,
): PayoutActionEligibility {
  const isPending = input.status === 'CREATED';
  const isApproved = input.status === 'APPROVED';
  const requesterDeleted = input.requesterDeleted === true;
  const insufficientBalance =
    isPending &&
    input.liveBalanceCents !== undefined &&
    input.liveBalanceCents < input.amountCents;
  const canApprove = isPending && input.canUpdateAll && !requesterDeleted;
  return {
    canApprove,
    approveDisabled: !canApprove || insufficientBalance,
    canDeny: isPending && input.canUpdateAll,
    canCancel: isPending && input.isOwnRequest && (input.canUpdateOwn || input.canUpdateAll),
    canDownloadPdf: isApproved,
    insufficientBalance,
    requesterDeleted,
  };
}

export function payoutErrorKey(error: unknown): PayoutErrorKey {
  if (!(error instanceof ApiError)) return 'generic';
  if (error.status === 503) return 'maintenance';
  const details =
    typeof error.details === 'object' && error.details !== null
      ? (error.details as Record<string, unknown>)
      : null;
  const code = typeof details?.code === 'string' ? details.code : null;
  if (code === 'VALIDATION_ERROR') return 'validation';
  if (code && code in ERROR_CODE_MAP) {
    return ERROR_CODE_MAP[code as PayoutRequestErrorCode];
  }
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'notFound';
  return 'generic';
}

export const createPayoutFormSchema = z.object({
  forId: z
    .number({ message: 'requesterRequired' })
    .int()
    .positive({ message: 'requesterRequired' }),
  amount: z
    .string()
    .refine((value) => parseEuroCents(value) !== null, { message: 'amountInvalid' }),
  bankAccountName: z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length > 0, { message: 'accountNameRequired' })
    .refine((value) => value.length <= MAX_COLUMN_LENGTH, { message: 'accountNameTooLong' }),
  bankAccountNumber: z
    .string()
    .transform((value) => value.trim())
    .refine((value) => value.length > 0, { message: 'ibanRequired' })
    .refine((value) => value.length <= MAX_COLUMN_LENGTH, { message: 'ibanTooLong' })
    .refine((value) => isValidIban(value), { message: 'ibanInvalid' }),
});

export type CreatePayoutFormValues = z.input<typeof createPayoutFormSchema>;
