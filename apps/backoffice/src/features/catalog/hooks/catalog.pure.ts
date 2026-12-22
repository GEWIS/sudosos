import {
  activeOrgans,
  ApiError,
  CATALOG_PAGE_SIZE,
  type CanCheck,
  type ContainersListParams,
  type ProductCategoryResponse,
  type ProductsListParams,
  type RbacRelation,
  type SessionOrgan,
  type UserResponse,
  type VatGroupResponse,
} from '@sudosos/api';
import { z } from 'zod';

export type CatalogTab = 'products' | 'containers' | 'categories';

export type ProductFlagFilter = 'all' | 'featured' | 'preferred' | 'priceList' | 'alcohol';

export type ContainerVisibilityFilter = 'all' | 'public' | 'private';

export interface CatalogSearch {
  tab?: CatalogTab;
  q: string;
  owner?: number;
  category?: number;
  vat?: number;
  flag: ProductFlagFilter;
  visibility: ContainerVisibilityFilter;
  page: number;
  pageSize: number;
}

export interface CategoryTreeNode {
  category: ProductCategoryResponse;
  parentId: number | null;
  parentName: string | null;
  parentPath: string | null;
  depth: number;
  path: string;
  isRoot: boolean;
  isLeaf: boolean;
  ancestorIds: readonly number[];
}

export interface SelectableVatGroup {
  group: VatGroupResponse;
  isHiddenCurrent: boolean;
}

export interface OrganChoice {
  id: number;
  name: string;
  productSelfService: boolean;
}

export const CATALOG_PAGE_SIZE_OPTIONS = [20, 50, 100] as const;

export const MAX_PRODUCT_IMAGE_BYTES = 10 * 1024 * 1024;
export const MIN_PRODUCT_IMAGE_DIMENSION = 64;
export const PRODUCT_IMAGE_RATIO_MIN = 0.8;
export const PRODUCT_IMAGE_RATIO_MAX = 1.2;

export const ALLOWED_PRODUCT_IMAGE_MIMES: readonly string[] = [
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
];

const VALID_TABS: readonly CatalogTab[] = ['products', 'containers', 'categories'];
const VALID_FLAGS: readonly ProductFlagFilter[] = [
  'all',
  'featured',
  'preferred',
  'priceList',
  'alcohol',
];
const VALID_VISIBILITIES: readonly ContainerVisibilityFilter[] = ['all', 'public', 'private'];

function parsePositiveInt(value: unknown): number | undefined {
  if (typeof value === 'number' && Number.isInteger(value) && value > 0) return value;
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    if (parsed > 0) return parsed;
  }
  return undefined;
}

function parsePageSize(value: unknown): number {
  const parsed = parsePositiveInt(value);
  if (parsed && (CATALOG_PAGE_SIZE_OPTIONS as readonly number[]).includes(parsed)) {
    return parsed;
  }
  return CATALOG_PAGE_SIZE;
}

export function parseCatalogSearch(raw: Record<string, unknown>): CatalogSearch {
  const tab =
    typeof raw.tab === 'string' && VALID_TABS.includes(raw.tab as CatalogTab)
      ? (raw.tab as CatalogTab)
      : undefined;
  const q = typeof raw.q === 'string' ? raw.q : '';
  const owner = parsePositiveInt(raw.owner);
  const category = parsePositiveInt(raw.category);
  const vat = parsePositiveInt(raw.vat);
  const flag =
    typeof raw.flag === 'string' && VALID_FLAGS.includes(raw.flag as ProductFlagFilter)
      ? (raw.flag as ProductFlagFilter)
      : 'all';
  const visibility =
    typeof raw.visibility === 'string' &&
    VALID_VISIBILITIES.includes(raw.visibility as ContainerVisibilityFilter)
      ? (raw.visibility as ContainerVisibilityFilter)
      : 'all';
  const page = parsePositiveInt(raw.page) ?? 1;
  const pageSize = parsePageSize(raw.pageSize);
  return { tab, q, owner, category, vat, flag, visibility, page, pageSize };
}

export function toCatalogSearchParams(search: CatalogSearch): Record<string, string> {
  const params: Record<string, string> = {};
  if (search.tab) params.tab = search.tab;
  if (search.q.trim()) params.q = search.q;
  if (search.owner !== undefined) params.owner = String(search.owner);
  if (search.category !== undefined) params.category = String(search.category);
  if (search.vat !== undefined) params.vat = String(search.vat);
  if (search.flag !== 'all') params.flag = search.flag;
  if (search.visibility !== 'all') params.visibility = search.visibility;
  if (search.page > 1) params.page = String(search.page);
  if (search.pageSize !== CATALOG_PAGE_SIZE) params.pageSize = String(search.pageSize);
  return params;
}

