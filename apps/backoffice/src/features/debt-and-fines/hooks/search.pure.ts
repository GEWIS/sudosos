import type { DebtorUserType } from '@sudosos/api';
import { DEBT_SCREEN_TABS, type DebtTab } from './access.pure';
import { isDay, parseId } from './debt.pure';

export const DEBT_PAGE_SIZES = [5, 10, 20, 50, 100] as const;
export type DebtPageSize = (typeof DEBT_PAGE_SIZES)[number];
const DEFAULT_PAGE_SIZE: DebtPageSize = 20;

export interface DebtSearch {
  tab: DebtTab | undefined;
  page: number;
  pageSize: DebtPageSize;
  sort: string | undefined;
  type: DebtorUserType | undefined;
  hasFine: boolean;
  hideSmall: boolean;
  name: string;
  from: string;
  till: string;
}

type DebtFilter = Exclude<keyof DebtSearch, 'tab' | 'page' | 'pageSize' | 'sort'>;

const ALL_TABS: readonly DebtTab[] = Object.values(DEBT_SCREEN_TABS).flat();

const TAB_FILTERS: Partial<Record<DebtTab, readonly DebtFilter[]>> = {
  debtors: ['type', 'hasFine', 'hideSmall', 'name'],
  history: ['name', 'from', 'till'],
  'handed-out': ['name'],
};

export function parseDebtSearch(raw: Record<string, unknown>): DebtSearch {
  const pageSize = parseId(raw.pageSize);
  return {
    tab: ALL_TABS.find((tab) => tab === raw.tab),
    page: parseId(raw.page) ?? 1,
    pageSize: DEBT_PAGE_SIZES.find((size) => size === pageSize) ?? DEFAULT_PAGE_SIZE,
    sort: typeof raw.sort === 'string' && /^-?[a-zA-Z]+$/.test(raw.sort) ? raw.sort : undefined,
    type: raw.type === 'MEMBER' || raw.type === 'LOCAL_USER' ? raw.type : undefined,
    hasFine: raw.hasFine === 'true',
    hideSmall: raw.hideSmall === 'true',
    name: typeof raw.name === 'string' ? raw.name : '',
    from: isDay(raw.from) ? raw.from : '',
    till: isDay(raw.till) ? raw.till : '',
  };
}

export function toDebtSearchParams(search: DebtSearch): Record<string, string> {
  const filters: Record<DebtFilter, string | undefined> = {
    type: search.type,
    hasFine: search.hasFine ? 'true' : undefined,
    hideSmall: search.hideSmall ? 'true' : undefined,
    name: search.name || undefined,
    from: search.from || undefined,
    till: search.till || undefined,
  };
  const params: Record<string, string> = {};
  if (search.tab) params.tab = search.tab;
  const relevant = search.tab
    ? (TAB_FILTERS[search.tab] ?? [])
    : (Object.keys(filters) as DebtFilter[]);
  for (const key of relevant) {
    const value = filters[key];
    if (value !== undefined) params[key] = value;
  }
  if (search.sort !== undefined) params.sort = search.sort;
  if (search.page > 1) params.page = String(search.page);
  if (search.pageSize !== DEFAULT_PAGE_SIZE) params.pageSize = String(search.pageSize);
  return params;
}

export function resolveDebtSearch(
  raw: Record<string, unknown>,
  tabs: readonly DebtTab[],
): DebtSearch {
  const search = parseDebtSearch(raw);
  return { ...search, tab: tabs.find((tab) => tab === search.tab) ?? tabs[0] };
}
