// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { beforeEach, afterEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  getAllAuditLogEntriesQueryKey,
  getAllBalanceQueryKey,
  getAllTransactionsQueryKey,
  getBalanceIdQueryKey,
  getSingleTransactionQueryKey,
  getTransactionsQueryKey,
  getTransactionInvoicesQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersTransactionsQueryKey,
} from '../generated/@tanstack/react-query.gen';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  accountLookupOptions,
  auditLogEntriesOptions,
  deleteTransactionOptions,
  fetchTransactionPdf,
  invalidateTransactionQueries,
  pointOfSaleLookupOptions,
  pointOfSaleRevisionOptions,
  productLookupOptions,
  productRevisionOptions,
  sellerPayoutsForSellerOptions,
  TRANSACTIONS_PAGE_SIZE,
  transactionDetailOptions,
  transactionInvoicesOptions,
  transactionsListOptions,
  updateTransactionOptions,
  useAccountLookup,
  useAuditLogEntries,
  useDeleteTransaction,
  usePointOfSaleLookup,
  usePointOfSaleRevision,
  useProductLookup,
  useProductRevisions,
  useSellerPayoutsForSeller,
  useSellerPayoutWarnings,
  useTransaction,
  useTransactionInvoices,
  useTransactions,
  useUpdateTransaction,
  useUsersById,
} from './transactions';

function makeFetchRecorder(handler?: (request: Request) => Response | Promise<Response>) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const fetchMock = vi.fn(async (input: Request | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const raw = await request.clone().text();
    let parsed: unknown;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = raw;
      }
    }
    calls.push({ method: request.method, url: request.url, body: parsed });
    if (handler) return handler(request);
    return Response.json({});
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

describe('transactions domain query options', () => {
  beforeEach(() => configureApiClient({ baseUrl: 'http://api.test' }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sets staleTime: 0 and retry: false on every transaction query option', () => {
    const options = [
      transactionsListOptions({ page: 1 }),
      transactionDetailOptions(4),
      transactionInvoicesOptions(4),
      pointOfSaleRevisionOptions(2, 3),
      accountLookupOptions('anna'),
      pointOfSaleLookupOptions(),
      productLookupOptions('Cola'),
      productRevisionOptions(50, 2),
      sellerPayoutsForSellerOptions(10, '2026-01-01', '2026-02-01'),
      auditLogEntriesOptions('Transaction', 4),
    ];
    for (const option of options) {
      expect(option.staleTime).toBe(0);
      expect(option.retry).toBe(false);
    }
  });

  it('serializes all transaction filters and pagination', async () => {
    const { calls } = makeFetchRecorder(() =>
      Response.json({ _pagination: { take: TRANSACTIONS_PAGE_SIZE, skip: 25, count: 0 }, records: [] }),
    );
    const client = createSudososQueryClient();
    const option = transactionsListOptions({
      page: 2,
      fromId: 1,
      toId: 2,
      createdById: 3,
      pointOfSaleId: 4,
      productId: 5,
      transactionId: 6,
      fromDate: '2026-12-21T23:00:00.000Z',
      tillDate: '2026-12-22T23:00:00.000Z',
    });
    await new QueryObserver(client, option as never).fetchOptimistic(option as never);
    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/transactions');
    expect(url.searchParams.get('take')).toBe(String(TRANSACTIONS_PAGE_SIZE));
    expect(url.searchParams.get('skip')).toBe('25');
    expect(url.searchParams.get('fromId')).toBe('1');
    expect(url.searchParams.get('toId')).toBe('2');
    expect(url.searchParams.get('createdById')).toBe('3');
    expect(url.searchParams.get('pointOfSaleId')).toBe('4');
    expect(url.searchParams.get('productId')).toBe('5');
    expect(url.searchParams.get('transactionId')).toBe('6');
    expect(url.searchParams.get('fromDate')).toBe('2026-12-21T23:00:00.000Z');
    expect(url.searchParams.get('tillDate')).toBe('2026-12-22T23:00:00.000Z');
  });

  it('serializes lookup queries and leaves unused filters out', async () => {
    const { calls } = makeFetchRecorder((request) => {
      const url = new URL(request.url);
      if (url.pathname === '/seller-payouts') {
        return Response.json({ _pagination: { take: 20, skip: 0, count: 0 }, records: [] });
      }
      return Response.json({ _pagination: { take: 500, skip: 0, count: 0 }, records: [] });
    });
    const client = createSudososQueryClient();
    const users = accountLookupOptions(' anna ');
    await new QueryObserver(client, users as never).fetchOptimistic(users as never);
    const userUrl = new URL(calls[0]!.url);
    expect(userUrl.pathname).toBe('/users');
    expect(userUrl.searchParams.get('search')).toBe('anna');
    expect(userUrl.searchParams.get('deleted')).toBe('false');
    expect(userUrl.searchParams.get('take')).toBe('500');

    const payouts = sellerPayoutsForSellerOptions(12, '2026-01-01', '2026-02-01');
    await new QueryObserver(client, payouts as never).fetchOptimistic(payouts as never);
    const payoutUrl = new URL(calls[1]!.url);
    expect(payoutUrl.pathname).toBe('/seller-payouts');
    expect(payoutUrl.searchParams.get('requestedById')).toBe('12');
    expect(payoutUrl.searchParams.get('fromDate')).toBe('2026-01-01');
    expect(payoutUrl.searchParams.get('tillDate')).toBe('2026-02-01');

    const audit = auditLogEntriesOptions('Transaction', 9);
    await new QueryObserver(client, audit as never).fetchOptimistic(audit as never);
    const auditUrl = new URL(calls[2]!.url);
    expect(auditUrl.pathname).toBe('/audit-logs');
    expect(auditUrl.searchParams.get('entityType')).toBe('Transaction');
    expect(auditUrl.searchParams.get('entityId')).toBe('9');
  });
});

