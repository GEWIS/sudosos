import { useTillKeys } from '../../../layouts/useTillKeys';
import { keypadKeyOf } from './keypad.pure';
import type { Unlock } from './useUnlock';

export function useUnlockKeys({ press, submitCard }: Pick<Unlock, 'press' | 'submitCard'>): void {
  useTillKeys({
    onCard: submitCard,
    onKey: (typed) => {
      const key = keypadKeyOf(typed);
      if (key !== null) press(key);
    },
  });
}
