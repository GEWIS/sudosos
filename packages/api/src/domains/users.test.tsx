// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import {
  getAllUsersQueryKey,
  getBalanceIdQueryKey,
  getIndividualUserQueryKey,
  getOrganMembersQueryKey,
  getUsersFinancialMutationsQueryKey,
} from '../generated/@tanstack/react-query.gen';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import { transactionDetailOptions, useLedgerPage } from './activity';
import { userBalanceOptions, useUserBalance } from './balance';
import {
  createUserOptions,
  deleteUserOptions,
  generateUserApiKeyOptions,
  linkUserNfcOptions,
  organMembersOptions,
  patchUserTypeOptions,
  revokeUserApiKeyOptions,
  setUserLocalPasswordOptions,
  setUserPinOptions,
  unlinkUserNfcOptions,
  updateUserOptions,
  useCreateUser,
  useDeleteUser,
  useGenerateUserApiKey,
  useLinkUserNfc,
  useOrganMembers,
  usePatchUserType,
  useRevokeUserApiKey,
  userDetailOptions,
  userRolesOptions,
  USERS_PAGE_SIZE,
  usersListOptions,
  userTosOptions,
  useSetUserLocalPassword,
  useSetUserPin,
  useUnlinkUserNfc,
  useUpdateUser,
  useUser,
  useUserRoles,
  useUsersList,
  useUserTos,
  useWaiveUserFines,
  waiveUserFinesOptions,
} from './users';

function makeFetchRecorder(handler?: (request: Request) => Response | Promise<Response>) {
  const calls: Array<{ method: string; url: string; body?: unknown }> = [];
  const fetchMock = vi.fn(async (input: Request | string, init?: RequestInit) => {
    const request = input instanceof Request ? input : new Request(input, init);
    const cloned = request.clone();
    const raw = await cloned.text();
    let parsed: unknown;
    if (raw) {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = raw;
      }
    }
    calls.push({ method: request.method, url: request.url, body: parsed });
    if (handler) {
      return handler(request);
    }
    return new Response(JSON.stringify({}), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    });
  });
  vi.stubGlobal('fetch', fetchMock);
  return { calls, fetchMock };
}

describe('users domain query options', () => {
  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('configures staleTime: 0 and retry: false on all user and balance query options', () => {
    const optionsList = [
      usersListOptions({ page: 1 }),
      userDetailOptions(7),
      organMembersOptions(10, 1),
      userTosOptions(7),
      userRolesOptions(7),
      userBalanceOptions(7),
    ];
    for (const options of optionsList) {
      expect(options.staleTime).toBe(0);
      expect(options.retry).toBe(false);
    }
  });

  it('serializes pagination and filters for usersListOptions and omits empty search/type', async () => {
    const { calls } = makeFetchRecorder(() =>
      Response.json({ _pagination: { take: USERS_PAGE_SIZE, skip: 20, count: 0 }, records: [] }),
    );
    const client = createSudososQueryClient();

    const filtered = usersListOptions({
      page: 2,
      search: 'ada',
      type: 'LOCAL_USER',
      active: false,
      ofAge: true,
      deleted: true,
    });
    await new QueryObserver(client, filtered as never).fetchOptimistic(filtered as never);

    const firstUrl = new URL(calls[0]!.url);
    expect(firstUrl.pathname).toBe('/users');
    expect(firstUrl.searchParams.get('take')).toBe(String(USERS_PAGE_SIZE));
    expect(firstUrl.searchParams.get('skip')).toBe('20');
    expect(firstUrl.searchParams.get('search')).toBe('ada');
    expect(firstUrl.searchParams.get('type')).toBe('LOCAL_USER');
    expect(firstUrl.searchParams.get('active')).toBe('false');
    expect(firstUrl.searchParams.get('ofAge')).toBe('true');
    expect(firstUrl.searchParams.get('deleted')).toBe('true');

    const unfiltered = usersListOptions({ page: 1, search: '', type: '' });
    await new QueryObserver(client, unfiltered as never).fetchOptimistic(unfiltered as never);

    const secondUrl = new URL(calls[1]!.url);
    expect(secondUrl.searchParams.get('take')).toBe(String(USERS_PAGE_SIZE));
    expect(secondUrl.searchParams.get('skip')).toBe('0');
    const customSize = usersListOptions({ page: 3, pageSize: 50 });
    await new QueryObserver(client, customSize as never).fetchOptimistic(customSize as never);

    const thirdUrl = new URL(calls[2]!.url);
    expect(thirdUrl.searchParams.get('take')).toBe('50');
    expect(thirdUrl.searchParams.get('skip')).toBe('100');
  });

  it('serializes pagination for organMembersOptions', async () => {
    const { calls } = makeFetchRecorder(() =>
      Response.json({ _pagination: { take: USERS_PAGE_SIZE, skip: 40, count: 0 }, records: [] }),
    );
    const client = createSudososQueryClient();
    const options = organMembersOptions(15, 3);
    await new QueryObserver(client, options as never).fetchOptimistic(options as never);

    const url = new URL(calls[0]!.url);
    expect(url.pathname).toBe('/users/15/members');
    expect(url.searchParams.get('take')).toBe(String(USERS_PAGE_SIZE));
    expect(url.searchParams.get('skip')).toBe('40');
  });
});

