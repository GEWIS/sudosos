// @vitest-environment happy-dom
import { onlineManager, useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticationResponse } from '../generated/types.gen';
import {
  ApiError,
  createSudososQueryClient,
  getTokenFromStorage,
  isTillAdmin,
  linkCardFailure,
  mayUnpairTill,
  SudososApiProvider,
  tillPersonFrom,
  tillRefusal,
  tillSignInFailure,
  tillUserKey,
  useLinkCard,
  useOwnTills,
  useSwitchTill,
  useTillAssociates,
  useTillSignIn,
  type TillCredentials,
  type TillPerson,
} from '../index';

const HOUR_SECONDS = 60 * 60;
const NOW = new Date('2026-12-24T12:00:00Z');
const NOW_SECONDS = NOW.getTime() / 1000;
const PIN = '2468';

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwt(payload: object): string {
  return `${base64Url('{"alg":"none"}')}.${base64Url(JSON.stringify(payload))}.sig`;
}

function tillToken(posId = 5): string {
  return jwt({
    iat: NOW_SECONDS,
    exp: NOW_SECONDS + 24 * HOUR_SECONDS,
    user: { id: 50 + posId, type: 'POINT_OF_SALE', pointOfSale: { id: posId } },
    acceptedToS: 'NOT_REQUIRED',
  });
}

function personToken(issuedAt = NOW_SECONDS, lifetime = HOUR_SECONDS): string {
  return jwt({ iat: issuedAt, exp: issuedAt + lifetime, user: { id: 9 }, posId: 5 });
}

interface LoginInput {
  token: string;
  active?: boolean;
  acceptedToS?: string;
  organs?: { id: number; deleted?: boolean }[];
  permissions?: { action: string; relation: string; entity: string; attributes: string[] }[];
}

function login({
  token,
  active = true,
  acceptedToS = 'ACCEPTED',
  organs = [{ id: 3 }],
  permissions = [],
}: LoginInput): AuthenticationResponse {
  return {
    token,
    user: { id: 9, firstName: 'Anna', lastName: 'Test', type: 'MEMBER', active },
    organs,
    organBranding: [],
    acceptedToS,
    rolesWithPermissions: [
      {
        permissions: permissions.map(({ action, relation, entity, attributes }) => ({
          entity,
          actions: [{ action, relations: [{ relation, attributes }] }],
        })),
      },
    ],
  } as unknown as AuthenticationResponse;
}

function person(input: Partial<LoginInput> = {}): TillPerson {
  return tillPersonFrom(login({ token: personToken(), ...input }), NOW.getTime());
}

const authenticate = (relation: string) => ({
  action: 'authenticate',
  relation,
  entity: 'User',
  attributes: ['pointOfSale'],
});

describe('the person at a till', () => {
  it('keeps the token, the user and what they may do', () => {
    const anna = person({ permissions: [authenticate('organ')] });
    expect(anna.token).toBe(personToken());
    expect(anna.user).toMatchObject({ id: 9, firstName: 'Anna' });
    expect(anna.organs).toEqual([expect.objectContaining({ id: 3 })]);
    expect(anna.permissions).toHaveLength(1);
  });

  it('lasts as long as the token, also when the till clock is wrong', () => {
    const token = personToken(NOW_SECONDS - HOUR_SECONDS, HOUR_SECONDS);
    expect(tillPersonFrom(login({ token }), NOW.getTime()).endsAt).toBe(NOW.getTime() + 3_600_000);
  });

  it.each([
    ['an inactive account', { active: false }, 'inactive'],
    ['an inactive account without the terms', { active: false, acceptedToS: 'NOT_ACCEPTED' }, 'inactive'],
    ['terms that are not accepted', { acceptedToS: 'NOT_ACCEPTED' }, 'terms'],
    ['terms that are not required', { acceptedToS: 'NOT_REQUIRED' }, null],
    ['someone who can buy', {}, null],
  ])('refuses %s as expected', (_, input, expected) => {
    expect(tillRefusal(person(input))).toBe(expected);
  });

  it('is an admin only with the permission for every user', () => {
    expect(isTillAdmin(person({ permissions: [authenticate('all')] }))).toBe(true);
    expect(isTillAdmin(person({ permissions: [authenticate('organ')] }))).toBe(false);
    expect(
      isTillAdmin(
        person({
          permissions: [{ action: 'create', relation: 'all', entity: 'Transaction', attributes: ['*'] }],
        }),
      ),
    ).toBe(false);
  });

  it.each([
    ['a member of the owning organ', { permissions: [authenticate('organ')] }, 3, true],
    ['a member of another organ', { permissions: [authenticate('organ')] }, 4, false],
    ['the owner', { permissions: [authenticate('own')] }, 9, true],
    ['an admin', { organs: [], permissions: [authenticate('all')] }, 4, true],
    ['an organ member without the permission', {}, 3, false],
  ])('lets %s unpair as expected', (_, input, ownerId, expected) => {
    expect(mayUnpairTill(person(input), ownerId)).toBe(expected);
  });

  it('has a query key of their own', () => {
    expect(tillUserKey(9)).toEqual(['till-user', 9]);
  });
});

