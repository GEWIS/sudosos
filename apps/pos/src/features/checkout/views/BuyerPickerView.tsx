import { useBuyerSearch, useSelfServiceBuyerSearch, type TillPerson } from '@sudosos/api';
import { useState } from 'react';
import { BuyerPicker, type BuyerPickerProps } from '../components/BuyerPicker';

export interface BuyerPickerViewProps extends Pick<BuyerPickerProps, 'onPick' | 'onClose'> {
  posId: number;
  selfService?: boolean;
  person?: TillPerson | null;
  isChargingOther?: boolean;
}

function StaffedBuyerPickerView({
  posId,
  onPick,
  onClose,
}: Pick<BuyerPickerViewProps, 'posId' | 'onPick' | 'onClose'>) {
  const [search, setSearch] = useState('');
  const found = useBuyerSearch(posId, search);
  return (
    <BuyerPicker
      {...found}
      onClose={onClose}
      onPick={onPick}
      onSearch={setSearch}
      search={search}
    />
  );
}

function SelfServiceBuyerPickerView({
  person = null,
  isChargingOther = false,
  onPick,
  onClose,
}: Pick<BuyerPickerViewProps, 'person' | 'isChargingOther' | 'onPick' | 'onClose'>) {
  const [search, setSearch] = useState('');
  const found = useSelfServiceBuyerSearch(person, search);
  return (
    <BuyerPicker
      {...found}
      isChargingOther={isChargingOther}
      onClose={onClose}
      onPick={onPick}
      onSearch={setSearch}
      search={search}
      selfService
    />
  );
}

export function BuyerPickerView({
  posId,
  selfService = false,
  person = null,
  isChargingOther = false,
  onPick,
  onClose,
}: BuyerPickerViewProps) {
  if (selfService) {
    return (
      <SelfServiceBuyerPickerView
        isChargingOther={isChargingOther}
        onClose={onClose}
        onPick={onPick}
        person={person}
      />
    );
  }
  return <StaffedBuyerPickerView onClose={onClose} onPick={onPick} posId={posId} />;
}