describe('users domain mutation option invalidations', () => {
  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
  });

  function seedClient() {
    const client = createSudososQueryClient();
    const keys = {
      listPage1: getAllUsersQueryKey({ query: { take: 20, skip: 0 } }),
      listFiltered: getAllUsersQueryKey({ query: { take: 20, skip: 20, search: 'ada', type: 'LOCAL_USER' } }),
      user7: getIndividualUserQueryKey({ path: { id: 7 } }),
      user8: getIndividualUserQueryKey({ path: { id: 8 } }),
      balance7: getBalanceIdQueryKey({ path: { id: 7 } }),
      balance8: getBalanceIdQueryKey({ path: { id: 8 } }),
      ledger7: getUsersFinancialMutationsQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } }),
      ledger8: getUsersFinancialMutationsQueryKey({ path: { id: 8 }, query: { take: 20, skip: 0 } }),
      organMembers: getOrganMembersQueryKey({ path: { id: 10 }, query: { take: 20, skip: 0 } }),
    };
    for (const key of Object.values(keys)) {
      client.setQueryData(key, {});
    }
    return { client, keys };
  }

  it('createUserOptions invalidates all getAllUsers queries only', async () => {
    const { client, keys } = seedClient();
    const options = createUserOptions(client);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');

    await options.onSuccess();

    expect(client.getQueryState(keys.listPage1)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listFiltered)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.user7)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.balance7)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.organMembers)?.isInvalidated).toBe(false);
  });

  it('updateUserOptions invalidates target getIndividualUser and getAllUsers', async () => {
    const { client, keys } = seedClient();
    const options = updateUserOptions(client, 7);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');

    await options.onSuccess();

    expect(client.getQueryState(keys.user7)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listPage1)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listFiltered)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.user8)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.balance7)?.isInvalidated).toBe(false);
  });

  it('deleteUserOptions invalidates getAllUsers, getIndividualUser, and getBalanceId', async () => {
    const { client, keys } = seedClient();
    const options = deleteUserOptions(client);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');

    await options.onSuccess();

    expect(client.getQueryState(keys.listPage1)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listFiltered)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.user7)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.user8)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.balance7)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.balance8)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.organMembers)?.isInvalidated).toBe(false);
  });

  it('patchUserTypeOptions invalidates target getIndividualUser and getAllUsers', async () => {
    const { client, keys } = seedClient();
    const options = patchUserTypeOptions(client, 7);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');

    await options.onSuccess();

    expect(client.getQueryState(keys.user7)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listPage1)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listFiltered)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.user8)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.balance7)?.isInvalidated).toBe(false);
  });

  it('waiveUserFinesOptions invalidates target getBalanceId, getUsersFinancialMutations, and getAllUsers', async () => {
    const { client, keys } = seedClient();
    const options = waiveUserFinesOptions(client, 7);
    expect(options.retry).toBe(false);
    expect(options.networkMode).toBe('always');

    await options.onSuccess();

    expect(client.getQueryState(keys.balance7)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.balance8)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.ledger7)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.ledger8)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listPage1)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.listFiltered)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.user7)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.organMembers)?.isInvalidated).toBe(false);
  });

  it('authenticator mutations invalidate target getIndividualUser without retrying', async () => {
    const factories = [
      setUserPinOptions,
      linkUserNfcOptions,
      unlinkUserNfcOptions,
      setUserLocalPasswordOptions,
      generateUserApiKeyOptions,
      revokeUserApiKeyOptions,
    ];
    for (const factory of factories) {
      const { client, keys } = seedClient();
      const options = factory(client, 7);
      expect(options.retry).toBe(false);
      expect(options.networkMode).toBe('always');

      await options.onSuccess();

      expect(client.getQueryState(keys.user7)?.isInvalidated).toBe(true);
      expect(client.getQueryState(keys.user8)?.isInvalidated).toBe(false);
      expect(client.getQueryState(keys.listPage1)?.isInvalidated).toBe(false);
      expect(client.getQueryState(keys.balance7)?.isInvalidated).toBe(false);
    }
  });
});