describe('why signing in or linking failed', () => {
  it.each([
    [401, { code: 'INVALID_CREDENTIALS' }, 'wrong'],
    [401, { code: 'USER_NOT_FOUND' }, 'wrong'],
    [401, { code: 'INVALID_TOKEN' }, 'unknown'],
    [503, '', 'maintenance'],
    [0, '', 'network'],
    [500, '', 'unknown'],
  ])('signing in: %s %o is %s', (status, details, expected) => {
    expect(tillSignInFailure(new ApiError(status, 'x', details))).toBe(expected);
  });

  it.each([
    [409, { code: 'NFC_ALREADY_IN_USE' }, 'in-use'],
    [409, { code: 'OTHER' }, 'unknown'],
    [400, { valid: false }, 'unknown'],
    [0, '', 'network'],
    [500, '', 'unknown'],
  ])('linking: %s %o is %s', (status, details, expected) => {
    expect(linkCardFailure(new ApiError(status, 'x', details))).toBe(expected);
  });

  it('knows nothing about other errors', () => {
    expect(tillSignInFailure(new Error('x'))).toBe('unknown');
    expect(linkCardFailure(new Error('x'))).toBe('unknown');
  });
});

interface Call {
  method: string;
  path: string;
  search: string;
  authorization: string | null;
  body: unknown;
}

type Reply = (url: URL) => Response | Promise<Response>;

