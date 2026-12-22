import type { BalanceResponse, TransactionResponse } from '@sudosos/api';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  cn,
  Collapse,
  DataTable,
  Money,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { ChevronDown } from 'lucide-react';
import {
  createContext,
  memo,
  useCallback,
  useContext,
  useId,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { useTranslation } from 'react-i18next';
import {
  aggregatePurchaseLines,
  itemsSummary,
  purchaseSource,
  summarizeLinePreview,
  type AggregatedPurchaseLine,
} from '../../hooks/create.pure';
import { formatDate, formatDay } from '../../hooks/days.pure';
import { buildPurchaseHeatmap, matchedPurchaseSpan } from '../../hooks/heatmap.pure';
import { recipientName } from '../../hooks/recipient.pure';
import { linesFromTransactions, vatTotals } from '../../hooks/vat.pure';
import { AggregatedLinesPreview } from './AggregatedLinesPreview';
import { PurchaseHeatmapStrip } from './PurchaseHeatmapStrip';

export type EligibleDisclosure = 'closed' | 'items' | 'purchases';

export type EligibleState =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'failed'; onRetry: () => void }
  | {
      state: 'loaded';
      transactions: readonly TransactionResponse[];
      checking: boolean;
      refreshFailed: boolean;
    };

export interface ItemDrilldownFilter {
  key: string;
  productName: string;
  transactionIds: readonly number[];
}

export interface EligibleTransactionsCardProps {
  controls: ReactNode;
  dateControls: ReactNode;
  eligible: EligibleState;
  selected: ReadonlySet<number>;
  disclosure: EligibleDisclosure;
  onDisclosureChange: (panel: EligibleDisclosure) => void;
  itemFilter: ItemDrilldownFilter | null;
  onItemFilterChange: (filter: ItemDrilldownFilter | null) => void;
  periodReversed: boolean;
  disabled?: boolean;
  todoAccounts?: readonly BalanceResponse[];
  onQuickPick?: (userId: number) => void;
  onToggle: (id: number) => void;
  onSelect: (ids: ReadonlySet<number>) => void;
  onRefresh: () => void;
}

const LEVEL_ONE_CLASS = 'h-52 sm:h-28';
const MAX_QUICK_PICK = 6;
const EMPTY_TRANSACTIONS: readonly TransactionResponse[] = [];

interface Selection {
  selected: ReadonlySet<number>;
  visibleSelectedCount: number;
  total: number;
  toggle: (id: number) => void;
  toggleAll: () => void;
}

const SelectionContext = createContext<Selection>({
  selected: new Set(),
  visibleSelectedCount: 0,
  total: 0,
  toggle: () => {},
  toggleAll: () => {},
});

function SelectAllCheckbox() {
  const { t } = useTranslation();
  const { visibleSelectedCount, total, toggleAll } = useContext(SelectionContext);
  return (
    <Checkbox
      aria-label={t('invoices.create.purchases.selectAll')}
      checked={
        total > 0 && visibleSelectedCount === total
          ? true
          : visibleSelectedCount > 0
            ? 'indeterminate'
            : false
      }
      onCheckedChange={toggleAll}
    />
  );
}

function PurchaseCheckbox({ id }: { id: number }) {
  const { t } = useTranslation();
  const { selected, toggle } = useContext(SelectionContext);
  return (
    <Checkbox
      aria-label={t('invoices.create.purchases.select', { id })}
      checked={selected.has(id)}
      onCheckedChange={() => toggle(id)}
    />
  );
}

