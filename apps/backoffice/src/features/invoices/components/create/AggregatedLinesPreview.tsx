import { Button, cn, formatMoney, Money } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { AggregatedPurchaseLine } from '../../hooks/create.pure';

export interface AggregatedLinesPreviewProps {
  lines: readonly AggregatedPurchaseLine[];
  activeKey: string | null;
  disabled?: boolean;
  onSelectLine: (line: AggregatedPurchaseLine) => void;
  onIncludeAll: () => void;
}

export function AggregatedLinesPreview({
  lines,
  activeKey,
  disabled = false,
  onSelectLine,
  onIncludeAll,
}: AggregatedLinesPreviewProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'invoices.create' });

  if (lines.length === 0) {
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
    <div className="flex min-h-0 flex-1 flex-col gap-1.5" data-testid="aggregated-lines-preview">
      <div className="min-h-0 max-h-64 flex-1 overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-sm">
          <thead className="sticky top-0 z-10 border-b border-border bg-muted/90 text-xs font-medium text-muted-foreground backdrop-blur-xs">
            <tr>
              <th className="px-3 py-2 text-left" scope="col">
                {t('lines.item')}
              </th>
              <th className="px-3 py-2 text-right max-sm:hidden" scope="col">
                {t('lines.quantity')}
              </th>
              <th className="px-3 py-2 text-right max-sm:hidden" scope="col">
                {t('lines.vat')}
              </th>
              <th className="px-3 py-2 text-right max-sm:hidden" scope="col">
                {t('lines.unitPrice')}
              </th>
              <th className="px-3 py-2 text-right" scope="col">
                {t('lines.total')}
              </th>
            </tr>
          </thead>
          <tbody>
            {lines.map((line) => {
              const isActive = activeKey === line.key;
              return (
                <tr
                  className={cn(
                    'border-b border-border/60 transition-colors last:border-b-0 hover:bg-muted/50',
                    !disabled && 'cursor-pointer',
                    isActive && 'bg-primary-soft/60',
                  )}
                  key={line.key}
                  onClick={() => {
                    if (!disabled) onSelectLine(line);
                  }}
                >
                  <td className="max-w-0 px-3 py-2">
                    <button
                      aria-pressed={isActive}
                      className="block w-full cursor-pointer text-left font-medium text-foreground hover:text-accent-text focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50"
                      disabled={disabled}
                      onClick={(event) => {
                        event.stopPropagation();
                        onSelectLine(line);
                      }}
                      type="button"
                    >
                      <span className="block truncate" title={line.productName}>
                        {line.productName}
                      </span>
                      <span className="block text-xs font-normal tabular-nums text-muted-foreground sm:hidden">
                        {`${line.quantity} x ${formatMoney(line.unitPriceInclVatCents)}, ${line.vatPercentage}%`}
                      </span>
                    </button>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden">
                    {line.quantity}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden">
                    {`${line.vatPercentage}%`}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right tabular-nums max-sm:hidden">
                    <Money cents={line.unitPriceInclVatCents} />
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-right font-medium tabular-nums">
                    <Money cents={line.totalInclVatCents} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="shrink-0 text-xs text-muted-foreground">{t('lines.hint')}</p>
    </div>
  );
}
