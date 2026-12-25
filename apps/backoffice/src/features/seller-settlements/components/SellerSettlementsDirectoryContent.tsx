import type { BalanceResponse, SellerPayoutResponse } from '@sudosos/api';
import {
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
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
  Skeleton,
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
import { DayInput } from '../../../lib/DayInput';
import { PaginationFooter } from '../../../lib/PaginationFooter';
import {
  formatOrganName,
  formatSellerPayoutNumber,
  formatSettlementPeriod,
  hasActiveDirectoryFilters,
  isReversedPayout,
  SELLER_SETTLEMENT_PAGE_SIZES,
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
  organFilter?: ReactNode;
  trail: readonly BreadcrumbCrumb[];
  onTabChange: (tab: SellerSettlementTab) => void;
  onSearchChange: (patch: Partial<SellerSettlementsSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onSelectPayout: (id: number) => void;
  onNewSettlement: () => void;
  onSettleOrgan: (organId: number) => void;
}

const SKELETON_ROWS = 5;

function DirectoryLoadingTable() {
  return (
    <div className="divide-y divide-border" data-testid="seller-settlements-loading-table">
      {Array.from({ length: SKELETON_ROWS }, (_, idx) => (
        <div className="grid grid-cols-6 items-center gap-4 px-4 py-3" key={idx}>
          <Skeleton className="h-4 w-24" />
          <Skeleton className="h-4 w-28" />
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-4 w-32" />
          <Skeleton className="h-5 w-20" />
          <Skeleton className="ml-auto h-4 w-16" />
        </div>
      ))}
    </div>
  );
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
  organFilter,
  trail,
  onTabChange,
  onSearchChange,
  onClearFilters,
  onRetry,
  onSelectPayout,
  onNewSettlement,
  onSettleOrgan,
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
  const totalPages = Math.max(1, Math.ceil(totalCount / search.pageSize));

  const columns: ColumnDef<SellerPayoutResponse>[] = [
    {
      id: 'number',
      header: t('table.number'),
      cell: ({ row }) => {
        const number = formatSellerPayoutNumber(row.original.id);
        return (
          <Link
            className="font-medium text-foreground hover:underline"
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
      cell: ({ row }) => formatOrganName(row.original.requestedBy),
    },
    {
      id: 'reference',
      header: t('table.reference'),
      cell: ({ row }) => (
        <span className="line-clamp-1 max-w-xs text-foreground">{row.original.reference}</span>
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
      header: () => <div className="text-right">{t('table.amount')}</div>,
      cell: ({ row }) => (
        <div className="text-right font-medium">
          <Money cents={row.original.amount.amount} locale={locale} />
        </div>
      ),
    },
  ];

  const readyColumns: ColumnDef<BalanceResponse>[] = [
    {
      id: 'organ',
      header: t('table.organ'),
      cell: ({ row }) => (
        <div className="flex items-center gap-2">
          <span className="font-medium text-foreground">{formatOrganName(row.original)}</span>
          {row.original.active === false ? (
            <Badge variant="neutral">{t('create.inactiveBadge')}</Badge>
          ) : null}
        </div>
      ),
    },
    {
      id: 'balance',
      header: () => <div className="text-right">{t('table.balance')}</div>,
      cell: ({ row }) => (
        <div className="text-right font-medium">
          <Money cents={row.original.amount.amount} locale={locale} />
        </div>
      ),
    },
    {
      id: 'action',
      header: () => <div className="text-right">{t('table.action')}</div>,
      cell: ({ row }) => (
        <div className="text-right">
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
        </div>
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
        data-testid="seller-settlements-directory-card"
      >
        <CardContent className="flex flex-col justify-between p-0 lg:min-h-0 lg:flex-1">
          <div className="min-h-0 overflow-auto lg:flex-1">
            {state === 'failed' ? (
              <div className="p-6">
                <EmptyState
                  action={
                    <Button onClick={onRetry} type="button" variant="outline">
                      {t('actions.retry')}
                    </Button>
                  }
                  description={t('states.failedDescription')}
                  title={t('states.failedTitle')}
                />
              </div>
            ) : state === 'loading' ? (
              <DirectoryLoadingTable />
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columns={columns}
                data={payouts as SellerPayoutResponse[]}
                dense
                emptyMessage={t(showClear ? 'table.noMatches' : 'table.empty')}
                onRowClick={(payout) => onSelectPayout(payout.id)}
                stickyHeader
              />
            )}
          </div>

          {state !== 'failed' ? (
            <PaginationFooter
              data-testid="seller-settlements-pagination"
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
              pageSizes={SELLER_SETTLEMENT_PAGE_SIZES}
              state={state === 'loading' ? 'loading' : 'loaded'}
              totalPages={totalPages}
            />
          ) : null}
        </CardContent>
      </Card>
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
        >
          <TabsList className="shrink-0">
            <TabsTrigger value="all">{t('tabs.all')}</TabsTrigger>
            <TabsTrigger value="ready">
              {t('tabs.ready')}
              {readyOrgans.length > 0 ? (
                <Badge className="ml-2" variant="neutral">
                  {readyOrgans.length}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
          <TabsContent className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1" value="all">
            {allTabBody}
          </TabsContent>
          <TabsContent className="mt-4 flex flex-col gap-4 lg:min-h-0 lg:flex-1" value="ready">
            <Card
              className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1"
              data-testid="seller-settlements-ready-card"
            >
              <CardContent className="flex flex-col p-0 lg:min-h-0 lg:flex-1">
                <p className="shrink-0 border-b border-border px-4 py-2.5 text-xs text-muted-foreground">
                  {t('table.readyNote')}
                </p>
                <div className="min-h-0 overflow-auto lg:flex-1">
                  {readyLoading ? (
                    <DirectoryLoadingTable />
                  ) : (
                    <DataTable
                      className="overflow-visible rounded-none border-0"
                      columns={readyColumns}
                      data={readyOrgans as BalanceResponse[]}
                      dense
                      emptyMessage={t('table.readyEmpty')}
                      onRowClick={(organ) => onSettleOrgan(organ.id)}
                      stickyHeader
                    />
                  )}
                </div>
              </CardContent>
            </Card>
          </TabsContent>
        </Tabs>
      ) : (
        allTabBody
      )}
    </div>
  );
}