describe('requests at a running till', () => {
  let host: HTMLElement;
  let root: Root;
  let client: QueryClient;
  let replies: Record<string, Reply>;
  let calls: Call[];

  async function advance(milliseconds: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }

  async function mount<T>(useHook: () => T): Promise<{ current: T; client: QueryClient }> {
    const latest = {} as { current: T; client: QueryClient };
    function Probe() {
      latest.client = useQueryClient();
      latest.current = useHook();
      return null;
    }
    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          initialSession={login({ token: tillToken() })}
          queryClient={client}
          tokenKey="pos_jwt_token"
        >
          <Probe />
        </SudososApiProvider>,
      );
    });
    await advance(50);
    return latest;
  }

  async function settle<T>(work: () => Promise<T>): Promise<PromiseSettledResult<T>> {
    let result!: PromiseSettledResult<T>;
    await act(async () => {
      const done = Promise.allSettled([work()]);
      await vi.advanceTimersByTimeAsync(50);
      [result] = await done;
    });
    await advance(50);
    return result;
  }

  function stored(): string {
    return JSON.stringify([{ ...localStorage }, { ...sessionStorage }]);
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: NOW });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    client = createSudososQueryClient();
    localStorage.clear();
    localStorage.setItem(
      'pos_jwt_token',
      JSON.stringify({ token: tillToken(), expires: String(NOW_SECONDS + 24 * HOUR_SECONDS) }),
    );
    calls = [];
    const signedIn: Reply = () => Response.json(login({ token: personToken() }));
    replies = {
      '/authentication/member/pin': signedIn,
      '/authentication/pin': signedIn,
      '/authentication/nfc': signedIn,
    };
    vi.stubGlobal('fetch', async (request: Request) => {
      const url = new URL(request.url);
      const text = await request.clone().text();
      calls.push({
        method: request.method,
        path: url.pathname,
        search: url.search,
        authorization: request.headers.get('Authorization'),
        body: text ? JSON.parse(text) : undefined,
      });
      const reply = replies[url.pathname];
      return reply ? reply(url) : Response.json({}, { status: 404 });
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    client.clear();
    localStorage.clear();
    onlineManager.setOnline(true);
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it.each<[TillCredentials, string, object]>([
    [
      { method: 'member-pin', memberId: 12345, pin: PIN },
      '/authentication/member/pin',
      { memberId: 12345, pin: PIN, posId: 5 },
    ],
    [{ method: 'user-pin', userId: 12, pin: PIN }, '/authentication/pin', { userId: 12, pin: PIN, posId: 5 }],
    [{ method: 'card', code: '04e2a1' }, '/authentication/nfc', { nfcCode: '04e2a1', posId: 5 }],
  ])('signs in with %o using the till token', async (credentials, path, body) => {
    const hook = await mount(() => useTillSignIn(5));
    const result = await settle(() => hook.current.signIn(credentials));
    expect(result).toMatchObject({ status: 'fulfilled', value: { token: personToken() } });
    expect(calls).toEqual([
      { method: 'POST', path, search: '', authorization: `Bearer ${tillToken()}`, body },
    ]);
  });

  it('leaves nothing behind after a sign-in, and can try again at once', async () => {
    const hook = await mount(() => useTillSignIn(5));
    const credentials: TillCredentials = { method: 'member-pin', memberId: 12345, pin: PIN };
    replies['/authentication/member/pin'] = () =>
      Response.json({ code: 'INVALID_CREDENTIALS' }, { status: 401 });

    const failed = await settle(() => hook.current.signIn(credentials));
    expect(failed.status).toBe('rejected');
    expect(tillSignInFailure((failed as PromiseRejectedResult).reason)).toBe('wrong');
    expect(client.getMutationCache().getAll()).toEqual([]);

    replies['/authentication/member/pin'] = () => Response.json(login({ token: personToken() }));
    const succeeded = await settle(() => hook.current.signIn(credentials));
    expect(succeeded.status).toBe('fulfilled');
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(stored()).not.toContain(PIN);
    expect(stored()).not.toContain(personToken());
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(tillToken());
  });

  it('fails an offline sign-in at once and never sends it later', async () => {
    const hook = await mount(() => useTillSignIn(5));
    replies['/authentication/pin'] = () => Promise.reject(new TypeError('Failed to fetch'));
    onlineManager.setOnline(false);
    const result = await settle(() => hook.current.signIn({ method: 'user-pin', userId: 12, pin: PIN }));
    expect(result.status).toBe('rejected');
    expect(tillSignInFailure((result as PromiseRejectedResult).reason)).toBe('network');
    act(() => onlineManager.setOnline(true));
    await advance(5_000);
    expect(calls).toHaveLength(1);
  });

  it('loads who may ring up sales with the till token', async () => {
    const associates = { owner: { id: 3 }, ownerMembers: [], cashiers: [] };
    replies['/points-of-sale/5/associates'] = () => Response.json(associates);
    const hook = await mount(() => useTillAssociates(5));
    const result = await settle(() => hook.current.load());
    expect(result).toEqual({ status: 'fulfilled', value: associates });
    expect(calls.map((call) => call.authorization)).toEqual([`Bearer ${tillToken()}`]);
  });

  it('loads every till of a person with their token', async () => {
    replies['/users/9/points-of-sale'] = (url) => {
      const skip = Number(url.searchParams.get('skip'));
      const length = skip === 0 ? 500 : 1;
      return Response.json({
        _pagination: { count: 501 },
        records: Array.from({ length }, (_, index) => ({ id: skip + index + 1 })),
      });
    };
    const anna = person();
    const hook = await mount(() => useOwnTills(anna));
    await advance(100);
    expect(hook.current.tills).toHaveLength(501);
    expect(hook.current.isError).toBe(false);
    expect(calls.map((call) => call.authorization)).toEqual(Array(2).fill(`Bearer ${anna.token}`));
    const keys = client.getQueryCache().findAll({ queryKey: tillUserKey(9) });
    expect(keys).toHaveLength(1);
    expect(JSON.stringify(keys[0]!.queryKey)).not.toContain(anna.token);
  });

  it.each([
    ['no organ', []],
    ['only a deleted organ', [{ id: 3, deleted: true }]],
  ])('asks for no tills for someone in %s', async (_, organs) => {
    const nobody = person({ organs });
    const hook = await mount(() => useOwnTills(nobody));
    expect(hook.current.tills).toEqual([]);
    expect(hook.current.isError).toBe(false);
    act(() => hook.current.refetch());
    await advance(100);
    expect(calls).toEqual([]);
  });

  it('switches to another till and drops what it cached for the old one', async () => {
    replies['/authentication/points-of-sale/7'] = () => Response.json(login({ token: tillToken(7) }));
    const anna = person();
    const hook = await mount(() => useSwitchTill(anna));
    client.setQueryData(['old-till'], 'Bar');
    client.setQueryData(tillUserKey(9), 'Anna');
    const result = await settle(() => hook.current.mutateAsync(7));
    expect(result.status).toBe('fulfilled');
    expect(calls).toEqual([
      expect.objectContaining({
        method: 'GET',
        path: '/authentication/points-of-sale/7',
        authorization: `Bearer ${anna.token}`,
      }),
    ]);
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(tillToken(7));
    expect(client.getQueryData(['old-till'])).toBeUndefined();
    expect(client.getQueryData(tillUserKey(9))).toBeUndefined();
    expect(stored()).not.toContain(anna.token);
  });

  it('changes nothing when the till refuses the switch', async () => {
    replies['/authentication/points-of-sale/7'] = () => Response.json({}, { status: 403 });
    const anna = person();
    const hook = await mount(() => useSwitchTill(anna));
    client.setQueryData(['old-till'], 'Bar');
    const result = await settle(() => hook.current.mutateAsync(7));
    expect(result).toMatchObject({ status: 'rejected', reason: { status: 403 } });
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(tillToken());
    expect(client.getQueryData(['old-till'])).toBe('Bar');
  });

  it('links a card with the token of the person, and forgets the code', async () => {
    replies['/users/9/authenticators/nfc'] = () => new Response(null, { status: 204 });
    const anna = person();
    const hook = await mount(() => useLinkCard(anna));
    const result = await settle(() => hook.current.mutateAsync('04e2a1'));
    expect(result.status).toBe('fulfilled');
    expect(calls).toEqual([
      expect.objectContaining({
        method: 'PUT',
        path: '/users/9/authenticators/nfc',
        authorization: `Bearer ${anna.token}`,
        body: { nfcCode: '04e2a1' },
      }),
    ]);
    act(() => root.render(null));
    await advance(50);
    expect(client.getMutationCache().getAll()).toEqual([]);
    expect(stored()).not.toContain('04e2a1');
  });

  it('says that a card is in use', async () => {
    replies['/users/9/authenticators/nfc'] = () =>
      Response.json({ code: 'NFC_ALREADY_IN_USE' }, { status: 409 });
    const anna = person();
    const hook = await mount(() => useLinkCard(anna));
    const result = await settle(() => hook.current.mutateAsync('04e2a1'));
    expect(linkCardFailure((result as PromiseRejectedResult).reason)).toBe('in-use');
  });

  it('ignores a new token that is sent back for the person', async () => {
    replies['/users/9/authenticators/nfc'] = () =>
      new Response(null, {
        status: 204,
        headers: { 'Set-Authorization': personToken(NOW_SECONDS + 1) },
      });
    const anna = person();
    const hook = await mount(() => useLinkCard(anna));
    await settle(() => hook.current.mutateAsync('04e2a1'));
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(tillToken());
  });
});
