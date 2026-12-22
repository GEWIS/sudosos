import type { TransactionResponse } from '@sudosos/api';
import { addDays, isDay, isoToDay, startOfMonth } from './days.pure';

export const ALL_UNINVOICED_FROM = '2000-01-01';

export type DatePreset = 'all' | 'sinceLast' | 'thisMonth' | 'lastMonth' | 'last90';

export type PurchaseHeatmapGranularity = 'day' | 'month';
export type PurchaseHeatmapIntensity = 1 | 2 | 3 | 4;

export interface PurchaseHeatmapBucket {
  key: string;
  count: number;
  totalCents: number;
  ids: number[];
  intensity: PurchaseHeatmapIntensity;
}

export interface PurchaseSpan {
  firstDay: string;
  lastDay: string;
}

export interface PurchaseHeatmap {
  granularity: PurchaseHeatmapGranularity;
  buckets: PurchaseHeatmapBucket[];
}

const DAY_MS = 86_400_000;
const MAX_DAILY_BUCKETS = 31;
const MAX_DAILY_SPAN_DAYS = 62;

function endOfPreviousMonth(today: string): string {
  return addDays(startOfMonth(today), -1);
}

function startOfPreviousMonth(today: string): string {
  return startOfMonth(endOfPreviousMonth(today));
}

function validInvoiceDay(iso: string | null | undefined): string | null {
  if (!iso) return null;
  if (Number.isNaN(Date.parse(iso))) return null;
  const day = isoToDay(iso);
  return isDay(day) ? day : null;
}

export function presetRange(
  preset: DatePreset,
  today: string,
  lastInvoiceDateIso?: string | null,
): { from: string; till: string } {
  switch (preset) {
    case 'all':
      return { from: ALL_UNINVOICED_FROM, till: '' };
    case 'thisMonth':
      return { from: startOfMonth(today), till: '' };
    case 'lastMonth':
      return { from: startOfPreviousMonth(today), till: endOfPreviousMonth(today) };
    case 'last90':
      return { from: addDays(today, -90), till: '' };
    case 'sinceLast': {
      const lastDay = validInvoiceDay(lastInvoiceDateIso);
      return { from: lastDay ? addDays(lastDay, 1) : startOfMonth(today), till: '' };
    }
  }
}

export function defaultRangeForRecipient(
  userType: string,
  today: string,
): { from: string; till: string; preset: DatePreset } {
  const preset: DatePreset = userType === 'INVOICE' ? 'all' : 'thisMonth';
  return { ...presetRange(preset, today), preset };
}

function scaleIntensity(totalCents: number, maxCents: number): PurchaseHeatmapIntensity {
  if (maxCents <= 0 || totalCents <= 0) return 1;
  return Math.min(4, Math.max(1, Math.ceil((totalCents / maxCents) * 4))) as PurchaseHeatmapIntensity;
}

export function matchedPurchaseSpan(
  transactions: readonly TransactionResponse[],
): PurchaseSpan | null {
  let firstDay: string | null = null;
  let lastDay: string | null = null;
  for (const tx of transactions) {
    if (!tx.createdAt || Number.isNaN(Date.parse(tx.createdAt))) continue;
    const day = isoToDay(tx.createdAt);
    if (!isDay(day)) continue;
    if (firstDay === null || day < firstDay) firstDay = day;
    if (lastDay === null || day > lastDay) lastDay = day;
  }
  return firstDay && lastDay ? { firstDay, lastDay } : null;
}

export function displayedPeriodRange(
  period: { from: string; till: string },
  activePreset: DatePreset | null,
  matchedSpan: PurchaseSpan | null,
): { from: string; till: string } {
  if ((activePreset !== null || period.from === ALL_UNINVOICED_FROM) && matchedSpan) {
    return {
      from: matchedSpan.firstDay,
      till: period.till || matchedSpan.lastDay,
    };
  }
  return {
    from: period.from === ALL_UNINVOICED_FROM ? '' : period.from,
    till: period.till,
  };
}

export function buildPurchaseHeatmap(transactions: readonly TransactionResponse[]): PurchaseHeatmap {
  const dated: { tx: TransactionResponse; day: string }[] = [];
  const distinctDays = new Set<string>();

  for (const tx of transactions) {
    if (!tx.createdAt || Number.isNaN(Date.parse(tx.createdAt))) continue;
    const day = isoToDay(tx.createdAt);
    dated.push({ tx, day });
    distinctDays.add(day);
  }

  if (dated.length === 0) {
    return { granularity: 'day', buckets: [] };
  }

  const sortedDays = [...distinctDays].sort((a, b) => a.localeCompare(b));
  const distinctMonths = new Set(sortedDays.map((day) => day.slice(0, 7)));
  const firstDay = sortedDays[0]!;
  const lastDay = sortedDays[sortedDays.length - 1]!;
  const daySpan = Math.round(
    (Date.parse(`${lastDay}T00:00:00.000Z`) - Date.parse(`${firstDay}T00:00:00.000Z`)) / DAY_MS,
  );
  const granularity: PurchaseHeatmapGranularity =
    distinctMonths.size > 1 && (distinctDays.size > MAX_DAILY_BUCKETS || daySpan > MAX_DAILY_SPAN_DAYS)
      ? 'month'
      : 'day';

  const groups = new Map<string, { count: number; totalCents: number; ids: number[] }>();
  for (const { tx, day } of dated) {
    const key = granularity === 'month' ? day.slice(0, 7) : day;
    const existing = groups.get(key);
    const cents = tx.totalPriceInclVat.amount;
    if (existing) {
      existing.count += 1;
      existing.totalCents += cents;
      existing.ids.push(tx.id);
    } else {
      groups.set(key, { count: 1, totalCents: cents, ids: [tx.id] });
    }
  }

  const sortedEntries = [...groups.entries()].sort(([a], [b]) => a.localeCompare(b));
  const maxCents = sortedEntries.reduce((max, [, group]) => Math.max(max, group.totalCents), 0);

  return {
    granularity,
    buckets: sortedEntries.map(([key, group]) => ({
      key,
      count: group.count,
      totalCents: group.totalCents,
      ids: group.ids,
      intensity: scaleIntensity(group.totalCents, maxCents),
    })),
  };
}
