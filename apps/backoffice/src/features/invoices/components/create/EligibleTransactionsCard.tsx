import type { BalanceResponse, TransactionResponse } from '@sudosos/api';
import {
  Button,
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  Checkbox,
  DataTable,
  Money,
  Skeleton,
  type ColumnDef,
} from '@sudosos/ui';
import { createContext, memo, useCallback, useContext, useMemo, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { itemsSummary, purchaseSource } from '../../hooks/create.pure';
import { formatDate } from '../../hooks/days.pure';
import { buildPurchaseHeatmap } from '../../hooks/heatmap.pure';
import { recipientName } from '../../hooks/recipient.pure';
import { linesFromTransactions, vatTotals } from '../../hooks/vat.pure';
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
  eligible: EligibleState;
  selected: ReadonlySet<number>;
  periodReversed: boolean;
  disabled?: boolean;
  todoAccounts?: readonly BalanceResponse[];
  onQuickPick?: (userId: number) => void;
  onToggle: (id: number) => void;
  onSelect: (ids: ReadonlySet<number>) => void;
  onRefresh: () => void;
}

const LIST_CLASS = 'h-96';
const MAX_QUICK_PICK = 6;
const EMPTY_TRANSACTIONS: readonly TransactionResponse[] = [];

interface Selection {
  selected: ReadonlySet<number>;
  total: number;
  toggle: (id: number) => void;
  toggleAll: () => void;
}

const SelectionContext = createContext<Selection>({
  selected: new Set(),
  total: 0,
  toggle: () => {},
  toggleAll: () => {},
});

function SelectAllCheckbox() {
  const { t } = useTranslation();
  const { selected, total, toggleAll } = useContext(SelectionContext);
  return (
    <Checkbox
      aria-label={t('invoices.create.purchases.selectAll')}
      checked={selected.size === total ? true : selected.size > 0 ? 'indeterminate' : false}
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
      className={`${LIST_CLASS} flex flex-col items-center justify-center gap-3 rounded-md border border-border p-4 text-center text-sm text-muted-foreground`}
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
  const selection = useMemo<Selection>(
    () => ({
      selected,
      total: transactions.length,
      toggle: onToggle,
      toggleAll: () =>
        onSelect(
          new Set(selected.size === transactions.length ? [] : transactions.map((transaction) => transaction.id)),
        ),
    }),
    [selected, transactions, onToggle, onSelect],
  );
  const toggleRow = useCallback((transaction: TransactionResponse) => onToggle(transaction.id), [onToggle]);

  return (
    <SelectionContext.Provider value={selection}>
      <PurchaseTable onRowClick={toggleRow} transactions={transactions} />
    </SelectionContext.Provider>
  );
}

export function EligibleTransactionsCard({
  controls,
  eligible,
  selected,
  periodReversed,
  disabled = false,
  todoAccounts = [],
  onQuickPick,
  onToggle,
  onSelect,
  onRefresh,
}: EligibleTransactionsCardProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'invoices.create.purchases' });
  const { t: tRoot } = useTranslation();
  const transactions = eligible.state === 'loaded' ? eligible.transactions : EMPTY_TRANSACTIONS;
  const heatmap = useMemo(() => buildPurchaseHeatmap(transactions), [transactions]);
  const quickPick = todoAccounts.slice(0, MAX_QUICK_PICK);
  const total = vatTotals(
    linesFromTransactions(transactions.filter((transaction) => selected.has(transaction.id))),
  ).inclCents;

  return (
    <Card data-testid="eligible-card">
      <CardHeader className="pb-3">
        <CardTitle>{t('title')}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3 pb-5">
        {controls}
        {eligible.state === 'idle' ? (
          quickPick.length > 0 && onQuickPick ? (
            <div
              className={`${LIST_CLASS} flex flex-col justify-center gap-4 overflow-auto rounded-md border border-border p-4`}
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
            className={`${LIST_CLASS} space-y-2 overflow-hidden rounded-md border border-border p-3`}
            data-testid="eligible-skeleton"
          >
            {Array.from({ length: 7 }, (_, index) => (
              <Skeleton className="h-10 w-full" key={index} />
            ))}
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
          <div className={`${LIST_CLASS} flex flex-col gap-2`}>
            <PurchaseHeatmapStrip
              disabled={disabled}
              heatmap={heatmap}
              onSelect={onSelect}
              selected={selected}
            />
            <PurchaseList
              onSelect={onSelect}
              onToggle={onToggle}
              selected={selected}
              transactions={eligible.transactions}
            />
          </div>
        )}
        <div className="flex min-h-8 flex-wrap items-center justify-between gap-x-3 text-sm">
          {eligible.state === 'loaded' ? (
            <>
              <span className="text-muted-foreground" role="status">
                {t('selected', { selected: selected.size, total: transactions.length })}
                {eligible.checking ? ` · ${t('checking')}` : ''}
              </span>
              {eligible.refreshFailed ? (
                <span className="flex items-center gap-2 text-destructive">
                  {t('refreshError')}
                  <Button onClick={onRefresh} size="sm" variant="outline">
                    {tRoot('invoices.actions.retry')}
                  </Button>
                </span>
              ) : null}
              <span className="font-semibold tabular-nums">
                <Money cents={total} />
              </span>
            </>
          ) : null}
        </div>
      </CardContent>
    </Card>
  );
}
