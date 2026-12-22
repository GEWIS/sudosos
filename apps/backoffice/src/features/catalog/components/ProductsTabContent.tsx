import type {
  ProductCategoryResponse,
  ProductResponse,
  VatGroupResponse,
} from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Input,
  Label,
  Money,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronRight, Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { productImageUrl } from '../../../lib/product-image.pure';
import {
  buildCategoryTree,
  CATALOG_PAGE_SIZE_OPTIONS,
  hasActiveProductFilters,
  organDisplayName,
  type CatalogSearch,
  type OrganChoice,
  type ProductFlagFilter,
} from '../hooks/catalog.pure';
import { CategorySelect } from './CategorySelect';

export type CatalogListState = 'loading' | 'error' | 'loaded';

export interface ProductsTabContentProps {
  state: CatalogListState;
  products: readonly ProductResponse[];
  totalCount: number;
  search: CatalogSearch;
  organs: readonly OrganChoice[];
  categories: readonly ProductCategoryResponse[];
  vatGroups: readonly VatGroupResponse[];
  showOwnerFilter: boolean;
  showCategoryFilter: boolean;
  onSearchChange: (patch: Partial<CatalogSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onSelectProduct?: (productId: number) => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const ALL_VALUE = '__all__';

function productInitial(name: string): string {
  return name.trim().charAt(0).toUpperCase() || '?';
}

export function ProductsTabContent({
  state,
  products,
  totalCount,
  search,
  organs,
  categories,
  vatGroups,
  showOwnerFilter,
  showCategoryFilter,
  onSearchChange,
  onClearFilters,
  onRetry,
  onSelectProduct,
}: ProductsTabContentProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const id = useId();
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const showClear = hasActiveProductFilters(search);
  const categoryTree = buildCategoryTree(categories);
  const vatById = new Map<number, VatGroupResponse>(vatGroups.map((group) => [group.id, group]));

  const productsRootState = breadcrumbLinkState([
    { label: t('catalog.breadcrumb'), to: '/catalog', search: { tab: 'products' } },
  ]);

  function handleSelectProduct(productId: number) {
    if (onSelectProduct) {
      onSelectProduct(productId);
      return;
    }
    void navigate({
      to: '/catalog/products/$productId',
      params: { productId: String(productId) },
      state: productsRootState,
    });
  }

  const columns: ColumnDef<ProductResponse>[] = [
    {
      id: 'name',
      header: t('catalog.products.columns.name'),
      cell: ({ row }) => {
        const product = row.original;
        const src = productImageUrl(product.image);
        const flags: string[] = [];
        if (product.featured) flags.push(t('catalog.products.badges.featured'));
        if (product.preferred) flags.push(t('catalog.products.badges.preferred'));
        if (product.priceList) flags.push(t('catalog.products.badges.priceList'));

        return (
          <div className="flex min-w-0 items-center gap-3">
            {src ? (
              <img
                alt={t('catalog.products.image.alt', { name: product.name })}
                className="size-8 shrink-0 rounded-md object-cover"
                src={src}
              />
            ) : (
              <span
                aria-hidden="true"
                className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-muted/60 text-xs font-medium text-muted-foreground"
              >
                {productInitial(product.name)}
              </span>
            )}
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <Link
                  className="truncate font-medium text-foreground underline-offset-4 transition-colors duration-100 group-hover:text-accent-text hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
                  onClick={(event) => {
                    if (!onSelectProduct) return;
                    if (
                      event.metaKey ||
                      event.ctrlKey ||
                      event.shiftKey ||
                      event.altKey ||
                      event.button !== 0
                    ) {
                      return;
                    }
                    event.preventDefault();
                    onSelectProduct(product.id);
                  }}
                  params={{ productId: String(product.id) }}
                  state={productsRootState}
                  to="/catalog/products/$productId"
                >
                  {product.name}
                </Link>
                {product.alcoholPercentage > 0 ? (
                  <Badge className="shrink-0 px-2 py-0 text-[11px] leading-4" variant="warning">
                    {t('catalog.products.badges.alcohol')}
                  </Badge>
                ) : null}
              </div>
              {flags.length > 0 ? (
                <p className="truncate text-xs text-muted-foreground">{flags.join(' / ')}</p>
              ) : null}
            </div>
          </div>
        );
      },
    },
    {
      id: 'owner',
      header: t('catalog.products.columns.owner'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {organDisplayName(row.original.owner)}
        </span>
      ),
    },
    {
      id: 'category',
      header: t('catalog.products.columns.category'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {row.original.category.name}
        </span>
      ),
    },
    {
      id: 'vat',
      header: t('catalog.products.columns.vat'),
      cell: ({ row }) => {
        const vat = vatById.get(row.original.vat.id);
        return (
          <span className="whitespace-nowrap tabular-nums text-muted-foreground">
            {vat ? `${vat.name} (${vat.percentage}%)` : `${row.original.vat.percentage}%`}
          </span>
        );
      },
    },
    {
      id: 'price',
      header: () => (
        <span className="block text-right">{t('catalog.products.columns.priceInclVat')}</span>
      ),
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-2">
          <Money
            cents={row.original.priceInclVat.amount}
            className="whitespace-nowrap font-medium"
            locale={i18n.language}
          />
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/50 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none motion-reduce:transform-none"
          />
        </div>
      ),
    },
  ];

  const filterGridClass =
    showOwnerFilter && showCategoryFilter
      ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.35fr)_minmax(0,0.9fr)_minmax(0,1.1fr)_minmax(0,1.2fr)_minmax(0,0.95fr)_auto] lg:items-end'
      : showOwnerFilter || showCategoryFilter
        ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:items-end'
        : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1.15fr)_minmax(0,1fr)_auto] lg:items-end';

  const from = totalCount === 0 ? 0 : (search.page - 1) * search.pageSize + 1;
  const to = Math.min(totalCount, search.page * search.pageSize);

  return (
    <>
      <Card className="shrink-0" data-testid="catalog-products-filters">
        <CardContent className="p-4">
          <div className={filterGridClass}>
            <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
              <Label htmlFor={`${id}-search`}>{t('catalog.products.searchLabel')}</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  className="pl-9"
                  id={`${id}-search`}
                  onChange={(event) => onSearchChange({ q: event.target.value, page: 1 })}
                  placeholder={t('catalog.products.searchPlaceholder')}
                  type="search"
                  value={search.q}
                />
              </div>
            </div>

            {showOwnerFilter ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-owner`} id={`${id}-owner-label`}>
                  {t('catalog.products.ownerLabel')}
                </Label>
                <Select
                  onValueChange={(value) =>
                    onSearchChange({
                      owner: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                      page: 1,
                    })
                  }
                  value={search.owner !== undefined ? String(search.owner) : ALL_VALUE}
                >
                  <SelectTrigger aria-labelledby={`${id}-owner-label`} id={`${id}-owner`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_VALUE}>{t('catalog.products.allOwners')}</SelectItem>
                    {organs.map((organ) => (
                      <SelectItem key={organ.id} value={String(organ.id)}>
                        {organ.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            {showCategoryFilter ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-category`} id={`${id}-category-label`}>
                  {t('catalog.products.categoryLabel')}
                </Label>
                <CategorySelect
                  ariaLabelledBy={`${id}-category-label`}
                  extraOption={{ value: ALL_VALUE, label: t('catalog.products.allCategories') }}
                  id={`${id}-category`}
                  nodes={categoryTree}
                  onValueChange={(value) =>
                    onSearchChange({
                      category: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                      page: 1,
                    })
                  }
                  showParentCaption={false}
                  value={search.category !== undefined ? String(search.category) : ALL_VALUE}
                />
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-vat`} id={`${id}-vat-label`}>
                {t('catalog.products.vatLabel')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    vat: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                    page: 1,
                  })
                }
                value={search.vat !== undefined ? String(search.vat) : ALL_VALUE}
              >
                <SelectTrigger aria-labelledby={`${id}-vat-label`} id={`${id}-vat`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={ALL_VALUE}>{t('catalog.products.allVatGroups')}</SelectItem>
                  {vatGroups
                    .filter((group) => !group.deleted)
                    .map((group) => (
                      <SelectItem key={group.id} value={String(group.id)}>
                        {group.name} ({group.percentage}%)
                      </SelectItem>
                    ))}
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-flag`} id={`${id}-flag-label`}>
                {t('catalog.products.flagLabel')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ flag: value as ProductFlagFilter, page: 1 })
                }
                value={search.flag}
              >
                <SelectTrigger aria-labelledby={`${id}-flag-label`} id={`${id}-flag`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('catalog.products.flags.all')}</SelectItem>
                  <SelectItem value="featured">{t('catalog.products.flags.featured')}</SelectItem>
                  <SelectItem value="preferred">{t('catalog.products.flags.preferred')}</SelectItem>
                  <SelectItem value="priceList">{t('catalog.products.flags.priceList')}</SelectItem>
                  <SelectItem value="alcohol">{t('catalog.products.flags.alcohol')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex h-10 items-center justify-end sm:col-span-2 lg:col-span-1">
              <Button
                className={
                  showClear
                    ? 'shrink-0 whitespace-nowrap'
                    : 'shrink-0 whitespace-nowrap border border-transparent'
                }
                disabled={!showClear}
                onClick={onClearFilters}
                size="sm"
                type="button"
                variant={showClear ? 'outline' : 'ghost'}
              >
                {t('catalog.actions.clearFilters')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card
        className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
        data-testid="catalog-products-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div
            className="min-h-0 overflow-auto lg:flex-1"
            data-testid="catalog-products-body"
          >
            {state === 'loading' ? (
              <div aria-busy="true" className="w-full" data-testid="catalog-products-loading-table">
                <table className="w-full caption-bottom text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                    <tr>
                      <th className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.products.columns.name')}
                      </th>
                      <th className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.products.columns.owner')}
                      </th>
                      <th className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.products.columns.category')}
                      </th>
                      <th className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.products.columns.vat')}
                      </th>
                      <th className="h-9 whitespace-nowrap px-4 text-right align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.products.columns.priceInclVat')}
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {SKELETON_ROWS.map((rowIndex) => (
                      <tr key={rowIndex}>
                        <td className="px-4 py-2.5 align-middle">
                          <div className="flex items-center gap-3">
                            <Skeleton className="size-8 shrink-0 rounded-md" />
                            <Skeleton className="h-5 w-36" />
                          </div>
                        </td>
                        <td className="px-4 py-2.5 align-middle">
                          <Skeleton className="h-5 w-20" />
                        </td>
                        <td className="px-4 py-2.5 align-middle">
                          <Skeleton className="h-5 w-24" />
                        </td>
                        <td className="px-4 py-2.5 align-middle">
                          <Skeleton className="h-5 w-20" />
                        </td>
                        <td className="px-4 py-2.5 align-middle">
                          <div className="flex justify-end">
                            <Skeleton className="h-5 w-16" />
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : state === 'error' ? (
              <div
                className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6"
                data-testid="catalog-products-error"
              >
                <Alert
                  className="w-full"
                  title={t('catalog.products.errorTitle')}
                  variant="destructive"
                >
                  {t('catalog.products.errorDescription')}
                </Alert>
                <Button onClick={onRetry} size="sm" type="button" variant="outline">
                  {t('catalog.actions.retry')}
                </Button>
              </div>
            ) : products.length === 0 ? (
              <div className="flex h-full min-h-56 items-center justify-center p-6">
                <EmptyState
                  action={
                    showClear ? (
                      <Button onClick={onClearFilters} size="sm" type="button" variant="outline">
                        {t('catalog.actions.clearFilters')}
                      </Button>
                    ) : undefined
                  }
                  description={t('catalog.products.emptyDescription')}
                  title={t('catalog.products.emptyTitle')}
                />
              </div>
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columns={columns}
                data={[...products]}
                dense
                onRowClick={(product) => handleSelectProduct(product.id)}
                stickyHeader
              />
            )}
          </div>

          <div
            className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3"
            data-testid="catalog-products-pagination"
          >
            <div className="flex flex-wrap items-center gap-4">
              {state === 'loading' ? (
                <Skeleton className="h-5 w-40" />
              ) : (
                <p className="text-sm tabular-nums text-muted-foreground">
                  {t('catalog.pagination.summary', {
                    from,
                    to,
                    total: totalCount,
                  })}
                </p>
              )}
              <div className="flex items-center gap-2">
                <Label
                  className="text-sm font-normal whitespace-nowrap text-muted-foreground"
                  htmlFor={`${id}-page-size`}
                  id={`${id}-page-size-label`}
                >
                  {t('catalog.pagination.rowsPerPage')}
                </Label>
                <Select
                  onValueChange={(value) =>
                    onSearchChange({ pageSize: Number.parseInt(value, 10), page: 1 })
                  }
                  value={String(search.pageSize)}
                >
                  <SelectTrigger
                    aria-labelledby={`${id}-page-size-label`}
                    className="h-8 w-[4.5rem] tabular-nums"
                    id={`${id}-page-size`}
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {CATALOG_PAGE_SIZE_OPTIONS.map((size) => (
                      <SelectItem key={size} value={String(size)}>
                        {size}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <span className="text-sm tabular-nums text-muted-foreground">
                {t('catalog.pagination.pageOf', { page: search.page, pages: totalPages })}
              </span>
              <div className="flex items-center gap-1.5">
                <Button
                  className="tabular-nums hover:shadow-xs"
                  disabled={state !== 'loaded' || search.page <= 1}
                  onClick={() => onSearchChange({ page: Math.max(1, search.page - 1) })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t('catalog.actions.previous')}
                </Button>
                <Button
                  className="tabular-nums hover:shadow-xs"
                  disabled={state !== 'loaded' || search.page >= totalPages}
                  onClick={() => onSearchChange({ page: Math.min(totalPages, search.page + 1) })}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t('catalog.actions.next')}
                </Button>
              </div>
            </div>
          </div>
        </CardContent>
      </Card>
    </>
  );
}
