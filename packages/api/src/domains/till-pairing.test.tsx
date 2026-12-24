// @vitest-environment happy-dom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticationResponse, PointOfSaleWithContainersResponse } from '../generated/types.gen';
import {
  ApiError,
  createSudososQueryClient,
  getTokenFromStorage,
  mayPairTill,
  resolvePosSession,
  SudososApiProvider,
  tillPairingFailure,
  usePosSession,
  useSession,
  useTillPairingSession,
  type PosSession,
  type TillPairingState,
} from '../index';
import type { PosSessionInput } from './pos-session';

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

function storeTillToken(token: string, expires?: string): void {
  const { exp } = JSON.parse(atob(token.split('.')[1]!)) as { exp: number };
  localStorage.setItem('pos_jwt_token', JSON.stringify({ token, expires: expires ?? String(exp) }));
}

type Reply = () => Response | Promise<Response>;

const invalidToken: Reply = () => Response.json({ code: 'INVALID_TOKEN' }, { status: 401 });
const maintenance: Reply = () => Response.json({ code: 'MAINTENANCE' }, { status: 503 });
const noNetwork: Reply = () => Promise.reject(new TypeError('Failed to fetch'));

describe('what the till shows', () => {
  const paired: PosSessionInput = {
    token: 'token',
    hadToken: true,
    hydrationStatus: 'ready',
    offline: false,
    maintenanceMode: false,
    pointOfSale: borrel,
    pointOfSaleFailed: false,
  };
  const starting: PosSessionInput = { ...paired, hydrationStatus: 'pending', pointOfSale: undefined };

  it.each<[string, PosSessionInput, PosSession]>([
    ['the paired till', paired, { state: 'paired', pointOfSale: borrel }],
    ['no connection before anything else', { ...paired, offline: true, maintenanceMode: true }, { state: 'offline' }],
    ['maintenance over the paired till', { ...paired, maintenanceMode: true }, { state: 'maintenance' }],
    ['the till while one reload fails', { ...paired, pointOfSaleFailed: true }, { state: 'paired', pointOfSale: borrel }],
    ['that it is checking at startup', starting, { state: 'checking' }],
    ['a failure when the refresh fails', { ...starting, hydrationStatus: 'error' }, { state: 'failed' }],
    ['a failure when the till does not load', { ...starting, pointOfSaleFailed: true }, { state: 'failed' }],
    ['pairing on a new till', { ...starting, token: null, hadToken: false }, { state: 'unpaired', lostPairing: false }],
    ['a lost pairing', { ...starting, token: null }, { state: 'unpaired', lostPairing: true }],
  ])('shows %s', (_, input, expected) => {
    expect(resolvePosSession(input)).toEqual(expected);
  });
});

describe('who may pair a till', () => {
  const organ = { id: 9, deleted: false };
  const grants =
    (...relations: string[]) =>
    (_action: string, relation: string | readonly string[]) =>
      relations.includes(relation as string);

  it.each([
    ['a member of the owning organ', grants('organ'), [organ], true],
    ['a member of another organ', grants('organ'), [{ id: 8, deleted: false }], false],
    ['a member of a deleted organ', grants('organ'), [{ id: 9, deleted: true }], false],
    ['someone who may pair every till', grants('all'), [], true],
    ['an organ member without the permission', grants(), [organ], false],
  ])('%s', (_, can, organs, expected) => {
    expect(mayPairTill({ user: { id: 1 }, organs, can }, 9)).toBe(expected);
  });

  it('the owner of the till', () => {
    expect(mayPairTill({ user: { id: 9 }, organs: [], can: grants('own') }, 9)).toBe(true);
  });
});

describe('why pairing failed', () => {
  it.each([
    [400, 'INVALID_CODE', 'wrong-code'],
    [404, 'SESSION_NOT_FOUND', 'session-ended'],
    [410, 'SESSION_EXPIRED', 'session-ended'],
    [410, 'SESSION_CLOSED', 'session-ended'],
    [409, 'SESSION_ALREADY_APPROVED', 'already-approved'],
    [404, 'POS_NOT_FOUND', 'till-not-found'],
    [403, undefined, 'forbidden'],
    [503, undefined, 'maintenance'],
    [0, undefined, 'network'],
    [500, 'INTERNAL_SERVER_ERROR', 'unknown'],
  ])('%s %s is %s', (status, code, expected) => {
    expect(tillPairingFailure(new ApiError(status, 'x', code ? { code } : ''))).toBe(expected);
  });
});

