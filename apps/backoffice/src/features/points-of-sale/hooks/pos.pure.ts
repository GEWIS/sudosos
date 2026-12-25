import {
  activeOrgans,
  ApiError,
  POS_LIST_PAGE_SIZE,
  type CanCheck,
  type ContainerResponse,
  type PointOfSaleWithContainersResponse,
  type PointsOfSaleListParams,
  type RbacRelation,
  type SessionOrgan,
  type TransactionResponse,
  type UpdatePointOfSaleRequest,
  type UserResponse,
} from '@sudosos/api';
import { isGewisTheme, type GewisTheme } from '@sudosos/ui';
import { z } from 'zod';

export type PosListState = 'loading' | 'error' | 'loaded';
export type PosModeFilter = 'all' | 'self-service' | 'cashier';
export type PosDetailTab = 'overview' | 'associates' | 'transactions';

export interface PosSearch {
  q: string;
  owner?: number;
  mode: PosModeFilter;
  page: number;
  pageSize: number;
}

export interface PosDetailSearch {
  tab: PosDetailTab;
  tpage: number;
  transaction?: number;
  open: readonly number[];
}

export interface OrganOption {
  id: number;
  name: string;
}

export interface ContainerProduct {
  id: number;
  name: string;
  priceCents: number;
  image: string | null;
}

export type AttachedContainer = Pick<ContainerResponse, 'id' | 'name' | 'public' | 'owner'> & {
  products?: readonly ContainerProduct[];
};

export interface PosDraft {
  revision: number;
  name: string;
  useAuthentication: boolean;
  containers: readonly AttachedContainer[];
  cashierRoleIds: readonly number[];
  themeOverride: string | null;
}

export const POS_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

const MODES: readonly PosModeFilter[] = ['all', 'self-service', 'cashier'];
const TABS: readonly PosDetailTab[] = ['overview', 'associates', 'transactions'];
const ORGAN_LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

export function parsePositiveInt(value: unknown): number | undefined {
  const text = typeof value === 'number' ? String(value) : value;
  if (typeof text !== 'string' || !/^\d+$/.test(text)) return undefined;
  const parsed = Number(text);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : undefined;
}

export function parsePosSearch(raw: Record<string, unknown>): PosSearch {
  const pageSize = parsePositiveInt(raw.pageSize);
  return {
    q: typeof raw.q === 'string' || typeof raw.q === 'number' ? String(raw.q) : '',
    owner: parsePositiveInt(raw.owner),
    mode: MODES.find((mode) => mode === raw.mode) ?? 'all',
    page: parsePositiveInt(raw.page) ?? 1,
    pageSize: POS_PAGE_SIZE_OPTIONS.find((size) => size === pageSize) ?? POS_LIST_PAGE_SIZE,
  };
}

export function toPosSearchParams(search: PosSearch): Record<string, string> {
  const params: Record<string, string> = {};
  if (search.q.trim()) params.q = search.q;
  if (search.owner !== undefined) params.owner = String(search.owner);
  if (search.mode !== 'all') params.mode = search.mode;
  if (search.page > 1) params.page = String(search.page);
  if (search.pageSize !== POS_LIST_PAGE_SIZE) params.pageSize = String(search.pageSize);
  return params;
}

export function toPosListParams(search: PosSearch): PointsOfSaleListParams {
  return {
    page: search.page,
    pageSize: search.pageSize,
    name: search.q.trim() || undefined,
    ownerId: search.owner,
    useAuthentication: search.mode === 'all' ? undefined : search.mode === 'self-service',
  };
}

export function hasActivePosFilters(search: PosSearch): boolean {
  return search.q.trim().length > 0 || search.owner !== undefined || search.mode !== 'all';
}

function parseIds(value: unknown): number[] {
  const ids = String(value ?? '')
    .split(',')
    .map(parsePositiveInt)
    .filter((id) => id !== undefined);
  return [...new Set(ids)];
}

