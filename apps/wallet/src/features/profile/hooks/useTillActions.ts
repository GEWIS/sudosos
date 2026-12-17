import { isNoCardLinked, useChangePin, useUnlinkCard } from '@sudosos/api';
import { useState } from 'react';

export type TillNotice = 'pinChanged' | 'unlinked' | 'noCard';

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
  pin: PinControl;
  unlink: UnlinkControl;
}

export function useTillActions(id: number): TillActions {
  const changePin = useChangePin(id);
  const unlinkCard = useUnlinkCard(id);
  const [pinOpen, setPinOpen] = useState(false);
  const [unlinkOpen, setUnlinkOpen] = useState(false);
  const [notice, setNotice] = useState<TillNotice | null>(null);

  return {
    notice,
    pin: {
      open: pinOpen,
      pending: changePin.isPending,
      failed: changePin.isError,
      onOpenChange: (open) => {
        if (changePin.isPending) return;
        if (open) {
          changePin.reset();
          setNotice(null);
        }
        setPinOpen(open);
      },
      onSubmit: (pin) => {
        if (changePin.isPending) return;
        changePin.mutate(
          { path: { id }, body: { pin } },
          {
            onSuccess: () => {
              setPinOpen(false);
              setNotice('pinChanged');
            },
          },
        );
      },
    },
    unlink: {
      open: unlinkOpen,
      pending: unlinkCard.isPending,
      failed: unlinkCard.isError && !isNoCardLinked(unlinkCard.error),
      onOpenChange: (open) => {
        if (unlinkCard.isPending) return;
        if (open) {
          unlinkCard.reset();
          setNotice(null);
        }
        setUnlinkOpen(open);
      },
      onConfirm: () => {
        if (unlinkCard.isPending) return;
        unlinkCard.mutate(
          { path: { id } },
          {
            onSuccess: () => {
              setUnlinkOpen(false);
              setNotice('unlinked');
            },
            onError: (error) => {
              if (!isNoCardLinked(error)) return;
              setUnlinkOpen(false);
              setNotice('noCard');
            },
          },
        );
      },
    },
  };
}
