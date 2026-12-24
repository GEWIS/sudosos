import { z } from 'zod';
import type {
  PayoutRequestErrorResponse,
  PayoutRequestStatusResponse,
} from '../generated/types.gen';
import { ApiError } from '../http';

export type PayoutRequestErrorCode = PayoutRequestErrorResponse['code'];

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

export type PayoutErrorKey =
  | 'invalidFilter'
  | 'invalidAmount'
  | 'notFound'
  | 'notApproved'
  | 'userNotFound'
  | 'invalidUserType'
  | 'closeAccountNotAllowed'
  | 'userDeleted'
  | 'openRequestExists'
  | 'insufficientBalance'
  | 'depositPending'
  | 'amountChanged'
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
  CLOSE_ACCOUNT_NOT_ALLOWED: 'closeAccountNotAllowed',
  USER_DELETED: 'userDeleted',
  OPEN_REQUEST_EXISTS: 'openRequestExists',
  INSUFFICIENT_BALANCE: 'insufficientBalance',
  DEPOSIT_PENDING: 'depositPending',
  AMOUNT_CHANGED: 'amountChanged',
  FORBIDDEN_STATE_CHANGE: 'forbiddenStateChange',
  INVALID_STATE_TRANSITION: 'invalidStateTransition',
  PDF_SERVICE_FAILED: 'pdfFailed',
};

export function payoutErrorKey(error: unknown): PayoutErrorKey {
  if (!(error instanceof ApiError)) return 'generic';
  if (error.status === 503) return 'maintenance';
  const details =
    typeof error.details === 'object' && error.details !== null
      ? (error.details as Record<string, unknown>)
      : null;
  const code = typeof details?.code === 'string' ? details.code : null;
  if (code === 'VALIDATION_ERROR') return 'validation';
  if (code && Object.hasOwn(ERROR_CODE_MAP, code)) {
    return ERROR_CODE_MAP[code as PayoutRequestErrorCode];
  }
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'notFound';
  return 'generic';
}

export function formatPayoutReference(id: number): string {
  return `SDS-PR-${String(id).padStart(4, '0')}`;
}

export function sortStatusHistory(
  statuses: readonly PayoutRequestStatusResponse[],
): PayoutRequestStatusResponse[] {
  return [...statuses].sort((a, b) => {
    const diff = Date.parse(a.createdAt ?? '') - Date.parse(b.createdAt ?? '');
    return diff !== 0 ? diff : a.id - b.id;
  });
}

export function isEligiblePayoutRequesterType(type: string | undefined): boolean {
  return type === 'MEMBER' || type === 'LOCAL_USER';
}

export function normalizeIban(raw: string): string {
  return raw.replace(/[\s-]+/g, '').toUpperCase();
}

export function groupIban(raw: string): string {
  return normalizeIban(raw).replace(/(.{4})(?=.)/g, '$1 ');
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

export const payoutBankAccountFields = {
  bankAccountName: z
    .string()
    .trim()
    .min(1, { message: 'accountNameRequired' })
    .max(MAX_COLUMN_LENGTH, { message: 'accountNameTooLong' }),
  bankAccountNumber: z
    .string()
    .transform(normalizeIban)
    .superRefine((value, context) => {
      if (value === '') context.addIssue({ code: 'custom', message: 'ibanRequired' });
      else if (!isValidIban(value)) context.addIssue({ code: 'custom', message: 'ibanInvalid' });
    }),
};
