import type { ContainerResponse } from '@sudosos/api';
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
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  cn,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronRight, Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import {
  CATALOG_PAGE_SIZE_OPTIONS,
  countActiveContainerFilters,
  formatCatalogDate,
  hasActiveContainerFilters,
  organDisplayName,
  type CatalogSearch,
  type ContainerVisibilityFilter,
  type OrganChoice,
} from '../hooks/catalog.pure';
import type { CatalogListState } from './ProductsTabContent';

export interface ContainersTabContentProps {
  state: CatalogListState;
  containers: readonly ContainerResponse[];
  totalCount: number;
  search: CatalogSearch;
  organs: readonly OrganChoice[];
  showOwnerFilter: boolean;
  onSearchChange: (patch: Partial<CatalogSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onSelectContainer?: (containerId: number) => void;
  canAddProducts: (container: ContainerResponse) => boolean;
  onAddProducts: (container: ContainerResponse) => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const ALL_VALUE = '__all__';
const WIDE_ONLY = 'hidden sm:table-cell';
const COLUMN_CLASS_NAMES = {
  owner: WIDE_ONLY,
  visibility: WIDE_ONLY,
  updated: WIDE_ONLY,
  actions: 'w-px pl-0',
};

export function ContainersTabContent({
  state,
  containers,
  totalCount,
  search,
  organs,
  showOwnerFilter,
  onSearchChange,
  onClearFilters,
  onRetry,
  onSelectContainer,
  canAddProducts,
  onAddProducts,
}: ContainersTabContentProps) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const id = useId();
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const showClear = hasActiveContainerFilters(search);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const activeFilterCount = countActiveContainerFilters(search);
  const collapsible = filtersOpen ? 'flex' : 'hidden sm:flex';

  const containersRootState = breadcrumbLinkState([
    { label: t('catalog.breadcrumb'), to: '/catalog', search: { tab: 'containers' } },
  ]);

  function handleSelectContainer(containerId: number) {
    if (onSelectContainer) {
      onSelectContainer(containerId);
      return;
    }
    void navigate({
      to: '/catalog/containers/$containerId',
      params: { containerId: String(containerId) },
      state: containersRootState,
    });
  }

  const columns: ColumnDef<ContainerResponse>[] = [
    {
      id: 'name',
      header: t('catalog.containers.columns.name'),
      cell: ({ row }) => {
        const container = row.original;
        return (
          <div className="flex min-h-11 min-w-0 flex-col justify-center sm:min-h-0">
          <Link
            className="font-medium text-foreground underline-offset-4 transition-colors duration-100 group-hover:text-accent-text hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
            onClick={(event) => {
              if (!onSelectContainer) return;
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
              onSelectContainer(container.id);
            }}
            params={{ containerId: String(container.id) }}
            state={containersRootState}
            to="/catalog/containers/$containerId"
          >
            {container.name}
          </Link>
          <span className="text-xs text-muted-foreground sm:hidden">
            {organDisplayName(container.owner)}
            {' \u00b7 '}
            {container.public
              ? t('catalog.containers.badges.public')
              : t('catalog.containers.badges.private')}
          </span>
          </div>
        );
      },
    },
    {
      id: 'owner',
      header: t('catalog.containers.columns.owner'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {organDisplayName(row.original.owner)}
        </span>
      ),
    },
    {
      id: 'visibility',
      header: t('catalog.containers.columns.visibility'),
      cell: ({ row }) =>
        row.original.public ? (
          <Badge variant="neutral">{t('catalog.containers.badges.public')}</Badge>
        ) : (
          <span className="whitespace-nowrap text-muted-foreground">
            {t('catalog.containers.badges.private')}
          </span>
        ),
    },
    {
      id: 'updated',
      header: () => (
        <span className="block text-right">{t('catalog.containers.columns.updated')}</span>
      ),
      cell: ({ row }) => (
        <span className="block text-right whitespace-nowrap tabular-nums text-muted-foreground">
          {row.original.updatedAt ? (
            <time dateTime={row.original.updatedAt}>
              {formatCatalogDate(row.original.updatedAt, i18n.language)}
            </time>
          ) : (
            formatCatalogDate(row.original.updatedAt, i18n.language)
          )}
        </span>
      ),
    },
    {
      id: 'actions',
      header: () => <span className="sr-only">{t('catalog.containers.columns.actions')}</span>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-2">
          {canAddProducts(row.original) ? (
            <Button
              aria-label={t('catalog.containers.productsCard.addTitle', {
                name: row.original.name,
              })}
              className="size-11 shrink-0 px-0 sm:-my-1.5 sm:size-8"
              onClick={() => onAddProducts(row.original)}
              size="sm"
              title={t('catalog.containers.productsCard.addLabel')}
              type="button"
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/50 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transition-none motion-reduce:transform-none"
          />
        </div>
      ),
    },
  ];

  const filterGridClass = showOwnerFilter
    ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end'
    : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] lg:items-end';

  const from = totalCount === 0 ? 0 : (search.page - 1) * search.pageSize + 1;
  const to = Math.min(totalCount, search.page * search.pageSize);

  return (
    <>
      <Card className="shrink-0" data-testid="catalog-containers-filters">
        <CardContent className="p-4">
          <div className={filterGridClass}>
            <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
              <Label htmlFor={`${id}-search`}>{t('catalog.containers.searchLabel')}</Label>
              <div className="flex items-center gap-2">
              <div className="relative min-w-0 flex-1">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  className="pl-9"
                  id={`${id}-search`}
                  onChange={(event) => onSearchChange({ q: event.target.value, page: 1 })}
                  placeholder={t('catalog.containers.searchPlaceholder')}
                  type="search"
                  value={search.q}
                />
              </div>
              <Button
                aria-expanded={filtersOpen}
                className="h-10 shrink-0 sm:hidden"
                onClick={() => setFiltersOpen((current) => !current)}
                type="button"
                variant="outline"
              >
                <SlidersHorizontal aria-hidden="true" className="size-4" />
                {t('catalog.containers.filters')}
                {activeFilterCount > 0 ? (
                  <span className="tabular-nums">{activeFilterCount}</span>
                ) : null}
              </Button>
              </div>
            </div>

            {showOwnerFilter ? (
              <div className={cn('flex-col gap-1.5', collapsible)}>
                <Label htmlFor={`${id}-owner`} id={`${id}-owner-label`}>
                  {t('catalog.containers.ownerLabel')}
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
                    <SelectItem value={ALL_VALUE}>{t('catalog.containers.allOwners')}</SelectItem>
                    {organs.map((organ) => (
                      <SelectItem key={organ.id} value={String(organ.id)}>
                        {organ.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className={cn('flex-col gap-1.5', collapsible)}>
              <Label htmlFor={`${id}-visibility`} id={`${id}-visibility-label`}>
                {t('catalog.containers.visibilityLabel')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ visibility: value as ContainerVisibilityFilter, page: 1 })
                }
                value={search.visibility}
              >
                <SelectTrigger aria-labelledby={`${id}-visibility-label`} id={`${id}-visibility`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('catalog.containers.visibilities.all')}</SelectItem>
                  <SelectItem value="public">
                    {t('catalog.containers.visibilities.public')}
                  </SelectItem>
                  <SelectItem value="private">
                    {t('catalog.containers.visibilities.private')}
                  </SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div
              className={cn(
                'h-10 items-center justify-end sm:col-span-2 lg:col-span-1',
                showClear ? 'flex' : collapsible,
              )}
            >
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
        data-testid="catalog-containers-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div
            className="min-h-0 overflow-auto lg:flex-1"
            data-testid="catalog-containers-body"
          >
            {state === 'loading' ? (
              <div
                aria-busy="true"
                className="w-full"
                data-testid="catalog-containers-loading-table"
              >
                <table className="w-full caption-bottom text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                    <tr>
                      <th className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground">
                        {t('catalog.containers.columns.name')}
                      </th>
                      <th className="hidden h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground sm:table-cell">
                        {t('catalog.containers.columns.owner')}
                      </th>
                      <th className="hidden h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground sm:table-cell">
                        {t('catalog.containers.columns.visibility')}
                      </th>
                      <th className="hidden h-9 whitespace-nowrap px-4 text-right align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground sm:table-cell">
                        {t('catalog.containers.columns.updated')}
                      </th>
                      <th className="h-9 w-px pr-4 pl-0">
                        <span className="sr-only">{t('catalog.containers.columns.actions')}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {SKELETON_ROWS.map((rowIndex) => (
                      <tr key={rowIndex}>
                        <td className="px-4 py-2.5 align-middle">
                          <div className="flex min-h-11 items-center sm:min-h-0">
                            <Skeleton className="h-5 w-40" />
                          </div>
                        </td>
                        <td className="hidden px-4 py-2.5 align-middle sm:table-cell">
                          <Skeleton className="h-5 w-24" />
                        </td>
                        <td className="hidden px-4 py-2.5 align-middle sm:table-cell">
                          <Skeleton className="h-5 w-16" />
                        </td>
                        <td className="hidden px-4 py-2.5 align-middle sm:table-cell">
                          <Skeleton className="ml-auto h-5 w-24" />
                        </td>
                        <td className="py-2.5 pr-4 pl-0 align-middle">
                          <Skeleton className="ml-auto h-5 w-14" />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : state === 'error' ? (
              <div
                className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6"
                data-testid="catalog-containers-error"
              >
                <Alert
                  className="w-full"
                  title={t('catalog.containers.errorTitle')}
                  variant="destructive"
                >
                  {t('catalog.containers.errorDescription')}
                </Alert>
                <Button onClick={onRetry} size="sm" type="button" variant="outline">
                  {t('catalog.actions.retry')}
                </Button>
              </div>
            ) : containers.length === 0 ? (
              <div className="flex h-full min-h-56 items-center justify-center p-6">
                <EmptyState
                  action={
                    showClear ? (
                      <Button onClick={onClearFilters} size="sm" type="button" variant="outline">
                        {t('catalog.actions.clearFilters')}
                      </Button>
                    ) : undefined
                  }
                  description={t('catalog.containers.emptyDescription')}
                  title={t('catalog.containers.emptyTitle')}
                />
              </div>
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columnClassNames={COLUMN_CLASS_NAMES}
                columns={columns}
                data={[...containers]}
                dense
                onRowClick={(container) => handleSelectContainer(container.id)}
                stickyHeader
              />
            )}
          </div>

          <div
            className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3"
            data-testid="catalog-containers-pagination"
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
