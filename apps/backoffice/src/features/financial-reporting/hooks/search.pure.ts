import type { TransferCategory, TransferWindow } from '@sudosos/api';
import { STRIPE_TRANSFER_CATEGORIES } from '@sudosos/api';
import { parseInstant } from '../../../lib/period.pure';
import { fiscalYearOf, fiscalYearPeriod, parsePeriod, type Period } from './period.pure';
import { isEmptyWindow } from './stripe-period.pure';

export type FinancialReportingTab = 'overview' | 'vat';

export const EXPANDABLE_ROWS = [
  'stripe',
  'sellerPayouts',
  'invoices',
  'fines',
  'manual',
  'reversals',
] as const;
export type ExpandableRow = (typeof EXPANDABLE_ROWS)[number];

export interface FinancialReportingSearch extends Period {
  tab?: FinancialReportingTab;
  stripe?: TransferWindow;
  open: readonly ExpandableRow[];
  showDeleted: boolean;
}

function parseStripeWindow(since: unknown, until: unknown): TransferWindow | undefined {
  const [fromDate, tillDate] = [parseInstant(since), parseInstant(until)];
  if (!fromDate || !tillDate) return undefined;
  const window = { fromDate, tillDate };
  return isEmptyWindow(window) ? undefined : window;
}

export function parseFinancialReportingSearch(
  raw: Record<string, unknown>,
  today: string,
): FinancialReportingSearch {
  const opened = typeof raw.open === 'string' ? raw.open.split(',') : [];
  return {
    tab: raw.tab === 'overview' || raw.tab === 'vat' ? raw.tab : undefined,
    ...parsePeriod(raw.since, raw.until, today),
    stripe: parseStripeWindow(raw.stripeSince, raw.stripeUntil),
    open: EXPANDABLE_ROWS.filter((row) => opened.includes(row)),
    showDeleted: String(raw.deleted) === '1',
  };
}

export function toFinancialReportingParams(
  search: FinancialReportingSearch,
  today: string,
): Record<string, string> {
  const current = fiscalYearPeriod(fiscalYearOf(today));
  const isDefaultPeriod = search.since === current.since && search.until === current.until;
  const params: Record<string, string> = {};
  if (search.tab) params.tab = search.tab;
  if (!isDefaultPeriod || search.stripe) {
    params.since = search.since;
    params.until = search.until;
  }
  if (search.stripe) {
    params.stripeSince = search.stripe.fromDate;
    params.stripeUntil = search.stripe.tillDate;
  }
  if (search.open.length > 0) params.open = search.open.join(',');
  if (search.showDeleted) params.deleted = '1';
  return params;
}

export function transfersLinkParams(
  { since, until, stripe }: Pick<FinancialReportingSearch, 'since' | 'until' | 'stripe'>,
  category: TransferCategory,
  organId?: number,
): Record<string, string> {
  const usesStripePeriod =
    stripe !== undefined && (STRIPE_TRANSFER_CATEGORIES as readonly string[]).includes(category);
  return {
    tab: 'transfers',
    category,
    since: usesStripePeriod ? stripe.fromDate : since,
    until: usesStripePeriod ? stripe.tillDate : until,
    ...(organId !== undefined ? { from: String(organId) } : {}),
  };
}
