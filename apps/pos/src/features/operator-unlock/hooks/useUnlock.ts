import {
  tillRefusal,
  tillSignInFailure,
  useAttempts,
  useIdleTimer,
  useTillAssociates,
  useTillSignIn,
  type TillCredentials,
  type TillPerson,
  type TillRefusal,
  type TillSignInFailure,
} from '@sudosos/api';
import { useRef, useState } from 'react';
import {
  chooseField,
  emptyKeypad,
  pressKey,
  type KeypadKey,
  type KeypadState,
} from './keypad.pure';
import { mayOpenTill } from './may-open-till.pure';

export type UnlockStatus = 'typing' | 'checking' | TillSignInFailure | 'unknown-card';
export type Refusal = TillRefusal | 'not-a-cashier';

export interface Unlock {
  keypad: KeypadState;
  status: UnlockStatus;
  refusal: Refusal | null;
  press: (key: KeypadKey) => void;
  selectField: (field: KeypadState['field']) => void;
  closeRefusal: () => void;
  submitCard: (code: string) => void;
}

interface UnlockState {
  answers: number;
  keypad: KeypadState;
  status: UnlockStatus;
  refusal: Refusal | null;
}

const locked = { keypad: emptyKeypad, status: 'typing', refusal: null } as const;

function failureOf(error: unknown, { method }: TillCredentials): UnlockStatus {
  const failure = tillSignInFailure(error);
  return failure === 'wrong' && method === 'card' ? 'unknown-card' : failure;
}

export function useUnlock({
  posId,
  purpose,
  onEnter,
}: {
  posId: number;
  purpose: 'buy' | 'open' | 'settings';
  onEnter: (person: TillPerson) => void;
}): Unlock {
  const attempts = useAttempts();
  const { signIn } = useTillSignIn(posId);
  const { load: loadAssociates } = useTillAssociates(posId);

  const [state, setState] = useState<UnlockState>({ ...locked, answers: 0 });
  const latestRef = useRef(state);
  const { keypad, status, refusal, answers } = state;

  const change = (next: Partial<UnlockState>) => {
    latestRef.current = { ...latestRef.current, ...next };
    setState(latestRef.current);
  };

  const answer = (next: Partial<UnlockState>) =>
    change({ ...next, answers: latestRef.current.answers + 1 });

  const reset = () => {
    attempts.cancel();
    change(locked);
  };

  const giveUp = () => {
    attempts.cancel();
    answer({ ...locked, status: 'network' });
  };

  const { expireIfIdle } = useIdleTimer({
    enabled: status !== 'typing' || refusal !== null || keypad.number !== '',
    visit: String(answers),
    onIdle: () => (latestRef.current.status === 'checking' ? giveUp() : reset()),
  });

  const refusalOf = async (person: TillPerson): Promise<Refusal | null> => {
    const refused = tillRefusal(person);
    if (refused !== null || purpose !== 'open') return refused;
    return mayOpenTill(person, await loadAssociates()) ? null : 'not-a-cashier';
  };

  const submit = async (credentials: TillCredentials) => {
    const isCurrent = attempts.begin();
    let person: TillPerson;
    let refused: Refusal | null;
    try {
      person = await signIn(credentials);
      if (!isCurrent()) return;
      refused = await refusalOf(person);
    } catch (error) {
      if (!isCurrent()) return;
      const { keypad: typed } = latestRef.current;
      answer({ keypad: { ...typed, pin: '' }, status: failureOf(error, credentials) });
      return;
    }
    if (!isCurrent()) return;
    answer({ ...locked, refusal: refused });
    if (refused === null) onEnter(person);
  };

  const typable = (): KeypadState | null => {
    expireIfIdle();
    const latest = latestRef.current;
    return latest.status === 'checking' || latest.refusal !== null ? null : latest.keypad;
  };

  return {
    keypad,
    status,
    refusal,
    press: (key) => {
      const typed = typable();
      if (typed === null) return;
      const { state: next, submit: credentials } = pressKey(typed, key);
      change({ keypad: next, status: credentials ? 'checking' : 'typing' });
      if (credentials) void submit(credentials);
    },
    selectField: (field) => {
      const typed = typable();
      if (typed !== null) change({ keypad: chooseField(typed, field) });
    },
    closeRefusal: reset,
    submitCard: (code) => {
      expireIfIdle();
      if (latestRef.current.status === 'checking') return;
      change({ ...locked, status: 'checking' });
      void submit({ method: 'card', code });
    },
  };
}
