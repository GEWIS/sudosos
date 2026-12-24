import type { TransferWindow } from '@sudosos/api';
import { Alert, Button, Card, CardHeader, CardTitle, formatMoney } from '@sudosos/ui';
import { CircleCheck, LoaderCircle, TriangleAlert } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import type { BreadcrumbCrumb } from '../../../layouts/breadcrumb.pure';
import { formatDay, formatInstant, periodTitle } from '../hooks/format.pure';
import type { OverviewTable as OverviewTableData } from '../hooks/overview.pure';
import type { Period } from '../hooks/period.pure';
import type { ExpandableRow, FinancialReportingSearch } from '../hooks/search.pure';
import { paymentTimes } from '../hooks/stripe-period.pure';
import { OverviewTable, type SellerPayoutsState } from './OverviewTable';
import { PeriodToolbar } from './PeriodToolbar';

export interface OverviewTabContentProps {
  state: 'loading' | 'error' | 'loaded';
  table?: OverviewTableData;
  runningPeriod?: TransferWindow;
  isChecking: boolean;
  search: FinancialReportingSearch;
  sellerPayouts: SellerPayoutsState;
  today: string;
  trail: readonly BreadcrumbCrumb[];
  onPeriodChange: (period: Period) => void;
  onToggleRow: (row: ExpandableRow) => void;
  onOpenStripePeriod: () => void;
  onRetry: () => void;
  onRetrySellerPayouts: () => void;
}

function MatchStatus({ unexplainedCents }: { unexplainedCents?: number }) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  if (unexplainedCents === undefined) {
    return (
      <>
        <LoaderCircle aria-hidden="true" className="size-4 shrink-0 text-muted-foreground motion-safe:animate-spin" />
        <span className="text-muted-foreground">{t('table.checking')}</span>
      </>
    );
  }
  if (unexplainedCents === 0) {
    return (
      <>
        <CircleCheck aria-hidden="true" className="size-4 shrink-0 text-success" />
        <span>{t('table.explained')}</span>
      </>
    );
  }
  return (
    <>
      <TriangleAlert aria-hidden="true" className="size-4 shrink-0 text-warning" />
      <span className="font-medium">
        {t('table.unexplained', { amount: formatMoney(unexplainedCents, i18n.language) })}
      </span>
    </>
  );
}

export function OverviewTabContent({
  state,
  table,
  runningPeriod,
  isChecking,
  search,
  sellerPayouts,
  today,
  trail,
  onPeriodChange,
  onToggleRow,
  onOpenStripePeriod,
  onRetry,
  onRetrySellerPayouts,
}: OverviewTabContentProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const locale = i18n.language;
  const title = periodTitle(search, t, locale);
  const { since, until, stripe } = search;
  const endsNow = runningPeriod !== undefined || (state === 'loading' && until >= today);
  const stripeTimes = stripe && paymentTimes(stripe);

  return (
    <>
      <PeriodToolbar onChange={onPeriodChange} since={since} today={today} until={until} />
      <Card className="overflow-hidden" data-testid="overview-card">
        <CardHeader className="px-4 pt-5 pb-3 sm:px-6">
          <CardTitle>{title}</CardTitle>
        </CardHeader>
        {state === 'error' ? (
          <div className="p-4 pt-1 sm:p-6 sm:pt-2">
            <Alert variant="destructive">
              <div className="flex flex-wrap items-center gap-3">
                <span>{t('table.loadError')}</span>
                <Button onClick={onRetry} size="sm" variant="outline">
                  {t('actions.retry')}
                </Button>
              </div>
            </Alert>
          </div>
        ) : (
          <>
            <OverviewTable
              closingLabel={endsNow ? '' : t('table.endOf', { day: formatDay(until, locale) })}
              closingTitle={t(endsNow ? 'table.closingNow' : 'table.closing')}
              label={t('table.label', { period: title })}
              onOpenStripePeriod={onOpenStripePeriod}
              onRetrySellerPayouts={onRetrySellerPayouts}
              onToggleRow={onToggleRow}
              openingLabel={t('table.startOf', { day: formatDay(since, locale) })}
              search={
                runningPeriod
                  ? { ...search, since: runningPeriod.fromDate, until: runningPeriod.tillDate }
                  : search
              }
              sellerPayouts={sellerPayouts}
              stripePeriodLabel={
                stripeTimes
                  ? t('period.range', {
                      since: formatInstant(stripeTimes.first, locale),
                      until: formatInstant(stripeTimes.last, locale),
                    })
                  : undefined
              }
              table={table}
              trail={trail}
            />
            <p
              aria-live="polite"
              className="flex min-h-11 items-center gap-2 border-t border-border bg-muted/20 px-4 py-2 text-sm sm:px-6"
              data-testid="overview-status"
            >
              <MatchStatus unexplainedCents={isChecking ? undefined : table?.unexplainedCents} />
            </p>
          </>
        )}
      </Card>
    </>
  );
}
