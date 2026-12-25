import { formatMoney } from '@sudosos/ui';
import { useTranslation } from 'react-i18next';
import type { Checkout } from '../hooks/useCheckout';

export type TillMessageProps = Pick<
  Checkout,
  'pointOfSale' | 'tooExpensive' | 'sale' | 'stopped' | 'paidByCard'
>;

function useMessage({
  pointOfSale,
  tooExpensive,
  sale,
  stopped,
  paidByCard,
}: TillMessageProps): string | null {
  const { t, i18n } = useTranslation();
  const money = (cents: number) => formatMoney(cents, i18n.language);
  if (tooExpensive) {
    return t('checkout.products.tooExpensive', {
      left: money(tooExpensive.leftCents),
      product: tooExpensive.product,
      price: money(tooExpensive.priceCents),
    });
  }
  if (!pointOfSale.useAuthentication && sale.at === 'recorded') {
    const { buyer, totalCents } = sale.sale;
    return t('checkout.sale.recorded', { buyer: buyer.name, amount: money(totalCents) });
  }
  if (paidByCard) {
    return t('checkout.card.paid', { amount: money(paidByCard.totalCents) });
  }
  if (stopped) {
    return t('checkout.sale.stopped', { buyer: stopped.buyer, amount: money(stopped.totalCents) });
  }
  return null;
}

export function TillMessage(props: TillMessageProps) {
  const message = useMessage(props);
  return (
    <div
      className="pointer-events-none absolute inset-x-6 bottom-5 z-20 flex justify-center [@media(min-height:900px)]:inset-x-[26px]"
      role="status"
    >
      {message ? (
        <p className="rounded-xl bg-foreground px-6 py-3 text-xl font-semibold text-background shadow-lg">
          {message}
        </p>
      ) : null}
    </div>
  );
}
