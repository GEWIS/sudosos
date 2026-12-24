import type { TillCredentials } from '@sudosos/api';

export type KeypadKey =
  | '0'
  | '1'
  | '2'
  | '3'
  | '4'
  | '5'
  | '6'
  | '7'
  | '8'
  | '9'
  | 'E'
  | 'back'
  | 'next';

export interface KeypadState {
  field: 'number' | 'pin';
  number: string;
  pin: string;
}

export const PIN_LENGTH = 4;
const HIGHEST_MEMBER_NUMBER = 40_000;
const NUMBER_LENGTH = 5;
const EXTERNAL = 'E';

export const emptyKeypad: KeypadState = { field: 'number', number: '', pin: '' };

export function keypadKeyOf(eventKey: string): KeypadKey | null {
  if (/^\d$/.test(eventKey)) return eventKey as KeypadKey;
  switch (eventKey) {
    case 'e':
    case 'E':
      return 'E';
    case 'Backspace':
      return 'back';
    case 'Enter':
      return 'next';
    default:
      return null;
  }
}

export function chooseField(state: KeypadState, field: KeypadState['field']): KeypadState {
  if (field === state.field) return state;
  if (field === 'number') return { ...state, field, pin: '' };
  return /\d/.test(state.number) ? { ...state, field } : state;
}

function parseNumber(number: string): { external: boolean; digits: string } {
  const external = number.startsWith(EXTERNAL);
  return { external, digits: external ? number.slice(EXTERNAL.length) : number };
}

function toggleExternal(number: string): string {
  const { external, digits } = parseNumber(number);
  return external ? digits : EXTERNAL + digits;
}

function isComplete(number: string): boolean {
  const { external, digits } = parseNumber(number);
  return (
    digits.length === NUMBER_LENGTH || (!external && Number(digits) * 10 > HIGHEST_MEMBER_NUMBER)
  );
}

function typeDigit(state: KeypadState, digit: string): KeypadState {
  if (parseNumber(state.number).digits.length === NUMBER_LENGTH) return state;
  const number = state.number + digit;
  return { ...state, number, field: isComplete(number) ? 'pin' : 'number' };
}

function eraseLast({ field, number, pin }: KeypadState): KeypadState {
  if (field === 'number') return { field, number: number.slice(0, -1), pin };
  return pin === '' ? { field: 'number', number, pin } : { field, number, pin: pin.slice(0, -1) };
}

function credentialsOf({ number, pin }: KeypadState): TillCredentials {
  const { external, digits } = parseNumber(number);
  return external
    ? { method: 'user-pin', userId: Number(digits), pin }
    : { method: 'member-pin', memberId: Number(digits), pin };
}

export function pressKey(
  state: KeypadState,
  key: KeypadKey,
): { state: KeypadState; submit?: TillCredentials } {
  if (key === 'next') return { state: chooseField(state, 'pin') };
  if (key === 'back') return { state: eraseLast(state) };
  if (key === 'E') return { state: { ...state, number: toggleExternal(state.number) } };
  if (state.field === 'number') return { state: typeDigit(state, key) };
  if (state.pin.length === PIN_LENGTH) return { state };

  const next = { ...state, pin: state.pin + key };
  return next.pin.length === PIN_LENGTH
    ? { state: next, submit: credentialsOf(next) }
    : { state: next };
}
