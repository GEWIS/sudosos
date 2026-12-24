import { useBuyerSearch } from '@sudosos/api';
import { useState } from 'react';
import { BuyerPicker, type BuyerPickerProps } from '../components/BuyerPicker';

export interface BuyerPickerViewProps extends Pick<BuyerPickerProps, 'onPick' | 'onClose'> {
  posId: number;
}

export function BuyerPickerView({ posId, onPick, onClose }: BuyerPickerViewProps) {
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
