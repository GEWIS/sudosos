import { useTranslation } from 'react-i18next';
import { Card, CardTitle, Money, Skeleton, cn, formatMoney } from '@sudosos/ui';
import { BalanceRecovery } from './BalanceRecovery';
import { AmountFormSkeleton } from './Checkout';

export interface BalanceCardProps {
  loading?: boolean;
  failed?: boolean;
  fetching?: boolean;
  cents?: number;
  unsupported?: boolean;
  projected?: number;
  fines?: number;
  lastConfirmed?: number;
  topup?: boolean;
  controls?: React.ReactNode;
  note?: React.ReactNode;
  onRefresh: () => void;
}

export function BalanceCard({
  loading = false,
  failed = false,
  fetching = false,
  cents,
  unsupported = false,
  projected,
  fines = 0,
  lastConfirmed,
  topup = false,
  controls,
  note,
  onRefresh,
}: BalanceCardProps) {
  const { t, i18n } = useTranslation(undefined, { keyPrefix: 'balance-and-topup' });
  const known = cents !== undefined;
  const hasBalance = known || unsupported;
  const placeholder = loading && topup ? <AmountFormSkeleton /> : null;
  return (
    <Card className="min-w-0 p-5 pt-7 sm:p-8">
      <CardTitle>{t('title')}</CardTitle>
      <div
        className="mt-3 text-center text-[clamp(2.75rem,13vw,4rem)] font-semibold leading-none sm:text-[4rem]"
        aria-busy={loading || undefined}
      >
        {projected !== undefined && <span className="sr-only">{t('expected')} </span>}
        {loading ? (
          <span className="flex h-[1em] items-center justify-center">
            <Skeleton className="h-[0.75em] w-[3.5em]" data-testid="balance-skeleton" />
          </span>
        ) : known ? (
          <Money
            className={cn('text-[1em] font-semibold sm:text-[1em]', projected !== undefined && 'text-foreground/80')}
            data-testid={projected === undefined ? 'balance' : 'projected-balance'}
            cents={projected ?? cents}
            variant="hero"
            locale={i18n.language}
          />
        ) : <span aria-hidden="true">—</span>}
      </div>
      <div className="grid min-h-6 content-center justify-items-center text-center text-xs leading-4 text-muted-foreground">
        {fines > 0 && <span>{t('includes', { amount: formatMoney(fines, i18n.language) })}</span>}
        {failed && controls && (
          <span role="alert">
            {t('balanceError')}{' '}
            <button type="button" className="underline" disabled={fetching} onClick={onRefresh}>{t('refresh')}</button>
          </span>
        )}
        {note || (loading
          ? <span role="status" className="sr-only">{t('loading')}</span>
          : fetching && <span role="status">{t(hasBalance ? 'checking' : 'loading')}</span>)}
        {unsupported && <span role="status">{t('unsupported')}</span>}
      </div>
      <div className="grid min-h-52 border-t border-border pt-5 min-[24rem]:min-h-48">
        {failed && !controls ? (
          <BalanceRecovery
            title={t('balanceError')}
            detail={hasBalance && lastConfirmed !== undefined && t('last', { date: new Date(lastConfirmed).toLocaleString(i18n.language) })}
            role="alert"
            busy={fetching}
            action={t('refresh')}
            onCheck={onRefresh}
          />
        ) : controls ?? placeholder}
      </div>
    </Card>
  );
}
