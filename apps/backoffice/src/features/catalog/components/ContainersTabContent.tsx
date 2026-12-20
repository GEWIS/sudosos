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
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CATALOG_PAGE_SIZE_OPTIONS,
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
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5] as const;
const ALL_VALUE = '__all__';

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
}: ContainersTabContentProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const showClear = hasActiveContainerFilters(search);

  const columns: ColumnDef<ContainerResponse>[] = [
    {
      id: 'name',
      header: t('catalog.containers.columns.name'),
      cell: ({ row }) => {
        const container = row.original;
        return (
          <Link
            className="font-medium text-foreground underline-offset-4 transition-colors duration-100 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
            params={{ containerId: String(container.id) }}
            to="/catalog/containers/$containerId"
          >
            {container.name}
          </Link>
        );
      },
    },
    {
      id: 'owner',
      header: t('catalog.containers.columns.owner'),
      cell: ({ row }) => (
        <span className="text-sm text-muted-foreground">
          {organDisplayName(row.original.owner)}
        </span>
      ),
    },
    {
      id: 'visibility',
      header: t('catalog.containers.columns.visibility'),
      cell: ({ row }) =>
        row.original.public ? (
          <Badge variant="success">{t('catalog.containers.badges.public')}</Badge>
        ) : (
          <Badge variant="secondary">{t('catalog.containers.badges.private')}</Badge>
        ),
    },
    {
      id: 'revision',
      header: () => (
        <span className="block text-right">{t('catalog.containers.columns.revision')}</span>
      ),
      cell: ({ row }) => (
        <span className="block text-right text-sm text-muted-foreground tabular-nums">
          v{row.original.revision ?? 1}
        </span>
      ),
    },
    {
      id: 'updated',
      header: () => (
        <span className="block text-right">{t('catalog.containers.columns.updated')}</span>
      ),
      cell: ({ row }) => (
        <span className="block text-right text-sm text-muted-foreground">
          {formatCatalogDate(row.original.updatedAt, i18n.language)}
        </span>
      ),
    },
  ];

  const from = totalCount === 0 ? 0 : (search.page - 1) * search.pageSize + 1;
  const to = Math.min(totalCount, search.page * search.pageSize);

  return (
    <Card>
      <CardContent className="space-y-4 pt-6">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5 sm:col-span-2">
            <Label htmlFor={`${id}-search`}>{t('catalog.containers.searchLabel')}</Label>
            <div className="relative">
              <Search
                aria-hidden="true"
                className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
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
          </div>

          {showOwnerFilter ? (
            <div className="space-y-1.5">
              <Label htmlFor={`${id}-owner`}>{t('catalog.containers.ownerLabel')}</Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    owner: value === ALL_VALUE ? undefined : Number.parseInt(value, 10),
                    page: 1,
                  })
                }
                value={search.owner !== undefined ? String(search.owner) : ALL_VALUE}
              >
                <SelectTrigger aria-label={t('catalog.containers.ownerLabel')} id={`${id}-owner`}>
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

          <div className="space-y-1.5">
            <Label htmlFor={`${id}-visibility`}>{t('catalog.containers.visibilityLabel')}</Label>
            <Select
              onValueChange={(value) =>
                onSearchChange({ visibility: value as ContainerVisibilityFilter, page: 1 })
              }
              value={search.visibility}
            >
              <SelectTrigger
                aria-label={t('catalog.containers.visibilityLabel')}
                id={`${id}-visibility`}
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="all">{t('catalog.containers.visibilities.all')}</SelectItem>
                <SelectItem value="public">{t('catalog.containers.visibilities.public')}</SelectItem>
                <SelectItem value="private">
                  {t('catalog.containers.visibilities.private')}
                </SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {showClear ? (
          <div className="flex justify-end">
            <Button onClick={onClearFilters} size="sm" type="button" variant="ghost">
              {t('catalog.actions.clearFilters')}
            </Button>
          </div>
        ) : null}

        <div className="min-h-[30rem]" data-testid="catalog-containers-body">
          {state === 'loading' ? (
            <div aria-busy="true" className="space-y-2">
              <Skeleton className="h-10 w-full rounded-lg" />
              {SKELETON_ROWS.map((row) => (
                <Skeleton className="h-12 w-full rounded-lg" key={row} />
              ))}
            </div>
          ) : state === 'error' ? (
            <Alert title={t('catalog.containers.errorTitle')} variant="destructive">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <span>{t('catalog.containers.errorDescription')}</span>
                <Button onClick={onRetry} size="sm" type="button" variant="outline">
                  {t('catalog.actions.retry')}
                </Button>
              </div>
            </Alert>
          ) : containers.length === 0 ? (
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
          ) : (
            <DataTable columns={columns} data={[...containers]} />
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4 text-sm text-muted-foreground">
          <span>
            {t('catalog.pagination.summary', {
              from,
              to,
              total: totalCount,
            })}
          </span>
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2">
              <Label className="text-xs text-muted-foreground" htmlFor={`${id}-page-size`}>
                {t('catalog.pagination.rowsPerPage')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ pageSize: Number.parseInt(value, 10), page: 1 })
                }
                value={String(search.pageSize)}
              >
                <SelectTrigger
                  aria-label={t('catalog.pagination.rowsPerPage')}
                  className="h-8 w-20"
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
            <span className="tabular-nums">
              {t('catalog.pagination.pageOf', { page: search.page, pages: totalPages })}
            </span>
            <div className="flex items-center gap-1.5">
              <Button
                disabled={search.page <= 1}
                onClick={() => onSearchChange({ page: Math.max(1, search.page - 1) })}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('catalog.actions.previous')}
              </Button>
              <Button
                disabled={search.page >= totalPages}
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
  );
}