describe('users, balance, and ledger React hooks', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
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

  it('skips network calls when enabled is false across user, balance, and ledger hooks', () => {
    const { fetchMock } = makeFetchRecorder();

    function Probe() {
      useUsersList({ page: 1 }, false);
      useUser(7, false);
      useOrganMembers(10, 1, false);
      useUserTos(7, false);
      useUserRoles(7, false);
      useUserBalance(7, false);
      useLedgerPage(7, { page: 1 }, false);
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

  it('fetches users list, user detail, organ members, tos, roles, balance, and ledger when enabled', async () => {
    const { calls } = makeFetchRecorder((request) => {
      const url = new URL(request.url);
      if (url.pathname === '/users') {
        return Response.json({ _pagination: { take: 20, skip: 0, count: 1 }, records: [{ id: 7 }] });
      }
      if (url.pathname === '/users/7') {
        return Response.json({ id: 7, firstName: 'Ada', lastName: 'Lovelace' });
      }
      if (url.pathname === '/users/10/members') {
        return Response.json({ _pagination: { take: 20, skip: 0, count: 1 }, records: [{ id: 7 }] });
      }
      if (url.pathname === '/users/7/tos') {
        return Response.json({ status: 'ACCEPTED', currentVersion: '1.0', acceptances: [] });
      }
      if (url.pathname === '/users/7/roles') {
        return Response.json([{ id: 1, name: 'Admin', systemDefault: false, permissions: [] }]);
      }
      if (url.pathname === '/balances/7') {
        return Response.json({
          id: 7,
          firstName: 'Ada',
          lastName: 'Lovelace',
          type: 'MEMBER',
          date: '2026-01-01',
          amount: { amount: 500, currency: 'EUR', precision: 2 },
        });
      }
      if (url.pathname === '/users/7/financial-mutations') {
        return Response.json({ _pagination: { take: 20, skip: 0, count: 0 }, records: [] });
      }
      return new Response('Not found', { status: 404 });
    });

    let listState!: ReturnType<typeof useUsersList>;
    let userState!: ReturnType<typeof useUser>;
    let membersState!: ReturnType<typeof useOrganMembers>;
    let tosState!: ReturnType<typeof useUserTos>;
    let rolesState!: ReturnType<typeof useUserRoles>;
    let balanceState!: ReturnType<typeof useUserBalance>;
    let ledgerState!: ReturnType<typeof useLedgerPage>;

    function Probe() {
      listState = useUsersList({ page: 1, search: 'ada' });
      userState = useUser(7);
      membersState = useOrganMembers(10, 1);
      tosState = useUserTos(7);
      rolesState = useUserRoles(7);
      balanceState = useUserBalance(7);
      ledgerState = useLedgerPage(7, { page: 1 });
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
      expect(listState.data?.records).toHaveLength(1);
      expect(userState.data?.id).toBe(7);
      expect(membersState.data?.records).toHaveLength(1);
      expect(tosState.data?.status).toBe('ACCEPTED');
      expect(rolesState.data).toHaveLength(1);
      expect(balanceState.data?.amount.amount).toBe(500);
      expect(ledgerState.data?.records).toEqual([]);
    });

    expect(calls.map((c) => new URL(c.url).pathname).sort()).toEqual([
      '/balances/7',
      '/users',
      '/users/10/members',
      '/users/7',
      '/users/7/financial-mutations',
      '/users/7/roles',
      '/users/7/tos',
    ]);
  });

  it('executes every user mutation hook against its expected endpoint and invalidates affected keys', async () => {
    const { calls } = makeFetchRecorder((request) => {
      const url = new URL(request.url);
      if (request.method === 'POST' && url.pathname === '/users/7/authenticators/key') {
        return Response.json({ key: 'secret-api-key' });
      }
      if (request.method === 'DELETE' || url.pathname === '/users/7/fines/waive') {
        return new Response(null, { status: 204 });
      }
      if (url.pathname.includes('/authenticators/')) {
        return new Response(null, { status: 204 });
      }
      return Response.json({ id: 7, firstName: 'Ada', lastName: 'Lovelace' });
    });

    const client = createSudososQueryClient();
    let hooks!: {
      createUser: ReturnType<typeof useCreateUser>;
      updateUser: ReturnType<typeof useUpdateUser>;
      deleteUser: ReturnType<typeof useDeleteUser>;
      patchUserType: ReturnType<typeof usePatchUserType>;
      waiveUserFines: ReturnType<typeof useWaiveUserFines>;
      setUserPin: ReturnType<typeof useSetUserPin>;
      linkUserNfc: ReturnType<typeof useLinkUserNfc>;
      unlinkUserNfc: ReturnType<typeof useUnlinkUserNfc>;
      setUserLocalPassword: ReturnType<typeof useSetUserLocalPassword>;
      generateUserApiKey: ReturnType<typeof useGenerateUserApiKey>;
      revokeUserApiKey: ReturnType<typeof useRevokeUserApiKey>;
    };

    function Probe() {
      hooks = {
        createUser: useCreateUser(),
        updateUser: useUpdateUser(7),
        deleteUser: useDeleteUser(),
        patchUserType: usePatchUserType(7),
        waiveUserFines: useWaiveUserFines(7),
        setUserPin: useSetUserPin(7),
        linkUserNfc: useLinkUserNfc(7),
        unlinkUserNfc: useUnlinkUserNfc(7),
        setUserLocalPassword: useSetUserLocalPassword(7),
        generateUserApiKey: useGenerateUserApiKey(7),
        revokeUserApiKey: useRevokeUserApiKey(7),
      };
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    const listKey = getAllUsersQueryKey({ query: { take: 20, skip: 0 } });
    const userKey = getIndividualUserQueryKey({ path: { id: 7 } });
    const balanceKey = getBalanceIdQueryKey({ path: { id: 7 } });
    const ledgerKey = getUsersFinancialMutationsQueryKey({ path: { id: 7 }, query: { take: 20, skip: 0 } });

    const resetCache = () => {
      for (const key of [listKey, userKey, balanceKey, ledgerKey]) {
        client.setQueryData(key, { fresh: true });
      }
    };

    resetCache();
    await act(async () => {
      await hooks.createUser.mutateAsync({
        body: {
          firstName: 'Ada',
          canGoIntoDebt: false,
          ofAge: true,
          email: 'ada@example.test',
          type: 'LOCAL_USER',
        },
      });
    });
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.updateUser.mutateAsync({ path: { id: 7 }, body: { active: true } });
    });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.patchUserType.mutateAsync({ path: { id: 7 }, body: { userType: 'LOCAL_USER' } });
    });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.waiveUserFines.mutateAsync({
        path: { id: 7 },
        body: { amount: { amount: 200, currency: 'EUR', precision: 2 } },
      });
    });
    expect(client.getQueryState(balanceKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(ledgerKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.deleteUser.mutateAsync({ path: { id: 7 } });
    });
    expect(client.getQueryState(listKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);
    expect(client.getQueryState(balanceKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.setUserPin.mutateAsync({ path: { id: 7 }, body: { pin: '1234' } });
    });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.linkUserNfc.mutateAsync({ path: { id: 7 }, body: { nfcCode: 'AA:BB:CC:DD' } });
    });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.unlinkUserNfc.mutateAsync({ path: { id: 7 } });
    });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.setUserLocalPassword.mutateAsync({ path: { id: 7 }, body: { password: 'Strong!1Password' } });
    });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);

    resetCache();
    let keyResponse: { key: string } | undefined;
    await act(async () => {
      keyResponse = await hooks.generateUserApiKey.mutateAsync({ path: { id: 7 } });
    });
    expect(keyResponse).toEqual({ key: 'secret-api-key' });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);

    resetCache();
    await act(async () => {
      await hooks.revokeUserApiKey.mutateAsync({ path: { id: 7 } });
    });
    expect(client.getQueryState(userKey)?.isInvalidated).toBe(true);

    expect(calls.map((c) => `${c.method} ${new URL(c.url).pathname}`)).toEqual([
      'POST /users',
      'PATCH /users/7',
      'PATCH /users/7/user-type',
      'POST /users/7/fines/waive',
      'DELETE /users/7',
      'PUT /users/7/authenticators/pin',
      'PUT /users/7/authenticators/nfc',
      'DELETE /users/7/authenticators/nfc',
      'PUT /users/7/authenticators/local',
      'POST /users/7/authenticators/key',
      'DELETE /users/7/authenticators/key',
    ]);
  });
});

