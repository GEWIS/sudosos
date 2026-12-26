import type { CanCheck } from '@sudosos/api';
import { dateRangeBounds, parsePeriodEdge, transferPeriodBounds } from '../../../lib/period.pure';
import {
  DEFAULT_TABLE_PAGE_SIZE,
  parseTablePageSize,
  type TablePageSize,
} from '../../../lib/table-search.pure';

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
  pageSize: TablePageSize;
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

function isTransferCategory(value: unknown): value is TransferCategoryFilter {
  return typeof value === 'string' && (TRANSFER_CATEGORY_FILTERS as readonly string[]).includes(value);
}

export function parseTransactionsTransfersSearch(raw: Record<string, unknown>): TransactionsTransfersSearch {
  const tab = raw.tab === 'transactions' || raw.tab === 'transfers' ? raw.tab : undefined;
  return {
    tab,
    page: parsePositiveInt(raw.page) ?? 1,
    pageSize: parseTablePageSize(raw.pageSize),
    since: parsePeriodEdge(raw.since),
    until: parsePeriodEdge(raw.until),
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
    pageSize: search.pageSize === DEFAULT_TABLE_PAGE_SIZE ? undefined : String(search.pageSize),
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
    pageSize: search.pageSize,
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
  pageSize?: number;
  category?: string;
  fromId?: number;
  toId?: number;
  fromDate?: string;
  tillDate?: string;
}

export function toTransfersListQuery(search: TransactionsTransfersSearch): TransfersListQuery {
  const range = transferPeriodBounds(search.since, search.until);
  return {
    page: search.page,
    pageSize: search.pageSize,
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
  const range = transferPeriodBounds(search.since, search.until);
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
