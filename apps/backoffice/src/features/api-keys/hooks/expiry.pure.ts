import type { ApiKeyResponse } from '@sudosos/api';
import { z } from 'zod';
import { amsterdamDayOf, parseLocalDate, shiftLocalDate } from '../../../lib/period.pure';

export const EXPIRY_CHOICES = ['months3', 'months6', 'year', 'date', 'never'] as const;
export type ExpiryChoice = (typeof EXPIRY_CHOICES)[number];

export interface ExpiryValue {
  choice: ExpiryChoice;
  date: string;
}

export type ApiKeyStatus = 'active' | 'expiring' | 'expired' | 'inactive';

const CHOICE_MONTHS = { months3: 3, months6: 6, year: 12 } as const;
const EXPIRES_SOON_DAYS = 30;
const RECENT_USE_DAYS = 7;

export const DEFAULT_EXPIRY: ExpiryValue = { choice: 'year', date: '' };

export function dutchDay(moment: number | string = ''): string {
  return amsterdamDayOf(new Date(moment)) ?? '';
}

export function addMonths(day: string, months: number): string {
  const [year = 0, month = 1, date = 1] = day.split('-').map(Number);
  const lastDate = new Date(Date.UTC(year, month - 1 + months + 1, 0)).getUTCDate();
  return new Date(Date.UTC(year, month - 1 + months, Math.min(date, lastDate)))
    .toISOString()
    .slice(0, 10);
}

export function expiryDay({ choice, date }: ExpiryValue, today: string): string | null {
  if (choice === 'never') return null;
  return choice === 'date' ? date : addMonths(today, CHOICE_MONTHS[choice]);
}

export function chooseExpiry(current: ExpiryValue, choice: ExpiryChoice, today: string): ExpiryValue {
  return { choice, date: choice === 'date' ? (expiryDay(current, today) ?? '') : '' };
}

export function currentExpiry({ expired, expiresOn }: Pick<ApiKeyResponse, 'expired' | 'expiresOn'>): ExpiryValue {
  if (expired) return DEFAULT_EXPIRY;
  return expiresOn === null ? { choice: 'never', date: '' } : { choice: 'date', date: expiresOn };
}

export const expirySchema = z
  .object({ choice: z.enum(EXPIRY_CHOICES), date: z.string() })
  .superRefine(({ choice, date }, context) => {
    if (choice !== 'date') return;
    const day = parseLocalDate(date);
    if (day && day >= dutchDay(Date.now())) return;
    context.addIssue({ code: 'custom', message: day ? 'datePast' : 'dateRequired', path: ['date'] });
  });

export function apiKeyStatus(
  { active, expired, expiresOn }: Pick<ApiKeyResponse, 'active' | 'expired' | 'expiresOn'>,
  today: string,
): ApiKeyStatus {
  if (expired) return 'expired';
  if (!active) return 'inactive';
  const soon = shiftLocalDate(today, EXPIRES_SOON_DAYS) ?? today;
  return expiresOn !== null && expiresOn <= soon ? 'expiring' : 'active';
}

export function wasUsedRecently(lastUsedAt: string | null, today: string): lastUsedAt is string {
  if (lastUsedAt === null) return false;
  return dutchDay(lastUsedAt) >= (shiftLocalDate(today, -RECENT_USE_DAYS) ?? today);
}

export function formatDay(day: string, locale: string): string {
  if (!parseLocalDate(day)) return '';
  return new Date(`${day}T00:00:00Z`).toLocaleDateString(locale, {
    dateStyle: 'medium',
    timeZone: 'UTC',
  });
}