describe('transactionDetailOptions organ seller matching', () => {
  const user = (id: number) => ({ id, firstName: `U${id}`, lastName: 'X' });

  async function readTransaction<T>(id: number, accountId: number) {
    const client = createSudososQueryClient();
    const options = transactionDetailOptions(id, accountId);
    const observer = new QueryObserver(client, options as never);
    const result = await observer.fetchOptimistic(options as never);
    return (result as { data?: T }).data;
  }

  beforeEach(() => {
    configureApiClient({ baseUrl: 'http://api.test' });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('accepts a transaction when the account is the buyer (from.id)', async () => {
    makeFetchRecorder(() =>
      Response.json({
        id: 101,
        from: user(7),
        subTransactions: [{ id: 1, to: user(55) }],
      }),
    );
    const data = await readTransaction<{ id: number }>(101, 7);
    expect(data).toMatchObject({ id: 101 });
  });

  it('accepts a transaction when the account is an organ seller in subTransactions[].to.id', async () => {
    makeFetchRecorder(() =>
      Response.json({
        id: 102,
        from: user(7),
        subTransactions: [
          { id: 1, to: user(40) },
          { id: 2, to: user(55) },
        ],
      }),
    );
    const data = await readTransaction<{ id: number }>(102, 55);
    expect(data).toMatchObject({ id: 102 });
  });

  it('rejects a transaction for an unrelated account even when createdBy matches or subTransactions exist', async () => {
    makeFetchRecorder(() =>
      Response.json({
        id: 103,
        from: user(7),
        createdBy: user(99),
        subTransactions: [{ id: 1, to: user(55) }],
      }),
    );
    const data = await readTransaction(103, 99);
    expect(data).toBe('notFound');
  });

  it('rejects a transaction with empty subTransactions for non-buyer accounts', async () => {
    makeFetchRecorder(() =>
      Response.json({
        id: 104,
        from: user(7),
        subTransactions: [],
      }),
    );
    const data = await readTransaction(104, 55);
    expect(data).toBe('notFound');
  });
});