describe('a running till', () => {
  let host: HTMLElement;
  let root: Root;
  let replies: Record<string, Reply>;
  let calls: { path: string; authorization: string | null }[];
  let shown: PosSession;
  let unpair: () => void;
  let pairing: TillPairingState | undefined;

  function Unpaired() {
    pairing = useTillPairingSession();
    return null;
  }

  function Probe() {
    const { token } = useSession();
    ({ posSession: shown, unpair } = usePosSession());
    return token === null ? <Unpaired /> : null;
  }

  async function advance(milliseconds: number): Promise<void> {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(milliseconds);
    });
  }

  async function start(): Promise<void> {
    act(() => {
      root.render(
        <SudososApiProvider
          baseUrl="http://api.test"
          hydrationRetryIntervalMs={10_000}
          queryClient={createSudososQueryClient()}
          tokenKey="pos_jwt_token"
        >
          <Probe />
        </SudososApiProvider>,
      );
    });
    await advance(100);
  }

  const callsTo = (path: string) => calls.filter((call) => call.path === path);

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.useFakeTimers({ now: NOW });
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
    localStorage.clear();
    calls = [];
    pairing = undefined;
    let sessions = 0;
    replies = {
      '/ping': () => Response.json({ maintenanceMode: false }),
      '/points-of-sale/5': () => Response.json(borrel),
      '/authentication/refresh-token': () => Response.json(tillLogin(tillToken(14 * DAY_SECONDS, 2))),
      '/authentication/till-pairing/sessions': () => {
        sessions += 1;
        return Response.json(
          {
            sessionId: `s${sessions}`,
            deviceSecret: `secret${sessions}`,
            code: `K7M4P${sessions + 1}`,
            pairUrl: `https://sudosos.test/pair?session=s${sessions}`,
            expiresAt: NOW.toISOString(),
          },
          { status: 201 },
        );
      },
    };
    vi.stubGlobal('fetch', async (request: Request) => {
      const path = new URL(request.url).pathname;
      calls.push({ path, authorization: request.headers.get('Authorization') });
      const reply = replies[path] ?? (() => Response.json({ status: 'PENDING' }, { status: 202 }));
      return reply();
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    host.remove();
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('gets a full new lifetime when it starts', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS));
    await start();
    expect(shown).toEqual({ state: 'paired', pointOfSale: borrel });
    const expires = Number(getTokenFromStorage('pos_jwt_token')?.expires);
    expect(expires - NOW.getTime() / 1000).toBeGreaterThanOrEqual(14 * DAY_SECONDS);
  });

  it.each([
    ['the network is down', noNetwork, 'offline'],
    ['SudoSOS is in maintenance', maintenance, 'maintenance'],
    ['the server fails', () => Response.json({}, { status: 500 }), 'failed'],
  ])('stays paired and recovers by itself when %s at startup', async (_, broken, state) => {
    const token = tillToken(2 * DAY_SECONDS);
    storeTillToken(token);
    const healthy = { ...replies };
    replies['/authentication/refresh-token'] = broken;
    replies['/points-of-sale/5'] = broken;
    if (state === 'offline') replies['/ping'] = broken;
    if (state === 'maintenance') replies['/ping'] = () => Response.json({ maintenanceMode: true });
    await start();
    await advance(5_000);
    expect(shown.state).toBe(state);
    expect(getTokenFromStorage('pos_jwt_token')?.token).toBe(token);

    replies = healthy;
    await advance(21_000);
    expect(shown.state).toBe('paired');
  });

  it('notices within a minute that it lost its pairing, and shows a code', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS));
    await start();
    replies['/points-of-sale/5'] = invalidToken;
    await advance(60_500);
    expect(shown).toEqual({ state: 'unpaired', lostPairing: true });
    expect(getTokenFromStorage('pos_jwt_token')).toBeNull();
    await advance(100);
    expect(pairing).toMatchObject({ state: 'ready', code: 'K7M4P2' });
    expect(callsTo('/authentication/till-pairing/sessions')).toHaveLength(1);
  });

  it('does not call it a lost pairing when it is unpaired on purpose', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS));
    await start();
    act(() => unpair());
    await advance(100);
    expect(shown).toEqual({ state: 'unpaired', lostPairing: false });
    expect(getTokenFromStorage('pos_jwt_token')).toBeNull();
    expect(pairing).toMatchObject({ state: 'ready', code: 'K7M4P2' });
  });

  it('still notices a lost pairing after it was unpaired on purpose and paired again', async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS));
    await start();
    act(() => unpair());
    await advance(100);
    replies['/authentication/till-pairing/sessions/s1/claim'] = () =>
      Response.json(tillLogin(tillToken(14 * DAY_SECONDS)));
    await advance(3_000);
    expect(shown.state).toBe('paired');
    replies['/points-of-sale/5'] = invalidToken;
    await advance(60_500);
    expect(shown).toEqual({ state: 'unpaired', lostPairing: true });
  });

  it('removes an expired token without sending it', async () => {
    storeTillToken(tillToken(-DAY_SECONDS));
    await start();
    expect(shown).toEqual({ state: 'unpaired', lostPairing: true });
    expect(getTokenFromStorage('pos_jwt_token')).toBeNull();
    expect(calls.every((call) => call.authorization === null)).toBe(true);
  });

  it('renews its token every twelve hours without reloading the till', { timeout: 30_000 }, async () => {
    storeTillToken(tillToken(2 * DAY_SECONDS));
    await start();
    const before = callsTo('/authentication/refresh-token').length;
    const states = new Set<string>();
    for (let hour = 0; hour < 13; hour += 1) {
      await advance(60 * 60 * 1000);
      states.add(shown.state);
    }
    expect(callsTo('/authentication/refresh-token')).toHaveLength(before + 1);
    expect([...states]).toEqual(['paired']);
  });

  it('replaces a code that no longer works', async () => {
    await start();
    expect(pairing).toMatchObject({ code: 'K7M4P2' });
    replies['/authentication/till-pairing/sessions/s1/claim'] = () =>
      Response.json({ code: 'SESSION_EXPIRED' }, { status: 410 });
    await advance(2_500);
    expect(pairing).toMatchObject({ state: 'ready', code: 'K7M4P3' });
    expect(callsTo('/authentication/till-pairing/sessions')).toHaveLength(2);
  });

  it('keeps asking for its token when the answer is lost, and then pairs', async () => {
    await start();
    replies['/authentication/till-pairing/sessions/s1/claim'] = noNetwork;
    await advance(6_000);
    expect(shown.state).toBe('unpaired');
    expect(callsTo('/authentication/till-pairing/sessions')).toHaveLength(1);

    replies['/authentication/till-pairing/sessions/s1/claim'] = () =>
      Response.json(tillLogin(tillToken(14 * DAY_SECONDS)));
    await advance(3_000);
    await advance(100);
    expect(shown).toEqual({ state: 'paired', pointOfSale: borrel });
    expect(getTokenFromStorage('pos_jwt_token')).not.toBeNull();
    expect(getTokenFromStorage('jwt_token')).toBeNull();
  });

  it('keeps the same code through a short outage, because it may already be approved', async () => {
    await start();
    const healthy = { ...replies };
    replies['/ping'] = noNetwork;
    replies['/authentication/till-pairing/sessions/s1/claim'] = noNetwork;
    await advance(20_000);
    expect(shown.state).toBe('offline');
    replies = healthy;
    await advance(12_000);
    expect(shown.state).toBe('unpaired');
    expect(pairing).toMatchObject({ code: 'K7M4P2' });
    expect(callsTo('/authentication/till-pairing/sessions')).toHaveLength(1);
  });
});