export function parsePosDetailSearch(raw: Record<string, unknown>): PosDetailSearch {
  return {
    tab: TABS.find((tab) => tab === raw.tab) ?? 'overview',
    tpage: parsePositiveInt(raw.tpage) ?? 1,
    transaction: parsePositiveInt(raw.transaction),
    open: parseIds(raw.open),
  };
}

export function toPosDetailSearchParams(search: PosDetailSearch): Record<string, string> {
  const params: Record<string, string> = {};
  if (search.tab !== 'overview') params.tab = search.tab;
  if (search.tab === 'transactions' && search.tpage > 1) params.tpage = String(search.tpage);
  if (search.tab === 'transactions' && search.transaction !== undefined) {
    params.transaction = String(search.transaction);
  }
  if (search.tab === 'overview' && search.open.length > 0) params.open = search.open.join(',');
  return params;
}

export function personName(person: {
  id: number;
  firstName?: string;
  lastName?: string;
  nickname?: string;
}): string {
  const nickname = person.nickname?.trim();
  const parts = [
    person.firstName?.trim(),
    nickname ? `"${nickname}"` : undefined,
    person.lastName?.trim(),
  ];
  return parts.filter(Boolean).join(' ') || `#${person.id}`;
}

export function canListOrgans(can: CanCheck): boolean {
  return ORGAN_LOOKUP_ATTRIBUTES.every((attribute) => can('get', 'all', 'User', attribute));
}

export function canListRoles(can: CanCheck): boolean {
  return can('get', 'all', 'Role', '*') || can('get', 'all', 'Roles', '*');
}

export function posRelation(
  ownerId: number,
  sessionUserId: number | undefined,
  sessionOrgans: readonly SessionOrgan[],
): RbacRelation {
  if (ownerId === sessionUserId) return 'own';
  return activeOrgans(sessionOrgans).some((organ) => organ.id === ownerId) ? 'organ' : 'all';
}

function toOrganOptions(
  organs: readonly { id: number; firstName?: string; lastName?: string }[],
): OrganOption[] {
  return organs
    .map((organ) => ({ id: organ.id, name: personName(organ) }))
    .sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
}

export function organFilterOptions(organs: readonly UserResponse[]): OrganOption[] {
  return toOrganOptions(organs.filter((organ) => !organ.deleted));
}

export function posOwnerOptions(
  can: CanCheck,
  organs: readonly UserResponse[] | undefined,
  sessionOrgans: readonly SessionOrgan[],
): OrganOption[] {
  const active = organs?.filter((organ) => organ.active && !organ.deleted);
  if (can('create', 'all', 'PointOfSale', '*') && active) return toOrganOptions(active);
  if (!can('create', 'organ', 'PointOfSale', '*')) return [];
  const memberships = activeOrgans(sessionOrgans);
  if (!active) return toOrganOptions(memberships);
  const memberIds = new Set(memberships.map((organ) => organ.id));
  return toOrganOptions(active.filter((organ) => memberIds.has(organ.id)));
}

export function sameIds(a: readonly number[], b: readonly number[]): boolean {
  const left = new Set(a);
  const right = new Set(b);
  return left.size === right.size && [...left].every((id) => right.has(id));
}

export function toggleId(ids: readonly number[], id: number): number[] {
  return ids.includes(id) ? ids.filter((entry) => entry !== id) : [...ids, id];
}

export function toggleContainer(
  containers: readonly AttachedContainer[],
  container: AttachedContainer,
): AttachedContainer[] {
  return containers.some((entry) => entry.id === container.id)
    ? containers.filter((entry) => entry.id !== container.id)
    : [...containers, container];
}

export function attachableTo(
  containers: readonly AttachedContainer[],
  ownerId: number,
): AttachedContainer[] {
  return containers.filter((container) => container.public || container.owner.id === ownerId);
}

export function shownTheme({ theme }: Pick<PointOfSaleWithContainersResponse, 'theme'>): GewisTheme {
  return isGewisTheme(theme) ? theme : 'sudosos-red';
}