describe('transactions domain mutation invalidations', () => {
  beforeEach(() => configureApiClient({ baseUrl: 'http://api.test' }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function seedClient() {
    const client = createSudososQueryClient();
    const keys = {
      list: getAllTransactionsQueryKey({ query: { take: 25, skip: 0 } }),
      detail: getSingleTransactionQueryKey({ path: { id: 12 } }),
      otherDetail: getSingleTransactionQueryKey({ path: { id: 13 } }),
      posTransactions: getTransactionsQueryKey({ path: { id: 4 }, query: { take: 20, skip: 0 } }),
      buyerTransactions: getUsersTransactionsQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } }),
      sellerTransactions: getUsersTransactionsQueryKey({ path: { id: 8 }, query: { take: 20, skip: 0 } }),
      otherTransactions: getUsersTransactionsQueryKey({ path: { id: 9 }, query: { take: 20, skip: 0 } }),
      buyerMutations: getUsersFinancialMutationsQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } }),
      sellerMutations: getUsersFinancialMutationsQueryKey({ path: { id: 8 }, query: { take: 20, skip: 0 } }),
      otherMutations: getUsersFinancialMutationsQueryKey({ path: { id: 9 }, query: { take: 20, skip: 0 } }),
      buyerBalance: getBalanceIdQueryKey({ path: { id: 7 } }),
      sellerBalance: getBalanceIdQueryKey({ path: { id: 8 } }),
      otherBalance: getBalanceIdQueryKey({ path: { id: 9 } }),
      allBalances: getAllBalanceQueryKey(),
      audit: getAllAuditLogEntriesQueryKey({ query: { entityType: ['Transaction'], entityId: '12' } }),
      invoices: getTransactionInvoicesQueryKey({ path: { id: 12 } }),
    };
    for (const key of Object.values(keys)) client.setQueryData(key, {});
    return { client, keys };
  }

  it('updateTransactionOptions invalidates lists, detail, till, affected accounts and audit', async () => {
    const { client, keys } = seedClient();
    const options = updateTransactionOptions(client, {
      id: 12,
      pointOfSaleId: 4,
      affectedUserIds: [7, 8],
    });
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');

    await options.onSuccess();

    for (const key of [
      keys.list,
      keys.detail,
      keys.posTransactions,
      keys.buyerTransactions,
      keys.sellerTransactions,
      keys.buyerMutations,
      keys.sellerMutations,
      keys.buyerBalance,
      keys.sellerBalance,
      keys.allBalances,
      keys.audit,
    ]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    for (const key of [
      keys.otherDetail,
      keys.otherTransactions,
      keys.otherMutations,
      keys.otherBalance,
      keys.invoices,
    ]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });

  it('deleteTransactionOptions uses the same invalidation and never retries', async () => {
    const { client, keys } = seedClient();
    const options = deleteTransactionOptions(client, {
      id: 12,
      pointOfSaleId: 4,
      affectedUserIds: [7, 8],
    });
    expect(options.retry).toBe(false);
    await options.onSuccess();
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.sellerBalance)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.otherBalance)?.isInvalidated).toBe(false);
  });

  it('invalidates collection prefixes and filters invalid user ids when no single id is known', async () => {
    const client = createSudososQueryClient();
    const keys = {
      list: getAllTransactionsQueryKey({ query: { take: 25, skip: 0 } }),
      singlePrefix: [{ _id: 'getSingleTransaction' }],
      posTransactions: [{ _id: 'getTransactions' }],
      userBalance: getBalanceIdQueryKey({ path: { id: 7 } }),
      allBalances: getAllBalanceQueryKey(),
      audit: getAllAuditLogEntriesQueryKey({ query: { entityType: ['Transaction'], entityId: '12' } }),
    };
    for (const key of Object.values(keys)) client.setQueryData(key, {});
    await invalidateTransactionQueries(client, {
      affectedUserIds: [0, -1, 1.5, 7, 7],
    });
    expect(client.getQueryState(keys.singlePrefix)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.posTransactions)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.userBalance)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.allBalances)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.audit)?.isInvalidated).toBe(true);
  });
});

