import { mayChargeOthers } from '@sudosos/api';
import { useState, type ReactElement } from 'react';
import { useIsCovered } from '../../layouts/covered';
import type { TillWorkspaceProps } from '../../layouts/workspace';
import type { BuyerPickerProps } from './components/BuyerPicker';
import { CardGuard } from './components/CardGuard';
import { CheckingNotice, RecordedNotice, RefusedNotice } from './components/SaleNotice';
import { cartTotalCents } from './hooks/cart.pure';
import { useCheckout, type Checkout } from './hooks/useCheckout';
import { BuyerPickerView } from './views/BuyerPickerView';
import { CashierPickerView } from './views/CashierPickerView';
import { CheckoutView, type CheckoutViewProps } from './views/CheckoutView';

function staffedSaleScreen(
  checkout: Checkout,
  posId: number,
  onSignIn: () => void,
): ReactElement | null {
  const { sale, buyer, order, removed, stop, close, stopChecking } = checkout;
  const buyerName = buyer?.name ?? '';
  switch (sale.at) {
    case 'picking-cashier':
    case 'recording':
      return (
        <CashierPickerView checkout={checkout} onClose={stop} onSignIn={onSignIn} posId={posId} />
      );
    case 'checking':
      return (
        <CheckingNotice
          buyer={buyerName}
          needsSignIn={sale.signIn}
          onSignIn={onSignIn}
          onStop={stopChecking}
          totalCents={cartTotalCents(order.lines)}
        />
      );
    case 'refused':
      return sale.reason === 'not-cashier' ? (
        <CashierPickerView checkout={checkout} onClose={close} onSignIn={onSignIn} posId={posId} />
      ) : (
        <RefusedNotice
          buyer={buyerName}
          hasOrder={order.lines.length > 0}
          onClose={close}
          onSignIn={onSignIn}
          reason={sale.reason}
          removed={removed}
        />
      );
    default:
      return null;
  }
}

function selfServiceSaleScreen(checkout: Checkout): ReactElement | null {
  const { sale, buyer, order, removed, newBalanceCents, close } = checkout;
  const buyerName = buyer?.name ?? '';
  switch (sale.at) {
    case 'checking':
      return (
        <CheckingNotice
          buyer={buyerName}
          needsSignIn={false}
          totalCents={cartTotalCents(order.lines)}
        />
      );
    case 'recorded':
      return (
        <RecordedNotice
          buyer={sale.sale.buyer.name}
          newBalanceCents={newBalanceCents}
          totalCents={sale.sale.totalCents}
        />
      );
    case 'refused':
      return sale.reason === 'not-cashier' ? null : (
        <RefusedNotice
          buyer={buyerName}
          hasOrder={order.lines.length > 0}
          onClose={close}
          reason={sale.reason}
          removed={removed}
        />
      );
    default:
      return null;
  }
}

export function TillWorkspace(props: TillWorkspaceProps) {
  const { id: posId, useAuthentication: selfService } = props.pointOfSale;
  const checkout = useCheckout(props);
  const isCovered = useIsCovered();
  const [isPicking, setIsPicking] = useState(false);
  if (isCovered && isPicking) setIsPicking(false);
  const closePicker = () => setIsPicking(false);
  const pickBuyer = () => {
    checkout.stop();
    setIsPicking(true);
  };
  const startCheckout = () => {
    closePicker();
    checkout.checkout();
  };

  const screenOnTop = (): CheckoutViewProps['screen'] => {
    if (isPicking) {
      const onPick: BuyerPickerProps['onPick'] = (buyer) => {
        checkout.pickBuyer(buyer);
        closePicker();
      };
      const content = (
        <BuyerPickerView
          isChargingOther={checkout.isChargingOther}
          onClose={closePicker}
          onPick={onPick}
          person={props.person}
          posId={posId}
          selfService={selfService}
        />
      );
      return { key: 'buyers', content };
    }
    const content = selfService
      ? selfServiceSaleScreen(checkout)
      : staffedSaleScreen(checkout, posId, props.requestSignIn);
    return content && { key: checkout.sale, content };
  };
  const mayPickBuyer =
    !checkout.isSaleRunning &&
    (!selfService || (props.person !== null && mayChargeOthers(props.person)));
  const staffedCheckout = checkout.buyer ? startCheckout : pickBuyer;
  const selfServiceCheckout = checkout.sale.at === 'countdown' ? checkout.stop : startCheckout;

  return (
    <>
      {isCovered ? null : <CardGuard />}
      <CheckoutView
        {...props}
        checkout={checkout}
        onCheckout={selfService ? selfServiceCheckout : staffedCheckout}
        onPickBuyer={mayPickBuyer ? pickBuyer : undefined}
        screen={screenOnTop()}
      />
    </>
  );
}
