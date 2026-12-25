import type { BasePaymentRequestResponse } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import {
  Alert,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Money,
  PageHeader,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { DayInput } from '../../../lib/DayInput';
import { PaginationFooter } from '../../../lib/PaginationFooter';
import {
  effectiveStatus,
  formatDate,
  formatDateTime,
  formatUserName,
  hasActiveFilters,
  PAGE_SIZES,
  PAYMENT_REQUEST_STATUSES,
  type PaymentRequestsSearch,
} from '../hooks/payment-requests.pure';
import { PaymentRequestStatusBadge } from './PaymentRequestStatusBadge';
import { RefreshFailed } from './RefreshFailed';

export type DirectoryState =
  | 'loading'
  | 'loaded'
  | 'error'
  | 'notEnabled'
  | 'maintenance'
  | 'noAccess';

export interface PaymentRequestsDirectoryContentProps {
  state: DirectoryState;
  requests: readonly BasePaymentRequestResponse[];
  totalCount: number;
  search: PaymentRequestsSearch;
  canCreate: boolean;
  refreshing?: boolean;
  refreshFailed?: boolean;
  trail: readonly BreadcrumbCrumb[];
  beneficiaryFilter?: ReactNode;
  creatorFilter?: ReactNode;
  beneficiaryBadge?: (userId: number) => ReactNode;
  onSearchChange: (patch: Partial<PaymentRequestsSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onCreate: () => void;
  onSelect: (uuid: string) => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export function PaymentRequestsDirectoryContent({
  state,
  requests,
  totalCount,
  search,
  canCreate,
  refreshing = false,
  refreshFailed = false,
  trail,
  beneficiaryFilter,
  creatorFilter,
  beneficiaryBadge,
  onSearchChange,
  onClearFilters,
  onRetry,
  onCreate,
  onSelect,
}: PaymentRequestsDirectoryContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payment-requests' });
  const id = useId();
  const [clearCount, setClearCount] = useState(0);
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const showClear = hasActiveFilters(search);

  if (state === 'noAccess' || state === 'notEnabled' || state === 'maintenance') {
    const key = state === 'noAccess' ? 'noAccess' : 'notEnabled';
    return (
      <div className="flex flex-col gap-4">
        <PageHeader title={t('title')} />
        {state === 'maintenance' ? (
          <MaintenanceNotice />
        ) : (
          <Card>
            <CardContent className="p-8">
              <EmptyState description={t(`${key}.description`)} title={t(`${key}.title`)} />
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  const columns: ColumnDef<BasePaymentRequestResponse>[] = [
    {
      id: 'beneficiary',
      header: t('table.beneficiary'),
      cell: ({ row }) => {
        const name = formatUserName(row.original.for);
        return (
          <span className="flex min-w-0 items-center gap-2">
            <Link
              className="block max-w-56 truncate font-medium text-foreground underline-offset-4 hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
              params={{ uuid: row.original.uuid }}
              state={breadcrumbLinkState(trail)}
              title={name}
              to="/payment-requests/$uuid"
            >
              {name}
            </Link>
            {beneficiaryBadge?.(row.original.for.id)}
          </span>
        );
      },
    },
    {
      id: 'amount',
      header: () => <span className="block text-right">{t('table.amount')}</span>,
      cell: ({ row }) => (
        <span className="block whitespace-nowrap text-right font-medium">
          <Money cents={row.original.amount.amount} locale={locale} />
        </span>
      ),
    },
    {
      id: 'status',
      header: t('table.status'),
      cell: ({ row }) => <PaymentRequestStatusBadge status={effectiveStatus(row.original)} />,
    },
    {
      id: 'expiresAt',
      header: t('table.expiresAt'),
      cell: ({ row }) => (
        <time className="whitespace-nowrap tabular-nums" dateTime={row.original.expiresAt}>
          {formatDateTime(row.original.expiresAt, i18n.language)}
        </time>
      ),
    },
    {
      id: 'creator',
      header: t('table.creator'),
      cell: ({ row }) => (
        <span className="block max-w-44 truncate text-muted-foreground">
          {formatUserName(row.original.createdBy)}
        </span>
      ),
    },
    {
      id: 'createdAt',
      header: t('table.createdAt'),
      cell: ({ row }) => (
        <time
          className="whitespace-nowrap tabular-nums text-muted-foreground"
          dateTime={row.original.createdAt}
        >
          {formatDate(row.original.createdAt, i18n.language)}
        </time>
      ),
    },
  ];

  const headings = ['beneficiary', 'amount', 'status', 'expiresAt', 'creator', 'createdAt'] as const;

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-viewport-fit="">
      <PageHeader
        actions={
          canCreate ? (
            <Button disabled={state === 'loading'} onClick={onCreate} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('actions.create')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('title')}
      />

      <Card className="shrink-0">
        <CardContent className="grid gap-3 p-4">
          <div
            aria-label={t('filters.statusLabel')}
            className="flex flex-wrap items-center gap-2"
            role="group"
          >
            <span className="mr-1 text-xs font-medium text-muted-foreground">
              {t('filters.statusLabel')}
            </span>
            {PAYMENT_REQUEST_STATUSES.map((status) => {
              const active = search.status === status;
              return (
                <Button
                  aria-pressed={active}
                  key={status}
                  onClick={() => onSearchChange({ status: active ? undefined : status, page: 1 })}
                  size="sm"
                  type="button"
                  variant={active ? 'primary' : 'outline'}
                >
                  {t(`states.${status}`)}
                </Button>
              );
            })}
          </div>
          <div className="grid items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_10rem_10rem_auto]">
            <div className="min-w-0" key={`for-${clearCount}`}>
              {beneficiaryFilter}
            </div>
            <div className="min-w-0" key={`creator-${clearCount}`}>
              {creatorFilter}
            </div>
            <DayInput
              id={`${id}-from`}
              key={`from-${clearCount}`}
              label={t('filters.fromLabel')}
              onCommit={(from) => onSearchChange({ from, page: 1 })}
              value={search.from}
            />
            <DayInput
              id={`${id}-till`}
              key={`till-${clearCount}`}
              label={t('filters.tillLabel')}
              onCommit={(till) => onSearchChange({ till, page: 1 })}
              value={search.till}
            />
            <div className="flex h-10 items-center justify-end">
              <ClearFiltersButton
                disabled={!showClear}
                onClick={() => {
                  setClearCount((count) => count + 1);
                  onClearFilters();
                }}
              >
                {t('actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      {refreshFailed ? (
        <RefreshFailed message={t('table.refreshError')} onRetry={onRetry} />
      ) : null}

      <Card
        aria-busy={state === 'loading' || refreshing}
        className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
        data-testid="payment-requests-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div className="min-h-[26rem] overflow-auto lg:min-h-0 lg:flex-1">
            {state === 'loading' ? (
              <table className="w-full caption-bottom text-sm">
                <thead className="border-b border-border">
                  <tr>
                    {headings.map((heading) => (
                      <th
                        className={`h-9 whitespace-nowrap px-4 align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground ${heading === 'amount' ? 'text-right' : 'text-left'}`}
                        key={heading}
                      >
                        {t(`table.${heading}`)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border bg-card">
                  {SKELETON_ROWS.map((row) => (
                    <tr key={row}>
                      {headings.map((heading) => (
                        <td className="px-4 py-2.5 align-middle" key={heading}>
                          <Skeleton
                            className={heading === 'amount' ? 'ml-auto h-6 w-16' : 'h-6 w-24'}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : state === 'error' ? (
              <div className="flex h-full min-h-48 flex-col items-start justify-center gap-4 p-6">
                <Alert className="w-full" role="alert" variant="destructive">
                  {t('table.loadError')}
                </Alert>
                <Button onClick={onRetry} type="button" variant="outline">
                  {t('actions.retry')}
                </Button>
              </div>
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columns={columns}
                data={requests as BasePaymentRequestResponse[]}
                dense
                emptyMessage={t(showClear ? 'table.noMatches' : 'table.empty')}
                onRowClick={(request) => onSelect(request.uuid)}
                stickyHeader
              />
            )}
          </div>

          <PaginationFooter
            labels={{
              summary: t('table.pageSummary', {
                page: search.page,
                totalPages,
                count: totalCount,
              }),
              pageSize: t('table.pageSize'),
              navigation: t('table.paginationNav'),
              previous: t('actions.previous'),
              next: t('actions.next'),
              goToPage: (page) => t('table.goToPage', { page }),
            }}
            onPageChange={(page) => onSearchChange({ page })}
            onPageSizeChange={(pageSize) => onSearchChange({ pageSize, page: 1 })}
            page={search.page}
            pageSize={search.pageSize}
            pageSizes={PAGE_SIZES}
            state={state}
            totalPages={totalPages}
          />
        </CardContent>
      </Card>
    </div>
  );
}
