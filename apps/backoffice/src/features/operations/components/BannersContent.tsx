import { bannerImageUrl, type BannerResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  Label,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  type DataTableProps,
} from '@sudosos/ui';
import { Plus } from 'lucide-react';
import { useId } from 'react';
import { useTranslation } from 'react-i18next';
import {
  bannerDateStatus,
  isBannerVisibleInPos,
  type BannerDateStatus,
  type BannerListSearch,
} from '../hooks/banners.pure';

export type BannersContentState = 'loading' | 'error' | 'loaded';

export interface BannersPagination {
  take: number;
  skip: number;
  count: number;
}

export interface BannersContentProps {
  state: BannersContentState;
  banners: BannerResponse[];
  pagination?: BannersPagination;
  fetching: boolean;
  error?: string | null;
  search: BannerListSearch;
  onSearchChange: (patch: Partial<BannerListSearch>) => void;
  onPageChange: (skip: number) => void;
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

const SKELETON_ROWS = [0, 1, 2] as const;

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
  fetching,
  error,
  search,
  onSearchChange,
  onPageChange,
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
  const from =
    pagination && pagination.count > 0 ? Math.min(pagination.skip + 1, pagination.count) : 0;
  const to = pagination ? Math.min(pagination.skip + pagination.take, pagination.count) : 0;

  const columns: DataTableProps<BannerResponse, unknown>['columns'] = [
    {
      id: 'image',
      header: t('operations.banners.table.image'),
      cell: ({ row }) => {
        const banner = row.original;
        if (!banner.image) {
          return (
            <span className="flex h-12 w-24 items-center justify-center rounded bg-muted text-xs text-muted-foreground">
              -
            </span>
          );
        }
        return (
          <button
            aria-label={t('operations.banners.actions.enlarge', { name: banner.name })}
            className="cursor-zoom-in rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            onClick={() => onEnlarge(banner)}
            type="button"
          >
            <img
              alt=""
              className="h-12 w-24 rounded object-cover"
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
          <div className="flex flex-wrap items-center gap-2 font-medium">
            <span>{banner.name}</span>
            {isBannerVisibleInPos(banner) ? (
              <Badge variant="success">{t('operations.banners.badges.inPos')}</Badge>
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
            header: t('operations.banners.table.actions'),
            cell: ({ row }: { row: { original: BannerResponse } }) => {
              const banner = row.original;
              return (
                <div className="flex gap-2">
                  {canEdit ? (
                    <Button size="sm" variant="outline" onClick={() => onEdit(banner)}>
                      {t('operations.banners.actions.edit')}
                    </Button>
                  ) : null}
                  {canDelete ? (
                    <Button
                      disabled={deletingId === banner.id}
                      size="sm"
                      variant="destructive"
                      onClick={() => onDelete(banner)}
                    >
                      {t('operations.banners.actions.delete')}
                    </Button>
                  ) : null}
                </div>
              );
            },
          },
        ]
      : []),
  ];

  const skeletonColumns = [
    { key: 'image', label: t('operations.banners.table.image'), width: 'w-24', cellHeight: 'h-12' },
    { key: 'name', label: t('operations.banners.table.name'), width: 'w-40', cellHeight: 'h-5' },
    {
      key: 'duration',
      label: t('operations.banners.table.duration'),
      width: 'w-10',
      cellHeight: 'h-5',
    },
    {
      key: 'active',
      label: t('operations.banners.table.active'),
      width: 'w-16',
      cellHeight: 'h-5',
    },
    { key: 'dates', label: t('operations.banners.table.dates'), width: 'w-40', cellHeight: 'h-8' },
    {
      key: 'dateStatus',
      label: t('operations.banners.table.dateStatus'),
      width: 'w-20',
      cellHeight: 'h-5',
    },
    ...(showActionsColumn
      ? [
          {
            key: 'actions',
            label: t('operations.banners.table.actions'),
            width: 'w-32',
            cellHeight: 'h-8',
          },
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
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
          </div>
        </CardContent>
      </Card>

      <Card
        className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
        data-testid="banners-table-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div className="min-h-0 overflow-auto lg:flex-1">
            {state === 'loading' ? (
              <div className="w-full" data-testid="banners-loading-table">
                <table aria-busy="true" className="w-full caption-bottom text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                    <tr>
                      {skeletonColumns.map((column) => (
                        <th
                          key={column.key}
                          className="h-9 whitespace-nowrap px-4 text-left align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground"
                        >
                          {column.label}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border bg-card">
                    {SKELETON_ROWS.map((rowIndex) => (
                      <tr key={rowIndex}>
                        {skeletonColumns.map((column) => (
                          <td key={column.key} className="px-4 py-2.5 align-middle">
                            <Skeleton className={`${column.cellHeight} ${column.width}`} />
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : state === 'error' ? (
              <div
                className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6"
                data-testid="banners-error-state"
              >
                <Alert
                  className="w-full"
                  title={t('operations.banners.errors.load')}
                  variant="destructive"
                >
                  {error || null}
                </Alert>
                <Button onClick={onRetry} type="button" variant="outline">
                  {t('operations.banners.retry')}
                </Button>
              </div>
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columns={columns}
                data={banners}
                dense
                emptyMessage={t('operations.banners.table.empty')}
                stickyHeader
              />
            )}
          </div>

          <div
            className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-6 py-3 text-sm"
            data-testid="banners-pagination"
          >
            <div className="flex items-center gap-3">
              {state === 'loading' ? (
                <Skeleton className="h-5 w-40" />
              ) : (
                <span className="tabular-nums text-muted-foreground">
                  {pagination ? `${from}-${to} / ${pagination.count}` : ''}
                </span>
              )}
              <span aria-live="polite" className="text-xs text-muted-foreground">
                {fetching && state === 'loaded' ? t('operations.banners.refreshing') : null}
              </span>
            </div>
            <div className="flex items-center gap-2">
              <Button
                disabled={state !== 'loaded' || search.skip === 0}
                onClick={() => onPageChange(Math.max(0, search.skip - search.take))}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('operations.banners.actions.previous')}
              </Button>
              <Button
                disabled={
                  state !== 'loaded' ||
                  !pagination ||
                  search.skip + search.take >= pagination.count
                }
                onClick={() => onPageChange(search.skip + search.take)}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('operations.banners.actions.next')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