export function automaticTheme(
  saved: Pick<PointOfSaleWithContainersResponse, 'theme' | 'themeOverride' | 'useAuthentication'>,
): GewisTheme | undefined {
  const showsOwnerTheme = saved.themeOverride === null && !saved.useAuthentication;
  return showsOwnerTheme ? shownTheme(saved) : undefined;
}

export function toPosDraft(pointOfSale: PointOfSaleWithContainersResponse): PosDraft {
  return {
    revision: pointOfSale.revision,
    name: pointOfSale.name,
    useAuthentication: pointOfSale.useAuthentication,
    containers: pointOfSale.containers.map((container) => ({
      id: container.id,
      name: container.name,
      public: container.public,
      owner: container.owner,
      products: container.products.map((product) => ({
        id: product.id,
        name: product.name,
        priceCents: product.priceInclVat.amount,
        image: product.image,
      })),
    })),
    cashierRoleIds: pointOfSale.cashierRoles.map((role) => role.id),
    themeOverride: pointOfSale.themeOverride,
  };
}

function containerIds(draft: PosDraft): number[] {
  return draft.containers.map((container) => container.id);
}

function cashierRolesChanged(draft: PosDraft, saved: PosDraft): boolean {
  return !draft.useAuthentication && !sameIds(draft.cashierRoleIds, saved.cashierRoleIds);
}

export function isPosDraftDirty(draft: PosDraft, saved: PosDraft): boolean {
  return (
    draft.name.trim() !== saved.name ||
    draft.useAuthentication !== saved.useAuthentication ||
    !sameIds(containerIds(draft), containerIds(saved)) ||
    cashierRolesChanged(draft, saved) ||
    draft.themeOverride !== saved.themeOverride
  );
}

export function toPosUpdate(draft: PosDraft, saved: PosDraft): UpdatePointOfSaleRequest {
  return {
    revision: draft.revision,
    name: draft.name.trim(),
    useAuthentication: draft.useAuthentication,
    containers: containerIds(draft),
    ...(cashierRolesChanged(draft, saved) ? { cashierRoleIds: [...draft.cashierRoleIds] } : {}),
    ...(draft.themeOverride !== saved.themeOverride
      ? { themeOverride: draft.themeOverride }
      : {}),
  };
}

export const posNameSchema = z
  .string()
  .trim()
  .min(1, 'nameRequired')
  .max(64, 'nameTooLong');

export const createPosSchema = z.object({
  ownerId: z.string().min(1, 'ownerRequired'),
  name: posNameSchema,
  useAuthentication: z.boolean(),
});

export type CreatePosValues = z.infer<typeof createPosSchema>;

export type PosErrorKey = 'gone' | 'rejected' | 'outdated' | 'forbidden' | 'failed';

export function posErrorKey(error: unknown): PosErrorKey {
  if (!(error instanceof ApiError)) return 'failed';
  if (error.status === 400) return 'rejected';
  if (error.status === 403) return 'forbidden';
  if (error.status === 404) return 'gone';
  if (error.status === 409) return 'outdated';
  return 'failed';
}

export function isUnavailable(error: unknown): boolean {
  return error instanceof ApiError && (error.status === 403 || error.status === 404);
}

export function toListState(query: { isError: boolean; isSuccess: boolean }): PosListState {
  if (query.isError) return 'error';
  return query.isSuccess ? 'loaded' : 'loading';
}

export interface SellerRevenue {
  seller: TransactionResponse['subTransactions'][number]['to'];
  cents: number;
}

export function revenuePerSeller(transaction: TransactionResponse): SellerRevenue[] {
  const revenue = new Map<number, SellerRevenue>();
  for (const { to, totalPriceInclVat } of transaction.subTransactions) {
    const cents = (revenue.get(to.id)?.cents ?? 0) + totalPriceInclVat.amount;
    revenue.set(to.id, { seller: to, cents });
  }
  return [...revenue.values()];
}

export function formatPosDateTime(iso: string, locale: string): string {
  return new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(
    new Date(iso),
  );
}
