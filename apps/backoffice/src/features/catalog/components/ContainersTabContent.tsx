import type { ContainerResponse } from '@sudosos/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Input,
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  cn,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus, Search, SlidersHorizontal } from 'lucide-react';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import {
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

const ALL_VALUE = '__all__';
const WIDE_ONLY = 'hidden sm:table-cell';
const COLUMN_CLASS_NAMES = {
  owner: WIDE_ONLY,
  visibility: WIDE_ONLY,
  updated: `${WIDE_ONLY} text-right`,
  actions: 'w-px pl-0 max-sm:py-1',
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
          <div className="flex min-w-0 flex-col justify-center">
            <Link
              className={`${ROW_LINK_CLASS} min-w-0 truncate`}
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
            <span className="min-w-0 truncate text-xs text-muted-foreground sm:hidden">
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
      id: 'updated',
      header: t('catalog.containers.columns.updated'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums text-muted-foreground">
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
      id: 'actions',
      header: () => <span className="sr-only">{t('catalog.containers.columns.actions')}</span>,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-2">
          {canAddProducts(row.original) ? (
            <Button
              aria-label={t('catalog.containers.productsCard.addTitle', {
                name: row.original.name,
              })}
              className="size-11 shrink-0 px-0 sm:size-8"
              onClick={() => onAddProducts(row.original)}
              size="sm"
              title={t('catalog.containers.productsCard.addLabel')}
              type="button"
              variant="outline"
            >
              <Plus aria-hidden="true" className="size-4" />
            </Button>
          ) : null}
        </div>
      ),
    },
  ];

  const filterGridClass = showOwnerFilter
    ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end'
    : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] lg:items-end';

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
              <ClearFiltersButton disabled={!showClear} onClick={onClearFilters}>
                {t('catalog.actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <TableCard
        columnClassNames={COLUMN_CLASS_NAMES}
        columns={columns}
        data-testid="catalog-containers-card"
        empty={{
          title: t(showClear ? 'catalog.containers.noMatchesTitle' : 'catalog.containers.emptyTitle'),
          description: t(
            showClear
              ? 'catalog.containers.noMatchesDescription'
              : 'catalog.containers.emptyDescription',
          ),
          action: showClear ? (
            <ClearFiltersButton onClick={onClearFilters}>
              {t('catalog.actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={`${t('catalog.containers.errorTitle')}. ${t('catalog.containers.errorDescription')}`}
        onRetry={onRetry}
        onRowClick={(container) => handleSelectContainer(container.id)}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount,
          onPageChange: (page) => onSearchChange({ page }),
          onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
        }}
        rows={containers}
        skeletonClassNames={{
          name: 'w-40',
          owner: 'w-24',
          updated: 'w-24',
          visibility: 'w-16',
          actions: 'w-14',
        }}
        state={state}
        tallRows
      />
    </>
  );
}
