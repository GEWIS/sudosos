import { Button, Money } from '@sudosos/ui';
import { CircleX, CreditCard, LoaderCircle } from 'lucide-react';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { CardStartFailureReason, TerminalPaymentState } from '../hooks/terminal-payment.pure';
import { SuccessMark } from './SaleNotice';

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

function stateIcon(state: CardPaymentViewState): ReactNode {
  switch (state.at) {
    case 'sending':
    case 'cancelling':
    case 'verifying-cancel':
      return (
        <LoaderCircle
          aria-hidden="true"
          className="size-16 shrink-0 text-muted-foreground motion-safe:animate-spin"
        />
      );
    case 'waiting':
      return (
        <CreditCard
          aria-hidden="true"
          className="size-16 shrink-0 text-primary motion-safe:animate-pulse"
        />
      );
    case 'declined':
    case 'start-failed':
      return (
        <CircleX
          aria-hidden="true"
          className="size-16 shrink-0 text-destructive motion-safe:animate-[sudosos-refusal-shake_340ms_ease-out_both]"
        />
      );
    case 'paid':
      return <SuccessMark />;
  }
}

export function CardPaymentView({ state, onRetry, onCancel, onDone }: CardPaymentViewProps) {
  const { t, i18n } = useTranslation();

  const isError = state.at === 'declined' || state.at === 'start-failed';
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
        return t('checkout.card.paid');
    }
  })();

  const helper = (() => {
    switch (state.at) {
      case 'waiting':
        return state.timedOut ? t('checkout.card.timedOut') : t('checkout.card.tapOrInsert');
      case 'verifying-cancel':
        return t('checkout.card.verifyingCancelHint');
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
      {stateIcon(state)}
      <Money
        cents={state.totalCents}
        className="text-4xl font-extrabold tracking-tight text-foreground tabular-nums"
        locale={i18n.language}
      />
      <div
        className="flex max-w-xl flex-col items-center gap-2 text-balance"
        role={isError ? 'alert' : 'status'}
      >
        <p className="text-2xl leading-9 font-semibold text-foreground">{headline}</p>
        {helper ? <p className="text-lg text-muted-foreground">{helper}</p> : null}
      </div>
      {showRetry || showCancel ? (
        <div className="mt-2 flex flex-wrap justify-center gap-4">
          {showRetry ? (
            <Button
              className={actionButtonClass}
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
              ref={showRetry ? undefined : focusButton}
              variant="outline"
            >
              {t('checkout.card.cancel')}
            </Button>
          ) : null}
        </div>
      ) : null}
      {state.at === 'paid' ? (
        <div className="mt-2 flex justify-center">
          <Button
            className={actionButtonClass}
            onClick={onDone}
            ref={focusButton}
            variant="primary"
          >
            {t('checkout.card.done')}
          </Button>
        </div>
      ) : null}
    </div>
  );
}
