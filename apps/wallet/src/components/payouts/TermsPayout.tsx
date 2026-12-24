import { formatPayoutReference, type BasePayoutRequestResponse, type PayoutErrorKey } from '@sudosos/api';
import { Alert, Button, Card, CardTitle, Money, Skeleton } from '@sudosos/ui';
import { Trans, useTranslation } from 'react-i18next';
import { contactAddresses } from '../../lib/contact-addresses';
import { CancelPayoutButton } from './CancelPayoutButton';
import { ContactLink } from './ContactLink';
import { PayoutStatusBadge } from './PayoutStatusBadge';
import { payoutMessage, type PayoutPurpose, type TermsPayoutState } from './payouts.pure';

export interface TermsWaitingPayoutProps {
  request: BasePayoutRequestResponse;
  canCancel: boolean;
  onCancelled: () => void;
  onFailed: (error: PayoutErrorKey) => void;
}

export function TermsWaitingPayout({ request, canCancel, onCancelled, onFailed }: TermsWaitingPayoutProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payouts' });
  return (
    <Card aria-labelledby="terms-payout-title" className="grid gap-4 p-5 sm:p-8" role="region">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <CardTitle id="terms-payout-title">{t('terms.waitingTitle')}</CardTitle>
        <PayoutStatusBadge state="CREATED" />
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-4">
        <span className="text-sm text-muted-foreground">{formatPayoutReference(request.id)}</span>
        <Money className="text-xl font-semibold" cents={request.amount.amount} locale={i18n.language} />
      </div>
      <p className="leading-6">{t('explanations.CREATED')}</p>
      <p className="leading-6">{t(request.closeAccount ? 'terms.closing' : 'terms.waiting')}</p>
      {canCancel ? (
        <div className="flex justify-end">
          <CancelPayoutButton onCancelled={onCancelled} onFailed={onFailed} requestId={request.id} />
        </div>
      ) : null}
    </Card>
  );
}

export interface TermsPayoutChoicesProps {
  state: Exclude<TermsPayoutState, 'closing' | 'waiting'>;
  notice: PayoutErrorKey | null;
  onChoose: (purpose: Extract<PayoutPurpose, 'declineTerms' | 'closeAccount'>) => void;
  onRetry: () => void;
}

export function TermsPayoutChoices({ state, notice, onChoose, onRetry }: TermsPayoutChoicesProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  const { financial, privacy } = contactAddresses();
  const email = state === 'debt' ? financial : privacy;
  return (
    <section aria-labelledby="terms-decline-title" className="grid gap-3 border-t border-border pt-6 pb-2">
      <h2 className="font-semibold" id="terms-decline-title">
        {t('terms.declineTitle')}
      </h2>
      {notice ? <Alert variant="warning">{t(`errors.${payoutMessage(notice)}`)}</Alert> : null}
      {state === 'loading' ? (
        <div aria-busy="true" className="grid gap-3">
          <Skeleton className="h-6 w-full max-w-md" />
          <Skeleton className="h-11 w-full" />
          <Skeleton className="h-11 w-full" />
        </div>
      ) : state === 'failed' ? (
        <Alert title={t('card.failed')} variant="destructive">
          <Button className="mt-2 h-11" onClick={onRetry} variant="outline">
            {t('retry')}
          </Button>
        </Alert>
      ) : state === 'choices' ? (
        <>
          <p className="leading-6">{t('terms.choices')}</p>
          <Button
            className="h-auto min-h-11 whitespace-normal"
            data-terms-choice="declineTerms"
            onClick={() => onChoose('declineTerms')}
            variant="outline"
          >
            {t('form.titles.declineTerms')}
          </Button>
          <Button
            className="h-auto min-h-11 whitespace-normal"
            data-terms-choice="closeAccount"
            onClick={() => onChoose('closeAccount')}
            variant="outline"
          >
            {t('form.titles.closeAccount')}
          </Button>
        </>
      ) : (
        <p className="leading-6">
          <Trans
            components={{ mail: <ContactLink email={email} /> }}
            i18nKey={`terms.${state}`}
            t={t}
            values={{ email }}
          />
        </p>
      )}
    </section>
  );
}
