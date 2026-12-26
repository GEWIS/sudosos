import { bannerImageUrl, type BannerResponse } from '@sudosos/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  type ColumnDef,
} from '@sudosos/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { TableCard } from '../../../lib/TableCard';
import type { TablePageSize } from '../../../lib/table-search.pure';
import {
  bannerDateStatus,
  isBannerVisibleInPos,
  type BannerDateStatus,
  type BannerListSearch,
} from '../hooks/banners.pure';

export type BannersContentState = 'loading' | 'error' | 'loaded';

export interface BannersPagination {
  count: number;
}

export interface BannersContentProps {
  state: BannersContentState;
  banners: BannerResponse[];
  pagination?: BannersPagination;
  error?: string | null;
  search: BannerListSearch;
  onSearchChange: (patch: Partial<BannerListSearch>) => void;
  onPageChange: (page: number) => void;
  onPageSizeChange: (pageSize: TablePageSize) => void;
  onRetry: () => void;
  onCreate: () => void;
  onEdit: (banner: BannerResponse) => void;
  onDelete: (banner: BannerResponse) => void;
  onEnlarge: (banner: BannerResponse) => void;
  deletingId?: number;
  canCreate: boolean;
  canEdit: boolean;
  canDelete: boolean;
}

const statusVariant: Record<
  BannerDateStatus,
  'default' | 'success' | 'warning' | 'destructive' | 'neutral'
> = {
  scheduled: 'default',
  current: 'success',
  expired: 'destructive',
  unknown: 'neutral',
};

function formatDate(value: string, locale: string): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return value;
  return new Intl.DateTimeFormat(locale, {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Europe/Amsterdam',
  }).format(date);
}

