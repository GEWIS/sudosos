import type { BaseInvoiceResponse, InvoiceState } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  cn,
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
import { breadcrumbLinkState, type BreadcrumbCrumb } from '../../../../layouts/breadcrumb.pure';
import { ClearFiltersButton } from '../../../../lib/ClearFiltersButton';
import { DayInput } from '../../../../lib/DayInput';
import { ROW_LINK_CLASS, TableCard } from '../../../../lib/TableCard';
import { formatDate } from '../../hooks/days.pure';
import { isInvoiceOverdue } from '../../hooks/invoice-state.pure';
import { recipientName } from '../../hooks/recipient.pure';
import {
  hasActiveInvoiceFilters,
  type InvoicesDirectoryTab,
  type InvoicesSearch,
} from '../../hooks/search.pure';
import { InvoiceStateBadge } from '../InvoiceStateBadge';

export type InvoicesDirectoryState = 'loading' | 'error' | 'loaded';

export interface InvoicesDirectoryContentProps {
  state: InvoicesDirectoryState;
  invoices: readonly BaseInvoiceResponse[];
  totalCount: number;
  search: InvoicesSearch;
  canCreate: boolean;
  canList: boolean;
  canSeeTodo?: boolean;
  todoCount?: number;
  todoContent?: ReactNode;
  trail: readonly BreadcrumbCrumb[];
  driftBanner?: ReactNode;
  recipientFilter?: ReactNode;
  onTabChange?: (tab: InvoicesDirectoryTab) => void;
  onSearchChange: (patch: Partial<InvoicesSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onNewInvoice: () => void;
  onSelectInvoice: (invoiceId: number) => void;
}

const STATES: readonly InvoiceState[] = ['CREATED', 'SENT', 'PAID', 'DELETED'];

export function InvoicesDirectoryContent({
  state,
  invoices,
  totalCount,
  search,
  canCreate,
  canList,
  canSeeTodo = false,
  todoCount = 0,
  todoContent,
  trail,
  driftBanner,
  recipientFilter,
  onTabChange,
  onSearchChange,
  onClearFilters,
  onRetry,
  onNewInvoice,
  onSelectInvoice,
}: InvoicesDirectoryContentProps) {
  const { t, i18n } = useTranslation();
  const id = useId();
  const [clearCount, setClearCount] = useState(0);
  const showClear = hasActiveInvoiceFilters(search);
  const showTabs = canSeeTodo && (canList || canCreate);
  const activeTab: InvoicesDirectoryTab = showTabs ? search.tab : 'all';

  function handleClear() {
    setClearCount((count) => count + 1);
    onClearFilters();
  }

  const columns: ColumnDef<BaseInvoiceResponse>[] = [
    {
      id: 'reference',
      header: t('invoices.table.reference'),
      cell: ({ row }) => (
        <Link
          className={cn('block max-w-48 truncate', ROW_LINK_CLASS)}
          params={{ invoiceId: String(row.original.id) }}
          state={breadcrumbLinkState(trail)}
          title={row.original.reference}
          to="/invoices/$invoiceId"
        >
          {row.original.reference || `#${row.original.id}`}
        </Link>
      ),
    },
    {
      id: 'recipient',
      header: t('invoices.table.recipient'),
      cell: ({ row }) => {
        const name = recipientName(row.original.to);
        return (
          <span className="block max-w-48 truncate" title={name}>
            {name}
          </span>
        );
      },
    },
    {
      id: 'description',
      header: t('invoices.table.description'),
      cell: ({ row }) => (
        <span
          className="block max-w-56 truncate text-muted-foreground"
          title={row.original.description}
        >
          {row.original.description}
        </span>
      ),
    },
    {
      id: 'date',
      header: t('invoices.table.date'),
      cell: ({ row }) => (
        <time
          className="whitespace-nowrap tabular-nums text-muted-foreground"
          dateTime={row.original.date}
        >
          {formatDate(row.original.date, i18n.language)}
        </time>
      ),
    },
    {
      id: 'state',
      header: t('invoices.table.state'),
      cell: ({ row }) => (
        <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
          <InvoiceStateBadge state={row.original.currentState.state} />
          {isInvoiceOverdue(row.original) ? (
            <Badge data-testid="invoice-overdue-badge" variant="destructive">
              {t('invoices.states.overdue')}
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      id: 'total',
      header: t('invoices.table.total'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          <Money cents={row.original.totalInclVat.amount} />
        </span>
      ),
    },
  ];

  const allInvoicesContent = canList ? (
    <>
      <Card className="shrink-0" data-testid="invoices-filters-card">
        <CardContent className="p-4">
          <div
            className={cn(
              'grid items-end gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:gap-3',
              recipientFilter
                ? 'xl:grid-cols-[minmax(0,1.5fr)_minmax(9rem,1fr)_minmax(0,1.25fr)_9.5rem_9.5rem_auto]'
                : 'xl:grid-cols-[minmax(0,1.5fr)_minmax(9rem,1fr)_9.5rem_9.5rem_auto]',
            )}
            data-testid="invoices-filter-row"
          >
            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${id}-search`}>{t('invoices.filters.searchLabel')}</Label>
              <div className="relative">
                <Search
                  aria-hidden="true"
                  className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
                />
                <Input
                  className="pl-9"
                  id={`${id}-search`}
                  onChange={(event) => onSearchChange({ q: event.target.value, page: 1 })}
                  placeholder={t('invoices.filters.searchPlaceholder')}
                  type="search"
                  value={search.q}
                />
              </div>
            </div>

            <div className="flex min-w-0 flex-col gap-1.5">
              <Label htmlFor={`${id}-state`} id={`${id}-state-label`}>
                {t('invoices.filters.stateLabel')}
              </Label>
              <Select
                onValueChange={(value) =>
                  onSearchChange({
                    state: value === 'all' ? '' : (value as InvoiceState),
                    page: 1,
                  })
                }
                value={search.state || 'all'}
              >
                <SelectTrigger aria-labelledby={`${id}-state-label`} id={`${id}-state`}>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">{t('invoices.filters.stateAll')}</SelectItem>
                  {STATES.map((option) => (
                    <SelectItem key={option} value={option}>
                      {t(`invoices.states.${option}`)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {recipientFilter ? (
              <div className="min-w-0" key={clearCount}>
                {recipientFilter}
              </div>
            ) : null}

            <DayInput
              id={`${id}-from`}
              key={`from-${clearCount}`}
              label={t('invoices.filters.fromLabel')}
              onCommit={(from) => onSearchChange({ from, page: 1 })}
              value={search.from}
            />
            <DayInput
              id={`${id}-till`}
              key={`till-${clearCount}`}
              label={t('invoices.filters.tillLabel')}
              onCommit={(till) => onSearchChange({ till, page: 1 })}
              value={search.till}
            />

            <div className="flex h-10 items-center justify-end">
              <ClearFiltersButton disabled={!showClear} onClick={handleClear}>
                {t('invoices.actions.clearFilters')}
              </ClearFiltersButton>
            </div>
          </div>
        </CardContent>
      </Card>

      {driftBanner}

      <TableCard
        columnClassNames={{ total: 'text-right' }}
        columns={columns}
        data-testid="invoices-directory-card"
        empty={{
          title: t(showClear ? 'invoices.table.noMatches' : 'invoices.table.empty'),
          action: showClear ? (
            <ClearFiltersButton onClick={handleClear}>
              {t('invoices.actions.clearFilters')}
            </ClearFiltersButton>
          ) : undefined,
        }}
        errorMessage={t('invoices.table.loadError')}
        onRetry={onRetry}
        onRowClick={(invoice) => onSelectInvoice(invoice.id)}
        pagination={{
          page: search.page,
          pageSize: search.pageSize,
          totalCount,
          onPageChange: (page) => onSearchChange({ page }),
          onPageSizeChange: (pageSize) => onSearchChange({ pageSize, page: 1 }),
        }}
        rows={invoices}
        skeletonClassNames={{
          reference: 'w-28',
          recipient: 'w-36',
          description: 'w-44',
          date: 'w-24',
          state: 'w-16',
          total: 'w-16',
        }}
        state={state}
      />
    </>
  ) : (
    <Alert variant="info">{t('invoices.table.noAccess')}</Alert>
  );

  return (
    <div
      className="flex flex-col gap-4 lg:min-h-0 lg:flex-1"
      data-viewport-fit={canList || activeTab === 'todo' ? '' : undefined}
    >
      <PageHeader
        actions={
          canCreate ? (
            <Button onClick={onNewInvoice} type="button">
              <Plus aria-hidden="true" className="size-4" />
              {t('invoices.actions.newInvoice')}
            </Button>
          ) : undefined
        }
        className="shrink-0"
        title={t('invoices.title')}
      />

      {showTabs ? (
        <Tabs
          className="flex flex-col lg:min-h-0 lg:flex-1"
          data-testid="invoices-directory-tabs"
          onValueChange={(value) => onTabChange?.(value === 'todo' ? 'todo' : 'all')}
          value={activeTab}
          variant="underline"
        >
          <TabsList className="shrink-0">
            <TabsTrigger value="all">{t('invoices.tabs.all')}</TabsTrigger>
            <TabsTrigger value="todo">
              <span>{t('invoices.tabs.todo')}</span>
              {todoCount > 0 ? (
                <Badge className="px-1.5 py-0 text-[11px] leading-4" variant="neutral">
                  {todoCount}
                </Badge>
              ) : null}
            </TabsTrigger>
          </TabsList>
          <TabsContent
            className="mt-4 hidden flex-col gap-4 data-[state=active]:flex lg:min-h-0 lg:flex-1"
            value="all"
          >
            {allInvoicesContent}
          </TabsContent>
          <TabsContent
            className="mt-4 hidden flex-col gap-4 data-[state=active]:flex lg:min-h-0 lg:flex-1"
            value="todo"
          >
            {todoContent}
          </TabsContent>
        </Tabs>
      ) : (
        allInvoicesContent
      )}
    </div>
  );
}
