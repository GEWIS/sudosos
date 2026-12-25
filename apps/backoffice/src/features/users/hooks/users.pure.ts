import {
  type BalanceResponse,
  type InvoiceUserResponse,
  type SessionOrgan,
  type UpdateUserRequest,
  type UserResponse,
  type UsersListParams,
} from '@sudosos/api';
import { z } from 'zod';
import { getApiErrorCode } from '../../../lib/api-error.pure';
import { billingAddressShape } from '../../../lib/billing-address.pure';

export const USER_DIRECTORY_TYPES = [
  'MEMBER',
  'ORGAN',
  'LOCAL_USER',
  'LOCAL_ADMIN',
  'INVOICE',
  'INTEGRATION',
  'VOUCHER',
] as const;

export type UserDirectoryType = (typeof USER_DIRECTORY_TYPES)[number];

export const CREATE_ACCOUNT_TYPES = ['LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE'] as const;

export type CreateAccountType = (typeof CREATE_ACCOUNT_TYPES)[number];

export const LOCAL_USER_TYPES: ReadonlySet<string> = new Set(['LOCAL_USER', 'LOCAL_ADMIN']);

export const USER_PAGE_SIZES = [20, 50, 100] as const;

export type UserPageSize = (typeof USER_PAGE_SIZES)[number];

export type UserStatusFilter = 'all' | 'active' | 'inactive';
export type UserAgeFilter = 'all' | 'true' | 'false';
export type UserDetailTab = 'overview' | 'ledger' | 'members' | 'access' | 'invoicing';

export interface UsersDirectorySearch {
  q: string;
  type: UserDirectoryType | '';
  status: UserStatusFilter;
  ofAge: UserAgeFilter;
  deleted: boolean;
  page: number;
  pageSize: UserPageSize;
}

export interface UserDetailSearch {
  tab: UserDetailTab;
  month: string;
  lpage: number;
  mpage: number;
}

export function isLocalUserType(type: string | undefined): boolean {
  return type !== undefined && LOCAL_USER_TYPES.has(type);
}

export type ReopenActivation = 'gewis' | 'directory' | 'manual';

export function reopenActivation(user: Pick<UserResponse, 'type' | 'memberId'>): ReopenActivation {
  if (user.type === 'MEMBER' || user.memberId != null) return 'gewis';
  return user.type === 'ORGAN' || user.type === 'INTEGRATION' ? 'directory' : 'manual';
}

export type ReopenProblem = 'emailInUse' | 'notDeleted' | 'invalidType' | 'failed';

export function reopenProblem(error: unknown): ReopenProblem {
  switch (getApiErrorCode(error)) {
    case 'EMAIL_ALREADY_IN_USE':
      return 'emailInUse';
    case 'USER_NOT_DELETED':
      return 'notDeleted';
    case 'INVALID_USER_TYPE':
      return 'invalidType';
    default:
      return 'failed';
  }
}

export type SaveProblem = 'emailInUseError' | 'payoutRequestOpenError' | 'saveError';

export function saveProblem(error: unknown): SaveProblem {
  switch (getApiErrorCode(error)) {
    case 'EMAIL_ALREADY_IN_USE':
      return 'emailInUseError';
    case 'PAYOUT_REQUEST_OPEN':
      return 'payoutRequestOpenError';
    default:
      return 'saveError';
  }
}

export function isDirectoryType(value: unknown): value is UserDirectoryType {
  return typeof value === 'string' && (USER_DIRECTORY_TYPES as readonly string[]).includes(value);
}

export function formatUserFullName(
  user: Pick<UserResponse, 'firstName' | 'lastName' | 'nickname'>,
): string {
  const parts = [user.firstName];
  if (user.nickname) parts.push(`"${user.nickname}"`);
  if (user.lastName) parts.push(user.lastName);
  return parts.join(' ').trim();
}

