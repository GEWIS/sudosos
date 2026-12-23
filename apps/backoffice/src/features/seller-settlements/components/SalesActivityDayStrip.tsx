import type { SalesDayResponse } from '@sudosos/api';
import { Badge, Money, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import { formatDayShort } from '../hooks/seller-settlements.pure';

export interface SalesActivityDayStripProps {
  days: readonly SalesDayResponse[];
  loading: boolean;
  selectedFromDay: string;
  selectedTillDay: string;
  locale: string;
  onSelectDay: (day: string) => void;
}

export function SalesActivityDayStrip({
  days,
  loading,
  selectedFromDay,
  selectedTillDay,
  locale,
  onSelectDay,
}: SalesActivityDayStripProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });

  return (
    <div
      className="grid gap-2 rounded-lg border border-border bg-muted/20 p-3"
      data-testid="sales-activity-day-strip"
    >
      <div className="grid gap-0.5">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
          {t('create.salesDaysTitle')}
        </div>
        <p className="text-xs text-muted-foreground">{t('create.salesDaysHint')}</p>
      </div>

      {loading ? (
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4" data-testid="sales-days-loading">
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
          <Skeleton className="h-14 w-full" />
        </div>
      ) : days.length === 0 ? (
        <p className="py-2 text-xs text-muted-foreground">{t('create.salesDaysEmpty')}</p>
      ) : (
        <div className="grid max-h-48 grid-cols-2 gap-2 overflow-y-auto sm:grid-cols-4">
          {days.map((bucket) => {
            const isSelected =
              selectedFromDay !== '' &&
              selectedTillDay !== '' &&
              bucket.date >= selectedFromDay &&
              bucket.date <= selectedTillDay;
            const hasUnpaid = bucket.unpaid.transactionCount > 0;
            const hasPaid = bucket.paid.transactionCount > 0;
            const displayCount = hasUnpaid
              ? bucket.unpaid.transactionCount
              : bucket.paid.transactionCount;
            const displayCents = hasUnpaid
              ? bucket.unpaid.totalInclVat.amount
              : bucket.paid.totalInclVat.amount;

            return (
              <button
                aria-pressed={isSelected}
                className={
                  isSelected
                    ? 'flex flex-col items-start gap-0.5 rounded-md border border-primary bg-primary/10 px-3 py-2 text-left transition-colors'
                    : hasUnpaid
                      ? 'flex flex-col items-start gap-0.5 rounded-md border border-border bg-background px-3 py-2 text-left transition-colors hover:border-primary/60'
                      : 'flex flex-col items-start gap-0.5 rounded-md border border-dashed border-border bg-background px-3 py-2 text-left transition-colors hover:border-primary/40'
                }
                key={bucket.date}
                onClick={() => onSelectDay(bucket.date)}
                type="button"
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span className="text-xs font-semibold text-foreground">
                    {formatDayShort(bucket.date, locale)}
                  </span>
                  {!hasUnpaid && hasPaid ? (
                    <Badge variant="neutral">{t('create.salesDaysPaidBadge')}</Badge>
                  ) : null}
                </div>
                <span className="text-xs text-muted-foreground">
                  {t('create.salesDaysTxCount', { count: displayCount })}
                </span>
                <span className="text-xs font-medium text-foreground">
                  <Money cents={displayCents} locale={locale} />
                </span>
                {hasUnpaid && hasPaid ? (
                  <span className="text-[11px] text-muted-foreground">
                    {t('create.salesDaysPaidNote', { count: bucket.paid.transactionCount })}
                  </span>
                ) : null}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
