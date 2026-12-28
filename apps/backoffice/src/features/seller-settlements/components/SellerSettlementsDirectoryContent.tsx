import type { BalanceResponse, SellerPayoutResponse } from '@sudosos/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  cn,
  EmptyState,
  Input,
  Label,
  Money,
  PageHeader,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Plus, Search } from 'lucide-react';
import { useId, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  breadcrumbLinkState,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../lib/ClearFiltersButton';
import { DayInput } from '../../../lib/DayInput';
import { ROW_LINK_CLASS, TableCard } from '../../../lib/TableCard';
import {
  formatOrganName,
  formatSellerPayoutNumber,
  formatSettlementPeriod,
  hasActiveDirectoryFilters,
  isReversedPayout,
  type SellerSettlementsSearch,
  type SellerSettlementStatusFilter,
  type SellerSettlementTab,
} from '../hooks/seller-settlements.pure';
import { SettlementStatusBadge } from './SettlementStatusBadge';

export type SellerSettlementsDirectoryState = 'loading' | 'ready' | 'failed' | 'noAccess';

export interface SellerSettlementsDirectoryContentProps {
  state: SellerSettlementsDirectoryState;
  search: SellerSettlementsSearch;
  payouts: readonly SellerPayoutResponse[];
  totalCount: number;
  canCreate: boolean;
  canShowReadyTab: boolean;
  isOrganScoped: boolean;
  readyOrgans?: readonly BalanceResponse[];
  readyLoading?: boolean;
  readyFailed?: boolean;
  organFilter?: ReactNode;
  trail: readonly BreadcrumbCrumb[];
  onTabChange: (tab: SellerSettlementTab) => void;
  onSearchChange: (patch: Partial<SellerSettlementsSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onSelectPayout: (id: number) => void;
  onNewSettlement: () => void;
  onSettleOrgan: (organId: number) => void;
  onRetryReady?: () => void;
}

export function SellerSettlementsDirectoryContent({
  state,
  search,
  payouts,
  totalCount,
  canCreate,
  canShowReadyTab,
  isOrganScoped,
  readyOrgans = [],
  readyLoading = false,
  readyFailed = false,
  organFilter,
  trail,
  onTabChange,
  onSearchChange,
  onClearFilters,
  onRetry,
  onSelectPayout,
  onNewSettlement,
  onSettleOrgan,
  onRetryReady,
}: SellerSettlementsDirectoryContentProps) {
  const id = useId();
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });
  const [clearCount, setClearCount] = useState(0);
  const locale = i18n.language === 'nl' ? 'nl-NL' : 'en-NL';

  if (state === 'noAccess') {
    return (
      <div className="grid gap-6">
        <PageHeader title={t('title')} />
        <Card>
          <CardContent className="p-6">
            <EmptyState
              description={t('states.noAccessDescription')}
              title={t('states.noAccessTitle')}
            />
          </CardContent>
        </Card>
      </div>
    );
  }

  const showClear = hasActiveDirectoryFilters(search, isOrganScoped);
  const tableState = state === 'failed' ? 'error' : state === 'loading' ? 'loading' : 'loaded';
  const readyState = readyFailed ? 'error' : readyLoading ? 'loading' : 'loaded';

  function handleClear() {
    setClearCount((count) => count + 1);
    onClearFilters();
  }

  const columns: ColumnDef<SellerPayoutResponse>[] = [
    {
      id: 'number',
      header: t('table.number'),
      cell: ({ row }) => {
        const number = formatSellerPayoutNumber(row.original.id);
        return (
          <Link
            className={cn('block whitespace-nowrap tabular-nums', ROW_LINK_CLASS)}
            onClick={(event) => event.stopPropagation()}
            params={{ settlementId: String(row.original.id) }}
            state={breadcrumbLinkState(trail)}
            to="/seller-settlements/$settlementId"
          >
            <span data-proof-mask="compact">{number}</span>
          </Link>
        );
      },
    },
    {
      id: 'organ',
      header: t('table.organ'),
      cell: ({ row }) => (
        <span className="block max-w-xs truncate">{formatOrganName(row.original.requestedBy)}</span>
      ),
    },
    {
      id: 'reference',
      header: t('table.reference'),
      cell: ({ row }) => (
        <span className="block max-w-xs truncate text-foreground">{row.original.reference}</span>
      ),
    },
    {
      id: 'period',
      header: t('table.period'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap text-muted-foreground" data-proof-mask="fixed">
          {formatSettlementPeriod(row.original.startDate, row.original.endDate, locale)}
        </span>
      ),
    },
    {
      id: 'status',
      header: t('table.status'),
      cell: ({ row }) => <SettlementStatusBadge reversed={isReversedPayout(row.original)} />,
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

  const readyColumns: ColumnDef<BalanceResponse>[] = [
    {
      id: 'organ',
      header: t('table.organ'),
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <span className="whitespace-nowrap font-medium text-foreground">
            {formatOrganName(row.original)}
          </span>
          {row.original.active === false ? (
            <Badge variant="neutral">{t('create.inactiveBadge')}</Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: 'balance',
      header: t('table.balance'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap font-medium">
          <Money cents={row.original.amount.amount} locale={locale} />
        </span>
      ),
    },
    {
      id: 'action',
      header: () => <span className="sr-only">{t('table.action')}</span>,
      cell: ({ row }) => (
        <Button
          onClick={(event) => {
            event.stopPropagation();
            onSettleOrgan(row.original.id);
          }}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('actions.settle')}
        </Button>
      ),
    },
  ];

  const allTabBody = (
    <>
      <Card className="shrink-0">
        <CardContent className="grid gap-4 p-4">
          {isOrganScoped ? (
            <p className="text-xs text-muted-foreground">{t('filters.organScopedNote')}</p>
          ) : null}
          <div
            className={
              organFilter
                ? 'grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_minmax(0,1fr)_9.5rem_10rem_10rem_auto]'
                : 'grid grid-cols-1 items-end gap-3 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.2fr)_9.5rem_10rem_10rem_auto]'
            }
          >
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${id}-reference`}>{t('filters.searchLabel')}</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  className="pl-9"
                  id={`${id}-reference`}
                  onChange={(event) => onSearchChange({ q: event.target.value, page: 1 })}
                  placeholder={t('filters.searchPlaceholder')}
                  type="search"
                  value={search.q}
                />
              </div>
            </div>

            {organFilter ? <div className="min-w-0">{organFilter}</div> : null}

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${id}-status`} id={`${id}-status-label`}>
                {t('filters.statusLabel')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({ status: value as SellerSettlementStatusFilter, page: 1 })
                }
                value={search.status}
              >
                <SelectTrigger aria-labelledby={`${id}-status-label`} id={`${id}-status`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('filters.statusAll')}</SelectItem>
                  <SelectItem value="active">{t('filters.statusActive')}</SelectItem>
                  <SelectItem value="reversed">{t('filters.statusReversed')}</SelectItem>
                </SelectContent>
              </Select>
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

      <TableCard
        columnClassNames={{ amount: 'text-right' }}
        columns={columns}
        data-testid="seller-settlements-directory-card"
        empty={{
          title: t(showClear ? 'table.noMatches' : 'table.empty'),
          action: showClear ? (
            <ClearFiltersButton onClick={handleClear}>
              {t('actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={t('states.failedTitle')}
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
          number: 'w-24',
          organ: 'w-28',
          reference: 'w-36',
          period: 'w-32',
          status: 'w-20',
          amount: 'w-16',
        }}
        state={tableState}
      />
    </>
  );

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-testid="seller-settlements-directory-view"
      data-viewport-fit=""
    >
      <PageHeader
        actions={
          canCreate ? (
            <Button onClick={onNewSettlement} type="button" variant="primary">
              <Plus aria-hidden="true" className="size-4" />
              {t('actions.newSettlement')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('title')}
      />

      {canShowReadyTab ? (
        <Tabs
          className="lg:min-h-0 lg:flex-1"
          onValueChange={(next) => onTabChange(next === 'ready' ? 'ready' : 'all')}
          value={search.tab}
          variant="underline"
        >
          <TabsList className="shrink-0">
            <TabsTrigger value="all">{t('tabs.all')}</TabsTrigger>
            <TabsTrigger value="ready">
              <span>{t('tabs.ready')}</span>
              {readyOrgans.length > 0 ? (
                <Badge className="px-1.5 py-0 text-[11px] leading-4" variant="neutral">
                  {readyOrgans.length}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
          <TabsContent className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1" value="all">
            {allTabBody}
          </TabsContent>
          <TabsContent className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1" value="ready">
            <TableCard
              columnClassNames={{ balance: 'text-right', action: 'text-right' }}
              columns={readyColumns}
              data-testid="seller-settlements-ready-card"
              empty={{ title: t('table.readyEmpty') }}
              errorMessage={t('states.failedTitle')}
              header={
                <p className="shrink-0 border-b border-border px-6 py-2.5 text-xs text-muted-foreground">
                  {t('table.readyNote')}
                </p>
              }
              onRetry={onRetryReady ?? onRetry}
              onRowClick={(organ) => onSettleOrgan(organ.id)}
              rows={readyOrgans}
              skeletonClassNames={{
                organ: 'w-36',
                balance: 'w-20',
                action: 'w-28',
              }}
              skeletonRows={5}
              state={readyState}
              tallRows
            />
          </TabsContent>
        </Tabs>
      ) : (
        allTabBody
      )}
    </div>
  );
}
