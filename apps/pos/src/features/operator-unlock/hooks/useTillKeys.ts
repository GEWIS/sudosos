import { useWindowKeys } from '@sudosos/ui';
import { useRef } from 'react';
import { idleCardReader, readCard } from './card-reader.pure';
import { keypadKeyOf, type KeypadKey } from './keypad.pure';

function isTyping({ repeat, ctrlKey, altKey, metaKey }: KeyboardEvent): boolean {
  return !repeat && !ctrlKey && !altKey && !metaKey;
}

function pressesFocusedButton({ key, target }: KeyboardEvent): boolean {
  return key === 'Enter' && target instanceof Element && target.closest('button') !== null;
}

export function useTillKeys({
  onCard,
  onKey,
}: {
  onCard: (code: string) => void;
  onKey?: (key: KeypadKey) => void;
}): void {
  const readerRef = useRef(idleCardReader);

  useWindowKeys((event) => {
    const { state, handled, code } = readCard(readerRef.current, event.key, performance.now());
    readerRef.current = state;
    if (handled) {
      event.preventDefault();
      if (code !== undefined) onCard(code);
      return;
    }
    const key = isTyping(event) ? keypadKeyOf(event.key) : null;
    if (key !== null && !pressesFocusedButton(event)) onKey?.(key);
  });
}
