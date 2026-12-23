// @vitest-environment happy-dom
import { QueryObserver, type QueryClient, type QueryKey } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  calculateFinesQueryKey,
  calculateTotalBalancesQueryKey,
  getAllAuditLogEntriesQueryKey,
  getAllBalanceQueryKey,
  getAllPaymentRequestsQueryKey,
  getAllProductsQueryKey,
  getAllTransfersQueryKey,
  getBalanceIdQueryKey,
  getBalancesQueryKey,
  getFineReportQueryKey,
  getSinglePaymentRequestQueryKey,
  getSingleTransferQueryKey,
  getTransferAggregateQueryKey,
  getTransferSummaryQueryKey,
  getUsersFinancialMutationsQueryKey,
  getUsersPaymentRequestsQueryKey,
  getUsersTransfersQueryKey,
  returnAllFineHandoutEventsQueryKey,
  returnSingleFineHandoutEventQueryKey,
} from '../generated/@tanstack/react-query.gen';
import { ApiError } from '../http';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import {
  cancelPaymentRequestOptions,
  createPaymentRequestOptions,
  isPaymentRequestOutcomeUnknown,
  markPaymentRequestPaidOptions,
  PAYMENT_REQUESTS_PAGE_SIZE,
  paymentRequestDetailOptions,
  paymentRequestFailure,
  paymentRequestsListOptions,
  useCancelPaymentRequest,
  useCreatePaymentRequest,
  useMarkPaymentRequestPaid,
  usePaymentRequest,
  usePaymentRequests,
} from './payment-requests';

const UUID = '3f2b8c1e-9a4d-4c2b-8f6e-1a2b3c4d5e6f';
const OTHER_UUID = '7a1d9e2c-5b3f-4e8a-9c7d-6f5e4d3c2b1a';

const draft = {
  forId: 7,
  amount: { amount: 18420, currency: 'EUR', precision: 2 },
  expiresAt: '2027-01-06T22:59:00.000Z',
};

function stubFetch(handler: () => Response) {
  const calls: Array<{ method: string; url: URL; body: string }> = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      calls.push({
        method: request.method,
        url: new URL(request.url),
        body: await request.clone().text(),
      });
      return handler();
    }),
  );
  return calls;
}

function errorResponse(status: number, code: string) {
  return Response.json({ code, message: `${code} message` }, { status });
}

function expressNotFound() {
  return new Response('<!DOCTYPE html><pre>Cannot GET /payment-requests</pre>', {
    status: 404,
    headers: { 'Content-Type': 'text/html' },
  });
}

function mutate<TResult = unknown>(
  client: QueryClient,
  options: object,
  variables: unknown,
): Promise<TResult> {
  return client
    .getMutationCache()
    .build(client, options as never)
    .execute(variables as never) as Promise<TResult>;
}

async function failureOf(request: Promise<unknown>) {
  const error = await request.then(
    () => null,
    (reason: unknown) => reason,
  );
  return paymentRequestFailure(error);
}

function seed(client: QueryClient) {
  const keys = {
    list: getAllPaymentRequestsQueryKey({ query: { take: 20, skip: 0 } }),
    filteredList: getAllPaymentRequestsQueryKey({ query: { take: 20, skip: 0, forId: 7 } }),
    detail: getSinglePaymentRequestQueryKey({ path: { id: UUID } }),
    otherDetail: getSinglePaymentRequestQueryKey({ path: { id: OTHER_UUID } }),
    auditLog: getAllAuditLogEntriesQueryKey(),
    userBalance: getBalanceIdQueryKey({ path: { id: 7 } }),
    ownBalance: getBalancesQueryKey(),
    allBalances: getAllBalanceQueryKey(),
    totalBalances: calculateTotalBalancesQueryKey({ query: { date: '2026-03-01' } }),
    ledger: getUsersFinancialMutationsQueryKey({ path: { id: 7 } }),
    userTransfers: getUsersTransfersQueryKey({ path: { id: 7 } }),
    userPaymentRequests: getUsersPaymentRequestsQueryKey({ path: { id: 7 } }),
    transfers: getAllTransfersQueryKey(),
    singleTransfer: getSingleTransferQueryKey({ path: { id: 9 } }),
    transferSummary: getTransferSummaryQueryKey(),
    transferAggregate: getTransferAggregateQueryKey(),
    fines: calculateFinesQueryKey({ query: { referenceDates: ['2026-03-01'] } }),
    fineEvents: returnAllFineHandoutEventsQueryKey(),
    fineEvent: returnSingleFineHandoutEventQueryKey({ path: { id: 2 } }),
    fineReport: getFineReportQueryKey({
      query: { fromDate: '2026-03-01', tillDate: '2026-03-31' },
    }),
    unrelated: getAllProductsQueryKey(),
  } satisfies Record<string, QueryKey>;
  for (const key of Object.values(keys)) {
    client.setQueryData(key, { seeded: true });
  }
  return keys;
}

