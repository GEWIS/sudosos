import { useState } from 'react';
import { useIsCovered } from '../../layouts/covered';
import type { TillWorkspaceProps } from '../../layouts/workspace';
import { CardGuard } from './components/CardGuard';
import { useCheckout } from './hooks/useCheckout';
import { BuyerPickerView } from './views/BuyerPickerView';
import { CheckoutView } from './views/CheckoutView';

export function TillWorkspace(props: TillWorkspaceProps) {
  const { id: posId, useAuthentication: selfService } = props.pointOfSale;
  const checkout = useCheckout(props);
  const isCovered = useIsCovered();
  const [isPicking, setIsPicking] = useState(false);
  if (isCovered && isPicking) setIsPicking(false);
  const closePicker = () => setIsPicking(false);

  return (
    <>
      {isCovered ? null : <CardGuard />}
      <CheckoutView
        {...props}
        buyerPicker={
          isPicking ? (
            <BuyerPickerView
              onClose={closePicker}
              onPick={(buyer) => {
                checkout.pickBuyer(buyer);
                closePicker();
              }}
              posId={posId}
            />
          ) : null
        }
        checkout={checkout}
        onPickBuyer={selfService ? undefined : () => setIsPicking(true)}
      />
    </>
  );
}
