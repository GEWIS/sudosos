import type { SalesDayResponse } from '@sudosos/api';
import { Button, cn, Money, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import {
  formatDayShort,
  formatMonth,
  groupDaysByMonth,
  monthDaySpan,
} from '../hooks/seller-settlements.pure';

export interface UnsettledDaysProps {
  days: readonly SalesDayResponse[];
  loading: boolean;
  failed: boolean;
  selectedFromDay: string;
  selectedTillDay: string;
  locale: string;
  onSelectDay: (day: string) => void;
  onSelectMonth: (month: string) => void;
  onRetry: () => void;
}

const DAY_GRID = 'grid grid-cols-3 gap-2 @md:grid-cols-4 @2xl:grid-cols-6';
const SKELETON_DAYS = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth'];

export function UnsettledDays({
  days,
  loading,
  failed,
  selectedFromDay,
  selectedTillDay,
  locale,
  onSelectDay,
  onSelectMonth,
  onRetry,
}: UnsettledDaysProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'seller-settlements' });

  if (loading) {
    return (
      <div className="grid gap-2" data-testid="unsettled-days-loading">
        <Skeleton className="my-1.5 h-4 w-24" />
        <div className={DAY_GRID}>
          {SKELETON_DAYS.map((day) => (
            <Skeleton className="h-13 rounded-md" key={day} />
          ))}
        </div>
      </div>
    );
  }

  if (failed) {
    return (
      <div className="flex flex-wrap items-center gap-3" role="alert">
        <p className="text-sm text-destructive">{t('create.unsettledFailed')}</p>
        <Button onClick={onRetry} size="sm" type="button" variant="outline">
          {t('actions.retry')}
        </Button>
      </div>
    );
  }

  if (days.length === 0) {
    return <p className="text-sm text-muted-foreground">{t('create.unsettledEmpty')}</p>;
  }

  return (
    <div className="grid gap-4" data-testid="unsettled-days">
      {groupDaysByMonth(days).map((group) => {
        const month = formatMonth(group.month, locale);
        const span = monthDaySpan(group.month);
        const monthSelected =
          selectedFromDay === span.fromDay && selectedTillDay === span.tillDay;

        return (
          <section aria-label={month} className="grid gap-2" key={group.month}>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-medium text-foreground">{month}</h3>
              <button
                aria-label={t('create.wholeMonthLabel', { month })}
                aria-pressed={monthSelected}
                className={cn(
                  'cursor-pointer rounded px-1 py-1 text-xs font-medium hover:underline focus-visible:outline-2 focus-visible:outline-ring',
                  monthSelected ? 'text-accent-text' : 'text-muted-foreground',
                )}
                onClick={() => onSelectMonth(group.month)}
                type="button"
              >
                {t('create.wholeMonth')}
              </button>
            </div>
            <div className={DAY_GRID}>
              {group.days.map(({ date, unpaid }) => {
                const isSelected = date >= selectedFromDay && date <= selectedTillDay;
                return (
                  <button
                    aria-pressed={isSelected}
                    className={cn(
                      'grid h-13 cursor-pointer content-center rounded-md border px-2.5 text-left transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring',
                      isSelected
                        ? 'border-primary bg-primary/10'
                        : 'border-border hover:border-primary/60',
                    )}
                    key={date}
                    onClick={() => onSelectDay(date)}
                    type="button"
                  >
                    <span className="text-xs text-muted-foreground">
                      {formatDayShort(date, locale)}
                    </span>
                    <span className="truncate text-sm font-medium text-foreground">
                      <Money cents={unpaid.totalInclVat.amount} locale={locale} />
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
