import { cn, formatMoney, useRotationTimer } from '@sudosos/ui';
import { useState, type TransitionEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useIsCovered } from '../../../layouts/covered';
import type { Checkout } from '../hooks/useCheckout';

const EXIT_FALLBACK_MS = 250;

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
  const covered = useIsCovered();
  const open = message !== null;
  const [shown, setShown] = useState<string | null>(message);
  const [shownOnMount, setShownOnMount] = useState(open);

  if (message !== null && message !== shown) setShown(message);
  if (!open && shownOnMount) setShownOnMount(false);
  if (covered && !open && shown !== null) setShown(null);

  useRotationTimer(!open && shown !== null ? EXIT_FALLBACK_MS : null, () => setShown(null));

  function unmountWhenClosed(event: TransitionEvent<HTMLParagraphElement>) {
    if (event.target === event.currentTarget && !open) setShown(null);
  }

  return (
    <div
      className={cn(
        'pointer-events-none absolute inset-x-6 z-20 flex justify-center [@media(min-height:900px)]:inset-x-[26px]',
        props.pointOfSale.useAuthentication
          ? 'bottom-[132px] [@media(min-height:900px)]:bottom-[120px]'
          : 'bottom-5',
      )}
      role="status"
    >
      {shown ? (
        <p
          aria-hidden={!open || undefined}
          className={cn(
            'rounded-xl bg-foreground px-6 py-3 text-xl font-semibold text-background shadow-lg transition-[opacity,translate]',
            !shownOnMount && 'starting:opacity-0 motion-safe:starting:translate-y-2',
            open
              ? 'translate-y-0 opacity-100 duration-(--duration-spring) ease-spring'
              : 'opacity-0 duration-(--duration-exit) ease-exit motion-safe:translate-y-2',
            'motion-reduce:duration-[1ms]',
          )}
          data-state={open ? 'open' : 'closed'}
          onTransitionCancel={unmountWhenClosed}
          onTransitionEnd={unmountWhenClosed}
        >
          {shown}
        </p>
      ) : null}
    </div>
  );
}
