import { useStripePayments, useStripeTotals, type TransferWindow } from '@sudosos/api';
import { Dialog, DialogContent } from '@sudosos/ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { EDGE_DAYS, isEmptyWindow, paymentsAround } from '../hooks/stripe-period.pure';
import { StripePeriodContent, type EdgePayments } from './StripePeriodContent';

export interface StripePeriodDialogProps {
  period: TransferWindow;
  value?: TransferWindow;
  onApply: (value: TransferWindow | undefined) => void;
  onClose: () => void;
}

function loadState(query: { data?: unknown; isError: boolean }): 'loading' | 'error' | 'loaded' {
  if (query.data !== undefined && !query.isError) return 'loaded';
  return query.isError ? 'error' : 'loading';
}

function useEdgePayments(edge: string): EdgePayments {
  const [days, setDays] = useState(EDGE_DAYS);
  const query = useStripePayments(paymentsAround(edge, days));
  return {
    state: loadState(query),
    payments: query.data ?? [],
    isExtending: query.isPlaceholderData,
    onRetry: () => void query.refetch(),
    onShowMore: () => setDays((current) => current + EDGE_DAYS),
  };
}

export function StripePeriodDialog({ period, value, onApply, onClose }: StripePeriodDialogProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'financial-reporting' });
  const [ended] = useState((): TransferWindow => {
    const now = new Date().toISOString();
    return { ...period, tillDate: period.tillDate < now ? period.tillDate : now };
  });
  const [draft, setDraft] = useState(value ?? ended);
  const start = useEdgePayments(ended.fromDate);
  const end = useEdgePayments(ended.tillDate);
  const totals = useStripeTotals(draft, !isEmptyWindow(draft));
  const isSameAsPeriod = draft.fromDate === ended.fromDate && draft.tillDate === ended.tillDate;

  return (
    <Dialog onOpenChange={(open) => (open ? undefined : onClose())} open>
      <DialogContent
        className="max-h-[calc(100dvh-2rem)] max-w-3xl overflow-y-auto"
        closeLabel={t('actions.close')}
      >
        <StripePeriodContent
          end={end}
          onApply={() => onApply(isSameAsPeriod ? undefined : draft)}
          onCancel={onClose}
          onChange={setDraft}
          onReset={() => onApply(undefined)}
          onRetryTotals={() => void totals.refetch()}
          period={ended}
          start={start}
          totals={{ state: loadState(totals), data: totals.data }}
          value={draft}
        />
      </DialogContent>
    </Dialog>
  );
}
