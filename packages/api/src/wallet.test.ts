import { QueryObserver } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from './client-setup';
import {
  LEDGER_PAGE_SIZE,
  ledgerPageOptions,
  transactionDetailOptions,
  transferDetailOptions,
} from './domains/activity';
import { createSudososQueryClient } from './query-client';
import { createDepositOptions, outcome, receiptKey } from './domains/stripe';
import {
  getBalancesQueryKey,
  getStripePublicKeyQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersProcessingDepositsQueryKey,
} from './generated/@tanstack/react-query.gen';

it('invalidates all own pages, processing, balance, limits and this receipt without replaying a deposit', () => {
  const client = createSudososQueryClient();
  const keys = [
    getBalancesQueryKey(),
    getStripePublicKeyQueryKey(),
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

describe('ledger queries', () => {
  const user = (id: number) => ({ id, firstName: `U${id}`, lastName: 'X' });
  const calls: string[] = [];

  function respond(status: number, body: unknown) {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request | string) => {
        calls.push(typeof input === 'string' ? input : input.url);
        return new Response(JSON.stringify(body), {
          status,
          headers: { 'Content-Type': 'application/json' },
        });
      }),
    );
  }

  async function read<T>(options: Parameters<typeof QueryObserver.prototype.setOptions>[0]) {
    const client = createSudososQueryClient();
    const observer = new QueryObserver(client, options as never);
    const result = await observer.fetchOptimistic(options as never);
    return { data: (result as { data?: T }).data, observer, client };
  }

  beforeEach(() => {
    calls.length = 0;
    configureApiClient({ baseUrl: 'http://api.test' });
  });
  afterEach(() => vi.unstubAllGlobals());

  it('useLedgerPage requests skip 20 for page 2 with the date range', async () => {
    respond(200, { _pagination: { take: 20, skip: 20, count: 0 }, records: [] });
    await read(ledgerPageOptions(7, { page: 2, fromDate: '2026-01-01', tillDate: '2026-02-01' }));
    const url = new URL(calls[0]!);
    expect(url.pathname).toBe('/users/7/financial-mutations');
    expect(url.searchParams.get('take')).toBe(String(LEDGER_PAGE_SIZE));
    expect(url.searchParams.get('skip')).toBe('20');
    expect(url.searchParams.get('fromDate')).toBe('2026-01-01');
    expect(url.searchParams.get('tillDate')).toBe('2026-02-01');
  });

  it('useTransferDetail maps 403 and 404 to notFound', async () => {
    for (const status of [403, 404]) {
      respond(status, 'nope');
      const { data } = await read(transferDetailOptions(5, 1));
      expect(data).toBe('notFound');
    }
  });

  it('useTransferDetail leaves other errors as query errors', async () => {
    respond(500, 'boom');
    await expect(read(transferDetailOptions(5, 1))).rejects.toMatchObject({ status: 500 });
  });

  it('useTransferDetail returns the account own transfer', async () => {
    respond(200, { id: 5, from: user(1), to: user(2) });
    const { data } = await read<{ id: number }>(transferDetailOptions(5, 2));
    expect(data).toMatchObject({ id: 5 });
  });

  it('useTransferDetail hides an organ transfer the account is not part of', async () => {
    respond(200, { id: 5, from: user(8), to: user(9) });
    const { data } = await read(transferDetailOptions(5, 1));
    expect(data).toBe('notFound');
  });

  it('useTransactionDetail hides a transaction of someone else', async () => {
    respond(200, { id: 6, from: user(8), createdBy: user(9) });
    const { data } = await read(transactionDetailOptions(6, 1));
    expect(data).toBe('notFound');
  });

  it('useTransactionDetail hides an entry the account only entered for someone else', async () => {
    respond(200, { id: 6, from: user(8), createdBy: user(1) });
    const { data } = await read(transactionDetailOptions(6, 1));
    expect(data).toBe('notFound');
  });

  it('detail queries are never stale', () => {
    for (const options of [transactionDetailOptions(1, 1), transferDetailOptions(1, 1)]) {
      expect(options.staleTime).toBe(0);
      expect(options.retry).toBe(false);
    }
    expect(transferDetailOptions(undefined, 1).enabled).toBe(false);
    expect(transactionDetailOptions(undefined, 1).enabled).toBe(false);
    expect(transferDetailOptions(3, 1).enabled).toBe(true);
  });
});
