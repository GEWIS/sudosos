// @vitest-environment happy-dom
import { QueryObserver } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import { getAllUsersQueryKey } from '../generated/@tanstack/react-query.gen';
import * as sdk from '../generated/sdk.gen';
import type { AuthenticationResponse } from '../generated/types.gen';
import { ApiError } from '../http';
import { createSudososQueryClient } from '../query-client';
import { SudososApiProvider } from '../session';
import { sessionFromAuthResponse } from '../session-state';
import { setTokenInStorage } from '../token';
import { userRolesOptions } from './users';
import {
  addPermissionsOptions,
  assignRoleOptions,
  createRoleOptions,
  deleteRoleOptions,
  isSessionUser,
  cashierPointsOfSaleKey,
  PERSON_SEARCH_SIZE,
  POINTS_OF_SALE_PAGE_SIZE,
  rbacErrorKind,
  removePermissionOptions,
  roleCashierPointsOfSaleOptions,
  renameRoleOptions,
  roleDetailKey,
  ROLE_PEOPLE_PAGE_SIZE,
  rolePeopleOptions,
  rolesListKey,
  sessionHoldsRole,
  sessionRelationTo,
  unassignRoleOptions,
  usePersonSearch,
  useRbacVocabulary,
  useRole,
  useRoleCashierPointsOfSale,
  useRolePeople,
  useRoles,
} from './rbac';

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwt(payload: Record<string, unknown>): string {
  return [{ alg: 'none', typ: 'JWT' }, payload].map((part) => toBase64Url(JSON.stringify(part))).join('.') + '.sig';
}

const exp = () => Math.floor(Date.now() / 1000) + 3600;
const tokenWithRoleIds = (roleIds: number[]) => jwt({ exp: exp(), user: { id: 7 }, roleIds });

function installStorage() {
  const store = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
    removeItem: (key: string) => store.delete(key),
  });
}

const fresh = {
  token: tokenWithRoleIds([]),
  user: { id: 7, firstName: 'Ada', lastName: 'Lovelace', active: true, type: 'MEMBER' },
  roles: [],
  organs: [],
  organBranding: [],
  acceptedToS: 'ACCEPTED',
  rolesWithPermissions: [],
} as unknown as AuthenticationResponse;

function stubRefresh() {
  return vi.spyOn(sdk, 'refreshToken').mockResolvedValue({
    data: fresh,
    error: undefined,
    request: new Request('http://localhost/api/v1/authentication/refresh-token'),
    response: new Response(null, { status: 200 }),
  } as never);
}

const session = {
  updateSessionClaims: vi.fn((response: AuthenticationResponse) => sessionFromAuthResponse(response)),
};

function seeded() {
  const client = createSudososQueryClient();
  const keys = {
    list: rolesListKey(),
    detail: roleDetailKey(3),
    otherDetail: roleDetailKey(4),
    people: rolePeopleOptions(3, 1).queryKey,
    peoplePage2: rolePeopleOptions(3, 2).queryKey,
    otherPeople: rolePeopleOptions(4, 1).queryKey,
    allUsers: getAllUsersQueryKey({ query: { take: 20, skip: 0 } }),
    userRoles: userRolesOptions(12).queryKey,
    otherUserRoles: userRolesOptions(13).queryKey,
    cashierPointsOfSale: cashierPointsOfSaleKey(),
  };
  for (const key of Object.values(keys)) client.setQueryData(key, {});
  return { client, keys };
}

