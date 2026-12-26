import type { BasePaymentRequestResponse } from '@sudosos/api';
import { MaintenanceNotice } from '@sudosos/auth';
import {
  Button,
  Card,
  CardContent,
  cn,
  EmptyState,
  Money,
  PageHeader,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Plus } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { DayInput } from '../../../lib/DayInput';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import {
  effectiveStatus,
  formatDate,
  formatDateTime,
  formatUserName,
  hasActiveFilters,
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
              className={cn('block max-w-56 truncate', ROW_LINK_CLASS)}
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
    {
      id: 'status',
      header: t('table.status'),
      cell: ({ row }) => <PaymentRequestStatusBadge status={effectiveStatus(row.original)} />,
    },
    {
      id: 'amount',
      header: t('table.amount'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-medium">
          <Money cents={row.original.amount.amount} locale={locale} />
        </span>
      ),
    },
  ];

  function handleClear() {
    setClearCount((count) => count + 1);
    onClearFilters();
  }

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
              <ClearFiltersButton disabled={!showClear} onClick={handleClear}>
                {t('actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      {refreshFailed ? (
        <RefreshFailed message={t('table.refreshError')} onRetry={onRetry} />
      ) : null}

      <TableCard
        columnClassNames={{ amount: 'text-right' }}
        columns={columns}
        data-testid="payment-requests-card"
        empty={{
          title: t(showClear ? 'table.noMatches' : 'table.empty'),
          action: showClear ? (
            <ClearFiltersButton onClick={handleClear}>
              {t('actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={t('table.loadError')}
        onRetry={onRetry}
        onRowClick={(request) => onSelect(request.uuid)}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount,
          onPageChange: (page) => onSearchChange({ page }),
          onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
        }}
        refreshing={refreshing}
        rows={requests}
        skeletonClassNames={{
          beneficiary: 'w-36',
          expiresAt: 'w-32',
          creator: 'w-32',
          createdAt: 'w-24',
          status: 'w-20',
          amount: 'w-16',
        }}
        state={state}
      />
    </div>
  );
}