function Notice({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${LEVEL_ONE_CLASS} flex flex-col items-center justify-center gap-3 rounded-md border border-border p-4 text-center text-sm text-muted-foreground`}
    >
      {children}
    </div>
  );
}

const PurchaseTable = memo(function PurchaseTable({
  transactions,
  onRowClick,
}: {
  transactions: readonly TransactionResponse[];
  onRowClick: (transaction: TransactionResponse) => void;
}) {
  const { t, i18n } = useTranslation();

  const columns = useMemo<ColumnDef<TransactionResponse>[]>(
    () => [
      {
        id: 'select',
        header: () => <SelectAllCheckbox />,
        cell: ({ row }) => <PurchaseCheckbox id={row.original.id} />,
      },
      {
        id: 'date',
        header: t('invoices.create.purchases.date'),
        cell: ({ row }) => {
          const source = purchaseSource(row.original);
          const items = itemsSummary(row.original);
          return (
            <span className="block whitespace-nowrap">
              {row.original.createdAt ? formatDate(row.original.createdAt, i18n.language) : ''}
              <span className="block text-xs tabular-nums text-muted-foreground">{`#${row.original.id}`}</span>
              <span className="block max-w-32 truncate text-xs text-muted-foreground sm:hidden" title={source}>
                {source}
              </span>
              <span className="block max-w-32 truncate text-xs text-muted-foreground sm:hidden" title={items}>
                {items}
              </span>
            </span>
          );
        },
      },
      {
        id: 'items',
        header: t('invoices.create.purchases.items'),
        cell: ({ row }) => {
          const source = purchaseSource(row.original);
          const items = itemsSummary(row.original);
          return (
            <span className="block max-w-56 lg:max-w-md xl:max-w-2xl">
              <span className="block truncate" title={source}>
                {source}
              </span>
              <span className="block truncate text-xs text-muted-foreground" title={items}>
                {items}
              </span>
            </span>
          );
        },
      },
      {
        id: 'amount',
        header: () => <span className="block text-right">{t('invoices.create.purchases.amount')}</span>,
        cell: ({ row }) => (
          <span className="block whitespace-nowrap text-right">
            <Money cents={row.original.totalPriceInclVat.amount} />
          </span>
        ),
      },
    ],
    [t, i18n.language],
  );

  return (
    <DataTable
      className="min-h-0 flex-1 overflow-auto [&_:is(th,td):first-child]:w-12 max-sm:[&_:is(th,td):nth-child(3)]:hidden max-sm:[&_:is(th,td)]:px-2.5"
      columns={columns}
      data={transactions as TransactionResponse[]}
      dense
      onRowClick={onRowClick}
      stickyHeader
    />
  );
});

function PurchaseList({
  transactions,
  selected,
  onToggle,
  onSelect,
}: {
  transactions: readonly TransactionResponse[];
  selected: ReadonlySet<number>;
  onToggle: (id: number) => void;
  onSelect: (ids: ReadonlySet<number>) => void;
}) {
  const selection = useMemo<Selection>(() => {
    const visibleSelectedCount = transactions.filter((tx) => selected.has(tx.id)).length;
    return {
      selected,
      visibleSelectedCount,
      total: transactions.length,
      toggle: onToggle,
      toggleAll: () => {
        const next = new Set(selected);
        const allVisibleSelected = visibleSelectedCount === transactions.length;
        for (const tx of transactions) {
          if (allVisibleSelected) next.delete(tx.id);
          else next.add(tx.id);
        }
        onSelect(next);
      },
    };
  }, [selected, transactions, onToggle, onSelect]);
  const toggleRow = useCallback((transaction: TransactionResponse) => onToggle(transaction.id), [onToggle]);

  return (
    <SelectionContext.Provider value={selection}>
      <PurchaseTable onRowClick={toggleRow} transactions={transactions} />
    </SelectionContext.Provider>
  );
}