describe('rbac domain mutations', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('never retries and always reaches the network', () => {
    const { client } = seeded();
    const session = { updateSessionClaims: vi.fn() };
    for (const options of [
      createRoleOptions(client),
      renameRoleOptions(client),
      deleteRoleOptions(client, session),
      addPermissionsOptions(client, session),
      removePermissionOptions(client, session),
      assignRoleOptions(client, session),
      unassignRoleOptions(client, session),
    ]) {
      expect(options.retry).toBe(false);
      expect(options.networkMode).toBe('always');
    }
  });

  it('creating a role invalidates the roles list and that role detail', async () => {
    const { client, keys } = seeded();
    await createRoleOptions(client).onSuccess({ id: 3, name: 'Treasurer' } as never);
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.otherDetail)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.people)?.isInvalidated).toBe(false);
  });

  it('renaming a role invalidates the roles list and that role detail', async () => {
    const { client, keys } = seeded();
    await renameRoleOptions(client).onSuccess({ id: 3, name: 'Board' } as never, { roleId: 3, name: 'Board' });
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.otherDetail)?.isInvalidated).toBe(false);
  });

  it('deleting a role invalidates the list and cashier points of sale and removes its detail and people pages only', async () => {
    installStorage();
    const { client, keys } = seeded();
    const options = deleteRoleOptions(client, { updateSessionClaims: vi.fn() });
    const variables = { roleId: 3 };
    await options.onSuccess(undefined, variables, options.onMutate(variables));
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.cashierPointsOfSale)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.detail)).toBeUndefined();
    expect(client.getQueryState(keys.people)).toBeUndefined();
    expect(client.getQueryState(keys.peoplePage2)).toBeUndefined();
    expect(client.getQueryState(keys.otherDetail)).toBeDefined();
    expect(client.getQueryState(keys.otherPeople)).toBeDefined();
    expect(client.getQueryState(keys.allUsers)).toBeDefined();
    expect(client.getQueryState(keys.allUsers)?.isInvalidated).toBe(false);
  });

  it('adding a permission invalidates only that role detail', async () => {
    installStorage();
    const { client, keys } = seeded();
    const options = addPermissionsOptions(client, { updateSessionClaims: vi.fn() });
    const variables = {
      roleId: 3,
      permissions: [{ entity: 'User', action: 'get', relation: 'all', attributes: ['*'] }],
    };
    await options.onSuccess(undefined, variables, options.onMutate(variables));
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.otherDetail)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.people)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.cashierPointsOfSale)?.isInvalidated).toBe(false);
  });

  it('adding permissions sends them as a list to the role', async () => {
    const spy = vi.spyOn(sdk, 'addPermissions').mockResolvedValue({ data: [] } as never);
    const options = addPermissionsOptions(createSudososQueryClient(), { updateSessionClaims: vi.fn() });
    const permission = { entity: 'User', action: 'get', relation: 'all', attributes: ['id', 'email'] };
    await options.mutationFn({ roleId: 3, permissions: [permission] });
    expect(spy).toHaveBeenCalledWith({ path: { id: 3 }, body: [permission], throwOnError: true });
  });

  it('removing a permission invalidates only that role detail', async () => {
    installStorage();
    const { client, keys } = seeded();
    const options = removePermissionOptions(client, { updateSessionClaims: vi.fn() });
    const variables = { roleId: 3, entity: 'User', action: 'get', relation: 'all' };
    await options.onSuccess(undefined, variables, options.onMutate(variables));
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.otherDetail)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.cashierPointsOfSale)?.isInvalidated).toBe(false);
  });

  it('removing a permission sends DELETE to the permission path', async () => {
    const spy = vi.spyOn(sdk, 'deletePermission').mockResolvedValue({ data: undefined } as never);
    const options = removePermissionOptions(createSudososQueryClient(), { updateSessionClaims: vi.fn() });
    await options.mutationFn({ roleId: 3, entity: 'User', action: 'get', relation: 'all' });
    expect(spy).toHaveBeenCalledWith({
      path: { id: 3, entity: 'User', action: 'get', relation: 'all' },
      throwOnError: true,
    });
  });

  it.each([
    { name: 'assigning', optionsFor: assignRoleOptions },
    { name: 'removing', optionsFor: unassignRoleOptions },
  ])('$name a person invalidates every people page of that role and the roles of that person only', async ({ optionsFor }) => {
    installStorage();
    const { client, keys } = seeded();
    const options = optionsFor(client, { updateSessionClaims: vi.fn() });
    const variables = { userId: 12, roleId: 3 };
    await options.onSuccess(undefined, variables, options.onMutate(variables));
    expect(client.getQueryState(keys.people)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.peoplePage2)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.userRoles)?.isInvalidated).toBe(true);
    expect(client.getQueryState(keys.otherPeople)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.otherUserRoles)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.detail)?.isInvalidated).toBe(false);
    expect(client.getQueryState(keys.list)?.isInvalidated).toBe(false);
  });

  it.each([
    { name: 'assigning', optionsFor: assignRoleOptions },
    { name: 'removing', optionsFor: unassignRoleOptions },
  ])('$name yourself refreshes the session claims, someone else does not', async ({ optionsFor }) => {
    installStorage();
    session.updateSessionClaims.mockClear();
    const refresh = stubRefresh();
    const options = optionsFor(createSudososQueryClient(), session);

    setTokenInStorage(tokenWithRoleIds([]));
    const someoneElse = { userId: 12, roleId: 3 };
    await options.onSuccess(undefined, someoneElse, options.onMutate(someoneElse));
    expect(refresh).not.toHaveBeenCalled();

    const self = { userId: 7, roleId: 3 };
    await options.onSuccess(undefined, self, options.onMutate(self));
    expect(refresh).toHaveBeenCalledOnce();
    expect(session.updateSessionClaims).toHaveBeenCalledExactlyOnceWith(fresh);
  });

  it('sends the role in the body when assigning and in the path when removing', async () => {
    const add = vi.spyOn(sdk, 'addUserRole').mockResolvedValue({ data: undefined } as never);
    const remove = vi.spyOn(sdk, 'deleteUserRole').mockResolvedValue({ data: undefined } as never);
    const client = createSudososQueryClient();
    const variables = { userId: 12, roleId: 3 };

    await assignRoleOptions(client, session).mutationFn(variables);
    expect(add).toHaveBeenCalledExactlyOnceWith({
      path: { id: 12 },
      body: { roleId: 3 },
      throwOnError: true,
    });
    expect(remove).not.toHaveBeenCalled();

    await unassignRoleOptions(client, session).mutationFn(variables);
    expect(remove).toHaveBeenCalledExactlyOnceWith({
      path: { id: 12, roleId: 3 },
      throwOnError: true,
    });
  });

  describe.each([
    {
      name: 'delete',
      run: async (roleId: number) => {
        const options = deleteRoleOptions(createSudososQueryClient(), session);
        const variables = { roleId };
        const context = options.onMutate(variables);
        setTokenInStorage(tokenWithRoleIds([]));
        await options.onSuccess(undefined, variables, context);
      },
    },
    {
      name: 'add permissions',
      run: async (roleId: number) => {
        const options = addPermissionsOptions(createSudososQueryClient(), session);
        const variables = {
          roleId,
          permissions: [{ entity: 'User', action: 'get', relation: 'all', attributes: ['*'] }],
        };
        const context = options.onMutate(variables);
        setTokenInStorage(tokenWithRoleIds([]));
        await options.onSuccess(undefined, variables, context);
      },
    },
    {
      name: 'remove permission',
      run: async (roleId: number) => {
        const options = removePermissionOptions(createSudososQueryClient(), session);
        const variables = { roleId, entity: 'User', action: 'get', relation: 'all' };
        const context = options.onMutate(variables);
        setTokenInStorage(tokenWithRoleIds([]));
        await options.onSuccess(undefined, variables, context);
      },
    },
  ])('$name refresh rule', ({ run }) => {
    beforeEach(() => {
      installStorage();
      session.updateSessionClaims.mockClear();
    });

    it('refreshes the session claims when the session held the role before the request', async () => {
      setTokenInStorage(tokenWithRoleIds([3]));
      const refresh = stubRefresh();
      await run(3);
      expect(refresh).toHaveBeenCalledOnce();
      expect(session.updateSessionClaims).toHaveBeenCalledExactlyOnceWith(fresh);
    });

    it('does not refresh when the session does not hold the role', async () => {
      setTokenInStorage(tokenWithRoleIds([4]));
      const refresh = stubRefresh();
      await run(3);
      expect(refresh).not.toHaveBeenCalled();
      expect(session.updateSessionClaims).not.toHaveBeenCalled();
    });
  });
});

