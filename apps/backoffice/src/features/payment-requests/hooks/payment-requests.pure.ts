import {
  isPaymentRequestOutcomeUnknown,
  paymentRequestFailure,
  type BasePaymentRequestResponse,
  type BaseUserResponse,
  type PaymentRequestsListParams,
  type PaymentRequestStatus,
} from '@sudosos/api';
import { formatMoney } from '@sudosos/ui';
import { z } from 'zod';

export const PAYMENT_REQUEST_STATUSES: readonly PaymentRequestStatus[] = [
  'PENDING',
  'PAID',
  'EXPIRED',
  'CANCELLED',
];
export const PAGE_SIZES = [5, 10, 20, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
export const EXPIRY_PRESET_DAYS = [7, 14, 30] as const;
export const DEFAULT_EXPIRY_DAYS = 14;
export const MAX_DESCRIPTION_LENGTH = 255;

const DEFAULT_PAGE_SIZE: PageSize = 20;
const MAX_AMOUNT_CENTS = 2_147_483_647;
const REASON_ROOM_BEFORE_ACTOR_ID = 177;
const ELIGIBLE_TYPES: ReadonlySet<string> = new Set([
  'MEMBER',
  'LOCAL_USER',
  'LOCAL_ADMIN',
  'INVOICE',
]);

export interface PaymentRequestsSearch {
  status?: PaymentRequestStatus;
  forId?: number;
  createdById?: number;
  from: string;
  till: string;
  page: number;
  pageSize: PageSize;
}

export type ActionProblem =
  | { kind: 'maintenance' }
  | { kind: 'unknown-outcome' }
  | { kind: 'message'; message: string }
  | {
      kind: 'translated';
      key: 'notPending' | 'paymentInProgress' | 'userInactive' | 'forbidden' | 'generic';
    };

function pad(value: number): string {
  return String(value).padStart(2, '0');
}

function localDay(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function dayStart(day: string, addDays = 0): Date {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  return new Date(year, month - 1, date + addDays);
}

export function isDay(value: unknown): value is string {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return value >= '1900-01-01' && localDay(dayStart(value)) === value;
}

export function defaultExpiry(now: Date, days: number): string {
  const day = new Date(now.getFullYear(), now.getMonth(), now.getDate() + days);
  return `${localDay(day)}T23:59`;
}

export function parseEuroCents(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [euros, cents = ''] = normalized.split('.');
  const total = Number(euros) * 100 + Number(cents.padEnd(2, '0'));
  return total >= 1 && total <= MAX_AMOUNT_CENTS ? total : null;
}

export function formatCentsForInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function formatEuro(cents: number, language: string): string {
  return formatMoney(cents, language === 'nl' ? 'nl-NL' : 'en-NL');
}

export function formatDate(iso: string | null | undefined, language: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium' }).format(new Date(iso));
}

export function formatDateTime(iso: string | null | undefined, language: string): string {
  if (!iso) return '-';
  return new Intl.DateTimeFormat(language, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}

export function formatUserName(
  user: Pick<BaseUserResponse, 'id' | 'firstName' | 'lastName' | 'nickname'>,
): string {
  const full = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
  return full || user.nickname?.trim() || `#${user.id}`;
}

export function debtPrefillCents(balanceCents: number | undefined): number | null {
  return balanceCents !== undefined && balanceCents < 0 ? -balanceCents : null;
}

export function reasonLimit(actorId: number): number {
  return REASON_ROOM_BEFORE_ACTOR_ID - String(actorId).length;
}

export function shareLink(origin: string, uuid: string): string {
  return `${origin}/pay/${uuid}`;
}

export function effectiveStatus(
  request: Pick<BasePaymentRequestResponse, 'status' | 'expiresAt'>,
  now: Date = new Date(),
): PaymentRequestStatus {
  if (request.status === 'PENDING' && Date.parse(request.expiresAt) <= now.getTime()) {
    return 'EXPIRED';
  }
  return request.status;
}

export function settlement(
  request: Pick<BasePaymentRequestResponse, 'paidAt' | 'fulfilledBy'>,
): 'online' | 'marked' | null {
  if (!request.paidAt) return null;
  return request.fulfilledBy ? 'marked' : 'online';
}

export function isEligibleBeneficiary(type: string | undefined): boolean {
  return type !== undefined && ELIGIBLE_TYPES.has(type);
}

export function actionProblem(error: unknown): ActionProblem {
  const failure = paymentRequestFailure(error);
  if (failure.kind === 'maintenance') return { kind: 'maintenance' };
  if (isPaymentRequestOutcomeUnknown(error)) return { kind: 'unknown-outcome' };
  switch (failure.kind) {
    case 'code':
      if (failure.code === 'INVALID_STATE_TRANSITION') {
        return { kind: 'translated', key: 'notPending' };
      }
      if (failure.code === 'PAYMENT_IN_PROGRESS') {
        return { kind: 'translated', key: 'paymentInProgress' };
      }
      if (failure.code === 'USER_INACTIVE') {
        return { kind: 'translated', key: 'userInactive' };
      }
      return { kind: 'message', message: failure.message };
    case 'validation':
      return { kind: 'message', message: failure.errors.join(' ') };
    case 'forbidden':
      return { kind: 'translated', key: 'forbidden' };
    default:
      return { kind: 'translated', key: 'generic' };
  }
}

export const createFormSchema = z.object({
  forId: z
    .number({ message: 'beneficiaryRequired' })
    .int()
    .positive({ message: 'beneficiaryRequired' }),
  amount: z
    .string()
    .refine((value) => parseEuroCents(value) !== null, { message: 'amountInvalid' }),
  expiresAt: z.string().superRefine((value, context) => {
    const time = Date.parse(value);
    if (Number.isNaN(time)) {
      context.addIssue({ code: 'custom', message: 'expiryRequired' });
    } else if (time <= Date.now()) {
      context.addIssue({ code: 'custom', message: 'expiryPast' });
    }
  }),
  description: z
    .string()
    .refine((value) => value.trim().length <= MAX_DESCRIPTION_LENGTH, {
      message: 'descriptionTooLong',
    }),
});

export type CreateFormValues = z.input<typeof createFormSchema>;

function positiveInt(value: unknown): number | undefined {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 1
    ? parsed
    : undefined;
}

export function parsePaymentRequestsSearch(raw: Record<string, unknown>): PaymentRequestsSearch {
  const pageSize = positiveInt(raw.pageSize);
  return {
    status: PAYMENT_REQUEST_STATUSES.find((status) => status === raw.status),
    forId: positiveInt(raw.forId),
    createdById: positiveInt(raw.createdById),
    from: isDay(raw.from) ? raw.from : '',
    till: isDay(raw.till) ? raw.till : '',
    page: positiveInt(raw.page) ?? 1,
    pageSize: PAGE_SIZES.find((size) => size === pageSize) ?? DEFAULT_PAGE_SIZE,
  };
}

export function toSearchParams(search: PaymentRequestsSearch): Record<string, string> {
  const entries: [string, string | undefined][] = [
    ['status', search.status],
    ['forId', search.forId?.toString()],
    ['createdById', search.createdById?.toString()],
    ['from', search.from || undefined],
    ['till', search.till || undefined],
    ['page', search.page > 1 ? String(search.page) : undefined],
    ['pageSize', search.pageSize === DEFAULT_PAGE_SIZE ? undefined : String(search.pageSize)],
  ];
  return Object.fromEntries(entries.filter((entry): entry is [string, string] => !!entry[1]));
}

export function toListParams(search: PaymentRequestsSearch): PaymentRequestsListParams {
  return {
    status: search.status ? [search.status] : undefined,
    forId: search.forId,
    createdById: search.createdById,
    fromDate: search.from ? dayStart(search.from).toISOString() : undefined,
    tillDate: search.till ? dayStart(search.till, 1).toISOString() : undefined,
    take: search.pageSize,
    skip: (search.page - 1) * search.pageSize,
  };
}

export function hasActiveFilters(search: PaymentRequestsSearch): boolean {
  return Boolean(
    search.status || search.forId || search.createdById || search.from || search.till,
  );
}
