import { expect, it } from 'vitest';
import { createSudososQueryClient } from './query-client';
import { createDepositOptions, outcome, receiptKey } from './domains/stripe';
import {
  getBalancesQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersProcessingDepositsQueryKey,
} from './generated/@tanstack/react-query.gen';

it('invalidates all own pages, processing, balance and this receipt without replaying a deposit', () => {
  const client = createSudososQueryClient();
  const keys = [
    getBalancesQueryKey(),
    getUsersFinancialMutationsQueryKey({ path: { id: 7 }, query: { take: 5, skip: 5 } }),
    getUsersProcessingDepositsQueryKey({ path: { id: 7 } }),
    receiptKey(7, 42),
  ];
  const other = receiptKey(8, 42);
  for (const key of [...keys, other]) client.setQueryData(key, {});
  const options = createDepositOptions(client, 7);
  expect(options.retry).toBe(false);
  expect(options.networkMode).toBe('always');
  options.onSettled({ id: 42 });
  for (const key of keys) expect(client.getQueryState(key)?.isInvalidated).toBe(true);
  expect(client.getQueryState(other)?.isInvalidated).toBe(false);
});

it('never confirms missing or unlinked credit', () => {
  const receipt = {
    id: 1,
    amount: { amount: 833, currency: 'EUR', precision: 2 },
    transferId: null,
  };
  expect(outcome()).toBe('PENDING');
  expect(outcome({ ...receipt, status: 'POSTED' })).toBe('PENDING');
  expect(outcome({ ...receipt, status: 'POSTED', transferId: 1 })).toBe('POSTED');
  for (const status of ['FAILED', 'PROCESSING', 'CANCELLED'] as const)
    expect(outcome({ ...receipt, status })).toBe(status);
});