export function formatUserIdentifier(user: Pick<UserResponse, 'id' | 'type' | 'memberId'>): string {
  if (user.memberId !== undefined && user.memberId !== null) {
    return `m${user.memberId}`;
  }
  return '';
}

export function resolveUserRelation(
  targetUserId: number,
  sessionUserId: number | undefined,
  sessionOrgans: readonly SessionOrgan[],
): 'organ' | 'own' | 'all' {
  if (sessionOrgans.some((organ) => organ.id === targetUserId)) return 'organ';
  if (sessionUserId !== undefined && targetUserId === sessionUserId) return 'own';
  return 'all';
}

function parsePositiveInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isInteger(value) && value >= 1) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isInteger(parsed) && parsed >= 1) return parsed;
  }
  return fallback;
}

function parsePageSize(value: unknown): UserPageSize {
  const parsed = parsePositiveInt(value, 20);
  return (USER_PAGE_SIZES as readonly number[]).includes(parsed)
    ? (parsed as UserPageSize)
    : 20;
}

export function parseUsersSearch(raw: Record<string, unknown>): UsersDirectorySearch {
  const q = typeof raw.q === 'string' ? raw.q : '';
  const type = isDirectoryType(raw.type) ? raw.type : '';
  const status: UserStatusFilter =
    raw.status === 'active' || raw.status === 'inactive' ? raw.status : 'all';
  const ofAge: UserAgeFilter =
    raw.ofAge === 'true' || raw.ofAge === 'false' ? raw.ofAge : 'all';
  const deleted = raw.deleted === true || raw.deleted === 'true';
  const page = parsePositiveInt(raw.page, 1);
  const pageSize = parsePageSize(raw.pageSize);
  return { q, type, status, ofAge, deleted, page, pageSize };
}

export function toUsersSearchParams(
  search: UsersDirectorySearch,
): Record<string, string | undefined> {
  return {
    q: search.q.trim() ? search.q : undefined,
    type: search.type || undefined,
    status: search.status === 'all' ? undefined : search.status,
    ofAge: search.ofAge === 'all' ? undefined : search.ofAge,
    deleted: search.deleted ? 'true' : undefined,
    page: search.page > 1 ? String(search.page) : undefined,
    pageSize: search.pageSize === 20 ? undefined : String(search.pageSize),
  };
}

export function hasActiveDirectoryFilters(search: UsersDirectorySearch): boolean {
  return (
    search.q.trim().length > 0 ||
    search.type !== '' ||
    search.status !== 'all' ||
    search.ofAge !== 'all' ||
    search.deleted
  );
}

export function toUsersListParams(search: UsersDirectorySearch): UsersListParams {
  const trimmed = search.q.trim();
  return {
    page: search.page,
    pageSize: search.pageSize,
    search: trimmed.length > 0 ? trimmed : undefined,
    type: search.type || undefined,
    active: search.status === 'all' ? undefined : search.status === 'active',
    ofAge: search.ofAge === 'all' ? undefined : search.ofAge === 'true',
    deleted: search.deleted,
  };
}

const MONTH_PATTERN = /^\d{4}-\d{2}$/;

export function parseUserDetailSearch(raw: Record<string, unknown>): UserDetailSearch {
  const tab: UserDetailTab =
    raw.tab === 'ledger' ||
    raw.tab === 'members' ||
    raw.tab === 'access' ||
    raw.tab === 'invoicing'
      ? raw.tab
      : 'overview';
  const month = typeof raw.month === 'string' && MONTH_PATTERN.test(raw.month) ? raw.month : '';
  const lpage = parsePositiveInt(raw.lpage, 1);
  const mpage = parsePositiveInt(raw.mpage, 1);
  return { tab, month, lpage, mpage };
}

export function toUserDetailSearchParams(
  search: UserDetailSearch,
): Record<string, string | undefined> {
  return {
    tab: search.tab === 'overview' ? undefined : search.tab,
    month: search.month || undefined,
    lpage: search.lpage > 1 ? String(search.lpage) : undefined,
    mpage: search.mpage > 1 ? String(search.mpage) : undefined,
  };
}