describe('rbacErrorKind', () => {
  it.each([
    [400, 'DUPLICATE_ROLE_NAME', 'duplicate-name'],
    [400, 'RESERVED_ROLE_NAME', 'duplicate-name'],
    [400, 'DUPLICATE_PERMISSIONS', 'duplicate-permission'],
    [403, 'ROLE_ESCALATION', 'escalation'],
    [409, 'ROLE_MANAGEMENT_LOCKOUT', 'management-lockout'],
    [404, 'ROLE_NOT_FOUND', 'changed-concurrently'],
    [404, 'PERMISSION_NOT_FOUND', 'changed-concurrently'],
    [404, 'USER_NOT_FOUND', 'user-not-found'],
    [400, 'VALIDATION_ERROR', 'failed'],
    [400, 'INVALID_ROLE_NAME', 'failed'],
    [400, 'INVALID_PERMISSION', 'failed'],
    [400, 'UNKNOWN_PERMISSION', 'failed'],
    [400, 'SYSTEM_DEFAULT_ROLE', 'failed'],
  ])('maps %i %s to %s', (status, code, kind) => {
    expect(rbacErrorKind(new ApiError(status, 'nope', { code, message: 'nope' }))).toBe(kind);
  });

  it('treats errors without a code as failed', () => {
    expect(rbacErrorKind(new ApiError(400, 'Bad request', { valid: false, errors: ['Name in use'] }))).toBe(
      'failed',
    );
    expect(rbacErrorKind(new ApiError(500, 'boom'))).toBe('failed');
    expect(rbacErrorKind(new Error('offline'))).toBe('failed');
  });
});

