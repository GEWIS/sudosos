import {
  formatPayoutReference,
  groupIban,
  sortStatusHistory,
  type PayoutErrorKey,
  type PayoutPdfControl,
  type PayoutRequestResponse,
} from '@sudosos/api';
import { Alert, Button, DialogTitle, Money, Skeleton } from '@sudosos/ui';
import { Download, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import { ContactLink } from '../../../components/payouts/ContactLink';
import { PayoutStatusBadge } from '../../../components/payouts/PayoutStatusBadge';
import {
  formatPayoutMoment,
  payoutMessage,
  requestedByTreasurer,
} from '../../../components/payouts/payouts.pure';
import { contactAddresses } from '../../../lib/contact-addresses';

export type PayoutDetailProps =
  | { state: 'loading' }
  | { state: 'notFound' }
  | { state: 'failed'; onRetry: () => void }
  | {
      state: 'ready';
      request: PayoutRequestResponse;
      userId: number;
      notice: PayoutErrorKey | null;
      pdf: PayoutPdfControl;
      cancelButton: ReactNode;
    };

export function PayoutDetail(props: PayoutDetailProps) {
  const { t } = useTranslation(undefined, { keyPrefix: 'payouts' });
  if (props.state === 'ready') return <ReadyDetail {...props} />;
  if (props.state === 'loading') {
    return (
      <div aria-busy="true">
        <DialogTitle className="pr-10">{t('detail.title')}</DialogTitle>
        <span className="sr-only" role="status">
          {t('detail.loading')}
        </span>
        <Skeleton className="mt-6 h-9 w-32" />
        <Skeleton className="mt-4 h-12 w-full" />
        <Skeleton className="mt-6 h-40 w-full" />
      </div>
    );
  }
  if (props.state === 'notFound') {
    return (
      <>
        <DialogTitle className="pr-10">{t('detail.notFound')}</DialogTitle>
        <p className="mt-3">{t('detail.notFoundHint')}</p>
      </>
    );
  }
  return (
    <>
      <DialogTitle className="pr-10">{t('detail.title')}</DialogTitle>
      <Alert className="mt-5" title={t('detail.failed')} variant="destructive">
        <Button className="mt-2 h-11" onClick={props.onRetry} variant="outline">
          {t('retry')}
        </Button>
      </Alert>
    </>
  );
}

function ReadyDetail({
  request,
  userId,
  notice,
  pdf,
  cancelButton,
}: Extract<PayoutDetailProps, { state: 'ready' }>) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'payouts' });
  const { financial } = contactAddresses();
  const waiting = request.status === 'CREATED';
  return (
    <div className="grid gap-5">
      <div className="grid gap-1 pr-10">
        <DialogTitle>{t('detail.title')}</DialogTitle>
        <p className="text-sm text-muted-foreground">{formatPayoutReference(request.id)}</p>
      </div>
      {notice ? (
        <Alert role="alert" variant="warning">
          {t(`errors.${payoutMessage(notice)}`)}
        </Alert>
      ) : null}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Money
          cents={request.amount.amount}
          className="text-3xl font-semibold"
          data-testid="payout-amount"
          locale={i18n.language}
        />
        {request.status ? <PayoutStatusBadge state={request.status} /> : null}
      </div>
      <div className="grid gap-2 leading-6">
        {request.status ? (
          <p>
            <Trans
              components={{ mail: <ContactLink email={financial} /> }}
              i18nKey={`explanations.${request.status}`}
              t={t}
              values={{ email: financial }}
            />
          </p>
        ) : null}
        {waiting && request.closeAccount ? <p>{t('detail.closesAccount')}</p> : null}
        {requestedByTreasurer(request.statuses, userId) ? <p>{t('detail.byTreasurer')}</p> : null}
      </div>
      <dl className="grid gap-3 border-t border-border pt-4">
        <div>
          <dt className="text-sm text-muted-foreground">{t('detail.name')}</dt>
          <dd className="font-medium wrap-anywhere">{request.bankAccountName}</dd>
        </div>
        <div>
          <dt className="text-sm text-muted-foreground">{t('detail.iban')}</dt>
          <dd className="font-medium tabular-nums">{groupIban(request.bankAccountNumber)}</dd>
        </div>
      </dl>
      <div className="border-t border-border pt-4">
        <h3 className="text-sm text-muted-foreground" id="payout-history">
          {t('detail.history')}
        </h3>
        <ol aria-labelledby="payout-history" className="mt-2 grid gap-2">
          {sortStatusHistory(request.statuses).map((status) => (
            <li className="flex flex-wrap items-baseline justify-between gap-x-4" key={status.id}>
              <span className="font-medium">{t(`states.${status.state}`)}</span>
              {status.createdAt ? (
                <time className="text-sm text-muted-foreground" dateTime={status.createdAt}>
                  {formatPayoutMoment(status.createdAt, i18n.language)}
                </time>
              ) : null}
            </li>
          ))}
        </ol>
      </div>
      {request.status === 'APPROVED' ? (
        <div className="grid gap-3">
          {pdf.error ? <Alert variant="destructive">{t(`errors.${payoutMessage(pdf.error)}`)}</Alert> : null}
          <Button
            aria-busy={pdf.pending || undefined}
            className="h-11 sm:justify-self-end"
            disabled={pdf.pending}
            onClick={() => void pdf.download(request.id)}
            variant="outline"
          >
            {pdf.pending ? (
              <LoaderCircle aria-hidden="true" className="size-4 motion-safe:animate-spin" />
            ) : (
              <Download aria-hidden="true" className="size-4" />
            )}
            {t('detail.pdf')}
          </Button>
        </div>
      ) : null}
      {waiting && cancelButton ? <div className="grid sm:justify-items-end">{cancelButton}</div> : null}
    </div>
  );
}
