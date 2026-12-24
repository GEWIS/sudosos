// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  getAllAuditLogEntriesQueryKey,
  getAllBalanceQueryKey,
  getAllTransfersQueryKey,
  getBalanceIdQueryKey,
  getSingleTransferQueryKey,
  getTransferAggregateQueryKey,
  getTransferSummaryQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersTransfersQueryKey,
} from '../generated/@tanstack/react-query.gen';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  createTransferOptions,
  deleteTransferOptions,
  fetchTransferPdf,
  invalidateTransferQueries,
  TRANSFERS_PAGE_SIZE,
  transferAggregateOptions,
  transferDetailOptions,
  transferPdfOptions,
  transferRequestUserIds,
  transfersListOptions,
  transferSummaryOptions,
  useCreateTransfer,
  useDeleteTransfer,
  useTransfer,
  useTransferSummary,
  useTransfers,
} from './transfers';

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

describe('transfers domain query options', () => {
  beforeEach(() => configureApiClient({ baseUrl: 'http://api.test' }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('sets staleTime: 0 and retry: false on every transfer query option', () => {
    const options = [
      transfersListOptions({ page: 1 }),
      transferDetailOptions(3),
      transferSummaryOptions({}),
      transferAggregateOptions({ page: 1 }),
      transferPdfOptions(3),
    ];
    for (const option of options) {
      expect(option.staleTime).toBe(0);
      expect(option.retry).toBe(false);
    }
  });

  it('serializes list, summary, and aggregate filters', async () => {
    const { calls } = makeFetchRecorder((request) => {
      const url = new URL(request.url);
      if (url.pathname === '/transfers/summary') return Response.json({});
      if (url.pathname === '/transfers/aggregate') return Response.json({});
      return Response.json({ _pagination: { take: TRANSFERS_PAGE_SIZE, skip: 0, count: 0 }, records: [] });
    });
    const client = createSudososQueryClient();
    const list = transfersListOptions({
      page: 1,
      category: 'deposit',
      fromId: 2,
      toId: 3,
      fromDate: '2026-01-01T00:00:00.000Z',
      tillDate: '2026-02-01T00:00:00.000Z',
    });
    await new QueryObserver(client, list as never).fetchOptimistic(list as never);
    const listUrl = new URL(calls[0]!.url);
    expect(listUrl.pathname).toBe('/transfers');
    expect(listUrl.searchParams.get('take')).toBe(String(TRANSFERS_PAGE_SIZE));
    expect(listUrl.searchParams.get('skip')).toBe('0');
    expect(listUrl.searchParams.get('category')).toBe('deposit');
    expect(listUrl.searchParams.get('fromId')).toBe('2');
    expect(listUrl.searchParams.get('toId')).toBe('3');
    expect(listUrl.searchParams.get('fromDate')).toBe('2026-01-01T00:00:00.000Z');
    expect(listUrl.searchParams.get('tillDate')).toBe('2026-02-01T00:00:00.000Z');

    const summary = transferSummaryOptions({
      fromId: 2,
      toId: 3,
      fromDate: '2026-01-01T00:00:00.000Z',
      tillDate: '2026-02-01T00:00:00.000Z',
    });
    await new QueryObserver(client, summary as never).fetchOptimistic(summary as never);
    const summaryUrl = new URL(calls[1]!.url);
    expect(summaryUrl.pathname).toBe('/transfers/summary');
    expect(summaryUrl.searchParams.get('category')).toBeNull();
    expect(summaryUrl.searchParams.get('fromId')).toBe('2');
  });
});

describe('transfers domain mutation invalidations', () => {
  beforeEach(() => configureApiClient({ baseUrl: 'http://api.test' }));
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  function seedClient() {
    const client = createSudososQueryClient();
    const keys = {
      list: getAllTransfersQueryKey({ query: { take: 25, skip: 0 } }),
      detail: getSingleTransferQueryKey({ path: { id: 15 } }),
      otherDetail: getSingleTransferQueryKey({ path: { id: 16 } }),
      summary: getTransferSummaryQueryKey({ query: {} }),
      aggregate: getTransferAggregateQueryKey({ query: {} }),
      fromTransfers: getUsersTransfersQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } }),
      toTransfers: getUsersTransfersQueryKey({ path: { id: 8 }, query: { take: 20, skip: 0 } }),
      otherTransfers: getUsersTransfersQueryKey({ path: { id: 9 }, query: { take: 20, skip: 0 } }),
      fromMutations: getUsersFinancialMutationsQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } }),
      toMutations: getUsersFinancialMutationsQueryKey({ path: { id: 8 }, query: { take: 20, skip: 0 } }),
      otherMutations: getUsersFinancialMutationsQueryKey({ path: { id: 9 }, query: { take: 20, skip: 0 } }),
      fromBalance: getBalanceIdQueryKey({ path: { id: 7 } }),
      toBalance: getBalanceIdQueryKey({ path: { id: 8 } }),
      otherBalance: getBalanceIdQueryKey({ path: { id: 9 } }),
      allBalances: getAllBalanceQueryKey(),
      audit: getAllAuditLogEntriesQueryKey({ query: { entityType: ['Transfer'], entityId: '15' } }),
    };
    for (const key of Object.values(keys)) client.setQueryData(key, {});
    return { client, keys };
  }

  it('createTransferOptions invalidates both sides and returns the new id', async () => {
    const { client, keys } = seedClient();
    const options = createTransferOptions(client, [7, 8]);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');

    await options.onSuccess({ id: 15 } as never);

    for (const key of [
      keys.list,
      keys.detail,
      keys.summary,
      keys.aggregate,
      keys.fromTransfers,
      keys.toTransfers,
      keys.fromMutations,
      keys.toMutations,
      keys.fromBalance,
      keys.toBalance,
      keys.allBalances,
      keys.audit,
    ]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    for (const key of [keys.otherDetail, keys.otherTransfers, keys.otherMutations, keys.otherBalance]) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(false);
    }
  });

  it('deleteTransferOptions invalidates the deleted detail and both sides without retrying', async () => {
    const { client, keys } = seedClient();
    const options = deleteTransferOptions(client, { id: 15, affectedUserIds: [7, 8] });
    expect(options.retry).toBe(false);
    await options.onSuccess();
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.summary)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.otherBalance)?.isInvalidated).toBe(false);
  });

  it('handles missing created ids, collection prefixes, and invalid affected user ids', async () => {
    const { client, keys } = seedClient();
    const created = createTransferOptions(client, [0, -2, 7]);
    await created.onSuccess(undefined);
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.fromBalance)?.isInvalidated).toBe(true);

    const more = createSudososQueryClient();
    const baseKeys = [
      [{ _id: 'getSingleTransfer' }],
      [{ _id: 'getAllTransfers' }],
      [{ _id: 'getAllBalance' }],
      [{ _id: 'getAllAuditLogEntries' }],
    ];
    for (const key of baseKeys) more.setQueryData(key, {});
    await invalidateTransferQueries(more, { affectedUserIds: [0, 7] });
    for (const key of baseKeys) expect(more.getQueryState(key)?.isInvalidated).toBe(true);
  });

  it('filters invalid ids from transfer requests', () => {
    expect(
      transferRequestUserIds({
        fromId: 0,
        toId: 7,
      } as never),
    ).toEqual([7]);
    expect(
      transferRequestUserIds({
        fromId: 3,
        toId: 4,
      } as never),
    ).toEqual([3, 4]);
    expect(transferRequestUserIds({} as never)).toEqual([]);
  });
});