describe('sessionHoldsRole', () => {
  it('matches the role id claim of the token', () => {
    const token = tokenWithRoleIds([3, 5]);
    expect(sessionHoldsRole(token, 3)).toBe(true);
    expect(sessionHoldsRole(token, 4)).toBe(false);
  });

  it('ignores role names, so a renamed role or a reused name matches by id only', () => {
    const token = jwt({ exp: exp(), user: { id: 7 }, roles: ['Treasurer'], roleIds: [5] });
    expect(sessionHoldsRole(token, 5)).toBe(true);
    expect(sessionHoldsRole(token, 3)).toBe(false);
  });

  it('is false for a missing, role-less or invalid token', () => {
    expect(sessionHoldsRole(null, 3)).toBe(false);
    expect(sessionHoldsRole(jwt({ exp: exp() }), 3)).toBe(false);
    expect(sessionHoldsRole('not-a-jwt', 3)).toBe(false);
  });
});

describe('sessionRelationTo', () => {
  const token = jwt({ exp: exp(), user: { id: 7 }, organs: [{ id: 40 }] });

  it('follows the relation the server uses for a target user', () => {
    expect(sessionRelationTo(token, 7)).toBe('own');
    expect(sessionRelationTo(token, 40)).toBe('organ');
    expect(sessionRelationTo(token, 12)).toBe('all');
  });

  it('knows nobody without a readable token', () => {
    expect(sessionRelationTo(null, 7)).toBe('all');
    expect(isSessionUser('not-a-jwt', 7)).toBe(false);
    expect(isSessionUser(token, 7)).toBe(true);
    expect(isSessionUser(token, 12)).toBe(false);
  });
});