export function monthToDateBounds(month: string): { fromDate?: string; tillDate?: string } {
  if (!MONTH_PATTERN.test(month)) return {};
  const [yearStr, monthStr] = month.split('-');
  const year = Number(yearStr);
  const monthIndex = Number(monthStr) - 1;
  if (!Number.isInteger(year) || !Number.isInteger(monthIndex) || monthIndex < 0 || monthIndex > 11) {
    return {};
  }
  const start = new Date(year, monthIndex, 1, 0, 0, 0, 0);
  const end = new Date(year, monthIndex + 1, 1, 0, 0, 0, 0);
  return { fromDate: start.toISOString(), tillDate: end.toISOString() };
}

export function toDateInputValue(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function maxExpiryDateValue(now: Date = new Date()): string {
  const cap = new Date(now.getTime());
  cap.setMonth(cap.getMonth() + 18);
  const year = cap.getFullYear();
  const month = String(cap.getMonth() + 1).padStart(2, '0');
  const day = String(cap.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function isExpiryDateWithinLimit(dateValue: string, now: Date = new Date()): boolean {
  if (dateValue === '') return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) return false;
  const parsed = new Date(`${dateValue}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) return false;
  const cap = new Date(now.getTime());
  cap.setMonth(cap.getMonth() + 18);
  return parsed.getTime() <= cap.getTime();
}

export interface EditableUserFormValues {
  firstName: string;
  lastName: string;
  nickname: string;
  email: string;
  active: boolean;
  ofAge: boolean;
  canGoIntoDebt: boolean;
  extensiveDataProcessing: boolean;
  expiryDate: string;
  productSelfService: boolean;
}

export function userToFormValues(user: UserResponse): EditableUserFormValues {
  return {
    firstName: user.firstName,
    lastName: user.lastName ?? '',
    nickname: user.nickname ?? '',
    email: user.email ?? '',
    active: user.active,
    ofAge: Boolean(user.ofAge),
    canGoIntoDebt: user.canGoIntoDebt,
    extensiveDataProcessing: Boolean(user.extensiveDataProcessing),
    expiryDate: isLocalUserType(user.type) ? toDateInputValue(user.expiryDate) : '',
    productSelfService: Boolean(user.productSelfService),
  };
}

export function buildUpdateUserDiff(
  user: UserResponse,
  values: EditableUserFormValues,
  canUpdateField: (field: keyof EditableUserFormValues) => boolean,
): UpdateUserRequest | null {
  const initial = userToFormValues(user);
  const patch: UpdateUserRequest = {};

  if (canUpdateField('firstName') && values.firstName !== initial.firstName) {
    patch.firstName = values.firstName;
  }
  if (canUpdateField('lastName') && values.lastName !== initial.lastName) {
    patch.lastName = values.lastName;
  }
  if (canUpdateField('nickname') && values.nickname !== initial.nickname) {
    patch.nickname = values.nickname;
  }
  if (canUpdateField('email') && values.email !== initial.email) {
    patch.email = values.email;
  }
  if (canUpdateField('active') && values.active !== initial.active) {
    patch.active = values.active;
  }
  if (canUpdateField('ofAge') && values.ofAge !== initial.ofAge) {
    patch.ofAge = values.ofAge;
  }
  if (canUpdateField('canGoIntoDebt') && values.canGoIntoDebt !== initial.canGoIntoDebt) {
    patch.canGoIntoDebt = values.canGoIntoDebt;
  }
  if (
    canUpdateField('extensiveDataProcessing') &&
    values.extensiveDataProcessing !== initial.extensiveDataProcessing
  ) {
    patch.extensiveDataProcessing = values.extensiveDataProcessing;
  }
  if (
    isLocalUserType(user.type) &&
    canUpdateField('expiryDate') &&
    values.expiryDate !== initial.expiryDate
  ) {
    patch.expiryDate = values.expiryDate === '' ? null : new Date(`${values.expiryDate}T00:00:00.000Z`).toISOString();
  }
  if (
    user.type === 'ORGAN' &&
    canUpdateField('productSelfService') &&
    values.productSelfService !== initial.productSelfService
  ) {
    patch.productSelfService = values.productSelfService;
  }

  return Object.keys(patch).length > 0 ? patch : null;
}

export function computeFineSummary(balance: BalanceResponse | undefined): {
  grossCents: number;
  waivedCents: number;
  remainingCents: number;
  nrFines: number;
  fineSince: string | null;
} {
  const grossCents = balance?.fine?.amount ?? 0;
  const waivedCents = balance?.fineWaived?.amount ?? 0;
  const remainingCents = Math.max(0, grossCents - waivedCents);
  return {
    grossCents,
    waivedCents,
    remainingCents,
    nrFines: balance?.nrFines ?? 0,
    fineSince: balance?.fineSince ?? null,
  };
}

export function willWaiverAutoClear(
  balance: BalanceResponse | undefined,
  totalWaivedCents: number,
): boolean {
  if (!balance) return false;
  const { grossCents, waivedCents } = computeFineSummary(balance);
  if (totalWaivedCents <= 0 || totalWaivedCents >= grossCents) return false;
  const delta = totalWaivedCents - waivedCents;
  return balance.amount.amount + delta >= 0;
}

export function parseEurosToCents(input: string): number | null {
  const normalized = input.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const [eurosPart, centsPart = ''] = normalized.split('.');
  const cents = Number(eurosPart) * 100 + Number(centsPart.padEnd(2, '0'));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function formatCentsForInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isValidEmailFormat(email: string): boolean {
  return email.length <= 64 && SIMPLE_EMAIL_PATTERN.test(email);
}

export function isStrongPassword(password: string): boolean {
  return (
    password.length >= 8 &&
    /[a-z]/.test(password) &&
    /[A-Z]/.test(password) &&
    /\d/.test(password) &&
    /[^A-Za-z0-9]/.test(password)
  );
}

export function isValidPin(pin: string): boolean {
  return /^\d{4}$/.test(pin);
}

export const createAccountSchema = z.object({
  type: z.enum(CREATE_ACCOUNT_TYPES),
  firstName: z.string().trim().min(1, 'firstNameRequired').max(64, 'firstNameTooLong'),
  lastName: z.string().trim().max(64, 'lastNameTooLong'),
  nickname: z.string().trim().max(64, 'nicknameTooLong'),
  email: z
    .string()
    .trim()
    .min(1, 'emailRequired')
    .max(64, 'emailTooLong')
    .refine(isValidEmailFormat, 'emailInvalid'),
  ofAge: z.boolean(),
  canGoIntoDebt: z.boolean(),
  activateImmediately: z.boolean(),
});

export type CreateAccountFormValues = z.infer<typeof createAccountSchema>;

export const pinFormSchema = z.object({
  pin: z.string().refine(isValidPin, 'pinInvalid'),
});

export const nfcFormSchema = z.object({
  nfcCode: z.string().trim().min(1, 'nfcRequired'),
});

export const localPasswordFormSchema = z.object({
  password: z.string().refine(isStrongPassword, 'passwordWeak'),
});

export const invoiceDefaultsSchema = z.object({
  ...billingAddressShape,
  automatic: z.boolean(),
});

export type InvoiceDefaultsFormValues = z.infer<typeof invoiceDefaultsSchema>;

export function toInvoiceDefaultsValues(
  defaults: InvoiceUserResponse | null,
): InvoiceDefaultsFormValues {
  return {
    street: defaults?.street ?? '',
    postalCode: defaults?.postalCode ?? '',
    city: defaults?.city ?? '',
    country: defaults?.country ?? '',
    automatic: defaults?.automatic ?? false,
  };
}
