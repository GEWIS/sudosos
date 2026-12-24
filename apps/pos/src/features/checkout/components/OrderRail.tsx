import { Button } from '@sudosos/ui';
import { CreditCard, LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useIsCovered } from '../../../layouts/covered';
import { cartTotalCents } from '../hooks/cart.pure';
import type { Checkout } from '../hooks/useCheckout';
import { CheckoutButton } from './CheckoutButton';
import { OrderHeader } from './OrderHeader';
import { OrderLines } from './OrderLines';
import { OrderTotal } from './OrderTotal';
import { SalesHistory } from './SalesHistory';

export interface OrderRailProps {
  checkout: Pick<
    Checkout,
    | 'pointOfSale'
    | 'order'
    | 'buyer'
    | 'lockedBuyerName'
    | 'isChargingOther'
    | 'sale'
    | 'panel'
    | 'left'
    | 'missingCents'
    | 'mayChangeOrder'
    | 'isSaleRunning'
    | 'add'
    | 'remove'
  >;
  onPickBuyer?: () => void;
  onLockBuyer?: () => void;
  onLinkCard?: () => void;
  onCheckout?: () => void;
  onPayByCard?: () => void;
  onSignOut?: () => void;
}

export function OrderRail({
  checkout,
  onPickBuyer,
  onLockBuyer,
  onLinkCard,
  onCheckout,
  onPayByCard,
  onSignOut,
}: OrderRailProps) {
  const { t } = useTranslation();
  const covered = useIsCovered();
  const {
    pointOfSale,
    order,
    buyer,
    lockedBuyerName,
    isChargingOther,
    sale,
    panel,
    left,
    missingCents,
    mayChangeOrder,
    isSaleRunning,
  } = checkout;
  const selfService = pointOfSale.useAuthentication;
  const countdown = sale.at === 'countdown' ? sale.left : null;
  const recording = selfService && sale.at === 'recording';
  const checkoutDisabled =
    order.lines.length === 0 || missingCents > 0 || isSaleRunning || (selfService && sale.at === 'recorded');
  return (
    <aside
      className="flex h-full min-h-0 flex-col border-l border-border bg-muted px-5 py-5 [@media(min-height:900px)]:px-[22px] [@media(min-height:900px)]:py-6"
      data-sudosos-till-rail={covered ? undefined : ''}
    >
      <OrderHeader
        buyer={buyer}
        disabled={isSaleRunning}
        lockedBuyerName={lockedBuyerName}
        isChargingOther={isChargingOther}
        onLinkCard={onLinkCard}
        onLockBuyer={onLockBuyer}
        onPickBuyer={onPickBuyer}
        selfService={selfService}
      />
      <div className="my-2 flex min-h-0 flex-1 flex-col" data-testid="order-panel">
        {panel.shows === 'order' ? (
          <OrderLines
            disabled={!mayChangeOrder}
            left={left}
            onAdd={checkout.add}
            onRemove={checkout.remove}
            order={order}
          />
        ) : (
          <SalesHistory
            {...panel}
            guestId={pointOfSale.user.id}
            key={`${panel.shows}:${buyer?.id}`}
          />
        )}
      </div>
      <OrderTotal
        buyer={isChargingOther ? null : buyer}
        missingCents={missingCents}
        totalCents={cartTotalCents(order.lines)}
      />
      <div className="mt-3 flex h-[68px] shrink-0 gap-2.5">
        {onCheckout ? (
          <CheckoutButton
            countdown={countdown}
            disabled={checkoutDisabled}
            hasBuyer={buyer !== null}
            onPress={onCheckout}
            recording={recording}
          />
        ) : null}
        {!selfService && buyer === null && onPayByCard ? (
          <Button
            aria-label={t('checkout.card.payByCard')}
            className="flex h-[68px] w-[72px] shrink-0 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl border-2 border-border bg-card p-0 text-foreground transition-[transform,background-color] duration-100 hover:bg-background active:scale-[0.98] motion-reduce:active:scale-100"
            disabled={order.lines.length === 0 || isSaleRunning}
            onClick={onPayByCard}
            variant="outline"
          >
            <CreditCard aria-hidden="true" className="size-6" />
            <span className="text-[11px] leading-none font-bold">{t('checkout.card.label')}</span>
          </Button>
        ) : null}
        {onSignOut ? (
          <Button
            aria-label={t('checkout.signOut')}
            className="flex h-[68px] w-[72px] shrink-0 touch-manipulation flex-col items-center justify-center gap-0.5 rounded-xl border border-border bg-card p-0 text-foreground transition-[transform,background-color] duration-100 hover:bg-background active:scale-[0.98] motion-reduce:active:scale-100"
            disabled={isSaleRunning}
            onClick={onSignOut}
            variant="outline"
          >
            <LogOut aria-hidden="true" className="size-[22px]" />
            <span className="text-[10.5px] leading-none font-bold">{t('checkout.signOut')}</span>
          </Button>
        ) : null}
      </div>
    </aside>
  );
}
