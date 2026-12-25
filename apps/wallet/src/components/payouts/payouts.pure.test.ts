import { describe, expect, it } from 'vitest';
import {
  payoutCardState,
  payoutConsequences,
  payoutMessage,
  requestedByTreasurer,
  termsPayoutState,
} from './payouts.pure';

const loading = { data: undefined, isError: false };
const failed = { data: undefined, isError: true };
const balance = (cents: number) => ({ data: { amount: { amount: cents } }, isError: false });
const none = { data: null, isError: false };
const waiting = (closeAccount = false) => ({ data: { closeAccount }, isError: false });

describe('the balance card', () => {
  it.each([
    ['loading', loading, none],
    ['loading', balance(2500), loading],
    ['failed', failed, none],
    ['failed', balance(2500), failed],
    ['available', balance(1), none],
    ['nothing', balance(0), none],
    ['nothing', balance(-833), none],
    ['waiting', balance(2500), waiting()],
    ['waiting', balance(0), waiting()],
  ] as const)('is %s', (state, balanceQuery, waitingQuery) => {
    expect(payoutCardState(balanceQuery, waitingQuery)).toBe(state);
  });
});

describe('the payout choices beside the terms', () => {
  it.each([
    ['contact', false, loading, loading],
    ['loading', true, loading, none],
    ['loading', true, balance(1250), loading],
    ['failed', true, failed, none],
    ['choices', true, balance(1250), none],
    ['contact', true, balance(0), none],
    ['debt', true, balance(-833), none],
    ['waiting', true, balance(1250), waiting()],
    ['closing', true, balance(1250), waiting(true)],
    ['closing', true, failed, waiting(true)],
  ] as const)('are %s', (state, eligible, balanceQuery, waitingQuery) => {
    expect(termsPayoutState(eligible, balanceQuery, waitingQuery)).toBe(state);
  });
});

describe('what the form warns about', () => {
  const member = { active: true, type: 'MEMBER' };

  it('says that an active account becomes inactive, and not to someone whose account already is', () => {
    expect(payoutConsequences('payout', member)).toEqual(['inactiveNow', 'fullBalance', 'byHand']);
    expect(payoutConsequences('payout', { ...member, active: false })).toEqual(['fullBalance', 'byHand']);
  });

  it('tells an active local user that the account stays inactive, unless it closes', () => {
    const local = { active: true, type: 'LOCAL_USER' };
    expect(payoutConsequences('payout', local)).toContain('staysInactive');
    expect(payoutConsequences('payout', { ...local, active: false })).not.toContain('staysInactive');
    expect(payoutConsequences('closeAccount', local)).not.toContain('staysInactive');
  });

  it('says what refusing the terms does to the account', () => {
    expect(payoutConsequences('declineTerms', member).at(-1)).toBe('keepsAccount');
    expect(payoutConsequences('closeAccount', member).at(-1)).toBe('closesAccount');
  });
});

describe('who made a request', () => {
  const created = (changedBy?: number) => [
    { id: 2, state: 'APPROVED' as const, createdAt: '2026-03-02T10:00:00Z', changedBy: { id: 1, firstName: '', lastName: '' } },
    {
      id: 1,
      state: 'CREATED' as const,
      createdAt: '2026-03-01T10:00:00Z',
      changedBy: changedBy === undefined ? undefined : { id: changedBy, firstName: '', lastName: '' },
    },
  ];

  it('is the treasurer only when someone else created it, and unknown for older requests', () => {
    expect(requestedByTreasurer(created(1), 7)).toBe(true);
    expect(requestedByTreasurer(created(7), 7)).toBe(false);
    expect(requestedByTreasurer(created(), 7)).toBe(false);
  });
});

it('shows a general message for errors a member can do nothing with', () => {
  expect(payoutMessage('depositPending')).toBe('depositPending');
  expect(payoutMessage('amountChanged')).toBe('generic');
  expect(payoutMessage('forbidden')).toBe('generic');
});
