import { formatPayoutReference, type BasePayoutRequestResponse, type PayoutErrorKey } from '@sudosos/api';
import { Alert, Button, Card, CardTitle, Money, Skeleton } from '@sudosos/ui';
import type { ReactNode, Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { PayoutStatusBadge } from '../../../components/payouts/PayoutStatusBadge';
import { payoutMessage, type PayoutCardState } from '../../../components/payouts/payouts.pure';

export interface PayoutBalanceCardProps {
  state: PayoutCardState;
  cents?: number;
  waiting?: BasePayoutRequestResponse | null;
  notice: PayoutErrorKey | null;
  canRequest: boolean;
  cancelButton: ReactNode;
  requestButtonRef?: Ref<HTMLButtonElement>;
  onRequest: () => void;
  onView: (id: number) => void;
  onRetry: () => void;
}

export function PayoutBalanceCard({
  state,
  cents,
  waiting,
  notice,
  canRequest,
  cancelButton,
  requestButtonRef,
  onRequest,
  onView,
  onRetry,
}: PayoutBalanceCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payouts' });
  return (
    <Card aria-labelledby="payout-balance-title" className="min-w-0 p-5 sm:p-8" role="region">
      <CardTitle id="payout-balance-title">{t('card.title')}</CardTitle>
      <div aria-busy={state === 'loading' || undefined} className="mt-4 flex h-12 items-center text-4xl font-semibold">
        {state === 'loading' ? (
          <>
            <Skeleton className="h-10 w-36" />
            <span className="sr-only" role="status">
              {t('card.loading')}
            </span>
          </>
        ) : state === 'failed' || cents === undefined ? (
          <span aria-hidden="true">—</span>
        ) : (
          <Money cents={cents} className="text-4xl font-semibold" data-testid="payout-balance" locale={i18n.language} />
        )}
      </div>
      {notice ? (
        <Alert className="mt-3" role="alert" variant="warning">
          {t(`errors.${payoutMessage(notice)}`)}
        </Alert>
      ) : null}
      <div className="mt-4 flex min-h-53 flex-col gap-4 border-t border-border pt-4 sm:min-h-36">
        {state === 'loading' ? (
          <>
            <Skeleton className="h-5 w-full max-w-sm" />
            <Skeleton className="mt-auto h-11 w-full sm:w-40 sm:self-end" />
          </>
        ) : null}
        {state === 'failed' ? (
          <>
            <p role="alert">{t('card.failed')}</p>
            <Button className="mt-auto h-11 sm:self-end" onClick={onRetry} variant="outline">
              {t('retry')}
            </Button>
          </>
        ) : null}
        {state === 'nothing' ? <p>{t('card.nothing')}</p> : null}
        {state === 'available' ? (
          <>
            <p>{t('card.available')}</p>
            {canRequest ? (
              <Button className="mt-auto h-11 sm:self-end" onClick={onRequest} ref={requestButtonRef}>
                {t('card.request')}
              </Button>
            ) : null}
          </>
        ) : null}
        {state === 'waiting' && waiting ? (
          <>
            <div className="grid gap-1.5" data-testid="waiting-payout">
              <p className="flex flex-wrap items-center gap-x-3 gap-y-1 font-medium">
                {formatPayoutReference(waiting.id)}
                <PayoutStatusBadge state="CREATED" />
              </p>
              <p className="text-sm leading-6">{t('explanations.CREATED')}</p>
            </div>
            <div className="mt-auto flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
              {cancelButton}
              <Button className="h-11" onClick={() => onView(waiting.id)} variant="outline">
                {t('card.view')}
              </Button>
            </div>
          </>
        ) : null}
      </div>
    </Card>
  );
}
