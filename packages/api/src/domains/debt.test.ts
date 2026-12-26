import type { QueryClient, QueryKey } from '@tanstack/react-query';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import { pingQueryKey } from '../generated/@tanstack/react-query.gen';
import type { BalanceResponse, FineResponse, UserToFineResponse } from '../generated/types.gen';
import { ApiError } from '../http';
import { createSudososQueryClient } from '../query-client';
import {
  cancelDebtReportOptions,
  runAdministrativeCostsOptions,
  createWriteOffOptions,
  DEBT_CANDIDATES_PAGE_SIZE,
  debtorsOptions,
  debtReportOptions,
  debtReportPreviewOptions,
  debtReportsOptions,
  deleteFineOptions,
  deleteFineRoundOptions,
  downloadDebtPdfOptions,
  fineRoundCandidatesOptions,
  handOutFineRoundOptions,
  administrativeCostCandidatesOptions,
  deleteAdministrativeCostOptions,
  sendDebtRemindersOptions,
  sendFineWarningsOptions,
  storeDebtReportOptions,
  updateDebtReportReferenceOptions,
  notifyInactiveUsersOptions,
} from './debt';

const PREVIOUS = '2026-03-01T10:00:00.000Z';

interface Call {
  method: string;
  url: URL;
  body: unknown;
}

function stubFetch(handler: (call: Call) => Response) {
  const calls: Call[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (request: Request) => {
      const text = await request.clone().text();
      const call = {
        method: request.method,
        url: new URL(request.url),
        body: text ? (JSON.parse(text) as unknown) : undefined,
      };
      calls.push(call);
      return handler(call);
    }),
  );
  return calls;
}

function euros(amount: number) {
  return { amount, currency: 'EUR', precision: 2 };
}

function balance(id: number, amount: number): BalanceResponse {
  return {
    id,
    firstName: `User ${id}`,
    lastName: 'Test',
    type: 'MEMBER',
    active: true,
    deleted: false,
    date: PREVIOUS,
    amount: euros(amount),
    nrFines: 0,
  };
}

function eligible(id: number, amounts: number[]): UserToFineResponse {
  return {
    id,
    fineAmount: euros(100),
    balances: amounts.map((amount) => balance(id, amount)),
  };
}

function page<T>(url: URL, records: readonly T[]) {
  const skip = Number(url.searchParams.get('skip'));
  const take = Number(url.searchParams.get('take'));
  return {
    _pagination: { take, skip, count: records.length },
    records: records.slice(skip, skip + take),
  };
}

function fine(id: number, userId: number): FineResponse {
  return {
    id,
    amount: euros(100),
    user: { id: userId, firstName: 'User', lastName: String(userId) },
    reported: false,
  };
}

function round(userIds: number[]) {
  return {
    id: 9,
    referenceDate: PREVIOUS,
    createdBy: { id: 1, firstName: 'Ada', lastName: 'Admin' },
    count: userIds.length,
    totalAmount: euros(userIds.length * 100),
    reported: false,
    fines: userIds.map((userId, index) => fine(index + 1, userId)),
  };
}

function errorResponse(status: number, code: string) {
  return Response.json({ code, message: code }, { status });
}

function mutate<TVariables, TResult>(
  client: QueryClient,
  options: { mutationFn: (variables: TVariables) => Promise<TResult> },
  variables: TVariables,
): Promise<TResult> {
  return client
    .getMutationCache()
    .build(client, options as never)
    .execute(variables as never) as Promise<TResult>;
}

function seed(client: QueryClient, ids: readonly string[]) {
  for (const id of ids) client.setQueryData([{ _id: id }] as QueryKey, {});
}

function staleIds(client: QueryClient): string[] {
  return client
    .getQueryCache()
    .getAll()
    .filter((query) => query.state.isInvalidated)
    .map((query) => (query.queryKey[0] as { _id: string })._id)
    .sort();
}

