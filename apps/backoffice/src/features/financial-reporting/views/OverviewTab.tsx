import { useFinancialOverview, useSellerPayoutsByOrgan, type TransferWindow } from '@sudosos/api';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { transferPeriodBounds } from '../../../lib/period.pure';
import { OverviewTabContent } from '../components/OverviewTabContent';
import { StripePeriodDialog } from '../components/StripePeriodDialog';
import { buildOverviewTable } from '../hooks/overview.pure';
import { toFinancialReportingParams, type FinancialReportingSearch } from '../hooks/search.pure';

export interface OverviewTabProps {
  search: FinancialReportingSearch;
  today: string;
  onSearchChange: (patch: Partial<FinancialReportingSearch>, replace?: boolean) => void;
}

export function OverviewTab({ search, today, onSearchChange }: OverviewTabProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const [isStripePeriodOpen, setIsStripePeriodOpen] = useState(false);
  const period = transferPeriodBounds(search.since, search.until) as TransferWindow;
  const overview = useFinancialOverview({ ...period, stripe: search.stripe });
  const runningUntil = overview.data?.runningUntil;
  const runningPeriod = runningUntil ? { ...period, tillDate: runningUntil } : undefined;
  const sellerPayouts = useSellerPayoutsByOrgan(
    runningPeriod ?? period,
    overview.isSuccess && search.open.includes('sellerPayouts'),
  );

  return (
    <>
      <OverviewTabContent
        isChecking={overview.isFetching}
        onOpenStripePeriod={() => setIsStripePeriodOpen(true)}
        onPeriodChange={(next) => onSearchChange({ ...next, stripe: undefined })}
        onRetry={() => void overview.refetch()}
        onRetrySellerPayouts={() => void sellerPayouts.refetch()}
        onToggleRow={(row) =>
          onSearchChange(
            {
              open: search.open.includes(row)
                ? search.open.filter((other) => other !== row)
                : [...search.open, row],
            },
            true,
          )
        }
        runningPeriod={runningPeriod}
        search={search}
        sellerPayouts={{
          state: sellerPayouts.isError ? 'error' : sellerPayouts.data ? 'loaded' : 'loading',
          totals: sellerPayouts.data ?? [],
        }}
        state={overview.isError ? 'error' : overview.data ? 'loaded' : 'loading'}
        table={overview.data && buildOverviewTable(overview.data)}
        today={today}
        trail={[
          {
            label: t('title'),
            to: '/financial-reporting',
            search: toFinancialReportingParams(search, today),
          },
        ]}
      />
      {isStripePeriodOpen ? (
        <StripePeriodDialog
          onApply={(stripe) => {
            onSearchChange({ stripe });
            setIsStripePeriodOpen(false);
          }}
          onClose={() => setIsStripePeriodOpen(false)}
          period={period}
          value={search.stripe}
        />
      ) : null}
    </>
  );
}
