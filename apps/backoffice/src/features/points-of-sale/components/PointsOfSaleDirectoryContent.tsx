import type { PointOfSaleResponse } from '@sudosos/api';
import {
  Button,
  Card,
  CardContent,
  Input,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from '@sudosos/ui';
import { Link, useNavigate } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState } from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import {
  hasActivePosFilters,
  personName,
  toPosSearchParams,
  type OrganOption,
  type PosListState,
  type PosModeFilter,
  type PosSearch,
} from '../hooks/pos.pure';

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

const ALL_OWNERS = 'all';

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

  const columns: ColumnDef<PointOfSaleResponse>[] = [
    {
      id: 'name',
      header: t('points-of-sale.directory.columns.name'),
      cell: ({ row }) => (
        <div className="flex min-w-0 flex-col justify-center">
          <Link
            className={`${ROW_LINK_CLASS} whitespace-nowrap`}
            params={{ posId: String(row.original.id) }}
            state={linkState}
            to="/points-of-sale/$posId"
          >
            {row.original.name}
          </Link>
          <span className="block text-xs font-normal text-muted-foreground sm:hidden">
            {personName(row.original.owner)}
          </span>
        </div>
      ),
    },
    {
      id: 'owner',
      header: t('points-of-sale.directory.columns.owner'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground">
          {personName(row.original.owner)}
        </span>
      ),
    },
    {
      id: 'mode',
      header: t('points-of-sale.directory.columns.mode'),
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
      header: t('points-of-sale.directory.columns.containers'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap tabular-nums text-muted-foreground">
          {row.original.containerCount}
        </span>
      ),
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

      <TableCard
        columnClassNames={{ owner: 'hidden sm:table-cell', containers: 'text-right' }}
        columns={columns}
        data-testid="points-of-sale-directory-card"
        empty={{
          title: t(
            filtered
              ? 'points-of-sale.directory.noMatchesTitle'
              : 'points-of-sale.directory.emptyTitle',
          ),
          description: t(
            filtered
              ? 'points-of-sale.directory.noMatchesDescription'
              : 'points-of-sale.directory.emptyDescription',
          ),
          action: filtered ? (
            <ClearFiltersButton onClick={onClearFilters}>
              {t('points-of-sale.actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={`${t('points-of-sale.directory.errorTitle')}. ${t('points-of-sale.directory.errorDescription')}`}
        onRetry={onRetry}
        onRowClick={(pointOfSale) =>
          void navigate({
            to: '/points-of-sale/$posId',
            params: { posId: String(pointOfSale.id) },
            state: linkState,
          })
        }
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount,
          onPageChange: (page) => onSearchChange({ page }),
          onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
        }}
        refreshing={refreshing}
        rows={pointsOfSale}
        skeletonClassNames={{
          name: 'h-9 w-40 sm:h-5',
          owner: 'w-24',
          mode: 'w-24',
          containers: 'w-8',
        }}
        state={state}
      />
    </div>
  );
}
