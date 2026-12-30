import type { SaleRefusal } from '@sudosos/api';
import { Button, cn, formatMoney } from '@sudosos/ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { StatusMark } from './StatusMark';

const focus = (button: HTMLButtonElement | null) => button?.focus();

function Notice({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <div
      className="flex h-full min-h-0 flex-1 flex-col items-center justify-center gap-5 overflow-y-auto px-12 pb-8 text-center"
      data-testid="sale-notice"
    >
      {icon}
      {children}
    </div>
  );
}

export interface RefusedNoticeProps {
  reason: Exclude<SaleRefusal, 'not-cashier'>;
  buyer: string;
  removed: string[] | null;
  hasOrder?: boolean;
  onSignIn?: () => void;
  onClose: () => void;
}

function useRefusalText({
  reason,
  buyer,
  removed,
}: Pick<RefusedNoticeProps, 'reason' | 'buyer' | 'removed'>): string {
  const { t } = useTranslation();
  switch (reason) {
    case 'insufficient-balance':
      return t('checkout.sale.insufficientBalance', { buyer });
    case 'terms':
      return t('checkout.sale.terms');
    case 'sign-in':
      return t('checkout.sale.signInFirst');
    case 'maintenance':
      return t('checkout.sale.maintenance');
    case 'deleted':
      return t('checkout.sale.deleted');
    case 'invalid':
      if (removed === null) return t('checkout.sale.invalidLoading');
      return removed.length > 0
        ? t('checkout.sale.removed', { products: removed.join(', ') })
        : t('checkout.sale.invalid');
  }
}

export function RefusedNotice({
  hasOrder = true,
  onSignIn,
  onClose,
  ...refusal
}: RefusedNoticeProps) {
  const { t } = useTranslation();
  const { reason } = refusal;
  const text = useRefusalText(refusal);
  const needsSignIn = reason === 'sign-in' || reason === 'terms';
  return (
    <Notice
      icon={
        <StatusMark status="failure" />
      }
    >
      <p className="max-w-xl text-2xl leading-9 font-semibold text-balance" role="alert">
        {text}
      </p>
      <div className="flex flex-wrap justify-center gap-4">
        <Button
          className="h-16 min-w-48 touch-manipulation px-6 text-xl transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
          onClick={onClose}
          ref={focus}
          variant={needsSignIn ? 'outline' : 'primary'}
        >
          {t(reason === 'deleted' || !hasOrder ? 'checkout.sale.close' : 'checkout.sale.back')}
        </Button>
        {needsSignIn && onSignIn ? (
          <Button
            className="h-16 min-w-48 touch-manipulation px-6 text-xl transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
            onClick={onSignIn}
          >
            {t('checkout.sale.signIn')}
          </Button>
        ) : null}
      </div>
    </Notice>
  );
}

export interface CheckingNoticeProps {
  buyer: string;
  totalCents: number;
  needsSignIn: boolean;
  offline?: boolean;
  onSignIn?: () => void;
  onStop?: () => void;
}

export function CheckingNotice({
  buyer,
  totalCents,
  needsSignIn,
  offline = false,
  onSignIn,
  onStop,
}: CheckingNoticeProps) {
  const { t, i18n } = useTranslation();
  const amount = formatMoney(totalCents, i18n.language);
  return (
    <Notice
      icon={
        <StatusMark status="busy" />
      }
    >
      <div className="flex max-w-xl flex-col gap-3 text-balance" role="alert">
        <p className="text-2xl leading-9 font-semibold">{t('checkout.sale.checking')}</p>
        <p className="text-xl tabular-nums">{t('checkout.sale.checkingFor', { buyer, amount })}</p>
        {needsSignIn ? (
          <p className="text-xl font-semibold">{t('checkout.sale.checkingSignIn')}</p>
        ) : onStop ? (
          <p className={cn('text-xl font-semibold text-warning', !offline && 'invisible')}>
            {t('checkout.sale.checkingOffline')}
          </p>
        ) : null}
      </div>
      {needsSignIn && onSignIn ? (
        <Button
          className="h-16 min-w-48 touch-manipulation px-6 text-xl transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
          onClick={onSignIn}
        >
          {t('checkout.sale.signIn')}
        </Button>
      ) : null}
      {onStop ? (
        <div className="mt-8 flex max-w-xl flex-col items-center gap-4">
          <p className="text-lg text-balance text-muted-foreground">{t('checkout.sale.stopHint')}</p>
          <Button
            className="h-16 min-w-48 touch-manipulation px-6 text-xl transition-transform duration-100 active:scale-[0.98] motion-reduce:active:scale-100"
            onClick={onStop}
            variant="outline"
          >
            {t('checkout.sale.stop')}
          </Button>
        </div>
      ) : null}
    </Notice>
  );
}

export interface RecordedNoticeProps {
  buyer: string;
  totalCents: number;
  newBalanceCents: number | null;
}

export function RecordedNotice({ buyer, totalCents, newBalanceCents }: RecordedNoticeProps) {
  const { t, i18n } = useTranslation();
  const amount = formatMoney(totalCents, i18n.language);
  return (
    <Notice icon={<StatusMark status="success" />}>
      <div className="flex max-w-xl flex-col items-center gap-3 text-balance" role="status">
        <p className="text-2xl leading-9 font-semibold tabular-nums motion-safe:animate-[sudosos-notice-rise_300ms_var(--ease-spring)_110ms_both]">
          {t('checkout.sale.recorded', { buyer, amount })}
        </p>
        {newBalanceCents !== null ? (
          <p className="rounded-full border border-success/30 bg-success/5 px-4 py-1.5 text-lg font-bold text-success tabular-nums motion-safe:animate-[sudosos-notice-pill-in_300ms_var(--ease-spring)_60ms_both]">
            {t('checkout.sale.newBalance', {
              balance: formatMoney(newBalanceCents, i18n.language),
            })}
          </p>
        ) : null}
      </div>
    </Notice>
  );
}
