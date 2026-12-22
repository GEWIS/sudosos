import { ApiError, type TransferRequest } from '@sudosos/api';
import { z } from 'zod';

export const TRANSFER_DESCRIPTION_MAX_LENGTH = 255;

export const TRANSFER_DIRECTIONS = ['credit', 'debit', 'between'] as const;
export type TransferDirection = (typeof TRANSFER_DIRECTIONS)[number];

export const TRANSFER_ACCOUNT_TYPES: readonly string[] = ['MEMBER', 'ORGAN', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE'];

export const BUYER_ACCOUNT_TYPES: readonly string[] = ['MEMBER', 'LOCAL_USER', 'LOCAL_ADMIN', 'INVOICE'];

export function parseEurosToCents(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed <= 0) return null;
  return Math.round(parsed * 100);
}

export function parseAccountId(raw: string | undefined): number | undefined {
  if (!raw || !/^\d+$/.test(raw.trim())) return undefined;
  const parsed = Number.parseInt(raw.trim(), 10);
  return parsed > 0 ? parsed : undefined;
}

export const transferFormSchema = z
  .object({
    direction: z.enum(TRANSFER_DIRECTIONS),
    fromId: z.string().optional(),
    toId: z.string().optional(),
    amount: z.string(),
    description: z.string(),
  })
  .superRefine((values, ctx) => {
    const fromId = parseAccountId(values.fromId);
    const toId = parseAccountId(values.toId);
    if (values.direction === 'credit' && toId === undefined) {
      ctx.addIssue({ code: 'custom', path: ['toId'], message: 'transfer.validation.accountRequired' });
    }
    if (values.direction === 'debit' && fromId === undefined) {
      ctx.addIssue({ code: 'custom', path: ['fromId'], message: 'transfer.validation.accountRequired' });
    }
    if (values.direction === 'between') {
      if (fromId === undefined) {
        ctx.addIssue({ code: 'custom', path: ['fromId'], message: 'transfer.validation.accountRequired' });
      }
      if (toId === undefined) {
        ctx.addIssue({ code: 'custom', path: ['toId'], message: 'transfer.validation.accountRequired' });
      }
      if (fromId !== undefined && toId !== undefined && fromId === toId) {
        ctx.addIssue({ code: 'custom', path: ['toId'], message: 'transfer.validation.sameParty' });
      }
    }
    if (parseEurosToCents(values.amount) === null) {
      ctx.addIssue({ code: 'custom', path: ['amount'], message: 'transfer.validation.amountInvalid' });
    }
    const description = values.description.trim();
    if (description.length === 0) {
      ctx.addIssue({ code: 'custom', path: ['description'], message: 'transfer.validation.descriptionRequired' });
    } else if (description.length > TRANSFER_DESCRIPTION_MAX_LENGTH) {
      ctx.addIssue({ code: 'custom', path: ['description'], message: 'transfer.validation.descriptionTooLong' });
    }
  });

export type TransferFormValues = z.infer<typeof transferFormSchema>;

export function transferFormDefaults(): TransferFormValues {
  return { direction: 'credit', fromId: undefined, toId: undefined, amount: '', description: '' };
}

export function buildTransferRequest(values: TransferFormValues): TransferRequest {
  const amountCents = parseEurosToCents(values.amount) ?? 0;
  const fromId = parseAccountId(values.fromId);
  const toId = parseAccountId(values.toId);
  return {
    description: values.description.trim(),
    amount: { amount: amountCents, currency: 'EUR', precision: 2 },
    ...(values.direction !== 'credit' && fromId !== undefined ? { fromId } : {}),
    ...(values.direction !== 'debit' && toId !== undefined ? { toId } : {}),
  };
}

export type TransferErrorField = 'accounts' | 'amount' | 'description' | 'general';

export interface MappedTransferError {
  field: TransferErrorField;
  key: string;
}

export function apiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (typeof error.details !== 'object' || error.details === null) return null;
  if (!('code' in error.details)) return null;
  return typeof error.details.code === 'string' ? error.details.code : null;
}

export function mapTransferError(error: unknown): MappedTransferError {
  const code = apiErrorCode(error);
  switch (code) {
    case 'SAME_PARTY':
    case 'MISSING_PARTY':
    case 'USER_NOT_FOUND':
    case 'USER_TYPE_NOT_ALLOWED':
      return { field: 'accounts', key: `transfer.errors.${code.toLowerCase()}` };
    case 'INVALID_AMOUNT':
      return { field: 'amount', key: 'transfer.errors.INVALID_AMOUNT' };
    case 'DESCRIPTION_REQUIRED':
    case 'DESCRIPTION_TOO_LONG':
      return { field: 'description', key: `transfer.errors.${code}` };
    default:
      return { field: 'general', key: 'transfer.errors.generic' };
  }
}

export function transferAccountOptions(
  users: readonly {
    id: number;
    firstName: string;
    lastName?: string;
    nickname?: string;
    type?: string;
    deleted?: boolean;
  }[],
  _direction: TransferDirection,
): { id: number; label: string }[] {
  const allowedTypes = TRANSFER_ACCOUNT_TYPES;
  return users
    .filter((user) => !user.deleted && (user.type === undefined || allowedTypes.includes(user.type)))
    .map((user) => ({
      id: user.id,
      label:
        [user.firstName?.trim(), user.lastName?.trim()].filter(Boolean).join(' ') ||
        user.nickname?.trim() ||
        `#${user.id}`,
    }));
}
