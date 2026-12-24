import type { TransferResponse, TransferSummaryResponse } from '@sudosos/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  DataTable,
  EmptyState,
  Money,
  Skeleton,
  cn,
  type ColumnDef,
} from '@sudosos/ui';
import { Link } from '@tanstack/react-router';
import { Check } from 'lucide-react';
import { useCallback, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  breadcrumbLinkState,
  extendBreadcrumbTrail,
  type BreadcrumbCrumb,
} from '../../../layouts/breadcrumb.pure';
import { DateRangePicker } from '../../../lib/DateRangePicker';
import { parseInstant } from '../../../lib/period.pure';
import { formatDateTime, formatExactTime, searchRecord, userFullName } from '../hooks/format.pure';
import { TRANSFER_ACCOUNT_TYPES } from '../hooks/transferForm.pure';
import {
  hasActiveTransferFilters,
  TRANSFER_CATEGORY_FILTERS,
  toTransactionsTransfersSearchParams,
  type TransactionsTransfersSearch,
  type TransferCategoryFilter,
} from '../hooks/searchParams.pure';
import { summaryGroups, summaryTotals } from '../hooks/summary.pure';
import { transferCategory } from '../hooks/transferCategory.pure';
import { AccountPicker } from './AccountPicker';

export type TransfersListState = 'loading' | 'error' | 'loaded';
export type SummaryListState = 'loading' | 'error' | 'loaded';

export interface TransfersTabContentProps {
  search: TransactionsTransfersSearch;
  state: TransfersListState;
  transfers: readonly TransferResponse[];
  totalCount: number;
  summaryState: SummaryListState;
  summary?: TransferSummaryResponse;
  canListUsers: boolean;
  trail?: readonly BreadcrumbCrumb[];
  onSearchChange: (patch: Partial<TransactionsTransfersSearch>) => void;
  onClearFilters: () => void;
  onRetry: () => void;
  onRetrySummary: () => void;
  onSelectTransfer?: (id: number) => void;
}

const PAGE_SIZE = 25;
const SKELETON_ROWS = [0, 1, 2, 3, 4, 5, 6, 7] as const;
const EMPTY_SELECTION: ReadonlySet<number> = new Set();

interface SelectionState {
  scope: string;
  ids: ReadonlySet<number>;
}

interface TransferSelectionCheckboxProps {
  checked: boolean;
  indeterminate?: boolean;
  label: string;
  onChange: () => void;
}

function TransferSelectionCheckbox({
  checked,
  indeterminate = false,
  label,
  onChange,
}: TransferSelectionCheckboxProps) {
  const setRef = useCallback(
    (node: HTMLInputElement | null) => {
      if (node) node.indeterminate = indeterminate;
    },
    [indeterminate],
  );

  return (
    <input
      aria-label={label}
      checked={checked}
      className="size-4 cursor-pointer rounded border-border accent-primary"
      onChange={onChange}
      onClick={(event) => event.stopPropagation()}
      ref={setRef}
      type="checkbox"
    />
  );
}