beforeEach(() => {
  configureApiClient({ baseUrl: 'http://api.test' });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('debt queries', () => {
  it('loads everyone below zero on every page', async () => {
    const debtors = Array.from({ length: 501 }, (_, index) => balance(index + 1, -100));
    const calls = stubFetch(({ url }) => Response.json(page(url, debtors)));
    const options = debtorsOptions({ userTypes: ['MEMBER'], hasFine: true, active: false });
    const result = await createSudososQueryClient().fetchQuery(options);

    expect(result).toHaveLength(501);
    expect(calls.map(({ url }) => url.searchParams.get('skip'))).toEqual(['0', '500']);
    expect(calls[0]!.url.pathname).toBe('/balances/all');
    expect(Object.fromEntries(calls[0]!.url.searchParams)).toEqual({
      take: '500',
      skip: '0',
      maxBalance: '-1',
      userTypes: 'MEMBER',
      hasFine: 'true',
      active: 'false',
      orderBy: 'amount',
      orderDirection: 'ASC',
    });
    expect(options.staleTime).toBe(0);
    expect(options.refetchOnWindowFocus).toBe(true);
  });

  it('reads every page of both lists and warns only people who were not in debt before', async () => {
    const both = Array.from({ length: 60 }, (_, index) => eligible(index + 1, [-1000, -1100]));
    const now = [...both.map(({ id }) => eligible(id, [-1100])), eligible(70, [-600])];
    const calls = stubFetch(({ url }) => {
      if (url.pathname === '/balances/all') return Response.json(page(url, [balance(70, 850)]));
      const dates = url.searchParams.getAll('referenceDates');
      return Response.json(page<UserToFineResponse>(url, dates.length === 2 ? both : now));
    });

    const result = await createSudososQueryClient().fetchQuery(
      fineRoundCandidatesOptions({
        previousDate: PREVIOUS,
        measurementDate: null,
        userTypes: ['MEMBER', 'LOCAL_USER'],
        canReadBalances: true,
      }),
    );

    expect(result.fined).toHaveLength(60);
    expect(result.fined[0]).toMatchObject({
      previousBalance: { amount: -1000 },
      currentBalance: { amount: -1100 },
    });
    expect(result.warned).toEqual([
      expect.objectContaining({
        id: 70,
        previousBalance: euros(850),
        currentBalance: euros(-600),
      }),
    ]);
    const eligibleCalls = calls.filter(({ url }) => url.pathname === '/fines/eligible');
    expect(eligibleCalls).toHaveLength(4);
    for (const { url } of eligibleCalls) {
      expect(url.searchParams.get('take')).toBe(String(DEBT_CANDIDATES_PAGE_SIZE));
      expect(url.searchParams.get('active')).toBe('true');
      expect(url.searchParams.getAll('userTypes')).toEqual(['MEMBER', 'LOCAL_USER']);
    }
    const twoDates = eligibleCalls.find(
      ({ url }) => url.searchParams.getAll('referenceDates').length === 2,
    );
    expect(twoDates!.url.searchParams.getAll('referenceDates')[0]).toBe(PREVIOUS);
  });

  it('measures on an earlier moment, but leaves out who paid since', async () => {
    const measured = '2026-03-05T10:00:00.000Z';
    const calls = stubFetch(({ url }) => {
      const dates = url.searchParams.getAll('referenceDates');
      return Response.json(
        page(
          url,
          dates.length === 3
            ? [eligible(1, [-700, -900, -500])]
            : [eligible(1, [-900, -500]), eligible(2, [-600, -650])],
        ),
      );
    });
    const result = await createSudososQueryClient().fetchQuery(
      fineRoundCandidatesOptions({
        previousDate: PREVIOUS,
        measurementDate: measured,
        userTypes: ['MEMBER'],
        canReadBalances: false,
      }),
    );
    const asked = calls.map(({ url }) => url.searchParams.getAll('referenceDates'));
    const now = asked[0]!.at(-1);
    expect(asked).toEqual([
      [measured, now],
      [PREVIOUS, measured, now],
    ]);
    expect(Date.parse(now!)).toBeGreaterThan(Date.now() - 60_000);
    expect(result.fined).toMatchObject([
      { id: 1, previousBalance: { amount: -700 }, currentBalance: { amount: -900 } },
    ]);
    expect(result.warned).toMatchObject([{ id: 2, currentBalance: { amount: -600 } }]);
  });

  it('does not read the balance list without permission', async () => {
    const calls = stubFetch(({ url }) =>
      Response.json(
        page(
          url,
          url.searchParams.getAll('referenceDates').length === 2 ? [] : [eligible(3, [-600])],
        ),
      ),
    );
    const result = await createSudososQueryClient().fetchQuery(
      fineRoundCandidatesOptions({
        previousDate: PREVIOUS,
        measurementDate: null,
        userTypes: ['MEMBER'],
        canReadBalances: false,
      }),
    );
    expect(result.warned[0]!.previousBalance).toBeNull();
    expect(calls.every(({ url }) => url.pathname === '/fines/eligible')).toBe(true);
  });

  it('collects every page of administrative cost candidates with the configured fee', async () => {
    const users = Array.from({ length: 51 }, (_, index) => ({
      id: index + 1,
      firstName: 'Idle',
      lastName: String(index),
    }));
    const calls = stubFetch(({ url }) =>
      Response.json({ ...page(url, users), administrativeCostValue: euros(1000) }),
    );
    const result = await createSudososQueryClient().fetchQuery(
      administrativeCostCandidatesOptions('handout'),
    );
    expect(result.users).toHaveLength(51);
    expect(result.fee).toEqual(euros(1000));
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url.searchParams.get('notification')).toBe('false');
  });
});

describe('handing out a fine round', () => {
  const variables = { fineUserIds: [1, 2, 2], warnUserIds: [3, 3], previousDate: PREVIOUS };

  it('fines first, then warns, without duplicates, and counts the skipped people', async () => {
    const calls = stubFetch(({ url }) =>
      url.pathname === '/fines/handouts'
        ? Response.json(round([1]), { status: 201 })
        : new Response(null, { status: 204 }),
    );
    const client = createSudososQueryClient();
    seed(client, ['returnAllFineHandoutEvents', 'getAllBalance', 'getAllProducts']);

    const result = await mutate(client, handOutFineRoundOptions(client), variables);

    expect(calls.map(({ url }) => url.pathname)).toEqual(['/fines/handouts', '/fines/notify']);
    expect(calls[0]!.body).toEqual({ userIds: [1, 2], referenceDate: PREVIOUS });
    expect(calls[1]!.body).toMatchObject({ userIds: [3] });
    expect(result).toMatchObject({ skippedCount: 1, warningsFailed: false });
    expect(staleIds(client)).toEqual(['getAllBalance', 'returnAllFineHandoutEvents']);
  });

  it('records a round without fines and sends no empty warning request', async () => {
    const calls = stubFetch(() => Response.json(round([]), { status: 201 }));
    const client = createSudososQueryClient();
    await mutate(client, handOutFineRoundOptions(client), {
      ...variables,
      fineUserIds: [],
      warnUserIds: [],
    });
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject({ userIds: [] });
  });

  it('sends no warnings when the handout fails', async () => {
    const calls = stubFetch(() => errorResponse(500, 'INTERNAL_SERVER_ERROR'));
    const client = createSudososQueryClient();
    await expect(mutate(client, handOutFineRoundOptions(client), variables)).rejects.toBeInstanceOf(
      ApiError,
    );
    expect(calls).toHaveLength(1);
  });

  it('refreshes rounds, candidates and money queries when the period was already handed out', async () => {
    stubFetch(() => errorResponse(409, 'FINES_ALREADY_HANDED_OUT'));
    const client = createSudososQueryClient();
    seed(client, ['returnAllFineHandoutEvents', 'calculateFines', 'getAllBalance']);
    await expect(mutate(client, handOutFineRoundOptions(client), variables)).rejects.toThrow();
    expect(staleIds(client)).toEqual([
      'calculateFines',
      'getAllBalance',
      'returnAllFineHandoutEvents',
    ]);
  });

  it('refreshes rounds and candidates on validation 400 errors', async () => {
    stubFetch(() => errorResponse(400, 'INVALID_FILTER'));
    const handoutClient = createSudososQueryClient();
    seed(handoutClient, ['returnAllFineHandoutEvents', 'calculateFines', 'getAllBalance']);
    await expect(
      mutate(handoutClient, handOutFineRoundOptions(handoutClient), variables),
    ).rejects.toThrow();
    expect(staleIds(handoutClient)).toEqual(['calculateFines', 'returnAllFineHandoutEvents']);

    const warnClient = createSudososQueryClient();
    seed(warnClient, ['calculateFines', 'getAllBalance']);
    await expect(
      mutate(warnClient, sendFineWarningsOptions(warnClient), { userIds: [3] }),
    ).rejects.toThrow();
    expect(staleIds(warnClient)).toEqual(['calculateFines']);
  });

  it('checks rounds and money queries again when the connection was lost', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const client = createSudososQueryClient();
    seed(client, ['returnAllFineHandoutEvents', 'getAllBalance']);
    await expect(mutate(client, handOutFineRoundOptions(client), variables)).rejects.toMatchObject({
      status: 0,
    });
    expect(staleIds(client)).toEqual(['getAllBalance', 'returnAllFineHandoutEvents']);
  });

  it('keeps the round when only the warnings fail, and invalidates ping on 503', async () => {
    stubFetch(({ url }) =>
      url.pathname === '/fines/handouts'
        ? Response.json(round([1, 2]), { status: 201 })
        : errorResponse(503, 'MAINTENANCE_MODE'),
    );
    const client = createSudososQueryClient();
    client.setQueryData(pingQueryKey(), { maintenanceMode: false });
    await expect(mutate(client, handOutFineRoundOptions(client), variables)).resolves.toMatchObject(
      { skippedCount: 0, warningsFailed: true },
    );
    expect(client.getQueryState(pingQueryKey())?.isInvalidated).toBe(true);
  });

  it('returns empty results without querying when userTypes is empty', async () => {
    const calls = stubFetch(() => Response.json({}));
    const client = createSudososQueryClient();
    await expect(
      client.fetchQuery(debtorsOptions({ userTypes: [], active: true })),
    ).resolves.toEqual([]);
    await expect(
      client.fetchQuery(
        fineRoundCandidatesOptions({
          previousDate: PREVIOUS,
          measurementDate: null,
          userTypes: [],
          canReadBalances: true,
        }),
      ),
    ).resolves.toMatchObject({ fined: [], warned: [] });
    expect(calls).toHaveLength(0);
  });
});