export function EligibleTransactionsCard({
  controls,
  dateControls,
  eligible,
  selected,
  disclosure,
  onDisclosureChange,
  itemFilter,
  onItemFilterChange,
  periodReversed,
  disabled = false,
  todoAccounts = [],
  onQuickPick,
  onToggle,
  onSelect,
  onRefresh,
}: EligibleTransactionsCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'invoices.create.purchases' });
  const { t: tRoot } = useTranslation();
  const panelId = useId();
  const [renderedPanel, setRenderedPanel] = useState<'items' | 'purchases'>('purchases');
  if (disclosure !== 'closed' && renderedPanel !== disclosure) {
    setRenderedPanel(disclosure);
  }

  const transactions = eligible.state === 'loaded' ? eligible.transactions : EMPTY_TRANSACTIONS;
  const selectedTransactions = useMemo(
    () => transactions.filter((transaction) => selected.has(transaction.id)),
    [transactions, selected],
  );
  const allLines = useMemo(() => aggregatePurchaseLines(transactions), [transactions]);
  const selectedLines = useMemo(
    () => aggregatePurchaseLines(selectedTransactions),
    [selectedTransactions],
  );
  const heatmap = useMemo(() => buildPurchaseHeatmap(transactions), [transactions]);
  const includedSpan = useMemo(
    () => matchedPurchaseSpan(selectedTransactions),
    [selectedTransactions],
  );
  const quickPick = todoAccounts.slice(0, MAX_QUICK_PICK);
  const total = vatTotals(linesFromTransactions(selectedTransactions)).inclCents;

  const spanLabel = includedSpan
    ? includedSpan.firstDay === includedSpan.lastDay
      ? formatDay(includedSpan.firstDay, i18n.language)
      : `${formatDay(includedSpan.firstDay, i18n.language)} - ${formatDay(includedSpan.lastDay, i18n.language)}`
    : null;

  const summaryCount =
    selected.size === 0
      ? t('summaryNone', { total: transactions.length })
      : selected.size === transactions.length
        ? t('summaryAll', { count: transactions.length })
        : t('summaryPartial', {
            selected: selected.size,
            total: transactions.length,
            excluded: transactions.length - selected.size,
          });

  const linePreview = useMemo(() => summarizeLinePreview(selectedLines), [selectedLines]);
  const itemsPreviewText =
    linePreview.count === 0
      ? t('noItemsIncluded')
      : `${t('itemsCount', { count: linePreview.count })} \u00B7 ${
          linePreview.more > 0
            ? t('itemsMore', { names: linePreview.names.join(', '), count: linePreview.more })
            : linePreview.names.join(', ')
        }`;

  const displayedTransactions = useMemo(() => {
    if (!itemFilter) return transactions;
    const allowed = new Set(itemFilter.transactionIds);
    return transactions.filter((tx) => allowed.has(tx.id));
  }, [transactions, itemFilter]);

  const panelOpen =
    disclosure === 'purchases' || (disclosure === 'items' && transactions.length > 0);

  function handleSelectLine(line: AggregatedPurchaseLine) {
    const fullIds =
      allLines.find((entry) => entry.key === line.key)?.transactionIds ?? line.transactionIds;
    onItemFilterChange({
      key: line.key,
      productName: line.productName,
      transactionIds: fullIds,
    });
    onDisclosureChange('purchases');
  }

  function handleIncludeAll() {
    onSelect(new Set(transactions.map((tx) => tx.id)));
  }

  function handleClearSelection() {
    onSelect(new Set());
  }

  return (
    <Card data-testid="eligible-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="flex flex-col gap-3 pb-5">
        {controls}
        {eligible.state === 'idle' ? (
          quickPick.length > 0 && onQuickPick ? (
            <div
              className="flex min-h-52 flex-col justify-center gap-4 overflow-auto rounded-md border border-border p-4 sm:min-h-28"
              data-testid="quick-pick-panel"
            >
              <p className="text-center text-sm text-muted-foreground">{t('idle')}</p>
              <div className="mx-auto flex w-full max-w-2xl flex-col gap-2">
                <p className="text-xs font-medium text-muted-foreground">{t('quickPickTitle')}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {quickPick.map((account) => {
                    const name = recipientName(account);
                    return (
                      <button
                        className="flex cursor-pointer items-center justify-between gap-3 rounded-lg border border-border bg-card px-3 py-2 text-left text-sm transition-colors hover:bg-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        key={account.id}
                        onClick={() => onQuickPick(account.id)}
                        type="button"
                      >
                        <span className="min-w-0 truncate font-medium text-foreground" title={name}>
                          {name}
                        </span>
                        <span className="shrink-0 tabular-nums">
                          <Money cents={account.amount.amount} />
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          ) : (
            <Notice>{t('idle')}</Notice>
          )
        ) : eligible.state === 'loading' ? (
          <div
            aria-busy="true"
            className={`${LEVEL_ONE_CLASS} flex flex-col justify-center gap-3 overflow-hidden rounded-md border border-border px-4 py-3 sm:flex-row sm:items-center sm:justify-between`}
            data-testid="eligible-skeleton"
          >
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-5 w-52 max-w-full" />
              <Skeleton className="h-4 w-72 max-w-full" />
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
              <Skeleton className="h-5 w-16" />
              <div className="flex items-center gap-2">
                <Skeleton className="h-8 w-24" />
                <Skeleton className="h-8 w-40" />
              </div>
            </div>
          </div>
        ) : eligible.state === 'failed' ? (
          <Notice>
            <span role="alert">{t('loadError')}</span>
            <Button onClick={eligible.onRetry} size="sm" variant="outline">
              {tRoot('invoices.actions.retry')}
            </Button>
          </Notice>
        ) : eligible.transactions.length === 0 ? (
          <Notice>{periodReversed ? t('period') : t('empty')}</Notice>
        ) : (
          <div
            className="flex min-h-52 flex-col justify-center gap-3 rounded-md border border-border px-4 py-3 sm:min-h-28 sm:flex-row sm:items-center sm:justify-between"
            data-testid="eligible-summary"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" role="status">
                  <span className="font-semibold text-foreground">{summaryCount}</span>
                  {spanLabel ? (
                    <>
                      <span aria-hidden="true" className="text-muted-foreground">
                        {'\u00B7'}
                      </span>
                      <span className="tabular-nums text-muted-foreground" data-testid="matched-span">
                        {spanLabel}
                      </span>
                    </>
                  ) : null}
                  {eligible.checking ? (
                    <span className="text-muted-foreground">{t('checking')}</span>
                  ) : null}
                </span>
                {selected.size === 0 ? (
                  <Button
                    disabled={disabled}
                    onClick={handleIncludeAll}
                    size="sm"
                    type="button"
                    variant="outline"
                  >
                    {t('includeAll')}
                  </Button>
                ) : null}
                {eligible.refreshFailed ? (
                  <span className="flex items-center gap-2 text-destructive">
                    {t('refreshError')}
                    <Button onClick={onRefresh} size="sm" type="button" variant="outline">
                      {tRoot('invoices.actions.retry')}
                    </Button>
                  </span>
                ) : null}
              </div>
              <p
                className="truncate text-xs text-muted-foreground"
                data-testid="items-summary"
                title={itemsPreviewText}
              >
                {itemsPreviewText}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
              <span className="text-base font-semibold tabular-nums">
                <Money cents={total} />
              </span>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  aria-controls={disclosure === 'items' ? panelId : undefined}
                  aria-expanded={disclosure === 'items'}
                  className={cn(
                    disclosure === 'items' &&
                      'border-accent-text bg-primary-soft text-accent-text hover:bg-primary-soft',
                  )}
                  disabled={disabled}
                  onClick={() => onDisclosureChange(disclosure === 'items' ? 'closed' : 'items')}
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t('showItems', { count: selectedLines.length })}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      'size-4 transition-transform motion-reduce:transition-none',
                      disclosure === 'items' && 'rotate-180',
                    )}
                  />
                </Button>
                <Button
                  aria-controls={disclosure === 'purchases' ? panelId : undefined}
                  aria-expanded={disclosure === 'purchases'}
                  className={cn(
                    disclosure === 'purchases' &&
                      'border-accent-text bg-primary-soft text-accent-text hover:bg-primary-soft',
                  )}
                  disabled={disabled}
                  onClick={() =>
                    onDisclosureChange(disclosure === 'purchases' ? 'closed' : 'purchases')
                  }
                  size="sm"
                  type="button"
                  variant="outline"
                >
                  {t('showDetails', { count: transactions.length })}
                  <ChevronDown
                    aria-hidden="true"
                    className={cn(
                      'size-4 transition-transform motion-reduce:transition-none',
                      disclosure === 'purchases' && 'rotate-180',
                    )}
                  />
                </Button>
              </div>
            </div>
          </div>
        )}
        <Collapse id={panelId} open={panelOpen}>
          {renderedPanel === 'items' ? (
            <div className="border-t border-border pt-3" data-testid="items-panel">
              <AggregatedLinesPreview
                activeKey={itemFilter?.key ?? null}
                disabled={disabled}
                lines={selectedLines}
                onIncludeAll={handleIncludeAll}
                onSelectLine={handleSelectLine}
              />
            </div>
          ) : (
            <div
              className="space-y-3 border-t border-border pt-3"
              data-testid="dates-and-purchases-panel"
            >
              {dateControls}
              {transactions.length > 0 ? (
                <>
                  <PurchaseHeatmapStrip
                    actions={
                      <>
                        {selected.size > 0 ? (
                          <Button
                            disabled={disabled}
                            onClick={handleClearSelection}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            {t('clearSelection')}
                          </Button>
                        ) : null}
                        {selected.size < transactions.length ? (
                          <Button
                            disabled={disabled}
                            onClick={handleIncludeAll}
                            size="sm"
                            type="button"
                            variant="ghost"
                          >
                            {t('includeAll')}
                          </Button>
                        ) : null}
                      </>
                    }
                    disabled={disabled}
                    heatmap={heatmap}
                    onSelect={onSelect}
                    selected={selected}
                  />
                  {itemFilter ? (
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-sm"
                      data-testid="item-filter-bar"
                    >
                      <span>
                        {t('itemFilter', {
                          product: itemFilter.productName,
                          count: displayedTransactions.length,
                        })}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          disabled={disabled}
                          onClick={() => onDisclosureChange('items')}
                          size="sm"
                          type="button"
                          variant="ghost"
                        >
                          {t('backToItems')}
                        </Button>
                        <Button
                          disabled={disabled}
                          onClick={() => onItemFilterChange(null)}
                          size="sm"
                          type="button"
                          variant="outline"
                        >
                          {t('showAllPurchases')}
                        </Button>
                      </div>
                    </div>
                  ) : null}
                  <div className="flex max-h-80 flex-col">
                    <PurchaseList
                      onSelect={onSelect}
                      onToggle={onToggle}
                      selected={selected}
                      transactions={displayedTransactions}
                    />
                  </div>
                </>
              ) : null}
            </div>
          )}
        </Collapse>
      </CardContent>
    </Card>
  );
}
