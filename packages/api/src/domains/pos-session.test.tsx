// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticationResponse, PointOfSaleWithContainersResponse } from '../generated/types.gen';
import {
  createSudososQueryClient,
  getTokenFromStorage,
  SudososApiProvider,
  usePosSession,
  useRefreshTillToken,
  useSession,
  type PosSession,
} from '../index';

const DAY_SECONDS = 24 * 60 * 60;
const NOW = new Date('2026-12-24T12:00:00Z');

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function tillToken(lifetimeSeconds: number, issue = 1): string {
  const payload = {
    exp: Math.floor(Date.now() / 1000) + lifetimeSeconds,
    user: { id: 50, type: 'POINT_OF_SALE', pointOfSale: { id: 5 } },
    acceptedToS: 'NOT_REQUIRED',
    issue,
  };
  return `${base64Url('{"alg":"none"}')}.${base64Url(JSON.stringify(payload))}.sig`;
}

function tillLogin(token: string): AuthenticationResponse {
  return {
    token,
    user: { id: 50, firstName: 'Borrel', lastName: '', type: 'POINT_OF_SALE', active: true },
    organs: [],
    organBranding: [],
    acceptedToS: 'NOT_REQUIRED',
    rolesWithPermissions: [],
  } as unknown as AuthenticationResponse;
}

const borrel = { id: 5, name: 'Borrel' } as PointOfSaleWithContainersResponse;

function storeTillToken(token: string): void {
  const { exp } = JSON.parse(atob(token.split('.')[1]!)) as { exp: number };
  localStorage.setItem('pos_jwt_token', JSON.stringify({ token, expires: String(exp) }));
}

type Reply = (request: Request) => Response | Promise<Response>;

const neverAnswers: Reply = ({ signal }) =>
  new Promise((_resolve, reject) => {
    signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
  });

describe('useRefreshTillToken', () => {
  let host: HTMLElement;
  let root: Root;
  let replies: Record<string, Reply>;
  let refreshCount: number;
  let sessionToken: string | null;
  let posSession: PosSession;
  let refreshTillToken: () => Promise<boolean>;

  function Probe() {
    ({ token: sessionToken } = useSession());
    ({ posSession } = usePosSession());
    refreshTillToken = useRefreshTillToken();
    return null;
  }

  async function start() {
    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          queryClient={createSudososQueryClient()}
          tokenKey="pos_jwt_token"
        >
          <Probe />
        </SudososApiProvider>,
      );
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(100);
    });
  }

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: NOW });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    localStorage.clear();
    refreshCount = 0;
    replies = {
      '/ping': () => Response.json({ maintenanceMode: false }),
      '/points-of-sale/5': () => Response.json(borrel),
      '/authentication/refresh-token': () => {
        refreshCount += 1;
        return Response.json(tillLogin(tillToken(14 * DAY_SECONDS, refreshCount + 1)));
      },
    };
    vi.stubGlobal('fetch', async (request: Request) => {
      const path = new URL(request.url).pathname;
      const reply = replies[path] ?? (() => Response.json({}, { status: 404 }));
      return reply(request);
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('refreshes the till token, updates the session, and returns true', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS, 1));
    await start();
    expect(posSession).toEqual({ state: 'paired', pointOfSale: borrel });
    const previousToken = sessionToken;
    const rotated = tillToken(14 * DAY_SECONDS, 99);
    replies['/authentication/refresh-token'] = () => Response.json(tillLogin(rotated));

    let ok = false;
    await act(async () => {
      ok = await refreshTillToken();
    });

    expect(ok).toBe(true);
    expect(sessionToken).toBe(rotated);
    expect(sessionToken).not.toBe(previousToken);
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(rotated);
    expect(posSession).toEqual({ state: 'paired', pointOfSale: borrel });
  });

  it('is offline within 30 seconds when the server stops answering, and comes back', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS, 1));
    await start();
    const answers = replies['/ping']!;
    replies['/ping'] = neverAnswers;
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(posSession).toEqual({ state: 'offline' });
    replies['/ping'] = answers;
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(posSession).toEqual({ state: 'paired', pointOfSale: borrel });
  });

  it('checks the connection at once when the browser says it is online again', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS, 1));
    await start();
    const answers = replies['/ping']!;
    replies['/ping'] = () => Promise.reject(new TypeError('Failed to fetch'));
    act(() => void window.dispatchEvent(new Event('offline')));
    await act(() => vi.advanceTimersByTimeAsync(15_000));
    expect(posSession).toEqual({ state: 'offline' });
    replies['/ping'] = answers;
    act(() => void window.dispatchEvent(new Event('online')));
    await act(() => vi.advanceTimersByTimeAsync(500));
    expect(posSession).toEqual({ state: 'paired', pointOfSale: borrel });
  });

  it('returns false and preserves the session when refresh fails with an HTTP error', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS, 1));
    await start();
    const previousToken = sessionToken;
    replies['/authentication/refresh-token'] = () =>
      Response.json({ message: 'Server error' }, { status: 500 });

    let ok = true;
    await act(async () => {
      ok = await refreshTillToken();
    });

    expect(ok).toBe(false);
    expect(sessionToken).toBe(previousToken);
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(previousToken);
  });

  it('returns false when the network request rejects', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS, 1));
    await start();
    replies['/authentication/refresh-token'] = () =>
      Promise.reject(new TypeError('Failed to fetch'));

    let ok = true;
    await act(async () => {
      ok = await refreshTillToken();
    });

    expect(ok).toBe(false);
  });

  it('returns false without calling the server when no till token is stored', async () => {
    await start();
    const before = refreshCount;

    let ok = true;
    await act(async () => {
      ok = await refreshTillToken();
    });

    expect(ok).toBe(false);
    expect(refreshCount).toBe(before);
  });

  it('ignores a stale refresh response when the stored till token changed mid-flight', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS, 1));
    await start();
    const replacement = tillToken(14 * DAY_SECONDS, 50);
    const stale = tillToken(14 * DAY_SECONDS, 51);
    replies['/authentication/refresh-token'] = () => {
      storeTillToken(replacement);
      return Response.json(tillLogin(stale));
    };

    let ok = true;
    await act(async () => {
      ok = await refreshTillToken();
    });

    expect(ok).toBe(false);
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(replacement);
  });
});
