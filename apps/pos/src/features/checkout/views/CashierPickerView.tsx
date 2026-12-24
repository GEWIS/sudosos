import { useCashiers } from '@sudosos/api';
import { CashierPicker, type CashierPickerProps } from '../components/CashierPicker';
import { cashierPlaces } from '../hooks/cashier-slots.pure';
import type { Checkout } from '../hooks/useCheckout';

export interface CashierPickerViewProps extends Pick<CashierPickerProps, 'onSignIn' | 'onClose'> {
  posId: number;
  checkout: Pick<Checkout, 'sale' | 'cashierId' | 'cashierName' | 'chargeAs'>;
}

export function CashierPickerView({
  posId,
  checkout: { sale, cashierId, cashierName, chargeAs },
  onSignIn,
  onClose,
}: CashierPickerViewProps) {
  const { associates, failed, reload } = useCashiers(posId);
  const places = associates && cashierPlaces(associates);
  const cashier = places?.find(({ id }) => id === cashierId);
  const pick = (id: number) => chargeAs(id, places?.find((each) => each.id === id)?.name);
  return (
    <CashierPicker
      failed={failed}
      onClose={onClose}
      onPick={pick}
      onSignIn={onSignIn}
      places={places}
      recordingAs={sale.at === 'recording' ? cashierId : null}
      refusedFor={sale.at === 'refused' ? (cashier?.name ?? cashierName ?? '') : null}
      reload={reload}
    />
  );
}
