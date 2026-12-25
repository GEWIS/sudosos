import { formatPayoutReference, type BasePayoutRequestResponse } from '@sudosos/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  cn,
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
import { DayInput } from '../../../lib/DayInput';
import { PaginationFooter } from '../../../lib/PaginationFooter';
import {
  formatDate,
  formatUserName,
  hasActivePayoutFilters,
  PAYOUT_PAGE_SIZES,
  PAYOUT_STATES,
  togglePayoutStatus,
  type MemberPayoutsSearch,
} from '../hooks/member-payouts.pure';
import { PayoutStatusBadge } from './PayoutStatusBadge';

export type MemberPayoutsDirectoryState = 'loading' | 'error' | 'loaded';

export interface MemberPayoutsDirectoryContentProps {
  state: MemberPayoutsDirectoryState;
  payouts: readonly BasePayoutRequestResponse[];
  totalCount: number;
  search: MemberPayoutsSearch;
  canList: boolean;
  canCreate: boolean;
  trail: readonly BreadcrumbCrumb[];
  requesterFilter?: ReactNode;
  approverFilter?: ReactNode;
  onSearchChange: (patch: Partial<MemberPayoutsSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onNewPayout: () => void;
  onSelectPayout: (payoutId: number) => void;
}

const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export function MemberPayoutsDirectoryContent({
  state,
  payouts,
  totalCount,
  search,
  canList,
  canCreate,
  trail,
  requesterFilter,
  approverFilter,
  onSearchChange,
  onClearFilters,
  onRetry,
  onNewPayout,
  onSelectPayout,
}: MemberPayoutsDirectoryContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'member-payouts' });
  const id = useId();
  const [clearCount, setClearCount] = useState(0);
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));
  const showClear = hasActivePayoutFilters(search);

  const columns: ColumnDef<BasePayoutRequestResponse>[] = [
    {
      id: 'reference',
      header: t('table.reference'),
      cell: ({ row }) => {
        const reference = formatPayoutReference(row.original.id);
        return (
          <Link
            className="block whitespace-nowrap font-medium tabular-nums text-foreground underline-offset-4 group-hover:text-accent-text hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            params={{ payoutId: String(row.original.id) }}
            state={breadcrumbLinkState(trail)}
            to="/member-payouts/$payoutId"
          >
            <span data-proof-mask="compact">{reference}</span>
          </Link>
        );
      },
    },
    {
      id: 'requester',
      header: t('table.requester'),
      cell: ({ row }) => {
        const name = formatUserName(row.original.requestedBy);
        return (
          <span className="block max-w-48 truncate" title={name}>
            {name}
          </span>
        );
      },
    },
    {
      id: 'status',
      header: t('table.status'),
      cell: ({ row }) => <PayoutStatusBadge state={row.original.status} />,
    },
    {
      id: 'approver',
      header: t('table.approver'),
      cell: ({ row }) => {
        const name = row.original.approvedBy ? formatUserName(row.original.approvedBy) : '';
        return (
          <span
            className="block max-w-44 truncate text-muted-foreground"
            title={name || undefined}
          >
            {name || t('table.none')}
          </span>
        );
      },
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
      id: 'updatedAt',
      header: t('table.updatedAt'),
      cell: ({ row }) => (
        <time
          className="whitespace-nowrap tabular-nums text-muted-foreground"
          dateTime={row.original.updatedAt}
        >
          {formatDate(row.original.updatedAt, i18n.language)}
        </time>
      ),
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
  ];

  const skeletonColumns = [
    { key: 'reference', label: t('table.reference'), width: 'w-24' },
    { key: 'requester', label: t('table.requester'), width: 'w-36' },
    { key: 'status', label: t('table.status'), width: 'w-20' },
    { key: 'approver', label: t('table.approver'), width: 'w-32' },
    { key: 'createdAt', label: t('table.createdAt'), width: 'w-24' },
    { key: 'updatedAt', label: t('table.updatedAt'), width: 'w-24' },
    { key: 'amount', label: t('table.amount'), width: 'ml-auto w-16' },
  ];

  if (!canList) {
    return (
      <div className="flex flex-col gap-4">
        <PageHeader className="shrink-0" title={t('title')} />
        <Card>
          <CardContent className="p-8">
            <EmptyState
              description={t('detail.noAccessDescription')}
              title={t('detail.noAccessTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1" data-viewport-fit="">
      <PageHeader
        actions={
          canCreate ? (
            <Button onClick={onNewPayout} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('actions.newPayout')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('title')}
      />

      <Card className="shrink-0" data-testid="member-payouts-filters-card">
        <CardContent className="grid gap-3 p-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t('filters.statusLabel')}>
            <span className="mr-1 text-xs font-medium text-muted-foreground">
              {t('filters.statusLabel')}
            </span>
            {PAYOUT_STATES.map((statusOption) => {
              const active = search.status.includes(statusOption);
              return (
                <Button
                  aria-pressed={active}
                  key={statusOption}
                  onClick={() =>
                    onSearchChange({
                      status: togglePayoutStatus(search.status, statusOption),
                      page: 1,
                    })
                  }
                  size="sm"
                  type="button"
                  variant={active ? 'primary' : 'outline'}
                >
                  {t(`states.${statusOption}`)}
                </Button>
              );
            })}
          </div>

          <div
            className={cn(
              'grid items-end gap-3 sm:grid-cols-2',
              requesterFilter && approverFilter
                ? 'lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1.25fr)_10rem_10rem_auto]'
                : 'lg:grid-cols-[11rem_11rem_auto]',
            )}
            data-testid="member-payouts-filter-row"
          >
            {requesterFilter ? (
              <div className="min-w-0" key={`req-${clearCount}`}>
                {requesterFilter}
              </div>
            ) : null}

            {approverFilter ? (
              <div className="min-w-0" key={`app-${clearCount}`}>
                {approverFilter}
              </div>
            ) : null}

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
              <Button
                className={
                  showClear
                    ? 'whitespace-nowrap'
                    : 'whitespace-nowrap border border-transparent'
                }
                disabled={!showClear}
                onClick={() => {
                  setClearCount((count) => count + 1);
                  onClearFilters();
                }}
                size="sm"
                type="button"
                variant={showClear ? 'outline' : 'ghost'}
              >
                {t('actions.clearFilters')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card
        className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
        data-testid="member-payouts-directory-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div className="min-h-0 overflow-auto lg:flex-1">
            {state === 'loading' ? (
              <div aria-busy="true" className="w-full" data-testid="member-payouts-loading-table">
                <table className="w-full caption-bottom text-sm">
                  <thead className="sticky top-0 z-10 border-b border-border bg-card/95 backdrop-blur-xs">
                    <tr>
                      {skeletonColumns.map((column) => (
                        <th
                          className={`h-9 whitespace-nowrap px-4 align-middle text-xs font-medium tracking-[0.02em] text-muted-foreground ${column.key === 'amount' ? 'text-right' : 'text-left'}`}
                          key={column.key}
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
                          <td className="px-4 py-2.5 align-middle" key={column.key}>
                            <Skeleton className={`h-5 ${column.width}`} />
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
                data-testid="member-payouts-error-state"
              >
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
                data={payouts as BasePayoutRequestResponse[]}
                dense
                emptyMessage={t(showClear ? 'table.noMatches' : 'table.empty')}
                onRowClick={(payout) => onSelectPayout(payout.id)}
                stickyHeader
              />
            )}
          </div>

          <PaginationFooter
            data-testid="member-payouts-pagination"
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
            pageSizes={PAYOUT_PAGE_SIZES}
            state={state}
            totalPages={totalPages}
          />
        </CardContent>
      </Card>
    </div>
  );
}