function invalidated(client: QueryClient, keys: Record<string, QueryKey>) {
  return Object.entries(keys)
    .filter(([, key]) => client.getQueryState(key)?.isInvalidated)
    .map(([name]) => name)
    .sort();
}

const REQUEST_KEYS = ['auditLog', 'detail', 'filteredList', 'list'];

const PAID_KEYS = [
  ...REQUEST_KEYS,
  'allBalances',
  'fineEvent',
  'fineEvents',
  'fineReport',
  'fines',
  'ledger',
  'ownBalance',
  'singleTransfer',
  'totalBalances',
  'transferAggregate',
  'transferSummary',
  'transfers',
  'userBalance',
  'userPaymentRequests',
  'userTransfers',
].sort();

beforeEach(() => {
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('refetching at expiry', () => {
  const soon = () => new Date(Date.now() + 60_000).toISOString();

  function interval(options: { refetchInterval: (query: never) => number | false }, data: unknown) {
    return options.refetchInterval({ state: { data } } as never);
  }

  it('refetches a pending detail once its expiry passes', () => {
    const options = paymentRequestDetailOptions('a');
    const wait = interval(options, { status: 'PENDING', expiresAt: soon() });
    expect(wait).toBeGreaterThan(59_000);
    expect(wait).toBeLessThan(62_000);
    expect(interval(options, { status: 'PAID', expiresAt: soon() })).toBe(false);
    expect(interval(options, undefined)).toBe(false);
  });

  it('refetches the list at the earliest pending expiry and backs off when the server disagrees', () => {
    const options = paymentRequestsListOptions();
    const later = new Date(Date.now() + 3_600_000).toISOString();
    const records = [
      { status: 'PENDING', expiresAt: later },
      { status: 'PENDING', expiresAt: soon() },
    ];
    expect(interval(options, { records })).toBeLessThan(62_000);
    expect(
      interval(options, { records: [{ status: 'PENDING', expiresAt: '2020-01-01T00:00:00Z' }] }),
    ).toBe(30_000);
    expect(interval(options, { records: [] })).toBe(false);
  });
});

describe('payment requests queries', () => {
  it('never serves money from cache and does not retry', () => {
    for (const options of [paymentRequestsListOptions(), paymentRequestDetailOptions(UUID)]) {
      expect(options.staleTime).toBe(0);
      expect(options.refetchOnWindowFocus).toBe(true);
      expect(options.retry).toBe(false);
    }
  });

  it('sends every filter to GET /payment-requests', async () => {
    const calls = stubFetch(() => Response.json({ records: [] }));

    await createSudososQueryClient().fetchQuery(
      paymentRequestsListOptions({
        status: ['PENDING'],
        forId: 7,
        createdById: 3,
        fromDate: '2026-03-01T00:00:00.000Z',
        tillDate: '2026-03-13T00:00:00.000Z',
        take: 5,
        skip: 10,
      }),
    );

    expect(calls[0]!.url.pathname).toBe('/payment-requests');
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      status: 'PENDING',
      forId: '7',
      createdById: '3',
      fromDate: '2026-03-01T00:00:00.000Z',
      tillDate: '2026-03-13T00:00:00.000Z',
      take: '5',
      skip: '10',
    });
  });

  it('omits undefined filters and defaults to the first page', async () => {
    const calls = stubFetch(() => Response.json({ records: [] }));

    await createSudososQueryClient().fetchQuery(
      paymentRequestsListOptions({ status: undefined, forId: undefined }),
    );

    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      take: String(PAYMENT_REQUESTS_PAGE_SIZE),
      skip: '0',
    });
  });

  it('fetches GET /payment-requests/{uuid} for the detail', async () => {
    const calls = stubFetch(() => Response.json({ uuid: UUID, status: 'PENDING' }));

    const result = await createSudososQueryClient().fetchQuery(paymentRequestDetailOptions(UUID));

    expect(result.uuid).toBe(UUID);
    expect(calls[0]!.url.pathname).toBe(`/payment-requests/${UUID}`);
  });
});

