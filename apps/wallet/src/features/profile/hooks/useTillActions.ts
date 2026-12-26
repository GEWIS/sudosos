import { isNoCardLinked, useChangePin, useUnlinkCard } from '@sudosos/api';
import { useState } from 'react';

export type TillNotice = 'pinChanged' | 'unlinked' | 'noCard';
export type TillActionSource = 'till' | 'security';

export interface PinControl {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  failed: boolean;
  onSubmit: (pin: string) => void;
}

export interface UnlinkControl {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  pending: boolean;
  failed: boolean;
  onConfirm: () => void;
}

export interface TillActions {
  notice: TillNotice | null;
  pinFor: (source: TillActionSource) => PinControl;
  unlinkFor: (source: TillActionSource) => UnlinkControl;
  clearNotice: () => void;
}

export function useTillActions(id: number): TillActions {
  const changePin = useChangePin(id);
  const unlinkCard = useUnlinkCard(id);
  const [pinSource, setPinSource] = useState<TillActionSource | null>(null);
  const [unlinkSource, setUnlinkSource] = useState<TillActionSource | null>(null);
  const [notice, setNotice] = useState<TillNotice | null>(null);

  return {
    notice,
    clearNotice: () => setNotice(null),
    pinFor: (source) => ({
      open: pinSource === source,
      pending: changePin.isPending,
      failed: changePin.isError,
      onOpenChange: (open) => {
        if (open) {
          changePin.reset();
          setNotice(null);
          setPinSource(source);
        } else if (pinSource === source) {
          setPinSource(null);
        }
      },
      onSubmit: (pin) => {
        if (changePin.isPending) return;
        changePin.mutate(
          { path: { id }, body: { pin } },
          {
            onSuccess: () => {
              setPinSource(null);
              setNotice('pinChanged');
            },
          },
        );
      },
    }),
    unlinkFor: (source) => ({
      open: unlinkSource === source,
      pending: unlinkCard.isPending,
      failed: unlinkCard.isError && !isNoCardLinked(unlinkCard.error),
      onOpenChange: (open) => {
        if (open) {
          unlinkCard.reset();
          setNotice(null);
          setUnlinkSource(source);
        } else if (unlinkSource === source) {
          setUnlinkSource(null);
        }
      },
      onConfirm: () => {
        unlinkCard.mutate(
          { path: { id } },
          {
            onSuccess: () => {
              setUnlinkSource(null);
              setNotice('unlinked');
            },
            onError: (error) => {
              if (!isNoCardLinked(error)) return;
              setUnlinkSource(null);
              setNotice('noCard');
            },
          },
        );
      },
    }),
  };
}
