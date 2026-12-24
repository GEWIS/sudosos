import type { PosSale, SaleAttempt, SaleOutcome, SaleRefusal } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { euros } from '../checkout.fixtures';
import { nextSaleState, type SaleState, type SaleStateEvent } from './sale-state.pure';

const SINCE = 50_000;
const LATER = SINCE + 9_000;

function attemptWith(key: string): SaleAttempt {
  return {
    key,
    request: {
      from: 5,
      createdBy: 6,
      pointOfSale: { id: 7, revision: 1 },
      subTransactions: [],
      totalPriceInclVat: euros(500),
    },
  };
}

const attempt = attemptWith('current');
const sale: PosSale = {
  id: 1,
  version: 1,
  createdAt: '2026-12-24T20:00:00.000Z',
  buyer: { id: 5, name: 'Elias de Wit' },
  cashier: null,
  totalCents: 500,
  products: [],
};

const states = {
  ordering: { at: 'ordering' },
  'countdown 3': { at: 'countdown', left: 3 },
  'countdown 2': { at: 'countdown', left: 2 },
  'countdown 1': { at: 'countdown', left: 1 },
  'picking-cashier': { at: 'picking-cashier' },
  recording: { at: 'recording', attempt },
  checking: { at: 'checking', attempt, since: SINCE, signIn: false },
  'checking, sign in': { at: 'checking', attempt, since: SINCE, signIn: true },
  recorded: { at: 'recorded', sale },
  refused: { at: 'refused', reason: 'insufficient-balance' },
  'refused, sign in': { at: 'refused', reason: 'sign-in' },
  'refused, terms': { at: 'refused', reason: 'terms' },
  'refused, not a cashier': { at: 'refused', reason: 'not-cashier' },
  'refused, maintenance': { at: 'refused', reason: 'maintenance' },
  unconfirmed: { at: 'unconfirmed' },
} satisfies Record<string, SaleState>;

function answer(outcome: SaleOutcome, key = attempt.key, now = LATER): SaleStateEvent {
  return { type: 'answer', key, outcome, now };
}

function refusal(reason: SaleRefusal, key?: string): SaleStateEvent {
  return answer({ kind: 'refused', reason }, key);
}

const recorded: SaleOutcome = { kind: 'recorded', sale };

const events = {
  checkout: { type: 'checkout' },
  cancel: { type: 'cancel' },
  tick: { type: 'tick' },
  send: { type: 'send', attempt: attemptWith('next') },
  recorded: answer(recorded),
  'no-answer': answer({ kind: 'no-answer' }),
  'sign-in': refusal('sign-in'),
  terms: refusal('terms'),
  maintenance: refusal('maintenance'),
  'insufficient-balance': refusal('insufficient-balance'),
  'not-cashier': refusal('not-cashier'),
  invalid: refusal('invalid'),
  deleted: refusal('deleted'),
  'other attempt recorded': answer(recorded, 'other'),
  'other attempt no-answer': answer({ kind: 'no-answer' }, 'other'),
  'other attempt refused': refusal('insufficient-balance', 'other'),
  'other attempt sign-in': refusal('sign-in', 'other'),
  uncovered: { type: 'uncovered' },
  'time, too early': { type: 'time', now: SINCE + 14_999 },
  'time, 15 s': { type: 'time', now: SINCE + 15_000 },
  'stop-checking': { type: 'stop-checking' },
  close: { type: 'close' },
} satisfies Record<string, SaleStateEvent>;

type StateName = keyof typeof states;
type EventName = keyof typeof events;
type Changes = Record<StateName, Partial<Record<EventName, SaleState>>>;

const ordering: SaleState = { at: 'ordering' };
const next: SaleState = { at: 'recording', attempt: attemptWith('next') };
const refused = (reason: SaleRefusal): SaleState => ({ at: 'refused', reason });
const finalAnswers = {
  recorded: { at: 'recorded', sale },
  'insufficient-balance': refused('insufficient-balance'),
  'not-cashier': refused('not-cashier'),
  invalid: refused('invalid'),
  deleted: refused('deleted'),
} satisfies Partial<Record<EventName, SaleState>>;

