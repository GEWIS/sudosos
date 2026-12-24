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
  getAllUsersQueryKey,
  getBalanceIdQueryKey,
  getBalancesQueryKey,
  getIndividualUserQueryKey,
  getSinglePayoutRequestQueryKey,
  getSingleTransferQueryKey,
  getTransferAggregateQueryKey,
  getTransferSummaryQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersPaymentRequestsQueryKey,
  getUsersPayoutRequestsQueryKey,
  getUsersProcessingDepositsQueryKey,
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
  ownOpenPayoutRequestOptions,
  ownPayoutRequestsOptions,
  PAYOUT_REQUESTS_PAGE_SIZE,
  payoutRequestDetailOptions,
  payoutRequestsListOptions,
  useApprovePayoutRequest,
  useCancelPayoutRequest,
  useCreatePayoutRequest,
  useDenyPayoutRequest,
  useDownloadPayoutRequestPdf,
  usePayoutPdf,
  usePayoutRequest,
  usePayoutRequestsList,
} from './payout-requests';

const draft: PayoutRequestRequest = {
  forId: 7,
  bankAccountName: 'B. van den Berg',
  bankAccountNumber: 'NL22ABNA0528195913',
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

describe('own payout requests', () => {
  const waiting = { id: 14, status: 'CREATED' };

  it('reads one page of the own list from the path of the user', async () => {
    const calls = stubFetch(() => Response.json({ _pagination: { take: 20, skip: 20, count: 21 }, records: [waiting] }));
    const options = ownPayoutRequestsOptions(7, { page: 2 });
    expect(options.staleTime).toBe(0);

    await createSudososQueryClient().fetchQuery(options);

    expect(calls[0]!.url.pathname).toBe('/users/7/payout-requests');
    expect(calls[0]!.url.search).toBe('?take=20&skip=20');
  });

  it.each([
    ['the waiting request', [waiting], waiting],
    ['null when nothing waits', [], null],
  ])('asks for a single waiting request and gives %s', async (_, records, expected) => {
    const calls = stubFetch(() => Response.json({ _pagination: { take: 1, skip: 0, count: records.length }, records }));
    const { select, ...options } = ownOpenPayoutRequestOptions(7);
    expect(options.staleTime).toBe(0);

    const page = await createSudososQueryClient().fetchQuery(options);

    expect(calls[0]!.url.searchParams.getAll('status')).toEqual(['CREATED']);
    expect(calls[0]!.url.searchParams.get('take')).toBe('1');
    expect(select(page)).toEqual(expected);
  });
});

describe('payout requests mutations and invalidation', () => {
  function seedKeys(client: QueryClient) {
    const keys = {
      list: getAllPayoutRequestsQueryKey({ query: { take: 20, skip: 0 } }),
      detail: getSinglePayoutRequestQueryKey({ path: { id: 14 } }),
      ownList: getUsersPayoutRequestsQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } }),
      user: getIndividualUserQueryKey({ path: { id: 7 } }),
      users: getAllUsersQueryKey(),
      deposits: getUsersProcessingDepositsQueryKey({ path: { id: 7 } }),
      paymentRequests: getUsersPaymentRequestsQueryKey({ path: { id: 7 } }),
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

  function accountKeys(keys: ReturnType<typeof seedKeys>) {
    return [keys.list, keys.detail, keys.ownList, keys.user, keys.users, keys.userBalance, keys.ownBalance];
  }

  function expectInvalidated(client: QueryClient, keys: QueryKey[], expected: boolean) {
    for (const key of keys) expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(expected);
  }

  it('refreshes the requests, the account, the balance and the payments that a create cancels', async () => {
    const calls = stubFetch(() => Response.json({ id: 14 }, { status: 201 }));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await mutate(client, createPayoutRequestOptions(client), { body: draft });

    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/payout-requests');
    expectInvalidated(client, [...accountKeys(keys), keys.deposits, keys.paymentRequests], true);
    expectInvalidated(client, [keys.unrelated], false);
  });

  it.each([
    [409, 'OPEN_REQUEST_EXISTS', true],
    [409, 'DEPOSIT_PENDING', true],
    [500, 'INTERNAL_SERVER_ERROR', true],
    [400, 'VALIDATION_ERROR', false],
  ])('after a create fails with %i %s, refreshes: %s', async (status, code, refreshed) => {
    const calls = stubFetch(() => errorResponse(status, code));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await expect(mutate(client, createPayoutRequestOptions(client), { body: draft })).rejects.toBeInstanceOf(ApiError);

    expect(calls).toHaveLength(1);
    expectInvalidated(client, accountKeys(keys), refreshed);
  });

  it('refreshes after a create whose answer was lost, without sending it again', async () => {
    const send = vi.fn(async () => Promise.reject(new TypeError('Failed to fetch')));
    vi.stubGlobal('fetch', send);
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await expect(mutate(client, createPayoutRequestOptions(client), { body: draft })).rejects.toMatchObject({ status: 0 });

    expect(send).toHaveBeenCalledOnce();
    expectInvalidated(client, accountKeys(keys), true);
  });

  it('invalidates payout, balance, ledger, and transfer keys on approve', async () => {
    const calls = stubFetch(() => Response.json({ id: 14, status: 'APPROVED' }));
    const client = createSudososQueryClient();
    const keys = seedKeys(client);

    await mutate(client, approvePayoutRequestOptions(client, 14), { body: { amount: { amount: 2500, currency: 'EUR', precision: 2 } } });

    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/payout-requests/14/approve');
    const expectedInvalidated = [
      keys.list,
      keys.detail,
      keys.ownList,
      keys.user,
      keys.users,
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

    await expect(mutate(client, approvePayoutRequestOptions(client, 14), { body: { amount: { amount: 2500, currency: 'EUR', precision: 2 } } })).rejects.toBeInstanceOf(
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

    await expect(mutate(client, approvePayoutRequestOptions(client, 14), { body: { amount: { amount: 2500, currency: 'EUR', precision: 2 } } })).rejects.toBeInstanceOf(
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
    expectInvalidated(client, accountKeys(keys), true);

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
    expectInvalidated(client, accountKeys(keys), true);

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

  it('saves the PDF once per press, frees the previous file and reports a refusal', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const calls = stubFetch(() => (calls.length < 3 ? pdfResponse() : errorResponse(409, 'PAYOUT_REQUEST_NOT_APPROVED')));
    let files = 0;
    const create = vi.spyOn(URL, 'createObjectURL').mockImplementation(() => `blob:payout-${(files += 1)}`);
    const revoke = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    const saved: string[] = [];
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      saved.push(this.download);
    });
    const root = createRoot(document.createElement('div'));
    let pdf!: ReturnType<typeof usePayoutPdf>;
    function Probe() {
      pdf = usePayoutPdf();
      return null;
    }
    await act(async () =>
      root.render(
        <SudososApiProvider initialSession={null} queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      ),
    );

    await act(async () => {
      await Promise.all([pdf.download(14), pdf.download(14)]);
    });
    expect(saved).toEqual(['payout-request-14.pdf']);
    await act(() => pdf.download(14));
    expect(create).toHaveBeenCalledTimes(2);
    expect(revoke).toHaveBeenCalledWith('blob:payout-1');
    expect(pdf).toMatchObject({ pending: false, error: null });
    await act(() => pdf.download(14));
    expect(pdf).toMatchObject({ pending: false, error: 'notApproved' });
    act(() => root.unmount());
  });
});