describe('debt mutations', () => {
  it('removes duplicate ids from reminders and handouts', async () => {
    const calls = stubFetch(({ url }) =>
      url.pathname.endsWith('/handout')
        ? Response.json([], { status: 201 })
        : new Response(null, { status: 204 }),
    );
    const client = createSudososQueryClient();
    await mutate(client, sendDebtRemindersOptions(client), { userIds: [4, 4, 5] });
    await mutate(client, runAdministrativeCostsOptions(client), {
      notificationUserIds: [],
      handoutUserIds: [6, 6],
    });
    expect(calls.map(({ body }) => body)).toEqual([{ userIds: [4, 5] }, { userIds: [6] }]);
  });

  it('hands out before it notifies, and notifies nobody when the handout fails', async () => {
    let refuse = false;
    const calls = stubFetch(({ url }) => {
      if (url.pathname.endsWith('/handout')) {
        return refuse
          ? errorResponse(500, 'INTERNAL_SERVER_ERROR')
          : Response.json([{ id: 9 }], { status: 201 });
      }
      return url.pathname.endsWith('/notify')
        ? new Response(null, { status: 204 })
        : Response.json({ ...page(url, []), administrativeCostValue: euros(1000) });
    });
    const client = createSudososQueryClient();
    const variables = { notificationUserIds: [1, 1], handoutUserIds: [6] };
    await expect(
      mutate(client, runAdministrativeCostsOptions(client), variables),
    ).resolves.toMatchObject({ costs: [{ id: 9 }], notNotifiedIds: [], notificationsFailed: false });
    const writes = () => calls.filter(({ body }) => body !== undefined);
    expect(writes().map(({ url, body }) => [url.pathname.split('/').at(-1), body])).toEqual([
      ['handout', { userIds: [6] }],
      ['notify', { userIds: [1] }],
    ]);

    refuse = true;
    await expect(
      mutate(client, runAdministrativeCostsOptions(client), variables),
    ).rejects.toBeDefined();
    expect(writes()).toHaveLength(3);
  });

  it('keeps the handout when only the notifications fail and preserves the error', async () => {
    stubFetch(({ url }) =>
      url.pathname.endsWith('/handout')
        ? Response.json([{ id: 9 }], { status: 201 })
        : errorResponse(503, 'MAINTENANCE_MODE'),
    );
    const client = createSudososQueryClient();
    client.setQueryData(pingQueryKey(), { maintenanceMode: false });
    const result = await mutate(client, runAdministrativeCostsOptions(client), {
      notificationUserIds: [1],
      handoutUserIds: [6],
    });
    expect(result).toMatchObject({ costs: [{ id: 9 }], notificationsFailed: true });
    expect(result.notificationError).toBeInstanceOf(ApiError);
    expect(client.getQueryState(pingQueryKey())?.isInvalidated).toBe(true);
  });

  it('throws on notification-only failures instead of swallowing them', async () => {
    stubFetch(() => errorResponse(400, 'INVALID_FILTER'));
    const client = createSudososQueryClient();
    seed(client, [
      'getAllInactiveAdministrativeCosts',
      'getInactiveAdministrativeCostsEligibleUsers',
      'getAllBalance',
    ]);
    await expect(
      mutate(client, runAdministrativeCostsOptions(client), {
        notificationUserIds: [1],
        handoutUserIds: [],
      }),
    ).rejects.toMatchObject({ status: 400 });
    expect(staleIds(client)).toEqual([
      'getAllInactiveAdministrativeCosts',
      'getInactiveAdministrativeCostsEligibleUsers',
    ]);
  });

  it('invalidates money queries on unknown-outcome admin cost failures and skips 403', async () => {
    stubFetch(() => {
      throw new TypeError('Failed to fetch');
    });
    const client = createSudososQueryClient();
    seed(client, ['getAllInactiveAdministrativeCosts', 'getAllBalance']);
    await expect(
      mutate(client, runAdministrativeCostsOptions(client), {
        notificationUserIds: [],
        handoutUserIds: [6],
      }),
    ).rejects.toMatchObject({ status: 0 });
    expect(staleIds(client)).toEqual(['getAllBalance', 'getAllInactiveAdministrativeCosts']);

    stubFetch(() => errorResponse(403, 'FORBIDDEN'));
    seed(client, ['getAllInactiveAdministrativeCosts', 'getAllBalance']);
    await expect(
      mutate(client, runAdministrativeCostsOptions(client), {
        notificationUserIds: [],
        handoutUserIds: [6],
      }),
    ).rejects.toMatchObject({ status: 403 });
    expect(staleIds(client)).toEqual([]);
  });

  it('waits for the queued emails before it reports who was missed', async () => {
    vi.useFakeTimers();
    let lists = 0;
    stubFetch(({ url }) => {
      if (url.pathname.endsWith('/notify')) return new Response(null, { status: 204 });
      lists += 1;
      const waiting = lists < 3 ? [{ id: 1, firstName: 'Still', lastName: 'Queued' }] : [];
      return Response.json({ ...page(url, waiting), administrativeCostValue: euros(1000) });
    });
    const client = createSudososQueryClient();
    const result = mutate(client, notifyInactiveUsersOptions(client), { userIds: [1] });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ notNotifiedIds: [] });
    expect(lists).toBe(3);
  });

  it('reports who is still on the notification list afterwards', async () => {
    vi.useFakeTimers();
    stubFetch(({ url }) =>
      url.pathname.endsWith('/notify')
        ? new Response(null, { status: 204 })
        : Response.json({
            ...page(url, [
              { id: 2, firstName: 'Still', lastName: 'Listed' },
              { id: 8, firstName: 'Not', lastName: 'Selected' },
            ]),
            administrativeCostValue: euros(1000),
          }),
    );
    const client = createSudososQueryClient();
    const result = mutate(client, notifyInactiveUsersOptions(client), { userIds: [1, 2] });
    await vi.runAllTimersAsync();
    await expect(result).resolves.toEqual({ notNotifiedIds: [2] });
  });

  it('does not call sent notifications failed when only the check afterwards fails', async () => {
    stubFetch(({ url }) =>
      url.pathname.endsWith('/notify')
        ? new Response(null, { status: 204 })
        : errorResponse(500, 'INTERNAL_SERVER_ERROR'),
    );
    const client = createSudososQueryClient();
    await expect(
      mutate(client, notifyInactiveUsersOptions(client), { userIds: [1] }),
    ).resolves.toEqual({ notNotifiedIds: null });
  });

  it.each([
    ['deleting a fine', deleteFineOptions, { id: 1 }, 'returnSingleFineHandoutEvent'],
    [
      'deleting an administrative cost',
      deleteAdministrativeCostOptions,
      { id: 1 },
      'getAllInactiveAdministrativeCosts',
    ],
  ] as const)('%s refreshes balances and its own list', async (_title, options, variables, own) => {
    stubFetch(() => new Response(null, { status: 204 }));
    const client = createSudososQueryClient();
    const money = ['getAllBalance', 'getBalanceId', 'getUsersFinancialMutations'];
    seed(client, [
      ...money,
      own,
      'getFineReport',
      'getInactiveAdministrativeCostReport',
      'getAllAuditLogEntries',
      'listFineReports',
    ]);
    await mutate(client, options(client), variables);
    expect(staleIds(client)).toEqual(
      [
        ...money,
        own,
        'getFineReport',
        'getInactiveAdministrativeCostReport',
        'getAllAuditLogEntries',
      ].sort(),
    );
  });

  it('refreshes user, write-offs and closed-account queries after a write-off and on 404/409', async () => {
    stubFetch(() => Response.json({ id: 1 }, { status: 201 }));
    const client = createSudososQueryClient();
    seed(client, [
      'getAllWriteOffs',
      'getAllUsers',
      'getIndividualUser',
      'getAllBalance',
      'getAllPayoutRequests',
      'getAllPaymentRequests',
      'getUserAuthenticatorStatus',
      'getAllAuditLogEntries',
    ]);
    await mutate(client, createWriteOffOptions(client), { toId: 3 });
    expect(staleIds(client)).toEqual([
      'getAllAuditLogEntries',
      'getAllBalance',
      'getAllPaymentRequests',
      'getAllPayoutRequests',
      'getAllUsers',
      'getAllWriteOffs',
      'getIndividualUser',
      'getUserAuthenticatorStatus',
    ]);

    stubFetch(() => errorResponse(404, 'USER_NOT_FOUND'));
    const notFoundClient = createSudososQueryClient();
    seed(notFoundClient, ['getAllWriteOffs', 'getAllUsers', 'getAllBalance', 'getAllPayoutRequests']);
    await expect(
      mutate(notFoundClient, createWriteOffOptions(notFoundClient), { toId: 3 }),
    ).rejects.toThrow();
    expect(staleIds(notFoundClient)).toEqual(['getAllBalance', 'getAllUsers', 'getAllWriteOffs']);

    stubFetch(() => errorResponse(409, 'USER_HAS_BALANCE'));
    const conflictClient = createSudososQueryClient();
    seed(conflictClient, ['getAllWriteOffs', 'getAllBalance']);
    await expect(
      mutate(conflictClient, createWriteOffOptions(conflictClient), { toId: 3 }),
    ).rejects.toThrow();
    expect(staleIds(conflictClient)).toEqual(['getAllBalance']);
  });

  it('marks the deleted round stale without refetching it, and refreshes on 404/409', async () => {
    stubFetch(() => new Response(null, { status: 204 }));
    const client = createSudososQueryClient();
    seed(client, ['returnAllFineHandoutEvents', 'returnSingleFineHandoutEvent', 'getAllBalance']);
    await mutate(client, deleteFineRoundOptions(client), { id: 2 });
    expect(staleIds(client)).toEqual([
      'getAllBalance',
      'returnAllFineHandoutEvents',
      'returnSingleFineHandoutEvent',
    ]);

    stubFetch(() => errorResponse(409, 'REPORTED_FINE_HANDOUT'));
    seed(client, ['returnAllFineHandoutEvents', 'returnSingleFineHandoutEvent', 'getAllBalance']);
    await expect(mutate(client, deleteFineRoundOptions(client), { id: 2 })).rejects.toThrow();
    expect(staleIds(client)).toEqual([
      'returnAllFineHandoutEvents',
      'returnSingleFineHandoutEvent',
    ]);
  });
});