describe('payment requests failures', () => {
  it.each([
    'INVALID_FILTER',
    'BENEFICIARY_NOT_FOUND',
    'INVALID_EXPIRES_AT',
    'INVALID_BENEFICIARY',
    'PAYMENT_REQUEST_NOT_FOUND',
    'INVALID_STATE_TRANSITION',
    'REASON_REQUIRED',
    'PAYMENT_IN_PROGRESS',
  ])('keeps the code and server message of %s', async (code) => {
    stubFetch(() => errorResponse(400, code));

    expect(
      await failureOf(createSudososQueryClient().fetchQuery(paymentRequestDetailOptions(UUID))),
    ).toEqual({ kind: 'code', code, message: `${code} message` });
  });

  it('reads body validator errors', async () => {
    stubFetch(() =>
      Response.json({ valid: false, errors: ['forId: required', 'amount: required'] }, {
        status: 400,
      }),
    );
    const client = createSudososQueryClient();

    expect(
      await failureOf(mutate(client, createPaymentRequestOptions(client), { body: draft })),
    ).toEqual({ kind: 'validation', errors: ['forId: required', 'amount: required'] });
  });

  it('treats a 404 without a JSON body as Stripe being off', async () => {
    stubFetch(expressNotFound);

    expect(
      await failureOf(createSudososQueryClient().fetchQuery(paymentRequestsListOptions())),
    ).toEqual({ kind: 'not-enabled' });
  });

  it.each([
    [403, 'forbidden'],
    [500, 'server'],
    [503, 'maintenance'],
    [404, 'unknown'],
  ])('keeps a %i distinct', async (status, kind) => {
    stubFetch(() => Response.json({ message: 'nope' }, { status }));

    expect(
      await failureOf(createSudososQueryClient().fetchQuery(paymentRequestsListOptions())),
    ).toEqual({ kind });
  });

  it('treats a non-API error as unknown', () => {
    expect(paymentRequestFailure(new TypeError('offline'))).toEqual({ kind: 'unknown' });
  });
});