describe('rbac domain queries', () => {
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

  it('reads the role users endpoint and pages it', async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        calls.push(input.url);
        return Response.json({ _pagination: { take: ROLE_PEOPLE_PAGE_SIZE, skip: 20, count: 0 }, records: [] });
      }),
    );
    const client = createSudososQueryClient();
    const options = rolePeopleOptions(3, 2);
    await new QueryObserver(client, options as never).fetchOptimistic(options as never);

    const url = new URL(calls[0]!);
    expect(url.pathname).toBe('/rbac/roles/3/users');
    expect(url.searchParams.get('take')).toBe(String(ROLE_PEOPLE_PAGE_SIZE));
    expect(url.searchParams.get('skip')).toBe('20');
  });

  it('pages every point of sale and keeps those using the role as a cashier role', async () => {
    const pointOfSale = (id: number, roleIds: number[]) => ({
      id,
      name: `POS ${id}`,
      cashierRoles: roleIds.map((roleId) => ({ id: roleId, name: `Role ${roleId}` })),
    });
    const pages = [
      [pointOfSale(1, [3]), pointOfSale(2, [4])],
      [pointOfSale(3, [4, 3])],
    ];
    const calls: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        const url = new URL(input.url);
        calls.push(url);
        const skip = Number(url.searchParams.get('skip'));
        const records = skip === 0 ? pages[0] : skip === 2 ? pages[1] : [];
        return Response.json({ _pagination: { take: POINTS_OF_SALE_PAGE_SIZE, skip, count: 3 }, records });
      }),
    );
    const client = createSudososQueryClient();
    const options = roleCashierPointsOfSaleOptions(3);
    const observer = new QueryObserver(client, options);
    const result = await observer.refetch();

    expect(calls.map((url) => [url.pathname, url.searchParams.get('take'), url.searchParams.get('skip')])).toEqual([
      ['/points-of-sale', String(POINTS_OF_SALE_PAGE_SIZE), '0'],
      ['/points-of-sale', String(POINTS_OF_SALE_PAGE_SIZE), '2'],
    ]);
    expect(result.data?.map((pos) => pos.id)).toEqual([1, 3]);
  });

  it('never fetches a deleted role again while its page is still mounted, and drops it once left', async () => {
    installStorage();
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        calls.push(`${input.method} ${new URL(input.url).pathname}`);
        return Response.json({ id: 3, name: 'Treasurer', systemDefault: false, permissions: [] });
      }),
    );
    const client = createSudososQueryClient();

    function Probe({ tick }: { tick: number }) {
      useRole(3, { enabled: true });
      useRolePeople(3, 1, { enabled: false });
      return <span>{tick}</span>;
    }

    const renderPage = (tick: number | null) =>
      act(() => {
        root.render(
          <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
            {tick === null ? null : <Probe tick={tick} />}
          </SudososApiProvider>,
        );
      });

    renderPage(0);
    await vi.waitFor(() => expect(client.getQueryData(roleDetailKey(3))).toBeDefined());
    calls.length = 0;

    const options = deleteRoleOptions(client, { updateSessionClaims: vi.fn() });
    const variables = { roleId: 3 };
    await act(() => options.onSuccess(undefined, variables, options.onMutate(variables)));
    renderPage(1);
    await act(async () => {});

    expect(calls).not.toContain('GET /rbac/roles/3');

    renderPage(null);
    expect(client.getQueryCache().find({ queryKey: roleDetailKey(3) })).toBeUndefined();
    expect(client.getQueryCache().find({ queryKey: rolePeopleOptions(3, 1).queryKey })).toBeUndefined();
    expect(calls).not.toContain('GET /rbac/roles/3');
  });

  it('searches people once typing pauses and never sends an empty search', async () => {
    const calls: URL[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        calls.push(new URL(input.url));
        return Response.json({ _pagination: { take: PERSON_SEARCH_SIZE, skip: 0, count: 0 }, records: [] });
      }),
    );
    const client = createSudososQueryClient();

    function Probe({ q }: { q: string }) {
      const people = usePersonSearch(q, { enabled: true });
      const holders = usePersonSearch(q, { enabled: true, assignedRoleId: 3 });
      return <span>{people.isSuccess && holders.isSuccess ? 'found' : 'searching'}</span>;
    }

    for (const q of ['', '   ', '7', '70', ' 7001 ']) {
      await act(async () => {
        root.render(
          <SudososApiProvider baseUrl="http://api.test" queryClient={client}>
            <Probe q={q} />
          </SudososApiProvider>,
        );
      });
    }
    await vi.waitFor(() => expect(host.textContent).toBe('found'));

    const searches = calls.filter((url) => url.pathname === '/users');
    expect(
      searches.map((url) => [
        url.searchParams.get('search'),
        url.searchParams.get('take'),
        url.searchParams.getAll('assignedRoleIds'),
      ]),
    ).toEqual([
      ['7001', String(PERSON_SEARCH_SIZE), []],
      ['7001', String(PERSON_SEARCH_SIZE), ['3']],
    ]);
  });

  it('reads the permission vocabulary', async () => {
    const vocabulary = [{ entity: 'Invoice', action: 'get', relations: ['own', 'all'], attributes: [] }];
    const calls: string[] = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: Request) => {
        calls.push(`${input.method} ${new URL(input.url).pathname}`);
        return Response.json(vocabulary);
      }),
    );

    function Probe() {
      return <output>{JSON.stringify(useRbacVocabulary({ enabled: true }).data)}</output>;
    }

    act(() => {
      root.render(
        <SudososApiProvider baseUrl="http://api.test" queryClient={createSudososQueryClient()}>
          <Probe />
        </SudososApiProvider>,
      );
    });

    await vi.waitFor(() => expect(host.textContent).toBe(JSON.stringify(vocabulary)));
    expect(calls).toContain('GET /rbac/vocabulary');
  });

  it('sends no request when the hooks are disabled', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    function Probe() {
      useRbacVocabulary({ enabled: false });
      useRoles({ enabled: false });
      useRole(3, { enabled: false });
      useRolePeople(3, 1, { enabled: false });
      useRoleCashierPointsOfSale(3, { enabled: false });
      usePersonSearch('7001', { enabled: false });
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
});