export function availableCatalogTabs(can: CanCheck): CatalogTab[] {
  const tabs: CatalogTab[] = [];
  if (can('get', 'all', 'Container', '*')) tabs.push('containers');
  if (can('get', 'all', 'Product', '*')) tabs.push('products');
  if (can('get', 'all', 'ProductCategory', '*')) tabs.push('categories');
  return tabs;
}

export function resolveCatalogTab(
  requested: CatalogTab | undefined,
  tabs: readonly CatalogTab[],
): CatalogTab | null {
  if (tabs.length === 0) return null;
  if (requested && tabs.includes(requested)) return requested;
  return tabs[0] ?? null;
}

export function toProductsListParams(search: CatalogSearch): ProductsListParams {
  return {
    page: search.page,
    pageSize: search.pageSize,
    productName: search.q.trim() || undefined,
    ownerId: search.owner,
    categoryId: search.category,
    vatGroupId: search.vat,
    featured: search.flag === 'featured' ? true : undefined,
    preferred: search.flag === 'preferred' ? true : undefined,
    priceList: search.flag === 'priceList' ? true : undefined,
    alcoholic: search.flag === 'alcohol' ? true : undefined,
  };
}

export function toContainersListParams(search: CatalogSearch): ContainersListParams {
  return {
    page: search.page,
    pageSize: search.pageSize,
    containerName: search.q.trim() || undefined,
    ownerId: search.owner,
    isPublic:
      search.visibility === 'public'
        ? true
        : search.visibility === 'private'
          ? false
          : undefined,
  };
}

export function hasActiveProductFilters(search: CatalogSearch): boolean {
  return (
    search.q.trim().length > 0 ||
    search.owner !== undefined ||
    search.category !== undefined ||
    search.vat !== undefined ||
    search.flag !== 'all'
  );
}

export function hasActiveContainerFilters(search: CatalogSearch): boolean {
  return (
    search.q.trim().length > 0 ||
    search.owner !== undefined ||
    search.visibility !== 'all'
  );
}

export function organDisplayName(organ: {
  id: number;
  firstName?: string;
  lastName?: string;
}): string {
  const full = [organ.firstName?.trim(), organ.lastName?.trim()].filter(Boolean).join(' ');
  return full || `#${organ.id}`;
}