describe('transactions domain hooks', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    configureApiClient({ baseUrl: 'http://api.test' });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function hookFetchHandler(request: Request): Response {
    const url = new URL(request.url);
    if (request.method === 'PUT' && url.pathname === '/transactions/4') {
      return Response.json({ id: 4 });
    }
    if (request.method === 'DELETE' && url.pathname === '/transactions/4') {
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/transactions/4/pdf') {
      return new Response(new Blob(['pdf']), {
        headers: { 'content-type': 'application/pdf' },
      });
    }
    if (url.pathname === '/seller-payouts') {
      const sellerId = url.searchParams.get('requestedById');
      return Response.json({
        _pagination: { take: 20, skip: 0, count: 1 },
        records: [
          sellerId === '10'
            ? { id: 1, reference: 'SP-1', reversedAt: null }
            : { id: 2, reference: 'SP-2', reversedAt: '2026-01-02T00:00:00.000Z' },
        ],
      });
    }
    return Response.json({
      _pagination: { take: 500, skip: 0, count: 0 },
      records: [],
      id: 4,
    });
  }

  it('does not fetch when hooks are disabled', () => {
    const { fetchMock } = makeFetchRecorder(hookFetchHandler);
    function Probe() {
      useTransactions({ page: 1 }, false);
      useTransaction(4, false);
      useTransactionInvoices(4, false);
      usePointOfSaleRevision(2, 3, false);
      useAccountLookup('', false);
      usePointOfSaleLookup(false);
      useProductLookup('', false);
      useSellerPayoutsForSeller(10, undefined, undefined, false);
      useAuditLogEntries('Transaction', 4, false);
      useProductRevisions([{ id: 50, revision: 2 }], false);
      useUsersById([1], false);
      return null;
    }
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('looks up exact product revisions and users, and leaves out the ones it cannot find', async () => {
    const { calls } = makeFetchRecorder((request) => {
      const url = new URL(request.url);
      if (url.pathname === '/products') {
        const found = url.searchParams.get('productId') === '50';
        return Response.json({
          _pagination: { take: 1, skip: 0, count: found ? 1 : 0 },
          records: found ? [{ id: 50, revision: 2, name: 'Cola' }] : [],
        });
      }
      if (url.pathname === '/users/1') return Response.json({ id: 1, firstName: 'Anna' });
      return Response.json({}, { status: 404 });
    });
    let products: ReturnType<typeof useProductRevisions> | undefined;
    let users: ReturnType<typeof useUsersById> | undefined;
    function Probe() {
      products = useProductRevisions([
        { id: 50, revision: 2 },
        { id: 51, revision: 1 },
      ]);
      users = useUsersById([1, 2]);
      return null;
    }
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(products?.isLoading).toBe(true);
    await vi.waitFor(() => {
      expect(products?.isLoading).toBe(false);
      expect(users?.isLoading).toBe(false);
    });
    expect(products?.records.map((product) => product.name)).toEqual(['Cola']);
    expect(users?.records.map((user) => user.firstName)).toEqual(['Anna']);
    const productUrl = calls.map((call) => new URL(call.url)).find((url) => url.searchParams.get('productId') === '50');
    expect(productUrl?.searchParams.get('productRevision')).toBe('2');
  });

  it('exposes every transaction query hook and seller payout warnings', async () => {
    makeFetchRecorder(hookFetchHandler);
    let warnings: ReturnType<typeof useSellerPayoutWarnings> = [];
    let detail: ReturnType<typeof useTransaction> | undefined;
    function Probe() {
      useTransactions({ page: 1 });
      detail = useTransaction(4);
      useTransactionInvoices(4);
      usePointOfSaleRevision(2, 3);
      useAccountLookup();
      usePointOfSaleLookup();
      useProductLookup();
      useSellerPayoutsForSeller(12);
      useSellerPayoutsForSeller(12, '2026-01-01', '2026-02-01');
      warnings = useSellerPayoutWarnings([10, 11], '2026-01-01T00:00:00.000Z');
      useSellerPayoutWarnings([10], undefined);
      useAuditLogEntries('Transaction', 4);
      return null;
    }
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    await vi.waitFor(() => {
      expect(detail?.data).toMatchObject({ id: 4 });
      expect(warnings).toHaveLength(1);
    });
    expect(warnings[0]?.sellerId).toBe(10);
    expect(warnings[0]?.payouts).toHaveLength(1);
  });

  it('downloads transaction PDFs and runs update/delete mutation hooks with invalidation', async () => {
    const { calls } = makeFetchRecorder(hookFetchHandler);
    const client = createSudososQueryClient();
    const detailKey = getSingleTransactionQueryKey({ path: { id: 4 } });
    client.setQueryData(detailKey, { id: 4 });
    let update!: ReturnType<typeof useUpdateTransaction>;
    let remove!: ReturnType<typeof useDeleteTransaction>;
    function Probe() {
      update = useUpdateTransaction();
      remove = useDeleteTransaction();
      return null;
    }
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    await act(async () => {
      await update.mutateAsync({
        id: 4,
        body: {} as never,
        affectedUserIds: [7],
        pointOfSaleId: 2,
      });
    });
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    await act(async () => {
      await remove.mutateAsync({ id: 4, affectedUserIds: [8] });
    });
    expect(calls.some((call) => call.method === 'PUT' && call.url.endsWith('/transactions/4'))).toBe(true);
    expect(calls.some((call) => call.method === 'DELETE' && call.url.endsWith('/transactions/4'))).toBe(true);

    const pdf = await fetchTransactionPdf(4);
    expect(pdf).toBeInstanceOf(Blob);
    expect(await pdf.text()).toBe('pdf');
  });
});

