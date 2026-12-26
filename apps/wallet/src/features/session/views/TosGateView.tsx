import { useSession } from '@sudosos/api';
import { TermsOfServiceGate } from '@sudosos/auth';
import { Alert, DocumentTitle, PageHeader } from '@sudosos/ui';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { PayoutRequestDialog } from '../../../components/payouts/PayoutRequestDialog';
import { payoutMessage } from '../../../components/payouts/payouts.pure';
import { TermsPayoutChoices, TermsWaitingPayout } from '../../../components/payouts/TermsPayout';
import { useTermsPayout } from '../../../components/payouts/useTermsPayout';

export function TosGateView() {
  const { t } = useTranslation();
  const { user } = useSession();
  const payout = useTermsPayout();
  const container = useRef<HTMLDivElement>(null);
  const { state, request } = payout;
  const waiting = request ? (
    <TermsWaitingPayout
      canCancel={payout.canCancel}
      onCancelled={() => payout.finish(null)}
      onFailed={payout.finish}
      request={request}
    />
  ) : null;

  return (
    <div className="flex flex-col gap-6 rounded-sm outline-none" ref={container} tabIndex={-1}>
      <DocumentTitle name={t('session.tos.title')} />
      <PageHeader title={t('session.tos.title')} />
      {request && payout.notice ? (
        <Alert role="alert" variant="warning">
          {t(`payouts.errors.${payoutMessage(payout.notice)}`)}
        </Alert>
      ) : null}
      {waiting}
      {state === 'loading' ? (
        <p className="text-sm text-muted-foreground" role="status">
          {t('app.loading')}
        </p>
      ) : state === 'closing' ? null : (
        <TermsOfServiceGate
          declineOptions={
            state === 'waiting' ? null : (
              <TermsPayoutChoices
                notice={payout.notice}
                onChoose={payout.choose}
                onRetry={payout.retry}
                state={state}
              />
            )
          }
        />
      )}
      {user ? (
        <PayoutRequestDialog
          active={user.active !== false}
          cents={payout.cents}
          onClose={payout.close}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const choice = document.querySelector<HTMLElement>(`[data-terms-choice="${payout.purpose}"]`);
            (choice ?? container.current)?.focus({ preventScroll: choice !== null });
          }}
          open={payout.open}
          onRefusedForWaiting={() => payout.finish('openRequestExists')}
          onRequested={() => payout.finish(null)}
          purpose={payout.purpose}
          recheckWaiting={payout.recheckWaiting}
          user={user}
        />
      ) : null}
    </div>
  );
}
