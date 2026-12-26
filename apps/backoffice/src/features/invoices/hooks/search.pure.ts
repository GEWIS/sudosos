import type { InvoicesListParams, InvoiceState } from '@sudosos/api';
import { dayStartIso, isDay, tillDayToExclusiveIso } from './days.pure';
import {
  DEFAULT_TABLE_PAGE_SIZE,
  parseTablePageSize,
  type TablePageSize,
} from '../../../lib/table-search.pure';

const INVOICE_STATES: readonly InvoiceState[] = ['CREATED', 'SENT', 'PAID', 'DELETED'];
export type InvoicesDirectoryTab = 'all' | 'todo';

export interface InvoicesSearch {
  tab: InvoicesDirectoryTab;
  q: string;
  state: InvoiceState | '';
  toId?: number;
  from: string;
  till: string;
  page: number;
  pageSize: TablePageSize;
}

export type InvoiceCreateFrom = 'todo';

export interface InvoiceCreateSearch {
  recipientId?: number;
  from?: InvoiceCreateFrom;
}

export type InvoiceDetailTab = 'overview' | 'entries';

export interface InvoiceDetailSearch {
  tab: InvoiceDetailTab;
}

function parsePositiveInt(value: unknown): number | undefined {
  const parsed = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  return typeof parsed === 'number' && Number.isSafeInteger(parsed) && parsed >= 1
    ? parsed
    : undefined;
}

function parseDay(value: unknown): string {
  return isDay(value) ? value : '';
}

export function parseInvoicesSearch(raw: Record<string, unknown>): InvoicesSearch {
  return {
    tab: raw.tab === 'todo' ? 'todo' : 'all',
    q: typeof raw.q === 'string' ? raw.q : '',
    state: INVOICE_STATES.find((state) => state === raw.state) ?? '',
    toId: parsePositiveInt(raw.toId),
    from: parseDay(raw.from),
    till: parseDay(raw.till),
    page: parsePositiveInt(raw.page) ?? 1,
    pageSize: parseTablePageSize(raw.pageSize),
  };
}

export function toInvoicesSearchParams(
  search: InvoicesSearch,
): Record<string, string | undefined> {
  return {
    tab: search.tab === 'todo' ? 'todo' : undefined,
    q: search.q.trim() ? search.q : undefined,
    state: search.state || undefined,
    toId: search.toId === undefined ? undefined : String(search.toId),
    from: search.from || undefined,
    till: search.till || undefined,
    page: search.page > 1 ? String(search.page) : undefined,
    pageSize: search.pageSize === DEFAULT_TABLE_PAGE_SIZE ? undefined : String(search.pageSize),
  };
}

export function parseInvoiceCreateSearch(raw: Record<string, unknown>): InvoiceCreateSearch {
  const recipientId = parsePositiveInt(raw.recipientId);
  const from = raw.from === 'todo' ? 'todo' : undefined;
  return {
    ...(recipientId !== undefined ? { recipientId } : {}),
    ...(from !== undefined ? { from } : {}),
  };
}

export function toInvoiceCreateSearchParams(
  search: InvoiceCreateSearch,
): Record<string, string | undefined> {
  return {
    recipientId: search.recipientId === undefined ? undefined : String(search.recipientId),
    from: search.from,
  };
}

export function toInvoicesListParams(search: InvoicesSearch): InvoicesListParams {
  return {
    page: search.page,
    pageSize: search.pageSize,
    search: search.q.trim() || undefined,
    status: search.state || undefined,
    toId: search.toId,
    fromDate: search.from ? dayStartIso(search.from) : undefined,
    tillDate: search.till ? tillDayToExclusiveIso(search.till) : undefined,
  };
}

export function hasActiveInvoiceFilters(search: InvoicesSearch): boolean {
  return (
    search.q.trim() !== '' ||
    search.state !== '' ||
    search.toId !== undefined ||
    search.from !== '' ||
    search.till !== ''
  );
}

export function parseInvoiceDetailSearch(raw: Record<string, unknown>): InvoiceDetailSearch {
  return { tab: raw.tab === 'entries' ? 'entries' : 'overview' };
}

export function toInvoiceDetailSearchParams(
  search: InvoiceDetailSearch,
): Record<string, string | undefined> {
  return { tab: search.tab === 'overview' ? undefined : search.tab };
}

export function parseInvoiceId(raw: unknown): number | null {
  return parsePositiveInt(raw) ?? null;
}
