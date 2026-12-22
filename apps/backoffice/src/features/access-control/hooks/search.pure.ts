import type { RoleResponse } from '@sudosos/api';

export const ROLE_DETAIL_TABS = ['permissions', 'people'] as const;

export type RoleDetailTab = (typeof ROLE_DETAIL_TABS)[number];

export interface RolesListSearch {
  q: string;
}

export interface RoleDetailSearch {
  tab: RoleDetailTab;
  page: number;
}

function parsePositiveInt(value: unknown, fallback: number): number {
  if (typeof value === 'number' && Number.isSafeInteger(value) && value >= 1) return value;
  if (typeof value === 'string' && /^\d+$/.test(value)) {
    const parsed = Number(value);
    if (Number.isSafeInteger(parsed) && parsed >= 1) return parsed;
  }
  return fallback;
}

export function isRoleDetailTab(value: unknown): value is RoleDetailTab {
  return typeof value === 'string' && (ROLE_DETAIL_TABS as readonly string[]).includes(value);
}

export function parseRolesListSearch(raw: Record<string, unknown>): RolesListSearch {
  return { q: typeof raw.q === 'string' ? raw.q : '' };
}

export function toRolesListSearchParams(
  search: RolesListSearch,
): Record<string, string | undefined> {
  return { q: search.q.trim() ? search.q : undefined };
}

export function parseRoleDetailSearch(raw: Record<string, unknown>): RoleDetailSearch {
  return {
    tab: isRoleDetailTab(raw.tab) ? raw.tab : 'permissions',
    page: parsePositiveInt(raw.page, 1),
  };
}

export function toRoleDetailSearchParams(
  search: RoleDetailSearch,
): Record<string, string | undefined> {
  return {
    tab: search.tab === 'permissions' ? undefined : search.tab,
    page: search.page > 1 ? String(search.page) : undefined,
  };
}

export function parseRoleIdParam(raw: unknown): number | null {
  const parsed = parsePositiveInt(raw, 0);
  return parsed === 0 ? null : parsed;
}

const ROLE_NAME_ORDER = new Intl.Collator('en', { sensitivity: 'base', numeric: true });

export function filterRoles<TRole extends Pick<RoleResponse, 'name'>>(
  roles: readonly TRole[],
  query: string,
): TRole[] {
  const needle = query.trim().toLowerCase();
  return roles
    .filter((role) => role.name.toLowerCase().includes(needle))
    .sort((a, b) => ROLE_NAME_ORDER.compare(a.name, b.name));
}
