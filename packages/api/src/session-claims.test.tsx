// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { client } from './generated/client.gen';
import type { AuthenticationResponse } from './generated/types.gen';
import {
  createSudososQueryClient,
  getTokenFromStorage,
  setTokenInStorage,
  SudososApiProvider,
  useSession,
  type SessionContextValue,
} from './index';

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  return `${toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }))}.${toBase64Url(JSON.stringify(payload))}.sig`;
}

function tokenFor(roles: string[], expiresIn: number): string {
  return makeFakeJwt({
    exp: Math.floor(Date.now() / 1000) + expiresIn,
    user: { id: 7 },
    acceptedToS: 'ACCEPTED',
    roles,
  });
}

function sessionWith(token: string, roles: string[], invoiceGrant: boolean): AuthenticationResponse {
  return {
    token,
    user: {
      id: 7,
      firstName: 'Anna',
      lastName: 'Jansen',
      active: true,
      type: 'MEMBER',
      deleted: false,
      ofAge: true,
      canGoIntoDebt: false,
    } as AuthenticationResponse['user'],
    roles,
    organs: [],
    organBranding: [],
    acceptedToS: 'ACCEPTED',
    rolesWithPermissions: invoiceGrant
      ? [
          {
            id: 9,
            name: 'Treasurer',
            systemDefault: false,
            permissions: [
              {
                entity: 'Invoice',
                actions: [{ action: 'get', relations: [{ relation: 'all', attributes: ['*'] }] }],
              },
            ],
          },
        ]
      : [],
  };
}

describe('sliding refresh that changes session claims', () => {
  let host: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    localStorage.clear();
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('refreshes once and takes the new roles and permissions without a new sign-in', async () => {
    const original = tokenFor(['User'], 3600);
    const rotated = tokenFor(['User', 'Treasurer'], 3660);
    const fresh = tokenFor(['User', 'Treasurer'], 3720);
    setTokenInStorage(original);

    let refreshCalls = 0;
    let releaseRefresh!: () => void;
    const refreshGate = new Promise<void>((resolve) => {
      releaseRefresh = resolve;
    });
    vi.stubGlobal('fetch', async (request: Request) => {
      if (new URL(request.url).pathname.endsWith('/authentication/refreshToken')) {
        refreshCalls += 1;
        expect(request.headers.get('Authorization')).toBe(`Bearer ${original}`);
        await refreshGate;
        return Response.json(sessionWith(fresh, ['User', 'Treasurer'], true));
      }
      return Response.json({}, { headers: { 'Set-Authorization': rotated } });
    });

    let observed!: SessionContextValue;
    function Probe() {
      observed = useSession();
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          initialSession={sessionWith(original, ['User'], false)}
          queryClient={createSudososQueryClient()}
        >
          <Probe />
        </SudososApiProvider>,
      );
    });
    expect(observed.can('get', 'all', 'Invoice', '*')).toBe(false);

    await act(async () => {
      await Promise.all([client.get({ url: '/balances/7' }), client.get({ url: '/users/7' })]);
    });
    expect(refreshCalls).toBe(1);
    expect(getTokenFromStorage()?.token).toBe(original);

    await act(async () => {
      releaseRefresh();
      await refreshGate;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(refreshCalls).toBe(1);
    expect(observed.token).toBe(fresh);
    expect(observed.can('get', 'all', 'Invoice', '*')).toBe(true);
    expect(getTokenFromStorage()?.token).toBe(fresh);
  });

  it('keeps the session when the refresh fails, and tries again on the next rotation', async () => {
    const original = tokenFor(['User', 'Treasurer'], 3600);
    const rotated = tokenFor(['User'], 3660);
    const fresh = tokenFor(['User'], 3720);
    setTokenInStorage(original);

    let refreshCalls = 0;
    vi.stubGlobal('fetch', async (request: Request) => {
      if (new URL(request.url).pathname.endsWith('/authentication/refreshToken')) {
        refreshCalls += 1;
        return refreshCalls === 1
          ? new Response(null, { status: 502 })
          : Response.json(sessionWith(fresh, ['User'], false));
      }
      return Response.json({}, { headers: { 'Set-Authorization': rotated } });
    });

    let observed!: SessionContextValue;
    function Probe() {
      observed = useSession();
      return null;
    }

    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          initialSession={sessionWith(original, ['User', 'Treasurer'], true)}
          queryClient={createSudososQueryClient()}
        >
          <Probe />
        </SudososApiProvider>,
      );
    });

    await act(async () => {
      await client.get({ url: '/balances/7' });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(refreshCalls).toBe(1);
    expect(observed.token).toBe(original);
    expect(observed.can('get', 'all', 'Invoice', '*')).toBe(true);

    await act(async () => {
      await client.get({ url: '/balances/7' });
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    expect(refreshCalls).toBe(2);
    expect(observed.token).toBe(fresh);
    expect(observed.can('get', 'all', 'Invoice', '*')).toBe(false);
  });
});
