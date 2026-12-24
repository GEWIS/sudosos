import type { PosSale, SaleAttempt, SaleOutcome, SaleRefusal } from '@sudosos/api';

const SELF_SERVICE_CHECK_MS = 15_000;

export type SaleState =
  | { at: 'ordering' }
  | { at: 'countdown'; left: 1 | 2 | 3 }
  | { at: 'picking-cashier' }
  | { at: 'recording'; attempt: SaleAttempt }
  | { at: 'checking'; attempt: SaleAttempt; since: number; signIn: boolean }
  | { at: 'recorded'; sale: PosSale }
  | { at: 'refused'; reason: SaleRefusal }
  | { at: 'unconfirmed' };

export type SaleStateEvent =
  | { type: 'checkout' }
  | { type: 'cancel' }
  | { type: 'tick' }
  | { type: 'send'; attempt: SaleAttempt }
  | { type: 'answer'; key: string; outcome: SaleOutcome; now: number }
  | { type: 'uncovered' }
  | { type: 'time'; now: number }
  | { type: 'stop-checking' }
  | { type: 'close' };

type Checking = Extract<SaleState, { at: 'checking' }>;

function whileChecking(state: Checking, reason: SaleRefusal, selfService: boolean): SaleState {
  switch (reason) {
    case 'maintenance':
      return state;
    case 'sign-in':
    case 'terms':
      return selfService || state.signIn ? state : { ...state, signIn: true };
    default:
      return { at: 'refused', reason };
  }
}

function afterAnswer(
  state: SaleState,
  { key, outcome, now }: Extract<SaleStateEvent, { type: 'answer' }>,
  selfService: boolean,
): SaleState {
  if (state.at !== 'recording' && state.at !== 'checking') return state;
  if (state.attempt.key !== key) return state;
  switch (outcome.kind) {
    case 'recorded':
      return { at: 'recorded', sale: outcome.sale };
    case 'no-answer':
      if (state.at === 'checking') return state;
      return { at: 'checking', attempt: state.attempt, since: now, signIn: false };
    case 'refused':
      return state.at === 'checking'
        ? whileChecking(state, outcome.reason, selfService)
        : { at: 'refused', reason: outcome.reason };
  }
}

function afterTick(state: SaleState): SaleState {
  if (state.at !== 'countdown' || state.left === 1) return state;
  return { at: 'countdown', left: state.left === 3 ? 2 : 1 };
}

function afterCover(state: SaleState): SaleState {
  if (state.at === 'checking' && state.signIn) return { ...state, signIn: false };
  const waitedForPerson =
    state.at === 'picking-cashier' ||
    (state.at === 'refused' &&
      ['sign-in', 'terms', 'not-cashier', 'maintenance'].includes(state.reason));
  return waitedForPerson ? { at: 'ordering' } : state;
}

function maySend(state: SaleState): boolean {
  return state.at === 'picking-cashier' || (state.at === 'countdown' && state.left === 1);
}

export function nextSaleState(
  state: SaleState,
  event: SaleStateEvent,
  selfService: boolean,
): SaleState {
  switch (event.type) {
    case 'checkout':
      if (state.at !== 'ordering' && state.at !== 'refused') return state;
      return selfService ? { at: 'countdown', left: 3 } : { at: 'picking-cashier' };
    case 'cancel':
      return state.at === 'countdown' || state.at === 'picking-cashier'
        ? { at: 'ordering' }
        : state;
    case 'tick':
      return afterTick(state);
    case 'send':
      return maySend(state) ? { at: 'recording', attempt: event.attempt } : state;
    case 'answer':
      return afterAnswer(state, event, selfService);
    case 'uncovered':
      return afterCover(state);
    case 'time':
      return selfService &&
        state.at === 'checking' &&
        event.now - state.since >= SELF_SERVICE_CHECK_MS
        ? { at: 'unconfirmed' }
        : state;
    case 'stop-checking':
      return !selfService && state.at === 'checking' ? { at: 'ordering' } : state;
    case 'close':
      return state.at === 'recorded' || state.at === 'refused' || state.at === 'unconfirmed'
        ? { at: 'ordering' }
        : state;
  }
}