export function resolveMemberOrgans(
  sessionOrgans: readonly SessionOrgan[],
  liveOrgans: readonly UserResponse[] | undefined,
): OrganChoice[] {
  const liveById = new Map<number, UserResponse>();
  if (liveOrgans) {
    for (const organ of liveOrgans) {
      if (!organ.deleted) {
        liveById.set(organ.id, organ);
      }
    }
  }
  return activeOrgans(sessionOrgans)
    .map((sessionOrgan) => {
      const live = liveById.get(sessionOrgan.id);
      return {
        id: sessionOrgan.id,
        name: organDisplayName(live ?? sessionOrgan),
        productSelfService: live
          ? live.productSelfService === true
          : sessionOrgan.productSelfService === true,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

export function resolveWritableOrgans(
  canCreateAll: boolean,
  canCreateOrgan: boolean,
  liveOrgans: readonly UserResponse[] | undefined,
  memberOrgans: readonly OrganChoice[],
): OrganChoice[] {
  if (canCreateAll && liveOrgans) {
    return liveOrgans
      .filter((organ) => !organ.deleted)
      .map((organ) => ({
        id: organ.id,
        name: organDisplayName(organ),
        productSelfService: organ.productSelfService === true,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }
  if (canCreateOrgan) {
    return memberOrgans.filter((organ) => organ.productSelfService);
  }
  return [];
}

export const USER_LOOKUP_ATTRIBUTES = ['id', 'firstName', 'lastName'] as const;

export function catalogItemRelation(
  ownerId: number,
  sessionUserId: number | undefined,
  memberOrgans: readonly OrganChoice[],
): RbacRelation {
  if (sessionUserId !== undefined && ownerId === sessionUserId) {
    return 'own';
  }
  const memberOrgan = memberOrgans.find((organ) => organ.id === ownerId);
  if (memberOrgan?.productSelfService) {
    return 'organ';
  }
  return 'all';
}

export function isLockedMemberOrgan(
  ownerId: number,
  memberOrgans: readonly OrganChoice[],
): boolean {
  const memberOrgan = memberOrgans.find((organ) => organ.id === ownerId);
  return memberOrgan !== undefined && !memberOrgan.productSelfService;
}

export function computePriceExclVatCents(priceInclVatCents: number, vatPercentage: number): number {
  if (!Number.isFinite(priceInclVatCents) || priceInclVatCents < 0) return 0;
  if (!Number.isFinite(vatPercentage) || vatPercentage <= 0) return Math.round(priceInclVatCents);
  return Math.round(priceInclVatCents / (1 + vatPercentage / 100));
}

export function parseEuroToCents(raw: string): number | null {
  const normalized = raw.trim().replace(',', '.');
  if (!/^\d+(?:\.\d{1,2})?$/.test(normalized)) return null;
  const parsed = Number.parseFloat(normalized);
  if (!Number.isFinite(parsed) || parsed < 0) return null;
  return Math.round(parsed * 100);
}

export function formatCentsForInput(cents: number): string {
  return (cents / 100).toFixed(2);
}

export function selectableVatGroups(
  vatGroups: readonly VatGroupResponse[],
  currentVatId?: number,
): SelectableVatGroup[] {
  const result: SelectableVatGroup[] = [];
  for (const group of vatGroups) {
    if (group.deleted) continue;
    if (group.hidden) {
      if (currentVatId !== undefined && group.id === currentVatId) {
        result.push({ group, isHiddenCurrent: true });
      }
      continue;
    }
    result.push({ group, isHiddenCurrent: false });
  }
  return result.sort((a, b) => a.group.percentage - b.group.percentage || a.group.id - b.group.id);
}

export function suggestVatGroupId(
  vatGroups: readonly VatGroupResponse[],
  alcoholPercentage: number,
): string {
  const visible = selectableVatGroups(vatGroups).map((entry) => entry.group);
  if (visible.length === 0) return '';
  if (alcoholPercentage > 0) {
    const exactHigh = visible.find((group) => group.percentage === 21);
    const chosen = exactHigh ?? visible[visible.length - 1];
    return chosen ? String(chosen.id) : '';
  }
  const exactLow = visible.find((group) => group.percentage === 9);
  const firstNonZero = visible.find((group) => group.percentage > 0);
  const chosen = exactLow ?? firstNonZero ?? visible[0];
  return chosen ? String(chosen.id) : '';
}

export function buildCategoryTree(
  categories: readonly ProductCategoryResponse[],
): CategoryTreeNode[] {
  const byId = new Map<number, ProductCategoryResponse>();
  const childrenByParent = new Map<number | null, ProductCategoryResponse[]>();

  for (const category of categories) {
    byId.set(category.id, category);
  }

  for (const category of categories) {
    const rawParentId = category.parent?.id ?? null;
    const parentId = rawParentId !== null && byId.has(rawParentId) ? rawParentId : null;
    const siblings = childrenByParent.get(parentId) ?? [];
    siblings.push(category);
    childrenByParent.set(parentId, siblings);
  }

  for (const siblings of childrenByParent.values()) {
    siblings.sort((a, b) => a.name.localeCompare(b.name) || a.id - b.id);
  }

  const ordered: CategoryTreeNode[] = [];
  const visited = new Set<number>();

  function visit(
    category: ProductCategoryResponse,
    depth: number,
    ancestors: readonly number[],
    ancestorNames: readonly string[],
  ) {
    if (visited.has(category.id)) return;
    visited.add(category.id);

    const children = childrenByParent.get(category.id) ?? [];
    const parentId = ancestors.at(-1) ?? null;
    const parentName = ancestorNames.at(-1) ?? null;
    const pathNames = [...ancestorNames, category.name];

    ordered.push({
      category,
      parentId,
      parentName,
      parentPath: ancestorNames.length > 0 ? ancestorNames.join(' > ') : null,
      depth,
      path: pathNames.join(' / '),
      isRoot: depth === 0,
      isLeaf: children.length === 0,
      ancestorIds: ancestors,
    });

    for (const child of children) {
      visit(child, depth + 1, [...ancestors, category.id], pathNames);
    }
  }

  for (const root of childrenByParent.get(null) ?? []) {
    visit(root, 0, [], []);
  }

  for (const category of categories) {
    if (!visited.has(category.id)) {
      visit(category, 0, [], []);
    }
  }

  return ordered;
}

export function selectableParentCategories(
  tree: readonly CategoryTreeNode[],
  excludeCategoryId?: number,
): CategoryTreeNode[] {
  if (excludeCategoryId === undefined) return [...tree];
  return tree.filter(
    (node) =>
      node.category.id !== excludeCategoryId && !node.ancestorIds.includes(excludeCategoryId),
  );
}

export function filterCategoryTree(
  tree: readonly CategoryTreeNode[],
  query: string,
): CategoryTreeNode[] {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...tree];
  return tree.filter(
    (node) =>
      node.category.name.toLowerCase().includes(needle) ||
      node.path.toLowerCase().includes(needle),
  );
}

export type ImageValidationError =
  | 'unsupportedType'
  | 'tooLarge'
  | 'tooSmall'
  | 'badAspectRatio'
  | 'unreadable';

export function validateProductImageFile(file: {
  size: number;
  type: string;
}): ImageValidationError | null {
  if (file.type && !ALLOWED_PRODUCT_IMAGE_MIMES.includes(file.type)) {
    return 'unsupportedType';
  }
  if (file.size <= 0 || file.size > MAX_PRODUCT_IMAGE_BYTES) {
    return 'tooLarge';
  }
  return null;
}

export function validateProductImageDimensions(
  width: number,
  height: number,
): ImageValidationError | null {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 'unreadable';
  }
  if (width < MIN_PRODUCT_IMAGE_DIMENSION || height < MIN_PRODUCT_IMAGE_DIMENSION) {
    return 'tooSmall';
  }
  const ratio = width / height;
  if (ratio < PRODUCT_IMAGE_RATIO_MIN || ratio > PRODUCT_IMAGE_RATIO_MAX) {
    return 'badAspectRatio';
  }
  return null;
}

export const createProductSchema = z.object({
  ownerId: z.string().min(1, 'ownerRequired'),
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, 'nameRequired').max(64, 'nameTooLong')),
  priceEuros: z
    .string()
    .refine((value) => parseEuroToCents(value) !== null, { message: 'priceInvalid' }),
  vatId: z.string().min(1, 'vatRequired'),
  categoryId: z.string().min(1, 'categoryRequired'),
  alcoholPercentage: z
    .string()
    .transform((value) => value.trim().replace(',', '.'))
    .refine(
      (value) => {
        if (value === '') return true;
        if (!/^\d+(?:\.\d{1,2})?$/.test(value)) return false;
        const parsed = Number.parseFloat(value);
        return Number.isFinite(parsed) && parsed >= 0 && parsed <= 100;
      },
      { message: 'alcoholInvalid' },
    ),
  featured: z.boolean(),
  preferred: z.boolean(),
  priceList: z.boolean(),
});

export type CreateProductFormValues = z.infer<typeof createProductSchema>;

export const editProductSchema = createProductSchema.omit({ ownerId: true });

export type EditProductFormValues = z.infer<typeof editProductSchema>;

export const createContainerSchema = z.object({
  ownerId: z.string().min(1, 'ownerRequired'),
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, 'nameRequired').max(64, 'nameTooLong')),
  isPublic: z.boolean(),
});

export type CreateContainerFormValues = z.infer<typeof createContainerSchema>;

export const editContainerSchema = createContainerSchema.omit({ ownerId: true });

export type EditContainerFormValues = z.infer<typeof editContainerSchema>;

export const categoryFormSchema = z.object({
  name: z
    .string()
    .transform((value) => value.trim())
    .pipe(z.string().min(1, 'nameRequired').max(64, 'nameTooLong')),
  parentCategoryId: z.string(),
});

export type CategoryFormValues = z.infer<typeof categoryFormSchema>;

export function parseAlcoholInput(raw: string): number {
  const normalized = raw.trim().replace(',', '.');
  if (normalized === '') return 0;
  const parsed = Number.parseFloat(normalized);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function sameNumberSet(a: readonly number[], b: readonly number[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort((x, y) => x - y);
  const sortedB = [...b].sort((x, y) => x - y);
  return sortedA.every((value, index) => value === sortedB[index]);
}

export type CategoryDeleteErrorKey = 'hasChildren' | 'inUse' | 'notFound' | 'failed';

export function categoryDeleteErrorKey(error: unknown): CategoryDeleteErrorKey {
  if (
    error instanceof ApiError &&
    typeof error.details === 'object' &&
    error.details !== null &&
    'code' in error.details &&
    typeof error.details.code === 'string'
  ) {
    if (error.details.code === 'PRODUCT_CATEGORY_HAS_CHILDREN') return 'hasChildren';
    if (error.details.code === 'PRODUCT_CATEGORY_IN_USE') return 'inUse';
    if (error.details.code === 'PRODUCT_CATEGORY_NOT_FOUND') return 'notFound';
  }
  return 'failed';
}

export function catalogErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message;
  }
  return fallback;
}

export function formatCatalogDate(
  iso: string | undefined,
  locale: string,
  withTime = false,
): string {
  if (!iso) return '-';
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return '-';
  return new Intl.DateTimeFormat(
    locale,
    withTime
      ? { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }
      : { year: 'numeric', month: 'short', day: 'numeric' },
  ).format(parsed);
}

export function mostUsedCategoryId(
  products: readonly { category: { id: number } }[],
): number | undefined {
  const counts = new Map<number, number>();
  for (const { category } of products) {
    counts.set(category.id, (counts.get(category.id) ?? 0) + 1);
  }
  return [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
}

export function countActiveContainerFilters(
  search: Pick<CatalogSearch, 'owner' | 'visibility'>,
): number {
  return (search.owner !== undefined ? 1 : 0) + (search.visibility !== 'all' ? 1 : 0);
}