export function BannersContent({
  state,
  banners,
  pagination,
  error,
  search,
  onSearchChange,
  onPageChange,
  onPageSizeChange,
  onRetry,
  onCreate,
  onEdit,
  onDelete,
  onEnlarge,
  deletingId,
  canCreate,
  canEdit,
  canDelete,
}: BannersContentProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const showActionsColumn = canEdit || canDelete;
  const hasFilters = search.active !== undefined || search.expired !== undefined;
  const clearFilters = () => onSearchChange({ active: undefined, expired: undefined });

  const columns: ColumnDef<BannerResponse>[] = [
    {
      id: 'image',
      header: t('operations.banners.table.image'),
      cell: ({ row }) => {
        const banner = row.original;
        if (!banner.image) {
          return (
            <span className="flex h-9 w-[4.5rem] items-center justify-center rounded bg-muted text-xs text-muted-foreground">
              -
            </span>
          );
        }
        return (
          <button
            aria-label={t('operations.banners.actions.enlarge', { name: banner.name })}
            className="block cursor-zoom-in rounded p-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => onEnlarge(banner)}
            type="button"
          >
            <img
              alt=""
              className="block h-9 w-[4.5rem] rounded object-cover"
              src={bannerImageUrl(banner.image) ?? undefined}
            />
          </button>
        );
      },
    },
    {
      id: 'name',
      header: t('operations.banners.table.name'),
      cell: ({ row }) => {
        const banner = row.original;
        return (
          <div className="flex items-center gap-2 font-medium">
            <span className="max-w-64 truncate" title={banner.name}>
              {banner.name}
            </span>
            {isBannerVisibleInPos(banner) ? (
              <Badge className="whitespace-nowrap" variant="success">
                {t('operations.banners.badges.inPos')}
              </Badge>
            ) : null}
          </div>
        );
      },
    },
    {
      id: 'duration',
      header: t('operations.banners.table.duration'),
      cell: ({ row }) => <span className="tabular-nums">{row.original.duration}s</span>,
    },
    {
      id: 'active',
      header: t('operations.banners.table.active'),
      cell: ({ row }) => (
        <Badge variant={row.original.active ? 'success' : 'neutral'}>
          {row.original.active
            ? t('operations.banners.badges.active')
            : t('operations.banners.badges.inactive')}
        </Badge>
      ),
    },
    {
      id: 'dates',
      header: t('operations.banners.table.dates'),
      cell: ({ row }) => (
        <div className="whitespace-nowrap text-xs tabular-nums">
          <time className="block min-w-[9.5rem]" dateTime={row.original.startDate}>
            {formatDate(row.original.startDate, i18n.language)}
          </time>
          <time className="block min-w-[9.5rem]" dateTime={row.original.endDate}>
            {formatDate(row.original.endDate, i18n.language)}
          </time>
        </div>
      ),
    },
    {
      id: 'dateStatus',
      header: t('operations.banners.table.dateStatus'),
      cell: ({ row }) => {
        const status = bannerDateStatus(row.original.startDate, row.original.endDate);
        return (
          <Badge variant={statusVariant[status]}>{t(`operations.banners.badges.${status}`)}</Badge>
        );
      },
    },
    ...(showActionsColumn
      ? [
          {
            id: 'actions',
            header: () => (
              <span className="sr-only">{t('operations.banners.table.actions')}</span>
            ),
            cell: ({ row }) => {
              const banner = row.original;
              return (
                <div className="flex items-center gap-2">
                  {canEdit ? (
                    <Button size="sm" type="button" variant="outline" onClick={() => onEdit(banner)}>
                      {t('operations.banners.actions.edit')}
                    </Button>
                  ) : null}
                  {canDelete ? (
                    <Button
                      disabled={deletingId === banner.id}
                      size="sm"
                      type="button"
                      variant="outline"
                      onClick={() => onDelete(banner)}
                    >
                      <Trash2 aria-hidden="true" className="size-3.5 text-destructive" />
                      {t('operations.banners.actions.delete')}
                    </Button>
                  ) : null}
                </div>
              );
            },
          } satisfies ColumnDef<BannerResponse>,
        ]
      : []),
  ];

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-viewport-fit="">
      <PageHeader
        actions={
          canCreate ? (
            <Button onClick={onCreate} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('operations.banners.new')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('operations.banners.title')}
      />

      <Card className="shrink-0" data-testid="banners-filters-card">
        <CardContent className="p-4">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1fr)_auto] lg:items-end">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-active`} id={`${id}-active-label`}>
                {t('operations.banners.filters.active')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    active: value === 'any' ? undefined : value === 'true',
                  })
                }
                value={search.active === undefined ? 'any' : String(search.active)}
              >
                <SelectTrigger aria-labelledby={`${id}-active-label`} id={`${id}-active`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">{t('operations.banners.filters.any')}</SelectItem>
                  <SelectItem value="true">{t('operations.banners.filters.yes')}</SelectItem>
                  <SelectItem value="false">{t('operations.banners.filters.no')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-expired`} id={`${id}-expired-label`}>
                {t('operations.banners.filters.expired')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    expired: value === 'any' ? undefined : value === 'true',
                  })
                }
                value={search.expired === undefined ? 'any' : String(search.expired)}
              >
                <SelectTrigger aria-labelledby={`${id}-expired-label`} id={`${id}-expired`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="any">{t('operations.banners.filters.any')}</SelectItem>
                  <SelectItem value="true">{t('operations.banners.filters.yes')}</SelectItem>
                  <SelectItem value="false">{t('operations.banners.filters.no')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor={`${id}-order`} id={`${id}-order-label`}>
                {t('operations.banners.filters.order')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ order: value === 'ASC' ? 'ASC' : 'DESC' })
                }
                value={search.order}
              >
                <SelectTrigger aria-labelledby={`${id}-order-label`} id={`${id}-order`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="DESC">{t('operations.banners.filters.newest')}</SelectItem>
                  <SelectItem value="ASC">{t('operations.banners.filters.oldest')}</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="flex h-10 items-center justify-end sm:col-span-2 lg:col-span-1">
              <ClearFiltersButton disabled={!hasFilters} onClick={clearFilters}>
                {t('operations.banners.actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <TableCard
        columnClassNames={{ duration: 'text-right' }}
        columns={columns}
        data-testid="banners-table-card"
        empty={{
          title: t(
            hasFilters ? 'operations.banners.table.noMatches' : 'operations.banners.table.empty',
          ),
          action: hasFilters ? (
            <ClearFiltersButton onClick={clearFilters}>
              {t('operations.banners.actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={
          error
            ? `${t('operations.banners.errors.load')} ${error}`
            : t('operations.banners.errors.load')
        }
        onRetry={onRetry}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount: pagination?.count ?? 0,
          onPageChange,
          onPageSizeChange,
        }}
        rows={banners}
        skeletonClassNames={{
          image: 'h-9 w-[4.5rem]',
          name: 'h-5 w-40',
          duration: 'h-5 w-10',
          active: 'h-5 w-16',
          dates: 'h-8 w-40',
          dateStatus: 'h-5 w-20',
          actions: 'h-8 w-32',
        }}
        skeletonRows={3}
        state={state}
        tallRows
      />
    </div>
  );
}