const onEveryTill = {
  ordering: {},
  'countdown 3': { cancel: ordering, tick: { at: 'countdown', left: 2 } },
  'countdown 2': { cancel: ordering, tick: { at: 'countdown', left: 1 } },
  'countdown 1': { cancel: ordering, send: next },
  'picking-cashier': { cancel: ordering, send: next, uncovered: ordering },
  recording: {
    ...finalAnswers,
    'no-answer': { at: 'checking', attempt, since: LATER, signIn: false },
    'sign-in': refused('sign-in'),
    terms: refused('terms'),
    maintenance: refused('maintenance'),
  },
  checking: finalAnswers,
  'checking, sign in': { ...finalAnswers, uncovered: states.checking },
  recorded: { close: ordering },
  refused: { close: ordering },
  'refused, sign in': { close: ordering, uncovered: ordering },
  'refused, terms': { close: ordering, uncovered: ordering },
  'refused, not a cashier': { close: ordering, uncovered: ordering },
  'refused, maintenance': { close: ordering, uncovered: ordering },
  unconfirmed: { close: ordering },
} satisfies Changes;

const staffed: Changes = {
  ...onEveryTill,
  ordering: { checkout: { at: 'picking-cashier' } },
  refused: { ...onEveryTill.refused, checkout: { at: 'picking-cashier' } },
  'refused, sign in': { ...onEveryTill['refused, sign in'], checkout: { at: 'picking-cashier' } },
  'refused, terms': { ...onEveryTill['refused, terms'], checkout: { at: 'picking-cashier' } },
  'refused, not a cashier': { ...onEveryTill['refused, not a cashier'], checkout: { at: 'picking-cashier' } },
  'refused, maintenance': { ...onEveryTill['refused, maintenance'], checkout: { at: 'picking-cashier' } },
  checking: {
    ...onEveryTill.checking,
    'sign-in': states['checking, sign in'],
    terms: states['checking, sign in'],
    'stop-checking': ordering,
  },
  'checking, sign in': { ...onEveryTill['checking, sign in'], 'stop-checking': ordering },
};

const selfService: Changes = {
  ...onEveryTill,
  ordering: { checkout: { at: 'countdown', left: 3 } },
  refused: { ...onEveryTill.refused, checkout: { at: 'countdown', left: 3 } },
  'refused, sign in': { ...onEveryTill['refused, sign in'], checkout: { at: 'countdown', left: 3 } },
  'refused, terms': { ...onEveryTill['refused, terms'], checkout: { at: 'countdown', left: 3 } },
  'refused, not a cashier': { ...onEveryTill['refused, not a cashier'], checkout: { at: 'countdown', left: 3 } },
  'refused, maintenance': { ...onEveryTill['refused, maintenance'], checkout: { at: 'countdown', left: 3 } },
  checking: { ...onEveryTill.checking, 'time, 15 s': { at: 'unconfirmed' } },
  'checking, sign in': {
    ...onEveryTill['checking, sign in'],
    'time, 15 s': { at: 'unconfirmed' },
  },
};

const stateNames = Object.keys(states) as StateName[];
const eventNames = Object.keys(events) as EventName[];
const everyPair = stateNames.flatMap((state) => eventNames.map((event) => [state, event] as const));

describe.each([
  ['staffed', staffed, false],
  ['self-service', selfService, true],
] as const)('nextSaleState on a %s till', (_, changes, isSelfService) => {
  it.each(everyPair)('%s, then %s', (stateName, eventName) => {
    const state = states[stateName];
    const result = nextSaleState(state, events[eventName], isSelfService);
    const expected = changes[stateName][eventName];
    if (expected) expect(result).toEqual(expected);
    else expect(result).toBe(state);
  });
});

describe('nextSaleState over a whole sale', () => {
  function run(selfServiceTill: boolean, ...steps: SaleStateEvent[]): SaleState {
    return steps.reduce<SaleState>(
      (state, event) => nextSaleState(state, event, selfServiceTill),
      ordering,
    );
  }
  const send: SaleStateEvent = { type: 'send', attempt };

  it('sends the same attempt again after another person signs in', () => {
    const state = run(
      false,
      { type: 'checkout' },
      send,
      events['no-answer'],
      events['sign-in'],
      events.uncovered,
    );
    expect(state).toEqual({ at: 'checking', attempt, since: LATER, signIn: false });
    expect(state.at === 'checking' && state.attempt).toBe(attempt);
  });

  it('gives up on a self-service till 15 seconds after the first missing answer', () => {
    const lost = [
      { type: 'checkout' },
      { type: 'tick' },
      { type: 'tick' },
      send,
      events['no-answer'],
      answer({ kind: 'refused', reason: 'maintenance' }, attempt.key, LATER + 14_000),
      answer({ kind: 'no-answer' }, attempt.key, LATER + 14_500),
    ] satisfies SaleStateEvent[];
    expect(run(true, ...lost, { type: 'time', now: LATER + 14_999 }).at).toBe('checking');
    expect(run(true, ...lost, { type: 'time', now: LATER + 15_000 }).at).toBe('unconfirmed');
  });
});
