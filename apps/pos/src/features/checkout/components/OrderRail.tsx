import { Button } from '@sudosos/ui';
import { LogOut } from 'lucide-react';
import { useTranslation } from 'react-i18next';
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
  onCheckout?: () => void;
  onSignOut?: () => void;
}

export function OrderRail({
  checkout,
  onPickBuyer,
  onLockBuyer,
  onCheckout,
  onSignOut,
}: OrderRailProps) {
  const { t } = useTranslation();
  const { pointOfSale, order, buyer, sale, panel, left, missingCents, mayChangeOrder, isSaleRunning } =
    checkout;
  const selfService = pointOfSale.useAuthentication;
  const countdown = sale.at === 'countdown' ? sale.left : null;
  const recording = selfService && sale.at === 'recording';
  const checkoutDisabled =
    order.lines.length === 0 || missingCents > 0 || isSaleRunning || (selfService && sale.at === 'recorded');
  return (
    <aside className="absolute top-[67px] right-[47px] bottom-[116px] flex w-[350px] flex-col">
      <OrderHeader buyer={buyer} onLockBuyer={onLockBuyer} onPickBuyer={onPickBuyer} />
      <div className="mt-4 mb-3 flex min-h-0 flex-1 flex-col" data-testid="order-panel">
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
        buyer={buyer}
        missingCents={missingCents}
        totalCents={cartTotalCents(order.lines)}
      />
      <div className="mt-3 flex h-16 justify-between">
        {onCheckout ? (
          <CheckoutButton
            countdown={countdown}
            disabled={checkoutDisabled}
            hasBuyer={buyer !== null}
            onPress={onCheckout}
            recording={recording}
          />
        ) : null}
        {onSignOut ? (
          <Button
            aria-label={t('checkout.signOut')}
            className="ml-auto size-16 touch-manipulation p-0"
            disabled={isSaleRunning}
            onClick={onSignOut}
            variant="secondary"
          >
            <LogOut aria-hidden="true" className="size-7" />
          </Button>
        ) : null}
      </div>
    </aside>
  );
}
