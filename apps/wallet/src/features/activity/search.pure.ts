import type { LedgerKey } from '@sudosos/ledger';
import { z } from 'zod';

const ENTRY_PATTERN = /^(transaction|transfer)-\d+$/;

const date = z
  .string()
  .refine((value) => !Number.isNaN(Date.parse(value)))
  .optional()
  .catch(undefined);

/** Search params of `/activity`. Anything unreadable falls back instead of failing the route. */
export const activitySearchSchema = z.object({
  page: z.coerce.number().int().min(1).catch(1),
  fromDate: date,
  tillDate: date,
  entry: z
    .string()
    .regex(ENTRY_PATTERN)
    .transform((value) => value as LedgerKey)
    .optional()
    .catch(undefined),
});

export type ActivitySearch = z.infer<typeof activitySearchSchema>;

const pad = (value: number) => String(value).padStart(2, '0');

/** ISO 8601 in the runtime's time zone, with its offset (`2026-03-01T00:00:00+01:00`). */
export function toLocalIso(date: Date): string {
  const offset = -date.getTimezoneOffset();
  const sign = offset < 0 ? '-' : '+';
  const abs = Math.abs(offset);
  return (
    `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}` +
    `T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}` +
    `${sign}${pad(Math.floor(abs / 60))}:${pad(abs % 60)}`
  );
}

/** `[first day, first day of next month)` at local midnight. `month` is 0-based. */
export function monthRange(year: number, month: number) {
  return {
    fromDate: toLocalIso(new Date(year, month, 1)),
    tillDate: toLocalIso(new Date(year, month + 1, 1)),
  };
}

/** The `YYYY-MM` option a range corresponds to, or `undefined` if it is not exactly one local month. */
export function monthValue(fromDate?: string, tillDate?: string): string | undefined {
  if (!fromDate || !tillDate) return undefined;
  const from = new Date(fromDate);
  if (Number.isNaN(from.getTime())) return undefined;
  const range = monthRange(from.getFullYear(), from.getMonth());
  if (new Date(range.fromDate).getTime() !== from.getTime()) return undefined;
  if (new Date(range.tillDate).getTime() !== new Date(tillDate).getTime()) return undefined;
  return `${from.getFullYear()}-${pad(from.getMonth() + 1)}`;
}

/** The last `count` months ending at `now`, newest first, as `YYYY-MM` values. */
export function recentMonths(now: Date, count: number): string[] {
  return Array.from({ length: count }, (_, i) => {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}`;
  });
}

export function pageCount(total: number, pageSize: number): number {
  return Math.max(1, Math.ceil(total / pageSize));
}
