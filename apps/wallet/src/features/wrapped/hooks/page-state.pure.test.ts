import { describe, expect, it } from 'vitest';
import { wrappedOrgan, wrappedYear, wrappedYearBefore, wrappedYearWithoutPurchases } from '../components/wrapped-fixtures';
import { cardIndex, wrappedSearchSchema } from './card-search.pure';
import { wrappedPageState, type WrappedPageInput } from './page-state.pure';

const loading = { data: undefined, isError: false };
const failed = { data: undefined, isError: true };
const loaded = <T,>(data: T) => ({ data, isError: false });
const on = loaded({ enabled: true });

const input = (parts: Partial<WrappedPageInput>): WrappedPageInput => ({
  mayOpen: true,
  setting: on,
  wrapped: loading,
  yearBefore: loaded(null),
  account: loading,
  ...parts,
});

describe('wrappedPageState', () => {
  it.each<[string, Partial<WrappedPageInput>, object]>([
    ['the switch is loading', { setting: loading }, { kind: 'checking' }],
    ['the switch failed', { setting: failed }, { kind: 'failed', retry: 'setting' }],
    ['the switch is off', { setting: loaded({ enabled: false }) }, { kind: 'off' }],
    ['the account may not open Wrapped', { mayOpen: false, setting: loading }, { kind: 'off' }],
    ['the Wrapped is being made', {}, { kind: 'preparing' }],
    ['the Wrapped failed', { wrapped: failed }, { kind: 'failed', retry: 'wrapped' }],
    ['there is none and the account is loading', { wrapped: loaded(null) }, { kind: 'checking' }],
    ['there is none and the account failed', { wrapped: loaded(null), account: failed }, { kind: 'failed', retry: 'account' }],
    [
      'the account is inactive, whatever the consent',
      { wrapped: loaded(null), account: loaded({ active: false, extensiveDataProcessing: false }) },
      { kind: 'inactive' },
    ],
    [
      'the account does not allow data use',
      { wrapped: loaded(null), account: loaded({ active: true, extensiveDataProcessing: false }) },
      { kind: 'needsConsent' },
    ],
    [
      'consent was given in the meantime',
      { wrapped: loaded(null), account: loaded({ active: true, extensiveDataProcessing: true }) },
      { kind: 'failed', retry: 'wrapped' },
    ],
  ])('when %s', (_, parts, state) => {
    expect(wrappedPageState(input(parts))).toEqual(state);
  });

  it('shows the deck for purchases or served organs, and a quiet year for neither', () => {
    const served = wrappedYearWithoutPurchases({ organs: [wrappedOrgan(1, 'BAC', 0, 3, 5)] });
    expect(wrappedPageState(input({ wrapped: loaded(wrappedYear()) })).kind).toBe('deck');
    expect(wrappedPageState(input({ wrapped: loaded(served) })).kind).toBe('deck');
    expect(wrappedPageState(input({ wrapped: loaded(wrappedYearWithoutPurchases()) })).kind).toBe('quiet');
  });

  it('waits for the year before, but opens without it when it cannot be loaded', () => {
    const wrapped = loaded(wrappedYear());
    const before = wrappedYearBefore();
    expect(wrappedPageState(input({ wrapped, yearBefore: loading }))).toEqual({ kind: 'preparing' });
    expect(wrappedPageState(input({ wrapped, yearBefore: failed }))).toMatchObject({ kind: 'deck', yearBefore: null });
    expect(wrappedPageState(input({ wrapped, yearBefore: loaded(before) }))).toMatchObject({ yearBefore: before });
    const quiet = loaded(wrappedYearWithoutPurchases());
    expect(wrappedPageState(input({ wrapped: quiet, yearBefore: loading })).kind).toBe('quiet');
  });

  it('keeps a deck on screen when a later request fails', () => {
    expect(wrappedPageState(input({ wrapped: { data: wrappedYear(), isError: true } })).kind).toBe('deck');
  });
});

describe('the open card in the address bar', () => {
  it.each([
    ['3', 2],
    ['1', 0],
    [undefined, 0],
    ['0', 0],
    ['-2', 0],
    ['99', 0],
    ['2.5', 0],
    ['abc', 0],
  ])('opens card=%s at index %i of a deck of five', (card, index) => {
    expect(cardIndex(wrappedSearchSchema.parse({ card }).card, 5)).toBe(index);
  });
});
