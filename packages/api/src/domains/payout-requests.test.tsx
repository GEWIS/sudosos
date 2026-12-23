// @vitest-environment happy-dom
import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  calculateTotalBalancesQueryKey,
  getAllBalanceQueryKey,
  getAllPayoutRequestsQueryKey,
  getAllProductsQueryKey,
  getAllTransfersQueryKey,
  getBalanceIdQueryKey,
  getBalancesQueryKey,
  getSinglePayoutRequestQueryKey,
  getSingleTransferQueryKey,
  getTransferAggregateQueryKey,
  getTransferSummaryQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersTransfersQueryKey,
} from '../generated/@tanstack/react-query.gen';
import type { PayoutRequestRequest } from '../generated/types.gen';
import { ApiError } from '../http';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  approvePayoutRequestOptions,
  cancelPayoutRequestOptions,
  createPayoutRequestOptions,
  denyPayoutRequestOptions,
  downloadPayoutRequestPdfOptions,
  PAYOUT_REQUESTS_PAGE_SIZE,
  payoutRequestDetailOptions,
  payoutRequestsListOptions,
  useApprovePayoutRequest,
  useCancelPayoutRequest,
  useCreatePayoutRequest,
  useDenyPayoutRequest,
  useDownloadPayoutRequestPdf,
  usePayoutRequest,
  usePayoutRequestsList,
} from './payout-requests';

const draft: PayoutRequestRequest = {
  forId: 7,
  amount: { amount: 2500, currency: 'EUR', precision: 2 },
  bankAccountName: 'B. van den Berg',
  bankAccountNumber: 'NL22 ABNA 0528195913',
};

function stubFetch(handler: (url: URL, request: Request) => Response) {
  const calls: Array<{ method: string; url: URL; body: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const url = new URL(request.url);
      calls.push({ method: request.method, url, body: await request.clone().text() });
      return handler(url, request);
    }),
  );
  return calls;
}

function errorResponse(status: number, code: string) {
  return Response.json({ code, message: code }, { status });
}

function pdfResponse() {
  return new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } });
}

function mutate<TResult = unknown, TVariables = unknown>(
  client: QueryClient,
  options: object,
  variables: TVariables,
): Promise<TResult> {
  return client
    .getMutationCache()
    .build(client, options as never)
    .execute(variables as never) as Promise<TResult>;
}