describe('debt reports', () => {
  const range = { fromDate: '2025-02-28T23:00:00.000Z', toDate: '2025-03-31T22:00:00.000Z' };
  const fineReport = {
    id: 4,
    ...range,
    reference: 'March fines',
    createdBy: { id: 1, firstName: 'Ada', lastName: 'Admin' },
    count: 3,
    handedOut: euros(1000),
    waived: euros(200),
    waivedCount: 1,
    totalInclVat: euros(800),
    totalExclVat: euros(661),
    vatAmount: euros(139),
    vatPercentage: 21,
  };
  const feeReport = {
    id: 5,
    ...range,
    reference: 'March fees',
    createdBy: fineReport.createdBy,
    count: 2,
    totalAmountInclVat: euros(1400),
    totalAmountExclVat: euros(1157),
    vatAmount: euros(243),
    vatPercentage: 21,
    cancelledAt: '2025-05-01T10:00:00.000Z',
  };

  it('maps both kinds to one shape', async () => {
    stubFetch(({ url }) =>
      Response.json(url.pathname.startsWith('/fines') ? fineReport : feeReport),
    );
    const client = createSudososQueryClient();
    await expect(client.fetchQuery(debtReportOptions('fines', 4))).resolves.toMatchObject({
      totalInclVat: euros(800),
      fines: { handedOut: euros(1000), waived: euros(200), waivedCount: 1 },
      cancelledAt: null,
    });
    const fee = await client.fetchQuery(debtReportOptions('administrativeCosts', 5));
    expect(fee).toMatchObject({
      totalInclVat: euros(1400),
      totalExclVat: euros(1157),
      cancelledAt: feeReport.cancelledAt,
    });
    expect(fee.fines).toBeUndefined();
  });

  it('sends the end of a preview as tillDate and of a stored report as toDate', async () => {
    const calls = stubFetch(() => Response.json(fineReport, { status: 201 }));
    const client = createSudososQueryClient();
    await client.fetchQuery(debtReportPreviewOptions('fines', range));
    await mutate(client, storeDebtReportOptions(client, 'fines'), { ...range, reference: 'x' });
    expect(calls[0]!.url.searchParams.get('tillDate')).toBe(range.toDate);
    expect(calls[1]!.body).toEqual({ ...range, reference: 'x' });
  });

  it('refreshes reported records when a report is stored or cancelled, but no balances', async () => {
    stubFetch(({ method }) =>
      method === 'DELETE' ? new Response(null, { status: 204 }) : Response.json(fineReport),
    );
    for (const run of ['store', 'cancel'] as const) {
      const client = createSudososQueryClient();
      seed(client, [
        'listFineReports',
        'returnSingleFineHandoutEvent',
        'getAllAuditLogEntries',
        'getAllInactiveAdministrativeCosts',
        'getAllBalance',
      ]);
      if (run === 'store') {
        await mutate(client, storeDebtReportOptions(client, 'fines'), { ...range, reference: 'x' });
      } else {
        await mutate(client, cancelDebtReportOptions(client, 'fines'), { id: 4 });
      }
      expect(staleIds(client)).toEqual([
        'getAllAuditLogEntries',
        'listFineReports',
        'returnSingleFineHandoutEvent',
      ]);
    }
  });

  it('refreshes the list on an overlapping period and the report when it was cancelled', async () => {
    const client = createSudososQueryClient();
    seed(client, ['listFineReports', 'getStoredFineReport', 'getStoredFineReportPdfs']);
    stubFetch(() => errorResponse(409, 'OVERLAPPING_REPORT'));
    await expect(
      mutate(client, storeDebtReportOptions(client, 'fines'), { ...range, reference: 'x' }),
    ).rejects.toMatchObject({ details: { code: 'OVERLAPPING_REPORT' } });
    expect(staleIds(client)).toEqual(['listFineReports']);
    stubFetch(() => errorResponse(409, 'FINE_REPORT_CANCELLED'));
    await expect(
      mutate(client, updateDebtReportReferenceOptions(client, 'fines'), { id: 4, reference: 'x' }),
    ).rejects.toThrow();
    expect(staleIds(client)).toEqual([
      'getStoredFineReport',
      'getStoredFineReportPdfs',
      'listFineReports',
    ]);
  });

  it('lists the stored reports in one shape', async () => {
    const calls = stubFetch(({ url }) => Response.json(page(url, [feeReport])));
    const result = await createSudososQueryClient().fetchQuery(
      debtReportsOptions('administrativeCosts'),
    );
    expect(calls[0]!.url.pathname).toBe('/inactive-administrative-costs/reports');
    expect(result[0]!.totalInclVat).toEqual(euros(1400));
  });

  it('downloads the current PDF, an earlier version and a write-off, invalidating PDFs only for current', async () => {
    const calls = stubFetch(
      () => new Response('%PDF-1.7', { headers: { 'Content-Type': 'application/pdf' } }),
    );
    const client = createSudososQueryClient();
    const options = downloadDebtPdfOptions(client);
    seed(client, ['getStoredFineReportPdfs', 'getStoredInactiveAdministrativeCostReportPdfs']);
    await mutate(client, options, { type: 'report', kind: 'fines', id: 4 });
    expect(staleIds(client)).toEqual(['getStoredFineReportPdfs']);

    seed(client, ['getStoredFineReportPdfs', 'getStoredInactiveAdministrativeCostReportPdfs']);
    await mutate(client, options, { type: 'report', kind: 'administrativeCosts', id: 5, pdfId: 2 });
    const blob = await mutate(client, options, { type: 'writeOff', id: 3 });
    expect(staleIds(client)).toEqual([]);
    expect(blob).toBeInstanceOf(Blob);
    expect(calls.map(({ url }) => url.pathname)).toEqual([
      '/fines/reports/4/pdf',
      '/inactive-administrative-costs/reports/5/pdfs/2/download',
      '/write-offs/3/pdf/download',
    ]);
  });
});
