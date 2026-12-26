import { formatPayoutReference, type BasePayoutRequestResponse } from '@sudosos/api';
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
  formatDate,
  formatUserName,
  hasActivePayoutFilters,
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
  const showClear = hasActivePayoutFilters(search);

  const columns: ColumnDef<BasePayoutRequestResponse>[] = [
    {
      id: 'reference',
      header: t('table.reference'),
      cell: ({ row }) => {
        const reference = formatPayoutReference(row.original.id);
        return (
          <Link
            className={cn('block whitespace-nowrap tabular-nums', ROW_LINK_CLASS)}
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
      id: 'status',
      header: t('table.status'),
      cell: ({ row }) => <PayoutStatusBadge state={row.original.status} />,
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
              <ClearFiltersButton disabled={!showClear} onClick={handleClear}>
                {t('actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      <TableCard
        columnClassNames={{ amount: 'text-right' }}
        columns={columns}
        data-testid="member-payouts-directory-card"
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
        onRowClick={(payout) => onSelectPayout(payout.id)}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount,
          onPageChange: (page) => onSearchChange({ page }),
          onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
        }}
        rows={payouts}
        skeletonClassNames={{
          reference: 'w-24',
          requester: 'w-36',
          approver: 'w-32',
          createdAt: 'w-24',
          updatedAt: 'w-24',
          status: 'w-20',
          amount: 'w-16',
        }}
        state={state}
      />
    </div>
  );
}
