import type { TransactionResponse } from '@sudosos/api';
import { Button, Checkbox, cn, formatMoney, Input, Money } from '@sudosos/ui';
import { ChevronRight } from 'lucide-react';
import { Fragment, useId, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  aggregatePurchaseLines,
  lineQuantityInTransaction,
  otherItemsSummary,
  purchaseSource,
} from '../../hooks/create.pure';
import { formatDate } from '../../hooks/days.pure';

const SEARCH_THRESHOLD = 8;

export interface AggregatedLinesPreviewProps {
  transactions: readonly TransactionResponse[];
  selected: ReadonlySet<number>;
  expandedKey: string | null;
  onExpandedKeyChange: (key: string | null) => void;
  onToggleTransaction: (id: number) => void;
  onIncludeAll: () => void;
  disabled?: boolean;
}

export function AggregatedLinesPreview({
  transactions,
  selected,
  expandedKey,
  onExpandedKeyChange,
  onToggleTransaction,
  onIncludeAll,
  disabled = false,
}: AggregatedLinesPreviewProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'invoices.create' });
  const baseId = useId();
  const [query, setQuery] = useState('');

  const allLines = useMemo(
    () => aggregatePurchaseLines(transactions, selected),
    [transactions, selected],
  );
  const transactionById = useMemo(
    () => new Map(transactions.map((transaction) => [transaction.id, transaction])),
    [transactions],
  );
  const visibleLines = useMemo(
    () => allLines.filter((line) => line.quantity > 0 || line.key === expandedKey),
    [allLines, expandedKey],
  );

  const showSearch = visibleLines.length > SEARCH_THRESHOLD;
  if (!showSearch && query !== '') {
    setQuery('');
  }

  const normalized = query.trim().toLocaleLowerCase();
  const filteredLines = useMemo(
    () =>
      normalized === ''
        ? visibleLines
        : visibleLines.filter((line) => line.productName.toLocaleLowerCase().includes(normalized)),
    [visibleLines, normalized],
  );

  if (visibleLines.length === 0) {
    return (
      <div
        className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-md border border-border p-4 text-center text-sm text-muted-foreground"
        data-testid="aggregated-lines-empty"
      >
        <p>{t('purchases.noneIncluded')}</p>
        <Button
          disabled={disabled}
          onClick={onIncludeAll}
          size="sm"
          type="button"
          variant="outline"
        >
          {t('purchases.includeAll')}
        </Button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2" data-testid="aggregated-lines-preview">
      {showSearch ? (
        <Input
          aria-label={t('lines.filterLabel')}
          className="h-9 max-w-sm"
          data-testid="aggregated-lines-filter"
          disabled={disabled}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t('lines.filterPlaceholder')}
          type="search"
          value={query}
        />
      ) : null}
      <div className="max-h-96 overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 text-xs font-medium text-muted-foreground backdrop-blur-xs">
            <tr>
              <th className="w-full px-3 py-2 text-left" scope="col">
                {t('lines.item')}
              </th>
              <th
                className="w-px whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden"
                scope="col"
              >
                {t('lines.quantity')}
              </th>
              <th
                className="w-px whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden"
                scope="col"
              >
                {t('lines.vat')}
              </th>
              <th
                className="w-px whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden"
                scope="col"
              >
                {t('lines.unitPrice')}
              </th>
              <th className="w-px whitespace-nowrap px-3 py-2 text-right tabular-nums" scope="col">
                {t('lines.total')}
              </th>
            </tr>
          </thead>
          <tbody>
            {filteredLines.length === 0 ? (
              <tr>
                <td className="px-3 py-6 text-center text-sm text-muted-foreground" colSpan={5}>
                  {t('lines.noMatch')}
                </td>
              </tr>
            ) : (
              filteredLines.map((line) => {
                const isExpanded = expandedKey === line.key;
                const isZero = line.quantity === 0;
                const toggleLine = () => {
                  if (!disabled) onExpandedKeyChange(isExpanded ? null : line.key);
                };
                return (
                  <Fragment key={line.key}>
                    <tr
                      className={cn(
                        'border-b border-border/60 transition-colors last:border-b-0 hover:bg-muted/50',
                        !disabled && 'cursor-pointer',
                        isExpanded && 'bg-muted/40',
                        isZero && 'text-muted-foreground',
                      )}
                      data-item-row="true"
                      onClick={toggleLine}
                    >
                      <td className="w-full px-3 py-2 text-left">
                        <button
                          aria-expanded={isExpanded}
                          className={cn(
                            'flex w-full cursor-pointer items-start gap-2 text-left font-medium hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50',
                            isZero ? 'text-muted-foreground' : 'text-foreground',
                          )}
                          disabled={disabled}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleLine();
                          }}
                          type="button"
                        >
                          <ChevronRight
                            aria-hidden="true"
                            className={cn(
                              'mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none',
                              isExpanded && 'rotate-90',
                            )}
                          />
                          <span className="min-w-0 flex-1">
                            <span className="block break-words">{line.productName}</span>
                            <span className="block text-xs font-normal tabular-nums text-muted-foreground sm:hidden">
                              {`${line.quantity} x ${formatMoney(line.unitPriceInclVatCents)}, ${line.vatPercentage}%`}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td className="w-px whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden">
                        {line.quantity}
                      </td>
                      <td className="w-px whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden">
                        {`${line.vatPercentage}%`}
                      </td>
                      <td className="w-px whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden">
                        <Money cents={line.unitPriceInclVatCents} />
                      </td>
                      <td className="w-px whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">
                        <Money cents={line.totalInclVatCents} />
                      </td>
                    </tr>
                    {isExpanded ? (
                      <tr
                        className="border-b border-border/60 bg-muted/25 last:border-b-0"
                        data-testid="item-transactions-row"
                      >
                        <td className="px-4 py-2.5" colSpan={5}>
                          <ul className="divide-y divide-border/50">
                            {line.transactionIds.map((txId) => {
                              const transaction = transactionById.get(txId);
                              if (!transaction) return null;
                              const checked = selected.has(transaction.id);
                              const quantity = lineQuantityInTransaction(transaction, line.key);
                              const otherItems = otherItemsSummary(transaction, line.key);
                              const source = purchaseSource(transaction);
                              const date = transaction.createdAt
                                ? formatDate(transaction.createdAt, i18n.language)
                                : '';
                              const checkboxId = `${baseId}-tx-${transaction.id}`;
                              return (
                                <li
                                  className={cn(
                                    'flex items-start justify-between gap-3 py-1.5 first:pt-0 last:pb-0',
                                    !checked && 'text-muted-foreground',
                                  )}
                                  data-testid={`item-transaction-${transaction.id}`}
                                  key={transaction.id}
                                >
                                  <div className="flex min-w-0 flex-1 items-start gap-2.5">
                                    <Checkbox
                                      aria-label={t('purchases.select', { id: transaction.id })}
                                      checked={checked}
                                      className="mt-0.5 shrink-0"
                                      disabled={disabled}
                                      id={checkboxId}
                                      onCheckedChange={() => onToggleTransaction(transaction.id)}
                                    />
                                    <label
                                      className={cn(
                                        'min-w-0 flex-1 text-xs leading-5',
                                        !disabled && 'cursor-pointer',
                                      )}
                                      htmlFor={checkboxId}
                                    >
                                      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                                        <span
                                          className={cn(
                                            'font-medium',
                                            checked ? 'text-foreground' : 'line-through',
                                          )}
                                        >
                                          {date}
                                        </span>
                                        <span className="tabular-nums text-muted-foreground">
                                          {`#${transaction.id}`}
                                        </span>
                                        {source ? (
                                          <span className="break-words text-muted-foreground">
                                            {source}
                                          </span>
                                        ) : null}
                                        <span
                                          className={cn(
                                            'font-medium tabular-nums',
                                            checked ? 'text-foreground' : 'text-muted-foreground',
                                          )}
                                        >
                                          {`${quantity}x`}
                                        </span>
                                      </span>
                                      {otherItems ? (
                                        <span className="block break-words text-muted-foreground">
                                          {t('lines.alsoIncludes', { items: otherItems })}
                                        </span>
                                      ) : null}
                                    </label>
                                  </div>
                                  <span
                                    className={cn(
                                      'shrink-0 whitespace-nowrap pt-0.5 text-xs font-medium tabular-nums',
                                      checked
                                        ? 'text-foreground'
                                        : 'text-muted-foreground line-through',
                                    )}
                                  >
                                    <Money cents={transaction.totalPriceInclVat.amount} />
                                  </span>
                                </li>
                              );
                            })}
                          </ul>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <p className="shrink-0 text-xs text-muted-foreground">{t('lines.hint')}</p>
    </div>
  );
}
