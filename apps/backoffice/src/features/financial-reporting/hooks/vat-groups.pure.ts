import type { VatGroupErrorCode, VatGroupResponse } from '@sudosos/api';
import { z } from 'zod';
import { getApiErrorCode } from '../../../lib/api-error.pure';

const RATE = /^\d{1,3}(?:[.,]\d{1,2})?$/;

export const vatGroupFormSchema = z.object({
  name: z.string().trim().min(1, 'nameRequired').max(255, 'nameTooLong'),
  percentage: z
    .string()
    .trim()
    .refine((value) => RATE.test(value) && parseRate(value) <= 100, 'rateInvalid'),
  hidden: z.boolean(),
});

export type VatGroupFormValues = z.infer<typeof vatGroupFormSchema>;

export function parseRate(value: string): number {
  return Number(value.trim().replace(',', '.'));
}

export function formatRate(percentage: number, locale: string): string {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 2 }).format(percentage);
}

const ERROR_KEYS = {
  VAT_GROUP_IN_USE: 'inUse',
  VAT_GROUP_CONFIGURED: 'configured',
  VAT_GROUP_NOT_FOUND: 'notFound',
  INVALID_VAT_GROUP: 'invalid',
} as const satisfies Partial<Record<VatGroupErrorCode, string>>;

export type VatGroupErrorKey = (typeof ERROR_KEYS)[keyof typeof ERROR_KEYS] | 'generic';

export function vatGroupErrorKey(error: unknown): VatGroupErrorKey {
  const code = getApiErrorCode(error);
  return code !== null && code in ERROR_KEYS ? ERROR_KEYS[code as keyof typeof ERROR_KEYS] : 'generic';
}

export function visibleVatGroups(
  groups: readonly VatGroupResponse[],
  showDeleted: boolean,
): VatGroupResponse[] {
  return groups
    .filter((group) => showDeleted || !group.deleted)
    .sort((a, b) => Number(a.deleted) - Number(b.deleted) || a.name.localeCompare(b.name) || a.id - b.id);
}