beforeEach(() => {
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('payout requests query options', () => {
  it('configures staleTime 0 and refetchOnWindowFocus on list and detail queries', () => {
    const list = payoutRequestsListOptions({ page: 1 });
    const detail = payoutRequestDetailOptions(42);
    expect(list.staleTime).toBe(0);
    expect(list.refetchOnWindowFocus).toBe(true);
    expect(list.retry).toBe(false);
    expect(detail.staleTime).toBe(0);
    expect(detail.refetchOnWindowFocus).toBe(true);
    expect(detail.retry).toBe(false);
  });

  it('sends pagination, status array, user filters, and dates to GET /payout-requests', async () => {
    const calls = stubFetch(() =>
      Response.json({
        _pagination: { take: 10, skip: 10, count: 0 },
        records: [],
      }),
    );
    const client = createSudososQueryClient();

    await client.fetchQuery(
      payoutRequestsListOptions({
        page: 2,
        pageSize: 10,
        status: ['CREATED', 'APPROVED'],
        requestedById: 7,
        approvedById: 3,
        fromDate: '2026-03-01T00:00:00.000Z',
        tillDate: '2026-03-13T00:00:00.000Z',
      }),
    );

    expect(calls).toHaveLength(1);
    const url = calls[0]!.url;
    expect(url.pathname).toBe('/payout-requests');
    expect(url.searchParams.get('take')).toBe('10');
    expect(url.searchParams.get('skip')).toBe('10');
    expect(url.searchParams.getAll('status')).toEqual(['CREATED', 'APPROVED']);
    expect(url.searchParams.get('requestedById')).toBe('7');
    expect(url.searchParams.get('approvedById')).toBe('3');
    expect(url.searchParams.get('fromDate')).toBe('2026-03-01T00:00:00.000Z');
    expect(url.searchParams.get('tillDate')).toBe('2026-03-13T00:00:00.000Z');
  });

  it('omits empty status arrays and uses default page size', async () => {
    const calls = stubFetch(() =>
      Response.json({
        _pagination: { take: PAYOUT_REQUESTS_PAGE_SIZE, skip: 0, count: 0 },
        records: [],
      }),
    );
    const client = createSudososQueryClient();

    await client.fetchQuery(payoutRequestsListOptions({ page: 1, status: [] }));

    const url = calls[0]!.url;
    expect(url.searchParams.get('take')).toBe(String(PAYOUT_REQUESTS_PAGE_SIZE));
    expect(url.searchParams.get('skip')).toBe('0');
    expect(url.searchParams.has('status')).toBe(false);
  });

  it('fetches GET /payout-requests/{id} for detail', async () => {
    const calls = stubFetch(() =>
      Response.json({
        id: 14,
        createdAt: '2026-03-01T10:00:00.000Z',
        updatedAt: '2026-03-01T10:00:00.000Z',
        requestedBy: { id: 7, firstName: 'Bram', lastName: 'Berg' },
        amount: { amount: 2500, currency: 'EUR', precision: 2 },
        status: 'CREATED',
        statuses: [],
        bankAccountName: 'B. van den Berg',
        bankAccountNumber: 'NL22 ABNA 0528195913',
      }),
    );
    const client = createSudososQueryClient();

    const result = await client.fetchQuery(payoutRequestDetailOptions(14));
    expect(result.id).toBe(14);
    expect(calls[0]!.url.pathname).toBe('/payout-requests/14');
  });
});

describe('payout requests mutations and invalidation', () => {
  function seedKeys(client: QueryClient) {
    const keys = {
      list: getAllPayoutRequestsQueryKey({ query: { take: 20, skip: 0 } }),
      detail: getSinglePayoutRequestQueryKey({ path: { id: 14 } }),
      userBalance: getBalanceIdQueryKey({ path: { id: 7 } }),
      ownBalance: getBalancesQueryKey(),
      allBalances: getAllBalanceQueryKey(),
      totalBalances: calculateTotalBalancesQueryKey({ query: { date: '2026-03-01' } }),
      ledger: getUsersFinancialMutationsQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } }),
      transfers: getAllTransfersQueryKey(),
      singleTransfer: getSingleTransferQueryKey({ path: { id: 9 } }),
      userTransfers: getUsersTransfersQueryKey({ path: { id: 7 } }),
      transferSummary: getTransferSummaryQueryKey(),
      transferAggregate: getTransferAggregateQueryKey(),
      unrelated: getAllProductsQueryKey(),
    } satisfies Record<string, QueryKey>;
    for (const key of Object.values(keys)) {
      client.setQueryData(key, { seeded: true });
    }
    return keys;
  }

  it('invalidates payout list and detail on create', async () => {
    const calls = stubFetch(() => Response.json({ id: 14 }, { status: 201 }));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await mutate(client, createPayoutRequestOptions(client), { body: draft });

    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/payout-requests');
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.userBalance)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.unrelated)?.isInvalidated).toBe(false);
  });

  it('invalidates payout, balance, ledger, and transfer keys on approve', async () => {
    const calls = stubFetch(() => Response.json({ id: 14, status: 'APPROVED' }));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await mutate(client, approvePayoutRequestOptions(client, 14), {});

    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/payout-requests/14/approve');
    const expectedInvalidated = [
      keys.list,
      keys.detail,
      keys.userBalance,
      keys.ownBalance,
      keys.allBalances,
      keys.totalBalances,
      keys.ledger,
      keys.transfers,
      keys.singleTransfer,
      keys.userTransfers,
      keys.transferSummary,
      keys.transferAggregate,
    ];
    for (const key of expectedInvalidated) {
      expect(client.getQueryState(key)?.isInvalidated).toBe(true);
    }
    expect(client.getQueryState(keys.unrelated)?.isInvalidated).toBe(false);
  });

  it('refreshes list, detail, and balances when approve fails with 409', async () => {
    stubFetch(() => errorResponse(409, 'INSUFFICIENT_BALANCE'));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await expect(mutate(client, approvePayoutRequestOptions(client, 14), {})).rejects.toBeInstanceOf(
      ApiError,
    );

    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.userBalance)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.ownBalance)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.unrelated)?.isInvalidated).toBe(false);
  });

  it('does not invalidate on non-409 approve failure', async () => {
    stubFetch(() => errorResponse(500, 'INTERNAL_SERVER_ERROR'));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await expect(mutate(client, approvePayoutRequestOptions(client, 14), {})).rejects.toBeInstanceOf(
      ApiError,
    );

    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(false);
  });

  it('invalidates payout list and detail on deny and refreshes on 409 conflict', async () => {
    const calls = stubFetch(() => Response.json({ id: 14, status: 'DENIED' }));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await mutate(client, denyPayoutRequestOptions(client, 14), {});
    expect(calls[0]!.url.pathname).toBe('/payout-requests/14/deny');
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.userBalance)?.isInvalidated).toBe(false);

    stubFetch(() => errorResponse(409, 'INVALID_STATE_TRANSITION'));
    const conflictClient = createSudososQueryClient();
    const conflictKeys = seedKeys(conflictClient);
    await expect(
      mutate(conflictClient, denyPayoutRequestOptions(conflictClient, 14), {}),
    ).rejects.toBeInstanceOf(ApiError);
    expect(conflictClient.getQueryState(conflictKeys.detail)?.isInvalidated).toBe(true);
    expect(conflictClient.getQueryState(conflictKeys.userBalance)?.isInvalidated).toBe(true);

    stubFetch(() => errorResponse(403, 'FORBIDDEN'));
    const forbiddenClient = createSudososQueryClient();
    const forbiddenKeys = seedKeys(forbiddenClient);
    await expect(
      mutate(forbiddenClient, denyPayoutRequestOptions(forbiddenClient, 14), {}),
    ).rejects.toBeInstanceOf(ApiError);
    expect(forbiddenClient.getQueryState(forbiddenKeys.detail)?.isInvalidated).toBe(false);
  });

  it('invalidates payout list and detail on cancel and refreshes on 409 conflict', async () => {
    const calls = stubFetch(() => Response.json({ id: 14, status: 'CANCELLED' }));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await mutate(client, cancelPayoutRequestOptions(client, 14), {});
    expect(calls[0]!.url.pathname).toBe('/payout-requests/14/cancel');
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);

    stubFetch(() => errorResponse(409, 'INVALID_STATE_TRANSITION'));
    const conflictClient = createSudososQueryClient();
    const conflictKeys = seedKeys(conflictClient);
    await expect(
      mutate(conflictClient, cancelPayoutRequestOptions(conflictClient, 14), {}),
    ).rejects.toBeInstanceOf(ApiError);
    expect(conflictClient.getQueryState(conflictKeys.detail)?.isInvalidated).toBe(true);

    stubFetch(() => errorResponse(403, 'FORBIDDEN_STATE_CHANGE'));
    const forbiddenClient = createSudososQueryClient();
    const forbiddenKeys = seedKeys(forbiddenClient);
    await expect(
      mutate(forbiddenClient, cancelPayoutRequestOptions(forbiddenClient, 14), {}),
    ).rejects.toBeInstanceOf(ApiError);
    expect(forbiddenClient.getQueryState(forbiddenKeys.detail)?.isInvalidated).toBe(false);
  });

  it('downloads payout request PDF as a Blob', async () => {
    const calls = stubFetch(() => pdfResponse());
    const client = createSudososQueryClient();

    const blob = await mutate<Blob>(client, downloadPayoutRequestPdfOptions(), { id: 14 });
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url.pathname).toBe('/payout-requests/14/pdf/download');
    expect(blob).toBeInstanceOf(Blob);
    expect(await blob.text()).toBe('%PDF-1.7');
  });

  it('propagates ApiError when PDF download fails with 409 PAYOUT_REQUEST_NOT_APPROVED', async () => {
    stubFetch(() => errorResponse(409, 'PAYOUT_REQUEST_NOT_APPROVED'));
    const client = createSudososQueryClient();

    await expect(
      mutate(client, downloadPayoutRequestPdfOptions(), { id: 14 }),
    ).rejects.toMatchObject({
      status: 409,
    });
  });
});

describe('payout requests React hooks', () => {
  it('mounts query and mutation hooks without firing disabled queries', () => {
    const calls = stubFetch(() => Response.json({}));
    const client = createSudososQueryClient();
    const container = document.createElement('div');
    const root = createRoot(container);
    let mounted = false;

    function Probe() {
      const list = usePayoutRequestsList({ page: 1 }, false);
      const detail = usePayoutRequest(14, false);
      const create = useCreatePayoutRequest();
      const approve = useApprovePayoutRequest(14);
      const deny = useDenyPayoutRequest(14);
      const cancel = useCancelPayoutRequest(14);
      const download = useDownloadPayoutRequestPdf();
      mounted = Boolean(list && detail && create && approve && deny && cancel && download);
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider initialSession={null} queryClient={client}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    expect(mounted).toBe(true);
    expect(calls).toHaveLength(0);

    act(() => {
      root.unmount();
    });
  });
});
