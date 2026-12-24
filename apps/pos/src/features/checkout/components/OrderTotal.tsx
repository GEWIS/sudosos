import { cn, formatMoney, Money, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { Buyer } from '../hooks/useCheckout';

function BalanceAfter({
  buyer,
  totalCents,
}: {
  buyer: NonNullable<OrderTotalProps['buyer']>;
  totalCents: number;
}) {
  const { t, i18n } = useTranslation();
  if (buyer.balanceCents === undefined) {
    return buyer.failed ? (
      <span className="font-semibold text-muted-foreground">
        {t('checkout.order.balanceFailed')}
      </span>
    ) : (
      <div role="status">
        <span className="sr-only">{t('checkout.order.balanceLoading')}</span>
        <Skeleton className="h-5 w-16" />
      </div>
    );
  }
  const afterCents = buyer.balanceCents - totalCents;
  return (
    <Money
      cents={afterCents}
      className={cn('font-bold tabular-nums', afterCents < 0 ? 'text-warning' : 'text-foreground')}
      locale={i18n.language}
    />
  );
}

export interface OrderTotalProps {
  buyer: Pick<Buyer, 'balanceCents' | 'failed'> | null;
  totalCents: number;
  missingCents: number;
}

export function OrderTotal({ buyer, totalCents, missingCents }: OrderTotalProps) {
  const { t, i18n } = useTranslation();
  return (
    <div
      className={cn(
        'flex shrink-0 flex-col gap-1.5 rounded-xl border bg-card px-4 py-3.5 shadow-xs',
        missingCents > 0 ? 'border-primary' : 'border-border',
      )}
      data-testid="order-total"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-[15px] leading-[1.1] font-semibold text-muted-foreground">
          {t('checkout.order.total')}
        </span>
        <Money
          cents={totalCents}
          className="text-[28px] leading-[1.1] font-extrabold tracking-tight tabular-nums"
          locale={i18n.language}
        />
      </div>
      {missingCents > 0 ? (
        <p className="text-sm font-bold text-accent-text tabular-nums" role="status">
          {t('checkout.order.missing', { amount: formatMoney(missingCents, i18n.language) })}
        </p>
      ) : buyer !== null ? (
        <div className="flex items-center justify-between gap-2 text-sm">
          <span className="font-medium text-muted-foreground">
            {totalCents === 0
              ? t('checkout.order.balance', { defaultValue: 'Balance' })
              : t('checkout.order.afterPurchase')}
          </span>
          <BalanceAfter buyer={buyer} totalCents={totalCents} />
        </div>
      ) : null}
    </div>
  );
}