describe('transfers domain hooks', () => {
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
    if (request.method === 'POST' && url.pathname === '/transfers') {
      return Response.json({ id: 15 });
    }
    if (request.method === 'DELETE' && url.pathname === '/transfers/15') {
      return new Response(null, { status: 204 });
    }
    if (url.pathname === '/transfers/15/pdf') {
      return new Response(new Blob(['pdf']), {
        headers: { 'content-type': 'application/pdf' },
      });
    }
    if (url.pathname === '/transfers/15') return Response.json({ id: 15 });
    if (url.pathname === '/transfers/summary' || url.pathname === '/transfers/aggregate') {
      return Response.json({});
    }
    return Response.json({
      _pagination: { take: 25, skip: 0, count: 0 },
      records: [],
    });
  }

  it('does not fetch when transfer hooks are disabled', () => {
    const { fetchMock } = makeFetchRecorder(hookFetchHandler);
    function Probe() {
      useTransfers({ page: 1 }, false);
      useTransfer(15, false);
      useTransferSummary({}, false);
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

  it('exposes transfer query hooks with default enabled arguments', async () => {
    makeFetchRecorder(hookFetchHandler);
    let detail: ReturnType<typeof useTransfer> | undefined;
    function Probe() {
      useTransfers({ page: 1 });
      detail = useTransfer(15);
      useTransferSummary({});
      return null;
    }
    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });
    await vi.waitFor(() => expect(detail?.data).toMatchObject({ id: 15 }));
  });

  it('runs transfer mutation hooks, downloads PDFs, and invalidates queries', async () => {
    const { calls } = makeFetchRecorder(hookFetchHandler);
    const client = createSudososQueryClient();
    const detailKey = getSingleTransferQueryKey({ path: { id: 15 } });
    client.setQueryData(detailKey, { id: 15 });
    let create!: ReturnType<typeof useCreateTransfer>;
    let remove!: ReturnType<typeof useDeleteTransfer>;
    function Probe() {
      create = useCreateTransfer();
      remove = useDeleteTransfer();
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
      await create.mutateAsync({
        body: { fromId: 7, toId: 8, amountInclVat: { amount: 100 } } as never,
        affectedUserIds: [7, 8],
      });
    });
    expect(client.getQueryState(detailKey)?.isInvalidated).toBe(true);
    await act(async () => {
      await remove.mutateAsync({ id: 15, affectedUserIds: [8] });
    });
    expect(calls.some((call) => call.method === 'POST' && call.url.endsWith('/transfers'))).toBe(true);
    expect(calls.some((call) => call.method === 'DELETE' && call.url.endsWith('/transfers/15'))).toBe(true);

    const pdf = await fetchTransferPdf(15);
    expect(pdf).toBeInstanceOf(Blob);
    expect(await pdf.text()).toBe('pdf');
  });
});

