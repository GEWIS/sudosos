import type { DebtorUserType } from '@sudosos/api';
import { DEBT_TABS, type DebtTab } from './access.pure';
import { isDay, parseId } from './debt.pure';

export const DEBT_PAGE_SIZES = [5, 10, 20, 50, 100] as const;
export type DebtPageSize = (typeof DEBT_PAGE_SIZES)[number];
const DEFAULT_PAGE_SIZE: DebtPageSize = 20;

export interface DebtSearch {
  tab: DebtTab | undefined;
  page: number;
  pageSize: DebtPageSize;
  type: DebtorUserType | undefined;
  hasFine: boolean;
  hideSmall: boolean;
  roundsPage: number;
  inactivePage: number;
  reportsPage: number;
  name: string;
  sort: string | undefined;
  roundsSort: string | undefined;
  inactiveSort: string | undefined;
  reportsSort: string | undefined;
  from: string;
  till: string;
}

const TAB_FILTERS: Record<DebtTab, readonly (keyof DebtSearch)[]> = {
  fines: [
    'type',
    'hasFine',
    'hideSmall',
    'name',
    'sort',
    'roundsPage',
    'roundsSort',
    'reportsPage',
    'reportsSort',
  ],
  'write-offs': ['name', 'from', 'till', 'sort', 'inactivePage', 'inactiveSort'],
  'administrative-costs': ['name', 'sort', 'reportsPage', 'reportsSort'],
};

function parseSortParam(raw: unknown): string | undefined {
  return typeof raw === 'string' && /^-?[a-zA-Z]+$/.test(raw) ? raw : undefined;
}

export function parseDebtSearch(raw: Record<string, unknown>): DebtSearch {
  const pageSize = parseId(raw.pageSize);
  return {
    tab: DEBT_TABS.find((tab) => tab === raw.tab),
    page: parseId(raw.page) ?? 1,
    pageSize: DEBT_PAGE_SIZES.find((size) => size === pageSize) ?? DEFAULT_PAGE_SIZE,
    type: raw.type === 'MEMBER' || raw.type === 'LOCAL_USER' ? raw.type : undefined,
    hasFine: raw.hasFine === 'true',
    hideSmall: raw.hideSmall === 'true',
    roundsPage: parseId(raw.roundsPage) ?? 1,
    inactivePage: parseId(raw.inactivePage) ?? 1,
    reportsPage: parseId(raw.reportsPage) ?? 1,
    name: typeof raw.name === 'string' ? raw.name : '',
    sort: parseSortParam(raw.sort),
    roundsSort: parseSortParam(raw.roundsSort),
    inactiveSort: parseSortParam(raw.inactiveSort),
    reportsSort: parseSortParam(raw.reportsSort),
    from: isDay(raw.from) ? raw.from : '',
    till: isDay(raw.till) ? raw.till : '',
  };
}

export function toDebtSearchParams(search: DebtSearch): Record<string, string> {
  const filters: Partial<Record<keyof DebtSearch, string | undefined>> = {
    type: search.type,
    hasFine: search.hasFine ? 'true' : undefined,
    hideSmall: search.hideSmall ? 'true' : undefined,
    roundsPage: search.roundsPage > 1 ? String(search.roundsPage) : undefined,
    inactivePage: search.inactivePage > 1 ? String(search.inactivePage) : undefined,
    reportsPage: search.reportsPage > 1 ? String(search.reportsPage) : undefined,
    name: search.name || undefined,
    sort: search.sort,
    roundsSort: search.roundsSort,
    inactiveSort: search.inactiveSort,
    reportsSort: search.reportsSort,
    from: search.from || undefined,
    till: search.till || undefined,
  };
  const params: Record<string, string> = {};
  if (search.tab) params.tab = search.tab;
  const relevant = search.tab ? TAB_FILTERS[search.tab] : (Object.keys(filters) as never[]);
  for (const key of relevant) {
    const value = filters[key];
    if (value !== undefined) params[key] = value;
  }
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
