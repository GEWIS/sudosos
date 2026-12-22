import type { CanCheck } from '@sudosos/api';

export type TransactionsTransfersTab = 'transactions' | 'transfers';

export const TRANSFER_CATEGORY_FILTERS = [
  'deposit',
  'payoutRequest',
  'sellerPayout',
  'invoice',
  'creditInvoice',
  'fine',
  'waivedFines',
  'writeOff',
  'inactiveAdministrativeCost',
  'terminalPayment',
  'paymentRequest',
  'manualCreation',
  'manualDeletion',
  'reversalCreation',
  'reversalDeletion',
] as const;

export type TransferCategoryFilter = (typeof TRANSFER_CATEGORY_FILTERS)[number];

export interface TransactionsTransfersSearch {
  tab?: TransactionsTransfersTab;
  page: number;
  since?: string;
  until?: string;
  buyer?: number;
  seller?: number;
  cashier?: number;
  pos?: number;
  product?: number;
  id?: number;
  organ?: number;
  category?: TransferCategoryFilter;
  from?: number;
  to?: number;
}

export const AMSTERDAM_TIME_ZONE = 'Europe/Amsterdam';

function isPositiveInt(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0;
}

function parsePositiveInt(value: unknown): number | undefined {
  if (isPositiveInt(value)) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    if (parsed > 0) return parsed;
  }
  return undefined;
}

function validDateParts(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
}

function parseLocalDate(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value.trim());
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  return validDateParts(year, month, day) ? `${match[1]}-${match[2]}-${match[3]}` : undefined;
}

function isTransferCategory(value: unknown): value is TransferCategoryFilter {
  return typeof value === 'string' && (TRANSFER_CATEGORY_FILTERS as readonly string[]).includes(value);
}

export function parseTransactionsTransfersSearch(raw: Record<string, unknown>): TransactionsTransfersSearch {
  const tab = raw.tab === 'transactions' || raw.tab === 'transfers' ? raw.tab : undefined;
  return {
    tab,
    page: parsePositiveInt(raw.page) ?? 1,
    since: parseLocalDate(raw.since),
    until: parseLocalDate(raw.until),
    buyer: parsePositiveInt(raw.buyer),
    seller: parsePositiveInt(raw.seller),
    cashier: parsePositiveInt(raw.cashier),
    pos: parsePositiveInt(raw.pos),
    product: parsePositiveInt(raw.product),
    id: parsePositiveInt(raw.id),
    organ: parsePositiveInt(raw.organ),
    category: isTransferCategory(raw.category) ? raw.category : undefined,
    from: parsePositiveInt(raw.from),
    to: parsePositiveInt(raw.to),
  };
}

export function toTransactionsTransfersSearchParams(
  search: TransactionsTransfersSearch,
): Record<string, string | undefined> {
  return {
    tab: search.tab,
    page: search.page > 1 ? String(search.page) : undefined,
    since: search.since,
    until: search.until,
    buyer: search.buyer !== undefined ? String(search.buyer) : undefined,
    seller: search.seller !== undefined ? String(search.seller) : undefined,
    cashier: search.cashier !== undefined ? String(search.cashier) : undefined,
    pos: search.pos !== undefined ? String(search.pos) : undefined,
    product: search.product !== undefined ? String(search.product) : undefined,
    id: search.id !== undefined ? String(search.id) : undefined,
    organ: search.organ !== undefined ? String(search.organ) : undefined,
    category: search.category,
    from: search.from !== undefined ? String(search.from) : undefined,
    to: search.to !== undefined ? String(search.to) : undefined,
  };
}

export function availableTransactionsTransfersTabs(can: CanCheck): TransactionsTransfersTab[] {
  const tabs: TransactionsTransfersTab[] = [];
  if (can('get', ['organ', 'all'], 'Transaction', '*')) tabs.push('transactions');
  if (can('get', 'all', 'Transfer', '*')) tabs.push('transfers');
  return tabs;
}

export function resolveTransactionsTransfersTab(
  requested: TransactionsTransfersTab | undefined,
  tabs: readonly TransactionsTransfersTab[],
): TransactionsTransfersTab | null {
  if (tabs.length === 0) return null;
  if (requested && tabs.includes(requested)) return requested;
  return tabs[0] ?? null;
}

