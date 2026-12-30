import { Button, cn, Money } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { CardStartFailureReason, TerminalPaymentState } from '../hooks/terminal-payment.pure';
import { StatusMark, type StatusMarkStatus } from './StatusMark';

export type CardPaymentViewState = Extract<
  TerminalPaymentState,
  | { at: 'sending' }
  | { at: 'waiting' }
  | { at: 'declined' }
  | { at: 'start-failed' }
  | { at: 'cancelling' }
  | { at: 'verifying-cancel' }
  | { at: 'paid' }
>;

export interface CardPaymentViewProps {
  state: CardPaymentViewState;
  offline?: boolean;
  onRetry: () => void;
  onCancel: () => void;
  onDone: () => void;
}

const actionButtonClass =
  'h-16 min-w-48 touch-manipulation rounded-xl px-6 text-xl font-bold transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100';

const focusButton = (button: HTMLButtonElement | null) => button?.focus();

function startFailureKey(reason: CardStartFailureReason): string {
  switch (reason) {
    case 'unavailable':
      return 'checkout.card.readerBusy';
    case 'not-found':
      return 'checkout.card.readerNotFound';
    case 'failed':
      return 'checkout.card.readerUnreachable';
  }
}

function markStatus(state: CardPaymentViewState): StatusMarkStatus {
  switch (state.at) {
    case 'sending':
    case 'cancelling':
    case 'verifying-cancel':
      return 'busy';
    case 'waiting':
      return 'waiting';
    case 'declined':
    case 'start-failed':
      return 'failure';
    case 'paid':
      return 'success';
  }
}

function offlineKey(state: CardPaymentViewState): string | null {
  switch (state.at) {
    case 'waiting':
      return 'checkout.card.offlineWaiting';
    case 'verifying-cancel':
      return 'checkout.card.offlineChecking';
    case 'declined':
    case 'start-failed':
      return 'checkout.card.offlineRetry';
    default:
      return null;
  }
}

export function CardPaymentView({
  state,
  offline = false,
  onRetry,
  onCancel,
  onDone,
}: CardPaymentViewProps) {
  const { t, i18n } = useTranslation();

  const isAlert =
    state.at === 'declined' || state.at === 'start-failed' || state.at === 'paid';
  const showRetry =
    state.at === 'declined' ||
    state.at === 'start-failed' ||
    (state.at === 'waiting' && state.timedOut);
  const showCancel =
    state.at === 'waiting' || state.at === 'declined' || state.at === 'start-failed';

  const headline = (() => {
    switch (state.at) {
      case 'sending':
        return t('checkout.card.sending');
      case 'waiting':
        return t('checkout.card.waiting', { reader: state.reader.name });
      case 'declined':
        return t('checkout.card.declined');
      case 'start-failed':
        return t(startFailureKey(state.reason));
      case 'cancelling':
        return t('checkout.card.cancelling');
      case 'verifying-cancel':
        return t('checkout.card.verifyingCancel');
      case 'paid':
        return t('checkout.card.chargedAnyway');
    }
  })();

  const offlineHelper = offline ? offlineKey(state) : null;
  const helper = (() => {
    if (offlineHelper) return t(offlineHelper);
    switch (state.at) {
      case 'waiting':
        return state.timedOut ? t('checkout.card.timedOut') : t('checkout.card.tapOrInsert');
      case 'verifying-cancel':
        return t('checkout.card.verifyingCancelHint');
      case 'paid':
        return t('checkout.card.chargedAnywayHint');
      default:
        return null;
    }
  })();

  return (
    <div
      className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-12 pb-8 text-center"
      data-testid="card-payment"
    >
      <p
        className="max-w-full truncate rounded-full border border-border bg-muted px-3.5 py-1 text-sm font-semibold text-muted-foreground"
        data-testid="card-reader-pill"
      >
        {state.reader.name}
      </p>
      <StatusMark status={markStatus(state)} />
      <Money
        cents={state.totalCents}
        className="text-4xl font-extrabold tracking-tight text-foreground tabular-nums"
        locale={i18n.language}
      />
      <div
        className="flex max-w-xl flex-col items-center gap-2 text-balance"
        role={isAlert ? 'alert' : 'status'}
      >
        <p
          className="text-2xl leading-9 font-semibold text-foreground motion-safe:animate-[sudosos-notice-rise_var(--duration-spring)_var(--ease-spring)_both]"
          key={headline}
        >
          {headline}
        </p>
        <p
          className={cn(
            'min-h-7 text-lg',
            offlineHelper ? 'font-semibold text-warning' : 'text-muted-foreground',
          )}
        >
          {helper}
        </p>
      </div>
      <div className="flex min-h-16 flex-wrap justify-center gap-4">
        {showRetry ? (
          <Button
            className={actionButtonClass}
            disabled={offline}
            onClick={onRetry}
            ref={focusButton}
            variant="primary"
          >
            {t('checkout.card.tryAgain')}
          </Button>
        ) : null}
        {showCancel ? (
          <Button
            className={actionButtonClass}
            onClick={onCancel}
            ref={showRetry && !offline ? undefined : focusButton}
            variant="outline"
          >
            {t('checkout.card.cancel')}
          </Button>
        ) : null}
        {state.at === 'paid' ? (
          <Button
            className={actionButtonClass}
            onClick={onDone}
            ref={focusButton}
            variant="primary"
          >
            {t('checkout.card.done')}
          </Button>
        ) : null}
      </div>
    </div>
  );
}
