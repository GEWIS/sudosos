import type { AuditLogFilters } from '@sudosos/api';
import { amsterdamDayOf, dateRangeBounds, parseLocalDate, shiftLocalDate } from '../../../lib/period.pure';
import { actionsOfKinds, ALL_KINDS, type AuditAction, type AuditKind } from './kinds.pure';

export const AUTHORS = ['people', 'automatic'] as const;
export type Author = (typeof AUTHORS)[number];

export const PAGE_SIZES = [10, 25, 50, 100] as const;
export type PageSize = (typeof PAGE_SIZES)[number];
const DEFAULT_PAGE_SIZE: PageSize = 25;

const MAX_ENTITY_ID_LENGTH = 64;
const MAX_PAGE = 1_000_000;

export const PERIOD_PRESETS = [
  { key: 'today', days: 1 },
  { key: 'last7Days', days: 7 },
  { key: 'last30Days', days: 30 },
] as const;

export interface AuditLogSearch {
  since?: string;
  until?: string;
  by?: Author;
  actor?: number;
  kinds: readonly AuditKind[];
  actions: readonly AuditAction[];
  id?: string;
  open: readonly number[];
  page: number;
  pageSize: PageSize;
}

export const EMPTY_SEARCH: AuditLogSearch = {
  kinds: [],
  actions: [],
  open: [],
  page: 1,
  pageSize: DEFAULT_PAGE_SIZE,
};

function positiveInt(value: unknown): number | undefined {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d+$/.test(text)) return undefined;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

function listOf(value: unknown): readonly string[] {
  return (Array.isArray(value) ? value : [value])
    .filter((item) => typeof item === 'string' || typeof item === 'number')
    .flatMap((item) => String(item).split(','));
}

function parseEntityId(value: unknown): string | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined;
  const id = String(value).trim();
  return id.length > 0 && id.length <= MAX_ENTITY_ID_LENGTH ? id : undefined;
}

export function parseAuditLogSearch(raw: Record<string, unknown>): AuditLogSearch {
  const rawKinds = listOf(raw.kind);
  const rawActions = listOf(raw.action);
  const kinds = ALL_KINDS.filter((kind) => rawKinds.includes(kind));
  const page = positiveInt(raw.page) ?? 1;
  const pageSize = positiveInt(raw.pageSize);
  return {
    since: parseLocalDate(raw.since),
    until: parseLocalDate(raw.until),
    by: AUTHORS.find((author) => author === raw.by),
    actor: positiveInt(raw.actor),
    kinds,
    actions: actionsOfKinds(kinds).filter((action) => rawActions.includes(action)),
    id: kinds.length === 1 ? parseEntityId(raw.id) : undefined,
    open: [...new Set(listOf(raw.open).map(positiveInt))].filter((id) => id !== undefined),
    page: page <= MAX_PAGE ? page : 1,
    pageSize: PAGE_SIZES.find((size) => size === pageSize) ?? DEFAULT_PAGE_SIZE,
  };
}

export function toSearchParams(search: AuditLogSearch): Record<string, string> {
  const entries: [string, string | undefined][] = [
    ['since', search.since],
    ['until', search.until],
    ['by', search.by],
    ['actor', search.actor?.toString()],
    ['kind', search.kinds.join(',')],
    ['action', search.actions.join(',')],
    ['id', search.id],
    ['open', search.open.join(',')],
    ['page', search.page > 1 ? String(search.page) : undefined],
    ['pageSize', search.pageSize === DEFAULT_PAGE_SIZE ? undefined : String(search.pageSize)],
  ];
  return Object.fromEntries(entries.filter((entry): entry is [string, string] => !!entry[1]));
}

export function toAuditLogFilters(search: AuditLogSearch): AuditLogFilters {
  return {
    page: search.page,
    pageSize: search.pageSize,
    entityTypes: search.kinds,
    actions: search.actions,
    entityId: search.id,
    actorId: search.actor,
    automated: search.by === undefined ? undefined : search.by === 'automatic',
    ...dateRangeBounds(search.since, search.until),
  };
}

export type AuditLogFilterPatch = Partial<Omit<AuditLogSearch, 'open' | 'page' | 'pageSize'>>;

export function applyFilters(search: AuditLogSearch, patch: AuditLogFilterPatch): AuditLogSearch {
  const next = { ...search, ...patch, open: [], page: 1 };
  if (!patch.kinds) return next;
  const fitting = actionsOfKinds(patch.kinds);
  return { ...next, actions: next.actions.filter((action) => fitting.includes(action)), id: undefined };
}

export function hasActiveFilters(search: AuditLogSearch): boolean {
  return (
    search.since !== undefined ||
    search.until !== undefined ||
    search.by !== undefined ||
    search.actor !== undefined ||
    search.id !== undefined ||
    search.kinds.length > 0 ||
    search.actions.length > 0
  );
}

export function objectSearch(
  search: AuditLogSearch,
  kind: AuditKind,
  id: string,
): AuditLogSearch {
  return { ...EMPTY_SEARCH, pageSize: search.pageSize, kinds: [kind], id };
}

export function personSearch(search: AuditLogSearch, actor: number): AuditLogSearch {
  return { ...EMPTY_SEARCH, pageSize: search.pageSize, actor };
}

export function toggleOpen(search: AuditLogSearch, entryId: number): AuditLogSearch {
  return {
    ...search,
    open: search.open.includes(entryId)
      ? search.open.filter((id) => id !== entryId)
      : [...search.open, entryId],
  };
}

export function lastDays(days: number, now = new Date()): { since?: string; until?: string } {
  const until = amsterdamDayOf(now);
  return { since: until && shiftLocalDate(until, 1 - days), until };
}
