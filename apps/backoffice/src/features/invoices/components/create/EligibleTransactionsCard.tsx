import type { BalanceResponse, TransactionResponse } from '@sudosos/api';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  cn,
  Collapse,
  Money,
  Skeleton,
} from '@sudosos/ui';
import { ChevronDown } from 'lucide-react';
import { useId, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { aggregatePurchaseLines } from '../../hooks/create.pure';
import { formatDay } from '../../hooks/days.pure';
import { buildPurchaseHeatmap, matchedPurchaseSpan } from '../../hooks/heatmap.pure';
import { recipientName } from '../../hooks/recipient.pure';
import { linesFromTransactions, vatTotals } from '../../hooks/vat.pure';
import { AggregatedLinesPreview } from './AggregatedLinesPreview';
import { PurchaseHeatmapStrip } from './PurchaseHeatmapStrip';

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

export interface EligibleTransactionsCardProps {
  controls: ReactNode;
  dateControls: ReactNode;
  eligible: EligibleState;
  selected: ReadonlySet<number>;
  datesOpen: boolean;
  itemsOpen: boolean;
  onItemsOpenChange: (open: boolean) => void;
  expandedItemKey: string | null;
  onExpandedItemKeyChange: (key: string | null) => void;
  periodReversed: boolean;
  disabled?: boolean;
  todoAccounts?: readonly BalanceResponse[];
  onQuickPick?: (userId: number) => void;
  onToggle: (id: number) => void;
  onSelect: (ids: ReadonlySet<number>) => void;
  onRefresh: () => void;
}

const LEVEL_ONE_CLASS = 'h-28 sm:h-16';
const MAX_QUICK_PICK = 6;
const EMPTY_TRANSACTIONS: readonly TransactionResponse[] = [];

function Notice({ children }: { children: ReactNode }) {
  return (
    <div
      className={`${LEVEL_ONE_CLASS} flex flex-col items-center justify-center gap-2 border-t border-border pt-3 text-center text-sm text-muted-foreground`}
    >
      {children}
    </div>
  );
}

export function EligibleTransactionsCard({
  controls,
  dateControls,
  eligible,
  selected,
  datesOpen,
  itemsOpen,
  onItemsOpenChange,
  expandedItemKey,
  onExpandedItemKeyChange,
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
  const datesPanelId = useId();
  const itemsPanelId = useId();

  const transactions = eligible.state === 'loaded' ? eligible.transactions : EMPTY_TRANSACTIONS;
  const selectedTransactions = useMemo(
    () => transactions.filter((transaction) => selected.has(transaction.id)),
    [transactions, selected],
  );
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

  const purchaseCountText =
    selected.size === 0
      ? t('summaryNone', { total: transactions.length })
      : selected.size === transactions.length
        ? t('summaryAll', { count: transactions.length })
        : t('summaryPartial', {
            selected: selected.size,
            total: transactions.length,
            excluded: transactions.length - selected.size,
          });

  const sublineText = `${t('itemsCount', { count: selectedLines.length })} \u00B7 ${purchaseCountText}`;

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
        <Collapse id={datesPanelId} open={datesOpen}>
          <div className="space-y-3 border-t border-border pt-3" data-testid="dates-panel">
            {transactions.length > 0 ? (
              <PurchaseHeatmapStrip
                actions={
                  <>
                    {selected.size < transactions.length ? (
                      <Button
                        disabled={disabled}
                        onClick={handleIncludeAll}
                        size="sm"
                        type="button"
                        variant="ghost"
                      >
                        {t('selectAll')}
                      </Button>
                    ) : null}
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
                  </>
                }
                disabled={disabled}
                heatmap={heatmap}
                onSelect={onSelect}
                selected={selected}
              />
            ) : null}
            <div className={cn(transactions.length > 0 && 'border-t border-border pt-3')}>
              {dateControls}
            </div>
          </div>
        </Collapse>
        {eligible.state === 'idle' ? (
          quickPick.length > 0 && onQuickPick ? (
            <div
              className="flex min-h-28 flex-col justify-center gap-3 overflow-auto border-t border-border pt-3 sm:min-h-16"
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
            className={`${LEVEL_ONE_CLASS} flex flex-col justify-center gap-3 overflow-hidden border-t border-border pt-3 sm:flex-row sm:items-center sm:justify-between`}
            data-testid="eligible-skeleton"
          >
            <div className="min-w-0 flex-1 space-y-2">
              <Skeleton className="h-5 w-48 max-w-full" />
              <Skeleton className="h-4 w-40 max-w-full" />
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
              <Skeleton className="h-5 w-16" />
              <Skeleton className="h-8 w-24" />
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
            className="flex min-h-28 flex-col justify-center gap-3 border-t border-border pt-3 sm:min-h-16 sm:flex-row sm:items-center sm:justify-between"
            data-testid="eligible-summary"
          >
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5" role="status">
                  {selected.size === 0 ? (
                    <span className="font-medium text-foreground">{t('noneIncluded')}</span>
                  ) : spanLabel ? (
                    <span
                      className="font-medium tabular-nums text-foreground"
                      data-testid="matched-span"
                    >
                      {spanLabel}
                    </span>
                  ) : (
                    <span className="font-medium text-foreground">{purchaseCountText}</span>
                  )}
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
              <p className="text-xs text-muted-foreground" data-testid="items-summary">
                {sublineText}
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 sm:justify-end sm:gap-3">
              <span className="text-base font-semibold tabular-nums">
                <Money cents={total} />
              </span>
              <Button
                aria-controls={itemsOpen ? itemsPanelId : undefined}
                aria-expanded={itemsOpen}
                className={cn(
                  itemsOpen &&
                    'border-accent-text bg-primary-soft text-accent-text hover:bg-primary-soft',
                )}
                disabled={disabled}
                onClick={() => onItemsOpenChange(!itemsOpen)}
                size="sm"
                type="button"
                variant="outline"
              >
                {t('showItems', { count: selectedLines.length })}
                <ChevronDown
                  aria-hidden="true"
                  className={cn(
                    'size-4 transition-transform motion-reduce:transition-none',
                    itemsOpen && 'rotate-180',
                  )}
                />
              </Button>
            </div>
          </div>
        )}
        <Collapse id={itemsPanelId} open={itemsOpen && transactions.length > 0}>
          <div className="border-t border-border pt-3" data-testid="items-panel">
            <AggregatedLinesPreview
              disabled={disabled}
              expandedKey={expandedItemKey}
              onExpandedKeyChange={onExpandedItemKeyChange}
              onIncludeAll={handleIncludeAll}
              onToggleTransaction={onToggle}
              selected={selected}
              transactions={transactions}
            />
          </div>
        </Collapse>
      </CardContent>
    </Card>
  );
}