function timeZoneOffsetMs(date: Date, timeZone: string): number {
  const formatter = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
  const parts = formatter.formatToParts(date);
  const value = (type: Intl.DateTimeFormatPartTypes) => Number(parts.find((part) => part.type === type)?.value ?? '0');
  const asUtc = Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
  return asUtc - date.getTime();
}

export function amsterdamDayStartIso(dateValue: string): string | undefined {
  const valid = parseLocalDate(dateValue);
  if (!valid) return undefined;
  const [year, month, day] = valid.split('-').map(Number) as [number, number, number];
  const utcMidnight = Date.UTC(year, month - 1, day, 0, 0, 0, 0);
  let offset = timeZoneOffsetMs(new Date(utcMidnight), AMSTERDAM_TIME_ZONE);
  let instant = utcMidnight - offset;
  const corrected = timeZoneOffsetMs(new Date(instant), AMSTERDAM_TIME_ZONE);
  if (corrected !== offset) instant = utcMidnight - corrected;
  offset = corrected;
  return new Date(instant).toISOString();
}

function addOneLocalDate(dateValue: string): string | undefined {
  const valid = parseLocalDate(dateValue);
  if (!valid) return undefined;
  const [year, month, day] = valid.split('-').map(Number) as [number, number, number];
  const next = new Date(Date.UTC(year, month - 1, day + 1));
  const nextYear = next.getUTCFullYear();
  const nextMonth = String(next.getUTCMonth() + 1).padStart(2, '0');
  const nextDay = String(next.getUTCDate()).padStart(2, '0');
  return `${nextYear}-${nextMonth}-${nextDay}`;
}

export function dateRangeBounds(since?: string, until?: string): { fromDate?: string; tillDate?: string } {
  const fromDate = since ? amsterdamDayStartIso(since) : undefined;
  const untilNext = until ? addOneLocalDate(until) : undefined;
  const tillDate = untilNext ? amsterdamDayStartIso(untilNext) : undefined;
  return { fromDate, tillDate };
}

export interface TransactionsListQuery {
  page: number;
  pageSize?: number;
  fromId?: number;
  toId?: number;
  createdById?: number;
  pointOfSaleId?: number;
  productId?: number;
  transactionId?: number;
  fromDate?: string;
  tillDate?: string;
}

export function toTransactionsListQuery(
  search: TransactionsTransfersSearch,
  options: { organId?: number } = {},
): TransactionsListQuery {
  const range = dateRangeBounds(search.since, search.until);
  return {
    page: search.page,
    fromId: search.buyer,
    toId: options.organId ?? search.seller,
    createdById: search.cashier,
    pointOfSaleId: search.pos,
    productId: search.product,
    transactionId: search.id,
    fromDate: range.fromDate,
    tillDate: range.tillDate,
  };
}

export interface TransfersListQuery {
  page: number;
  category?: string;
  fromId?: number;
  toId?: number;
  fromDate?: string;
  tillDate?: string;
}

export function toTransfersListQuery(search: TransactionsTransfersSearch): TransfersListQuery {
  const range = dateRangeBounds(search.since, search.until);
  return {
    page: search.page,
    category: search.category,
    fromId: search.from,
    toId: search.to,
    fromDate: range.fromDate,
    tillDate: range.tillDate,
  };
}

export function toTransferSummaryQuery(search: TransactionsTransfersSearch): {
  fromId?: number;
  toId?: number;
  fromDate?: string;
  tillDate?: string;
} {
  const range = dateRangeBounds(search.since, search.until);
  return {
    fromId: search.from,
    toId: search.to,
    fromDate: range.fromDate,
    tillDate: range.tillDate,
  };
}

export function hasActiveTransactionFilters(search: TransactionsTransfersSearch): boolean {
  return (
    search.since !== undefined ||
    search.until !== undefined ||
    search.buyer !== undefined ||
    search.seller !== undefined ||
    search.cashier !== undefined ||
    search.pos !== undefined ||
    search.product !== undefined ||
    search.id !== undefined ||
    search.organ !== undefined
  );
}

export function hasActiveTransferFilters(search: TransactionsTransfersSearch): boolean {
  return (
    search.since !== undefined ||
    search.until !== undefined ||
    search.category !== undefined ||
    search.from !== undefined ||
    search.to !== undefined
  );
}
