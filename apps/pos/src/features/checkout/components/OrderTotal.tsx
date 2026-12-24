import { formatMoney, Money, Skeleton } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { Buyer } from '../hooks/useCheckout';

function BalanceAfter({ buyer, totalCents }: { buyer: OrderTotalProps['buyer']; totalCents: number }) {
  const { t, i18n } = useTranslation();
  if (buyer === null) return null;
  if (buyer.balanceCents === undefined) {
    return buyer.failed ? (
      <span>{t('checkout.order.balanceFailed')}</span>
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
      className={afterCents < 0 ? 'font-semibold text-warning' : undefined}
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
      className="flex h-[72px] flex-col justify-between rounded-lg border border-border bg-card px-3 py-2 text-base shadow-sm"
      data-testid="order-total"
    >
      <p className="flex justify-between font-bold">
        <span>{t('checkout.order.total')}</span> <Money cents={totalCents} locale={i18n.language} />
      </p>
      {missingCents > 0 ? (
        <p className="h-6 font-semibold whitespace-nowrap text-warning" role="status">
          {t('checkout.order.missing', { amount: formatMoney(missingCents, i18n.language) })}
        </p>
      ) : (
        <div className="flex h-6 items-center justify-between">
          {buyer ? <span>{t('checkout.order.afterPurchase')}</span> : null}{' '}
          <BalanceAfter buyer={buyer} totalCents={totalCents} />
        </div>
      )}
    </div>
  );
}
