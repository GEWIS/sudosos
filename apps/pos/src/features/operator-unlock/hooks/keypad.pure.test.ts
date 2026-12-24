import { describe, expect, it } from 'vitest';
import {
  chooseField,
  emptyKeypad,
  keypadKeyOf,
  pressKey,
  type KeypadKey,
  type KeypadState,
} from './keypad.pure';

function press(keys: string, from: KeypadState = emptyKeypad) {
  return [...keys].reduce<ReturnType<typeof pressKey>>(
    ({ state }, key) =>
      pressKey(state, key === '>' ? 'next' : key === '<' ? 'back' : (key as KeypadKey)),
    { state: from },
  );
}

const typed = (keys: string) => press(keys).state;
const submitted = (keys: string) => press(keys).submit;

describe('the number', () => {
  it('moves on to the PIN after five digits, with or without E', () => {
    expect(typed('12345')).toEqual({ field: 'pin', number: '12345', pin: '' });
    expect(typed('E12345')).toEqual({ field: 'pin', number: 'E12345', pin: '' });
    expect(typed('E123456')).toEqual({ field: 'pin', number: 'E12345', pin: '6' });
  });

  it('moves on after four digits when no member number can have a fifth', () => {
    expect(typed('4567')).toEqual({ field: 'pin', number: '4567', pin: '' });
    expect(typed('4001')).toMatchObject({ field: 'pin', number: '4001' });
    expect(typed('9999')).toMatchObject({ field: 'pin', number: '9999' });
  });

  it.each(['4000', '1234', '0456', '456', 'E4567'])('waits for more after %s', (keys) => {
    expect(typed(keys)).toEqual({ field: 'number', number: keys, pin: '' });
  });

  it('needs a digit before it moves on', () => {
    expect(typed('E>')).toMatchObject({ field: 'number', number: 'E' });
    expect(typed('>')).toMatchObject({ field: 'number', number: '' });
  });

  it('can be corrected from an empty PIN', () => {
    expect(typed('12345<')).toMatchObject({ field: 'number', number: '12345' });
    expect(typed('12345<<')).toMatchObject({ field: 'number', number: '1234' });
    expect(typed('12345<<6')).toMatchObject({ field: 'pin', number: '12346' });
    expect(typed('12345<>')).toMatchObject({ field: 'pin', number: '12345' });
    expect(typed('4567<')).toMatchObject({ field: 'number', number: '4567' });
    expect(typed('4567<8')).toEqual({ field: 'pin', number: '45678', pin: '' });
    expect(typed('4567<<8')).toEqual({ field: 'pin', number: '4568', pin: '' });
  });

  it('takes no sixth digit', () => {
    expect(typed('12345<9')).toMatchObject({ field: 'number', number: '12345' });
    expect(typed('E12345<9')).toMatchObject({ field: 'number', number: 'E12345' });
  });

  it('loses its last digit to backspace, and E last', () => {
    expect(typed('12<')).toMatchObject({ field: 'number', number: '1' });
    expect(typed('E1<')).toMatchObject({ field: 'number', number: 'E' });
    expect(typed('E1<<')).toEqual(emptyKeypad);
    expect(typed('E<')).toEqual(emptyKeypad);
    expect(typed('<')).toEqual(emptyKeypad);
  });
});

describe('E', () => {
  it('shows in front of the digits, whenever it is pressed', () => {
    expect(typed('12E')).toEqual({ field: 'number', number: 'E12', pin: '' });
    expect(typed('1E2')).toMatchObject({ number: 'E12' });
  });

  it('goes away when it is pressed again', () => {
    expect(typed('1E2E')).toEqual({ field: 'number', number: '12', pin: '' });
    expect(typed('EE')).toEqual(emptyKeypad);
  });

  it('never changes the field by itself', () => {
    expect(typed('E4567E')).toEqual({ field: 'number', number: '4567', pin: '' });
    expect(typed('4567E')).toEqual({ field: 'pin', number: 'E4567', pin: '' });
    expect(typed('1234524E')).toEqual({ field: 'pin', number: 'E12345', pin: '24' });
  });
});

describe('the PIN', () => {
  it('submits a member number on its fourth digit', () => {
    expect(submitted('12345246')).toBeUndefined();
    expect(submitted('123452468')).toEqual({ method: 'member-pin', memberId: 12345, pin: '2468' });
    expect(submitted('45672468')).toEqual({ method: 'member-pin', memberId: 4567, pin: '2468' });
    expect(submitted('123>2468')).toEqual({ method: 'member-pin', memberId: 123, pin: '2468' });
  });

  it('submits a user id with E', () => {
    expect(submitted('E12>2468')).toEqual({ method: 'user-pin', userId: 12, pin: '2468' });
    expect(submitted('E123452468')).toEqual({ method: 'user-pin', userId: 12345, pin: '2468' });
    expect(submitted('1234524E68')).toEqual({ method: 'user-pin', userId: 12345, pin: '2468' });
  });

  it('loses its last digit to backspace', () => {
    expect(typed('1234524<')).toMatchObject({ field: 'pin', number: '12345', pin: '2' });
    expect(typed('123452<')).toMatchObject({ field: 'pin', number: '12345', pin: '' });
  });

  it('takes no fifth digit', () => {
    expect(press('1234524689')).toEqual({
      state: { field: 'pin', number: '12345', pin: '2468' },
    });
  });
});

describe('choosing a field', () => {
  it('starts the PIN again when someone goes back to the number', () => {
    expect(chooseField(typed('1234524'), 'number')).toEqual({
      field: 'number',
      number: '12345',
      pin: '',
    });
  });

  it('keeps the digits of the field that is already chosen', () => {
    expect(chooseField(typed('1234524'), 'pin')).toEqual(typed('1234524'));
    expect(chooseField(typed('12'), 'number')).toEqual(typed('12'));
  });

  it('opens the PIN only after a number', () => {
    expect(chooseField(typed('12'), 'pin').field).toBe('pin');
    expect(chooseField(typed('E'), 'pin').field).toBe('number');
  });
});

describe('a keyboard', () => {
  it.each([
    ['0', '0'],
    ['9', '9'],
    ['e', 'E'],
    ['E', 'E'],
    ['Backspace', 'back'],
    ['Enter', 'next'],
    ['a', null],
    ['Shift', null],
    ['F1', null],
    [' ', null],
    ['', null],
    ['12', null],
  ])('maps %s to %s', (eventKey, key) => {
    expect(keypadKeyOf(eventKey)).toBe(key);
  });
});
