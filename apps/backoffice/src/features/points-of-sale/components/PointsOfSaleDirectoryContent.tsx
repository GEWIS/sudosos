import type { PointOfSaleResponse } from '@sudosos/api';
import {
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Input,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { ChevronRight, Plus, Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import {
  hasActivePosFilters,
  personName,
  POS_PAGE_SIZE_OPTIONS,
  toPosSearchParams,
  type OrganOption,
  type PosListState,
  type PosModeFilter,
  type PosSearch,
} from '../hooks/pos.pure';
import { LoadFailed } from './LoadFailed';
import { TablePagination } from './TablePagination';

export interface PointsOfSaleDirectoryContentProps {
  state: PosListState;
  pointsOfSale: readonly PointOfSaleResponse[];
  totalCount: number;
  refreshing?: boolean;
  search: PosSearch;
  organs: readonly OrganOption[];
  showOwnerFilter: boolean;
  canCreate: boolean;
  onSearchChange: (patch: Partial<PosSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onCreate: () => void;
}

const SKELETON_ROWS = Array.from({ length: 8 }, (_, id) => ({ id }));
const ALL_OWNERS = 'all';
const TABLE =
  'overflow-visible rounded-none border-0 max-sm:[&_:is(th,td):nth-child(2)]:hidden';

export function PointsOfSaleDirectoryContent({
  state,
  pointsOfSale,
  totalCount,
  refreshing = false,
  search,
  organs,
  showOwnerFilter,
  canCreate,
  onSearchChange,
  onClearFilters,
  onRetry,
  onCreate,
}: PointsOfSaleDirectoryContentProps) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const id = useId();
  const filtered = hasActivePosFilters(search);
  const linkState = breadcrumbLinkState([
    {
      label: t('points-of-sale.title'),
      to: '/points-of-sale',
      search: toPosSearchParams(search),
    },
  ]);

  const headers = {
    name: t('points-of-sale.directory.columns.name'),
    owner: t('points-of-sale.directory.columns.owner'),
    mode: t('points-of-sale.directory.columns.mode'),
    containers: () => (
      <span className="block text-right">{t('points-of-sale.directory.columns.containers')}</span>
    ),
  };

  const columns: ColumnDef<PointOfSaleResponse>[] = [
    {
      id: 'name',
      header: headers.name,
      cell: ({ row }) => (
        <>
          <Link
            className="font-medium text-foreground underline-offset-4 transition-colors duration-100 group-hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring motion-reduce:transition-none"
            params={{ posId: String(row.original.id) }}
            state={linkState}
            to="/points-of-sale/$posId"
          >
            {row.original.name}
          </Link>
          <span className="block text-xs font-normal text-muted-foreground sm:hidden">
            {personName(row.original.owner)}
          </span>
        </>
      ),
    },
    {
      id: 'owner',
      header: headers.owner,
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {personName(row.original.owner)}
        </span>
      ),
    },
    {
      id: 'mode',
      header: headers.mode,
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {row.original.useAuthentication
            ? t('points-of-sale.mode.selfService')
            : t('points-of-sale.mode.cashier')}
        </span>
      ),
    },
    {
      id: 'containers',
      header: headers.containers,
      cell: ({ row }) => (
        <div className="flex items-center justify-end gap-2">
          <span className="tabular-nums text-muted-foreground">{row.original.containerCount}</span>
          <ChevronRight
            aria-hidden="true"
            className="size-4 shrink-0 text-muted-foreground/50 transition-[color,transform] duration-150 group-hover:translate-x-0.5 group-hover:text-foreground motion-reduce:transform-none motion-reduce:transition-none"
          />
        </div>
      ),
    },
  ];

  const skeletonColumns: ColumnDef<{ id: number }>[] = [
    { id: 'name', header: headers.name, cell: () => <Skeleton className="h-9 w-40 sm:h-5" /> },
    { id: 'owner', header: headers.owner, cell: () => <Skeleton className="h-5 w-24" /> },
    { id: 'mode', header: headers.mode, cell: () => <Skeleton className="h-5 w-24" /> },
    {
      id: 'containers',
      header: headers.containers,
      cell: () => <Skeleton className="ml-auto h-5 w-8" />,
    },
  ];

  const createButton = canCreate ? (
    <Button onClick={onCreate}>
      <Plus aria-hidden="true" className="size-4" />
      {t('points-of-sale.actions.new')}
    </Button>
  ) : null;

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-testid="points-of-sale-directory"
      data-viewport-fit=""
    >
      <PageHeader
        actions={createButton}
        className="min-h-10 shrink-0"
        title={t('points-of-sale.title')}
      />

      <Card className="shrink-0">
        <CardContent className="p-4">
          <div
            className={
              showOwnerFilter
                ? 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end'
                : 'grid gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_auto] lg:items-end'
            }
          >
            <div className="flex flex-col gap-1.5 sm:col-span-2 lg:col-span-1">
              <Label htmlFor={`${id}-search`}>{t('points-of-sale.directory.searchLabel')}</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  className="pl-9"
                  id={`${id}-search`}
                  onChange={(event) => onSearchChange({ q: event.target.value, page: 1 })}
                  placeholder={t('points-of-sale.directory.searchPlaceholder')}
                  type="search"
                  value={search.q}
                />
              </div>
            </div>

            {showOwnerFilter ? (
              <div className="flex flex-col gap-1.5">
                <Label htmlFor={`${id}-owner`} id={`${id}-owner-label`}>
                  {t('points-of-sale.directory.ownerLabel')}
                </Label>
                <Select
                  onValueChange={(value) =>
                    onSearchChange({
                      owner: value === ALL_OWNERS ? undefined : Number(value),
                      page: 1,
                    })
                  }
                  value={search.owner === undefined ? ALL_OWNERS : String(search.owner)}
                >
                  <SelectTrigger aria-labelledby={`${id}-owner-label`} id={`${id}-owner`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL_OWNERS}>
                      {t('points-of-sale.directory.allOwners')}
                    </SelectItem>
                    {organs.map((organ) => (
                      <SelectItem key={organ.id} value={String(organ.id)}>
                        {organ.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            ) : null}

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-mode`} id={`${id}-mode-label`}>
                {t('points-of-sale.mode.label')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ mode: value as PosModeFilter, page: 1 })
                }
                value={search.mode}
              >
                <SelectTrigger aria-labelledby={`${id}-mode-label`} id={`${id}-mode`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('points-of-sale.mode.all')}</SelectItem>
                  <SelectItem value="self-service">
                    {t('points-of-sale.mode.selfService')}
                  </SelectItem>
                  <SelectItem value="cashier">{t('points-of-sale.mode.cashier')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex h-10 items-center justify-end sm:col-span-2 lg:col-span-1">
              <ClearFiltersButton disabled={!filtered} onClick={onClearFilters}>
                {t('points-of-sale.actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1">
        <div
          aria-busy={state === 'loading' || refreshing || undefined}
          className={
            refreshing
              ? 'min-h-0 overflow-auto opacity-60 transition-opacity delay-150 duration-150 lg:flex-1'
              : 'min-h-0 overflow-auto transition-opacity duration-150 lg:flex-1'
          }
          data-testid="points-of-sale-rows"
        >
          {state === 'loading' ? (
            <DataTable
              className={TABLE}
              columns={skeletonColumns}
              data={SKELETON_ROWS}
              dense
              stickyHeader
            />
          ) : state === 'error' ? (
            <div className="p-6">
              <LoadFailed
                description={t('points-of-sale.directory.errorDescription')}
                onRetry={onRetry}
                title={t('points-of-sale.directory.errorTitle')}
              />
            </div>
          ) : pointsOfSale.length === 0 ? (
            <div className="flex h-full min-h-56 items-center justify-center p-6">
              <EmptyState
                action={
                  filtered ? (
                    <ClearFiltersButton onClick={onClearFilters}>
                      {t('points-of-sale.actions.clearFilters')}
                    </ClearFiltersButton>
                  ) : undefined
                }
                description={t(
                  filtered
                    ? 'points-of-sale.directory.noMatchesDescription'
                    : 'points-of-sale.directory.emptyDescription',
                )}
                title={t(
                  filtered
                    ? 'points-of-sale.directory.noMatchesTitle'
                    : 'points-of-sale.directory.emptyTitle',
                )}
              />
            </div>
          ) : (
            <DataTable
              className={TABLE}
              columns={columns}
              data={[...pointsOfSale]}
              dense
              onRowClick={(pointOfSale) =>
                void navigate({
                  to: '/points-of-sale/$posId',
                  params: { posId: String(pointOfSale.id) },
                  state: linkState,
                })
              }
              stickyHeader
            />
          )}
        </div>

        <TablePagination
          loaded={state === 'loaded'}
          onPageChange={(page) => onSearchChange({ page })}
          page={search.page}
          pageSize={search.pageSize}
          totalCount={totalCount}
        >
          <div className="flex items-center gap-2">
            <Label
              className="text-sm font-normal whitespace-nowrap text-muted-foreground"
              htmlFor={`${id}-page-size`}
              id={`${id}-page-size-label`}
            >
              {t('points-of-sale.pagination.rowsPerPage')}
            </Label>
            <Select
              onValueChange={(value) => onSearchChange({ pageSize: Number(value), page: 1 })}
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
                {POS_PAGE_SIZE_OPTIONS.map((size) => (
                  <SelectItem key={size} value={String(size)}>
                    {size}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </TablePagination>
      </Card>
    </div>
  );
}
