const CARD_TIMEOUT_MS = 1000;
const CARD_PREFIX = 'nfc';
const CARD_START = 'n';

export interface CardReaderState {
  typed: string;
  startedAt: number;
}

export const idleCardReader: CardReaderState = { typed: '', startedAt: 0 };

export function readCard(
  state: CardReaderState,
  key: string,
  now: number,
): { state: CardReaderState; handled: boolean; code?: string } {
  const reading = state.typed !== '' && now - state.startedAt <= CARD_TIMEOUT_MS;

  if (key === CARD_START && (!reading || state.typed === CARD_START)) {
    return { state: { typed: key, startedAt: now }, handled: true };
  }
  if (!reading) return { state: idleCardReader, handled: false };

  if (key === 'Enter' || key === 'NumpadEnter') {
    const code = state.typed.startsWith(CARD_PREFIX) ? state.typed.slice(CARD_PREFIX.length) : '';
    return { state: idleCardReader, handled: true, ...(code && { code }) };
  }

  if (key.length !== 1) return { state, handled: true };
  return { state: { ...state, typed: state.typed + key }, handled: true };
}
