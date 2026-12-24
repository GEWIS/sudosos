import { CARD_PREFIX } from '@sudosos/api';
import { useWindowKeys } from '@sudosos/ui';
import { useRef } from 'react';
import { idleCardReader, readCard, readCardInText } from './card-reader.pure';

interface FieldReading {
  field: HTMLInputElement;
  reader: typeof idleCardReader;
  textsBeforeKeys: string[];
}

function isTyping({ repeat, ctrlKey, altKey, metaKey }: KeyboardEvent): boolean {
  return !repeat && !ctrlKey && !altKey && !metaKey;
}

function pressesFocusedButton({ key, target }: KeyboardEvent): boolean {
  return key === 'Enter' && target instanceof Element && target.closest('button') !== null;
}

function replaceText(field: HTMLInputElement, text: string): void {
  field.setRangeText(text, 0, field.value.length, 'end');
  field.dispatchEvent(new Event('input', { bubbles: true }));
}

function readKeyInField(
  previous: FieldReading | null,
  field: HTMLInputElement,
  event: KeyboardEvent,
): FieldReading | null {
  const { reader, textsBeforeKeys } =
    previous?.field === field ? previous : { reader: idleCardReader, textsBeforeKeys: [] };
  const { state, code } = readCardInText(reader, event.key, performance.now());
  if (code !== undefined) {
    event.preventDefault();
    const textBeforeCard = textsBeforeKeys.at(-(CARD_PREFIX.length + code.length));
    replaceText(field, textBeforeCard ?? '');
  }
  if (state === idleCardReader) return null;
  if (event.key.length !== 1) return { field, reader: state, textsBeforeKeys };
  return { field, reader: state, textsBeforeKeys: [...textsBeforeKeys, field.value] };
}

export function useTillKeys({
  onCard,
  onKey,
}: {
  onCard: (code: string) => void;
  onKey?: (key: string) => void;
}): void {
  const readerRef = useRef(idleCardReader);
  const fieldReadingRef = useRef<FieldReading | null>(null);

  useWindowKeys((event) => {
    if (event.repeat && pressesFocusedButton(event)) event.preventDefault();
    if (event.target instanceof HTMLInputElement) {
      readerRef.current = idleCardReader;
      fieldReadingRef.current = readKeyInField(fieldReadingRef.current, event.target, event);
      return;
    }
    fieldReadingRef.current = null;
    const { state, handled, code } = readCard(readerRef.current, event.key, performance.now());
    readerRef.current = state;
    if (handled) {
      event.preventDefault();
      if (code !== undefined) onCard(code);
      return;
    }
    if (isTyping(event) && !pressesFocusedButton(event)) onKey?.(event.key);
  });
}
