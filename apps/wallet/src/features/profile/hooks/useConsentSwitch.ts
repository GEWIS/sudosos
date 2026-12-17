import { useSetConsent } from '@sudosos/api';
import { useState } from 'react';
import { savedSwitch, type SavedSwitch, type SwitchSave } from './saved-switch.pure';

export interface ConsentControl extends SavedSwitch {
  confirming: boolean;
  onCheckedChange: (checked: boolean) => void;
  onKeep: () => void;
  onStop: () => void;
}

export function useConsentSwitch(id: number, stored: boolean, readAt: number): ConsentControl {
  const setConsent = useSetConsent(id);
  const [save, setSave] = useState<SwitchSave>();
  const [confirming, setConfirming] = useState(false);
  const shown = savedSwitch(stored, save, readAt);

  const commit = async (enabled: boolean) => {
    const previous = shown.checked;
    setSave({ enabled, previous, status: 'pending', at: Date.now() });
    try {
      await setConsent.mutateAsync({ path: { id }, body: { extensiveDataProcessing: enabled } });
      setSave({ enabled, previous, status: 'saved', at: Date.now() });
    } catch {
      setSave({ enabled, previous, status: 'failed', at: Date.now() });
    }
  };

  return {
    ...shown,
    confirming,
    onCheckedChange: (checked) => {
      if (shown.pending) return;
      if (checked) void commit(true);
      else setConfirming(true);
    },
    onKeep: () => setConfirming(false),
    onStop: () => {
      setConfirming(false);
      if (!shown.pending) void commit(false);
    },
  };
}