function TransfersTableSkeleton() {
  const { t } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const headers = [
    t('transfers.selectAll'),
    t('transfers.columns.date'),
    t('transfers.columns.number'),
    t('transfers.columns.category'),
    t('transfers.columns.from'),
    t('transfers.columns.to'),
    t('transfers.columns.description'),
    t('transfers.columns.amount'),
  ];
  return (
    <div aria-busy="true" className="w-full overflow-x-auto" data-testid="transfers-loading-table">
      <table className="w-full caption-bottom text-sm">
        <thead className="border-b border-border bg-muted/50">
          <tr>
            {headers.map((header) => (
              <th className="h-9 px-4 text-left align-middle text-xs font-medium" key={header}>
                <span className="sr-only">{header}</span>
                <Skeleton aria-hidden="true" className="h-3 w-20" />
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border bg-card">
          {SKELETON_ROWS.map((row) => (
            <tr key={row}>
              {[0, 1, 2, 3, 4, 5, 6, 7].map((column) => (
                <td className="px-4 py-2.5" key={column}>
                  <Skeleton className="h-6 w-full max-w-28" />
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function CategoryChip({ active, label, onClick }: { active: boolean; label: string; onClick: () => void }) {
  return (
    <button
      aria-pressed={active}
      className={cn(
        'inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium transition-colors',
        active
          ? 'border-ring bg-primary-soft text-foreground'
          : 'border-border bg-card text-muted-foreground hover:bg-muted hover:text-foreground',
      )}
      onClick={onClick}
      type="button"
    >
      {active ? <Check aria-hidden="true" className="size-3.5 shrink-0 text-accent-text" /> : null}
      <span>{label}</span>
    </button>
  );
}

export function TransfersTabContent({
  search,
  state,
  transfers,
  totalCount,
  summaryState,
  summary,
  canListUsers,
  trail = [],
  onSearchChange,
  onClearFilters,
  onRetry,
  onRetrySummary,
  onSelectTransfer,
}: TransfersTabContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'transactions-transfers' });
  const id = useId();
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE));
  const rowLinkState = breadcrumbLinkState(
    extendBreadcrumbTrail(trail, {
      label: t('title'),
      to: '/transactions-transfers',
      search: searchRecord(toTransactionsTransfersSearchParams({ ...search, tab: 'transfers' })),
    }),
  );
  const exactSince = parseInstant(search.since);
  const exactUntil = parseInstant(search.until);
  const groups = summary ? summaryGroups(summary) : undefined;
  const totals = groups ? summaryTotals(groups) : undefined;
  const categoryTotals = new Map<TransferCategoryFilter, { count: number; amountCents: number }>();
  if (groups) {
    for (const tile of [...groups.credited, ...groups.debited]) {
      if (tile.key !== 'betweenAccounts') {
        const key = tile.key as TransferCategoryFilter;
        categoryTotals.set(key, { count: tile.count, amountCents: tile.amountCents });
      }
    }
  }
  const scopeKey = [
    search.since ?? '',
    search.until ?? '',
    search.category ?? '',
    search.from ?? '',
    search.to ?? '',
    search.page,
  ].join('|');
  const [selection, setSelection] = useState<SelectionState>(() => ({ scope: scopeKey, ids: new Set() }));
  const selectedIds = selection.scope === scopeKey ? selection.ids : EMPTY_SELECTION;
  const selectedTransfers = selectedIds.size > 0 ? transfers.filter((transfer) => selectedIds.has(transfer.id)) : [];
  const selectedTotal =
    selectedTransfers.length > 0
      ? {
          count: selectedTransfers.length,
          amountCents: selectedTransfers.reduce((sum, transfer) => sum + transfer.amountInclVat.amount, 0),
        }
      : undefined;
  const categoryTotal = search.category ? categoryTotals.get(search.category) : totals?.total;
  const displayTotal = selectedTotal ?? categoryTotal;

  function updateSelection(ids: ReadonlySet<number>) {
    setSelection({ scope: scopeKey, ids });
  }

  function toggleTransfer(id: number) {
    const next = new Set(selectedIds);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    updateSelection(next);
  }

  function toggleAllTransfers() {
    const allSelected = transfers.length > 0 && transfers.every((transfer) => selectedIds.has(transfer.id));
    const next = new Set(selectedIds);
    for (const transfer of transfers) {
      if (allSelected) next.delete(transfer.id);
      else next.add(transfer.id);
    }
    updateSelection(next);
  }

  const columns: ColumnDef<TransferResponse>[] = [
    {
      id: 'select',
      header: () => {
        const allSelected = transfers.length > 0 && transfers.every((transfer) => selectedIds.has(transfer.id));
        const someSelected = transfers.some((transfer) => selectedIds.has(transfer.id));
        return (
          <TransferSelectionCheckbox
            checked={allSelected}
            indeterminate={someSelected && !allSelected}
            label={t('transfers.selectAll')}
            onChange={toggleAllTransfers}
          />
        );
      },
      cell: ({ row }) => (
        <TransferSelectionCheckbox
          checked={selectedIds.has(row.original.id)}
          label={t('transfers.selectTransfer', { id: row.original.id })}
          onChange={() => toggleTransfer(row.original.id)}
        />
      ),
    },
    {
      id: 'date',
      header: t('transfers.columns.date'),
      cell: ({ row }) => (
        <time className="whitespace-nowrap tabular-nums" dateTime={row.original.createdAt}>
          {formatDateTime(row.original.createdAt, i18n.language)}
        </time>
      ),
    },
    {
      id: 'number',
      header: t('transfers.columns.number'),
      cell: ({ row }) => (
        <Link
          className="font-medium text-accent-text underline-offset-4 hover:underline"
          params={{ transferId: String(row.original.id) }}
          state={rowLinkState}
          to="/transactions-transfers/transfers/$transferId"
        >
          #{row.original.id}
        </Link>
      ),
    },
    {
      id: 'category',
      header: t('transfers.columns.category'),
      cell: ({ row }) => {
        const category = transferCategory(row.original);
        return (
          <Badge className="whitespace-nowrap" variant="neutral">
            {t(`categories.${category}`)}
          </Badge>
        );
      },
    },
    {
      id: 'from',
      header: t('transfers.columns.from'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          {row.original.from ? userFullName(row.original.from) : t('transfers.outside')}
        </span>
      ),
    },
    {
      id: 'to',
      header: t('transfers.columns.to'),
      cell: ({ row }) => (
        <span className="whitespace-nowrap">
          {row.original.to ? userFullName(row.original.to) : t('transfers.outside')}
        </span>
      ),
    },
    {
      id: 'description',
      header: t('transfers.columns.description'),
      cell: ({ row }) => (
        <span className="block max-w-32 truncate" title={row.original.description}>
          {row.original.description}
        </span>
      ),
    },
    {
      id: 'amount',
      header: () => <span className="block text-right">{t('transfers.columns.amount')}</span>,
      cell: ({ row }) => (
        <div className="flex justify-end">
          <Money
            cents={row.original.amountInclVat.amount}
            className="whitespace-nowrap font-medium"
            locale={i18n.language}
          />
        </div>
      ),
    },
  ];

  return (
    <div className="flex flex-col gap-4 lg:min-h-0 lg:flex-1">
      <Card className="shrink-0" data-testid="transfers-filters-card">
        <CardContent className="p-3">
          <div className="flex items-end gap-2">
            <div className="flex min-w-0 flex-1 flex-wrap items-end gap-1.5" data-testid="transfers-filters-row">
              <DateRangePicker
                className="min-w-[17rem] flex-[2_1_17rem]"
                id={`${id}-period`}
                keyPrefix="transactions-transfers.filters"
                onChange={({ since, until }) => onSearchChange({ since, until, page: 1 })}
                since={search.since}
                until={search.until}
              />
              {canListUsers ? (
                <AccountPicker
                  allowedTypes={TRANSFER_ACCOUNT_TYPES}
                  className="min-w-[8.5rem] flex-1"
                  enabled={canListUsers}
                  key={`from-${search.from ?? 'none'}`}
                  label={t('filters.from')}
                  onChange={(from) => onSearchChange({ from, page: 1 })}
                  placeholder={t('filters.accountPlaceholder')}
                  value={search.from}
                />
              ) : null}
              {canListUsers ? (
                <AccountPicker
                  allowedTypes={TRANSFER_ACCOUNT_TYPES}
                  className="min-w-[8.5rem] flex-1"
                  enabled={canListUsers}
                  key={`to-${search.to ?? 'none'}`}
                  label={t('filters.to')}
                  onChange={(to) => onSearchChange({ to, page: 1 })}
                  placeholder={t('filters.accountPlaceholder')}
                  value={search.to}
                />
              ) : null}
            </div>
            <div className="flex shrink-0 items-end">
              <Button
                aria-hidden={!hasActiveTransferFilters(search) || undefined}
                className={cn('whitespace-nowrap', !hasActiveTransferFilters(search) && 'invisible')}
                disabled={!hasActiveTransferFilters(search)}
                onClick={onClearFilters}
                tabIndex={hasActiveTransferFilters(search) ? undefined : -1}
                variant="outline"
              >
                {t('actions.clearFilters')}
              </Button>
            </div>
          </div>
        </CardContent>
      </Card>

      <Card className="flex flex-col overflow-hidden lg:min-h-0 lg:flex-1" data-testid="transfers-table-card">
        <CardContent className="flex flex-col p-0 lg:min-h-0 lg:flex-1">
          <div className="flex shrink-0 flex-col gap-2 border-b border-border p-4 pb-3">
            <div
              aria-label={t('filters.category')}
              className="flex w-full flex-wrap items-center gap-1"
              data-testid="transfers-category-filter"
              role="group"
            >
              <CategoryChip
                active={!search.category}
                label={t('filters.allCategories')}
                onClick={() => onSearchChange({ category: undefined, page: 1 })}
              />
              {TRANSFER_CATEGORY_FILTERS.map((category) => (
                <CategoryChip
                  active={search.category === category}
                  key={category}
                  label={t(`categories.${category}`)}
                  onClick={() => onSearchChange({ category, page: 1 })}
                />
              ))}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div
                className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground"
                data-testid="transfers-summary-line"
              >
                {displayTotal ? (
                  <>
                    <span>{selectedTotal ? t('transfers.selectedVolume') : t('transfers.totalVolume')}</span>
                    <span className="tabular-nums">{t('transfers.transferCount', { count: displayTotal.count })}</span>
                    <Money
                      cents={displayTotal.amountCents}
                      className="text-xs font-medium text-foreground"
                      locale={i18n.language}
                    />
                  </>
                ) : summaryState === 'loading' ? (
                  <span aria-busy="true" data-testid="transfers-summary-loading">
                    <Skeleton className="h-4 w-40" />
                  </span>
                ) : (
                  <span data-testid="transfers-summary-error">
                    {t('transfers.summaryError')}{' '}
                    <Button onClick={onRetrySummary} size="sm" variant="ghost">
                      {t('actions.retry')}
                    </Button>
                  </span>
                )}
                {exactSince && exactUntil ? (
                  <span data-testid="transfers-exact-period">
                    {t('transfers.exactPeriod', {
                      since: formatExactTime(exactSince, i18n.language),
                      until: formatExactTime(exactUntil, i18n.language),
                    })}
                  </span>
                ) : null}
              </div>
              {selectedTransfers.length > 0 ? (
                <Button
                  className="h-auto p-0 text-xs"
                  onClick={() => updateSelection(new Set())}
                  size="sm"
                  variant="link"
                >
                  {t('actions.clearSelection')}
                </Button>
              ) : null}
            </div>
          </div>
          <div className="min-h-0 overflow-auto lg:flex-1" data-testid="transfers-table-body">
            {state === 'loading' ? (
              <TransfersTableSkeleton />
            ) : state === 'error' ? (
              <Alert variant="destructive">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <span>{t('transfers.loadError')}</span>
                  <Button onClick={onRetry} size="sm" variant="outline">
                    {t('actions.retry')}
                  </Button>
                </div>
              </Alert>
            ) : transfers.length === 0 ? (
              <EmptyState description={t('transfers.emptyDescription')} title={t('transfers.emptyTitle')} />
            ) : (
              <DataTable
                className="overflow-visible rounded-none border-0"
                columnClassNames={{
                  select: 'w-8 px-2',
                  date: 'px-2',
                  number: 'px-2',
                  category: 'px-2',
                  from: 'px-2',
                  to: 'px-2',
                  description: 'px-2',
                  amount: 'px-2',
                }}
                columns={columns}
                data={[...transfers]}
                dense
                isRowClickable={() => Boolean(onSelectTransfer)}
                onRowClick={(row) => onSelectTransfer?.(row.id)}
                stickyHeader
              />
            )}
          </div>
          {state === 'loaded' && transfers.length > 0 ? (
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t border-border bg-muted/20 px-4 py-3">
              <p className="text-sm tabular-nums text-muted-foreground">
                {t('pagination.summary', {
                  from: (search.page - 1) * PAGE_SIZE + 1,
                  to: Math.min(totalCount, search.page * PAGE_SIZE),
                  total: totalCount,
                })}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  disabled={search.page <= 1}
                  onClick={() => onSearchChange({ page: search.page - 1 })}
                  size="sm"
                  variant="outline"
                >
                  {t('actions.previous')}
                </Button>
                <span className="text-sm tabular-nums text-muted-foreground">
                  {t('pagination.pageOf', {
                    page: search.page,
                    pages: totalPages,
                  })}
                </span>
                <Button
                  disabled={search.page >= totalPages}
                  onClick={() => onSearchChange({ page: search.page + 1 })}
                  size="sm"
                  variant="outline"
                >
                  {t('actions.next')}
                </Button>
              </div>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </div>
  );
}