describe('payment requests mutations', () => {
  it('creates, returns emailSent and invalidates lists without caching the response', async () => {
    const calls = stubFetch(() =>
      Response.json({ uuid: UUID, emailSent: false }, { status: 201 }),
    );
    const client = createSudososQueryClient();
    const keys = seed(client);

    const result = await mutate<{ emailSent: boolean }>(
      client,
      createPaymentRequestOptions(client),
      { body: draft },
    );

    expect(result.emailSent).toBe(false);
    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe('/payment-requests');
    expect(JSON.parse(calls[0]!.body)).toEqual(draft);
    expect(invalidated(client, keys)).toEqual(REQUEST_KEYS);
    expect(client.getQueryData(keys.detail)).toEqual({ seeded: true });
  });

  it('cancels and invalidates lists and that detail only', async () => {
    const calls = stubFetch(() => Response.json({ uuid: UUID, status: 'CANCELLED' }));
    const client = createSudososQueryClient();
    const keys = seed(client);

    await mutate(client, cancelPaymentRequestOptions(client, UUID), {});

    expect(calls[0]!.method).toBe('POST');
    expect(calls[0]!.url.pathname).toBe(`/payment-requests/${UUID}/cancel`);
    expect(invalidated(client, keys)).toEqual(REQUEST_KEYS);
    expect(client.getQueryData(keys.detail)).toEqual({ seeded: true });
  });

  it('marks paid and invalidates every money key it touches', async () => {
    const calls = stubFetch(() => Response.json({ uuid: UUID, status: 'PAID' }));
    const client = createSudososQueryClient();
    const keys = seed(client);

    await mutate(client, markPaymentRequestPaidOptions(client, UUID), {
      body: { reason: 'Bank transfer' },
    });

    expect(calls[0]!.url.pathname).toBe(`/payment-requests/${UUID}/mark-fulfilled`);
    expect(JSON.parse(calls[0]!.body)).toEqual({ reason: 'Bank transfer' });
    expect(invalidated(client, keys)).toEqual(PAID_KEYS);
    expect(client.getQueryData(keys.detail)).toEqual({ seeded: true });
  });

  const actions = [
    {
      name: 'cancel',
      options: (client: QueryClient) => cancelPaymentRequestOptions(client, UUID),
      successKeys: REQUEST_KEYS,
      settledKeys: ['detail', 'filteredList', 'list'],
    },
    {
      name: 'mark paid',
      options: (client: QueryClient) => markPaymentRequestPaidOptions(client, UUID),
      successKeys: PAID_KEYS,
      settledKeys: PAID_KEYS.filter((key) => key !== 'auditLog'),
    },
  ];

  describe.each(actions)('$name', ({ options, successKeys, settledKeys }) => {
    async function refused(response: () => Response) {
      stubFetch(response);
      const client = createSudososQueryClient();
      const keys = seed(client);
      const failure = await failureOf(mutate(client, options(client), {}));
      return { failure, keys: invalidated(client, keys) };
    }

    it('refreshes what the settlement changed when the request is no longer pending', async () => {
      const { failure, keys } = await refused(() => errorResponse(409, 'INVALID_STATE_TRANSITION'));

      expect(failure).toMatchObject({ code: 'INVALID_STATE_TRANSITION' });
      expect(keys).toEqual(settledKeys);
    });

    it('refreshes the detail while a payment is processing', async () => {
      const { failure, keys } = await refused(() => errorResponse(409, 'PAYMENT_IN_PROGRESS'));

      expect(failure).toMatchObject({ code: 'PAYMENT_IN_PROGRESS' });
      expect(keys).toEqual(['detail']);
    });

    it('refreshes list and detail when the request is gone', async () => {
      const { keys } = await refused(() => errorResponse(404, 'PAYMENT_REQUEST_NOT_FOUND'));

      expect(keys).toEqual(['detail', 'filteredList', 'list']);
    });

    it('refreshes as on success after a 500', async () => {
      const { keys } = await refused(() => errorResponse(500, 'INTERNAL'));

      expect(keys).toEqual(successKeys);
    });

    it('refreshes as on success when the response is lost', async () => {
      const { keys } = await refused(() => {
        throw new TypeError('Failed to fetch');
      });

      expect(keys).toEqual(successKeys);
    });

    it('invalidates nothing on a definite refusal', async () => {
      const { keys } = await refused(() => errorResponse(403, 'FORBIDDEN'));

      expect(keys).toEqual([]);
    });
  });

  describe('create with an unknown outcome', () => {
    it.each([
      ['a 500', () => errorResponse(500, 'INTERNAL')],
      [
        'a lost response',
        (): Response => {
          throw new TypeError('Failed to fetch');
        },
      ],
    ])('refreshes the lists after %s', async (_name, response) => {
      stubFetch(response);
      const client = createSudososQueryClient();
      const keys = seed(client);

      await expect(
        mutate(client, createPaymentRequestOptions(client), { body: draft }),
      ).rejects.toBeInstanceOf(ApiError);
      expect(invalidated(client, keys)).toEqual(['auditLog', 'filteredList', 'list']);
    });

    it('invalidates nothing on a definite refusal', async () => {
      stubFetch(() => errorResponse(400, 'INVALID_EXPIRES_AT'));
      const client = createSudososQueryClient();
      const keys = seed(client);

      await expect(
        mutate(client, createPaymentRequestOptions(client), { body: draft }),
      ).rejects.toBeInstanceOf(ApiError);
      expect(invalidated(client, keys)).toEqual([]);
    });
  });

  it('resolves create without waiting for the list to refetch', async () => {
    stubFetch(() => Response.json({ uuid: UUID, emailSent: true }, { status: 201 }));
    const client = createSudososQueryClient();
    const queryKey = getAllPaymentRequestsQueryKey({ query: { take: 20, skip: 0 } });
    client.setQueryData(queryKey, { records: [] });
    const refetch = vi.fn(() => new Promise<never>(() => {}));
    const unsubscribe = new QueryObserver(client, {
      queryKey,
      queryFn: refetch,
      staleTime: Infinity,
    }).subscribe(() => {});

    await expect(
      mutate(client, createPaymentRequestOptions(client), { body: draft }),
    ).resolves.toMatchObject({ emailSent: true });
    expect(refetch).toHaveBeenCalled();
    unsubscribe();
  });

  it.each([
    [new TypeError('offline'), true],
    [new ApiError(0, 'offline'), true],
    [new ApiError(200, 'unreadable'), true],
    [new ApiError(500, 'boom'), true],
    [new ApiError(503, 'maintenance'), true],
    [new ApiError(400, 'no'), false],
    [new ApiError(409, 'no'), false],
  ])('knows whether the outcome of %s is unknown', (error, unknown) => {
    expect(isPaymentRequestOutcomeUnknown(error)).toBe(unknown);
  });
});

describe('payment requests hooks', () => {
  it('mounts without firing disabled queries', () => {
    const calls = stubFetch(() => Response.json({}));
    const root = createRoot(document.createElement('div'));
    let mounted = false;

    function Probe() {
      const list = usePaymentRequests({}, false);
      const detail = usePaymentRequest(UUID, false);
      const create = useCreatePaymentRequest();
      const cancel = useCancelPaymentRequest(UUID);
      const markPaid = useMarkPaymentRequestPaid(UUID);
      mounted = Boolean(list && detail && create && cancel && markPaid);
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider initialSession={null} queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    expect(mounted).toBe(true);
    expect(calls).toHaveLength(0);
    act(() => root.unmount());
  });
});
