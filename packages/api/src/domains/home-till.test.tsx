// @vitest-environment happy-dom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { configureApiClient } from '../client-setup';
import type { AuthenticationResponse } from '../generated/types.gen';
import { getTokenFromStorage, setTokenInStorage } from '../token';
import {
  clearHomeOverrideSince,
  clearStoredHomeTill,
  consumeStartupHomeFlag,
  ensureHomeOverrideSince,
  hasCrossedHomeReset,
  HOME_TILL_RESET_HOUR,
  HOME_TILL_TIMEZONE,
  nextHomeResetAtMs,
  readHomeOverrideSince,
  readHomeTill,
  renewStoredHomeTill,
  saveHomeTill,
  syncHomeTillToken,
} from './home-till';

const NOW = new Date('2026-12-24T12:00:00Z');
const HOUR_SECONDS = 60 * 60;

function base64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function jwt(payload: object): string {
  return `${base64Url('{"alg":"none"}')}.${base64Url(JSON.stringify(payload))}.sig`;
}

function posToken(posId: number, lifetimeSeconds = 24 * HOUR_SECONDS, name?: string): string {
  const iat = Math.floor(Date.now() / 1000);
  return jwt({
    iat,
    exp: iat + lifetimeSeconds,
    user: {
      id: 50 + posId,
      type: 'POINT_OF_SALE',
      pointOfSale: name ? { id: posId, name } : { id: posId },
    },
    acceptedToS: 'NOT_REQUIRED',
  });
}

function memberToken(): string {
  const iat = Math.floor(Date.now() / 1000);
  return jwt({
    iat,
    exp: iat + HOUR_SECONDS,
    user: { id: 9, type: 'MEMBER' },
    acceptedToS: 'ACCEPTED',
  });
}

function authResponse(token: string, posId = 5): AuthenticationResponse {
  return {
    token,
    user: {
      id: 50 + posId,
      firstName: 'Bar',
      lastName: '',
      type: 'POINT_OF_SALE',
      active: true,
      deleted: false,
      canGoIntoDebt: false,
    },
    organs: [],
    organBranding: [],
    acceptedToS: 'NOT_REQUIRED',
    rolesWithPermissions: [],
  };
}

describe('nextHomeResetAtMs and hasCrossedHomeReset', () => {
  it('computes 05:00 CET before, after, and at exact 05:00', () => {
    const before = Date.parse('2026-01-15T03:30:00+01:00');
    expect(nextHomeResetAtMs(before)).toBe(Date.parse('2026-01-15T05:00:00+01:00'));

    const after = Date.parse('2026-01-15T22:15:00+01:00');
    expect(nextHomeResetAtMs(after)).toBe(Date.parse('2026-01-16T05:00:00+01:00'));

    const exact = Date.parse('2026-01-15T05:00:00+01:00');
    expect(nextHomeResetAtMs(exact)).toBe(Date.parse('2026-01-16T05:00:00+01:00'));

    expect(HOME_TILL_TIMEZONE).toBe('Europe/Amsterdam');
    expect(HOME_TILL_RESET_HOUR).toBe(5);
  });

  it('computes 05:00 CEST before, after, and at exact 05:00', () => {
    const before = Date.parse('2026-07-15T02:30:00+02:00');
    expect(nextHomeResetAtMs(before)).toBe(Date.parse('2026-07-15T05:00:00+02:00'));

    const after = Date.parse('2026-07-15T18:00:00+02:00');
    expect(nextHomeResetAtMs(after)).toBe(Date.parse('2026-07-16T05:00:00+02:00'));

    const exact = Date.parse('2026-07-15T05:00:00+02:00');
    expect(nextHomeResetAtMs(exact)).toBe(Date.parse('2026-07-16T05:00:00+02:00'));
  });

  it('handles DST spring-forward night (2026-03-28 -> 2026-03-29)', () => {
    const evening = Date.parse('2026-03-28T23:00:00+01:00');
    const reset = nextHomeResetAtMs(evening);
    expect(reset).toBe(Date.parse('2026-03-29T05:00:00+02:00'));
    expect(reset - evening).toBe(5 * 60 * 60 * 1000);

    const beforeJump = Date.parse('2026-03-29T01:30:00+01:00');
    expect(nextHomeResetAtMs(beforeJump)).toBe(Date.parse('2026-03-29T05:00:00+02:00'));
  });

  it('handles DST fall-back night (2026-10-24 -> 2026-10-25)', () => {
    const evening = Date.parse('2026-10-24T23:00:00+02:00');
    const reset = nextHomeResetAtMs(evening);
    expect(reset).toBe(Date.parse('2026-10-25T05:00:00+01:00'));
    expect(reset - evening).toBe(7 * 60 * 60 * 1000);

    const firstTwoThirty = Date.parse('2026-10-25T02:30:00+02:00');
    expect(nextHomeResetAtMs(firstTwoThirty)).toBe(Date.parse('2026-10-25T05:00:00+01:00'));
  });

  it('handles year rollover and leap day rollover', () => {
    const newYearsEve = Date.parse('2026-12-31T23:00:00+01:00');
    expect(nextHomeResetAtMs(newYearsEve)).toBe(Date.parse('2027-01-01T05:00:00+01:00'));

    const beforeLeapDay = Date.parse('2028-02-28T23:00:00+01:00');
    expect(nextHomeResetAtMs(beforeLeapDay)).toBe(Date.parse('2028-02-29T05:00:00+01:00'));

    const leapDayNight = Date.parse('2028-02-29T23:00:00+01:00');
    expect(nextHomeResetAtMs(leapDayNight)).toBe(Date.parse('2028-03-01T05:00:00+01:00'));
  });

  it('checks whether a reset boundary has been crossed', () => {
    const since = Date.parse('2026-01-15T22:00:00+01:00');
    const boundary = Date.parse('2026-01-16T05:00:00+01:00');
    expect(hasCrossedHomeReset(since, boundary - 1)).toBe(false);
    expect(hasCrossedHomeReset(since, boundary)).toBe(true);
    expect(hasCrossedHomeReset(since, boundary + 60_000)).toBe(true);
  });
});

describe('home till storage and startup flag', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    localStorage.clear();
    window.history.replaceState(null, '', '/');
  });

  afterEach(() => {
    localStorage.clear();
    window.history.replaceState(null, '', '/');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('rejects non-POS tokens for pos_home_jwt_token', () => {
    expect(() => setTokenInStorage(memberToken(), 'pos_home_jwt_token')).toThrow(
      'pos_home_jwt_token',
    );
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
  });

  it('saves, reads, syncs, expires, and clears stored home till', () => {
    const initial = posToken(5, 2 * HOUR_SECONDS, 'Bar');
    ensureHomeOverrideSince(NOW.getTime() - 1_000);
    const saved = saveHomeTill(initial, 'Main Bar');

    expect(saved.id).toBe(5);
    expect(saved.name).toBe('Main Bar');
    expect(readHomeOverrideSince()).toBeNull();
    expect(readHomeTill()).toEqual(saved);

    const rotated = posToken(5, 12 * HOUR_SECONDS, 'Bar');
    syncHomeTillToken(rotated, 'Renamed Bar');
    expect(readHomeTill()?.token).toBe(rotated);
    expect(readHomeTill()?.name).toBe('Renamed Bar');

    const otherTill = posToken(7, 12 * HOUR_SECONDS, 'Borrel');
    syncHomeTillToken(otherTill, 'Borrel');
    expect(readHomeTill()?.id).toBe(5);
    expect(readHomeTill()?.token).toBe(rotated);

    expect(readHomeTill(NOW.getTime() + 13 * HOUR_SECONDS * 1000)).toBeNull();
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
    expect(localStorage.getItem('pos_home_till_meta')).toBeNull();
  });

  it('tracks and clears override timestamps safely even with malformed storage', () => {
    localStorage.setItem('pos_home_override_since', 'not-a-number');
    expect(readHomeOverrideSince()).toBeNull();

    const first = ensureHomeOverrideSince(1_700_000_000_000);
    expect(first).toBe(1_700_000_000_000);
    expect(ensureHomeOverrideSince(1_700_000_050_000)).toBe(1_700_000_000_000);

    clearHomeOverrideSince();
    expect(readHomeOverrideSince()).toBeNull();
  });

  it('consumes ?home=1 and scrubs only the home param', () => {
    window.history.replaceState({ from: 'kiosk' }, '', '/?home=1');
    expect(consumeStartupHomeFlag()).toBe(true);
    expect(window.location.pathname).toBe('/');
    expect(window.location.search).toBe('');
    expect(window.history.state).toEqual({ from: 'kiosk' });
    expect(consumeStartupHomeFlag()).toBe(false);
  });

  it('consumes ?foo=bar&home=true#hash case-insensitively while preserving other params and hash', () => {
    window.history.replaceState(null, '', '/checkout?foo=bar&home=TRUE#hash');
    expect(consumeStartupHomeFlag()).toBe(true);
    expect(window.location.pathname).toBe('/checkout');
    expect(window.location.search).toBe('?foo=bar');
    expect(window.location.hash).toBe('#hash');
  });

  it('returns false and leaves URL untouched when home flag is absent or false', () => {
    window.history.replaceState(null, '', '/checkout?foo=bar#hash');
    expect(consumeStartupHomeFlag()).toBe(false);
    expect(window.location.search).toBe('?foo=bar');
    expect(window.location.hash).toBe('#hash');

    window.history.replaceState(null, '', '/?home=0');
    expect(consumeStartupHomeFlag()).toBe(false);
    expect(window.location.search).toBe('?home=0');
  });

  it('handles missing or throwing localStorage and missing window cleanly', () => {
    const originalStorage = globalThis.localStorage;
    const originalWindow = globalThis.window;
    try {
      vi.stubGlobal('localStorage', {
        getItem: () => {
          throw new Error('blocked');
        },
        setItem: () => {
          throw new Error('blocked');
        },
        removeItem: () => {
          throw new Error('blocked');
        },
      });

      expect(readHomeOverrideSince()).toBeNull();
      expect(ensureHomeOverrideSince(1_700_000_000_000)).toBe(1_700_000_000_000);
      expect(() => clearHomeOverrideSince()).not.toThrow();

      vi.stubGlobal('localStorage', undefined);
      expect(readHomeOverrideSince()).toBeNull();
      expect(ensureHomeOverrideSince(1_700_000_000_000)).toBe(1_700_000_000_000);
      expect(() => clearHomeOverrideSince()).not.toThrow();

      vi.stubGlobal('window', undefined);
      expect(consumeStartupHomeFlag()).toBe(false);
    } finally {
      vi.stubGlobal('localStorage', originalStorage);
      vi.stubGlobal('window', originalWindow);
    }
  });

  it('resolves fallback names and ignores corrupt or mismatched metadata', () => {
    const namedToken = posToken(5, 2 * HOUR_SECONDS, 'Token Bar');
    setTokenInStorage(namedToken, 'pos_home_jwt_token');
    expect(readHomeTill()?.name).toBe('Token Bar');

    localStorage.setItem('pos_home_till_meta', '{not-json');
    expect(readHomeTill()?.name).toBe('Token Bar');

    localStorage.setItem('pos_home_till_meta', JSON.stringify({ id: 'bad', name: 42 }));
    expect(readHomeTill()?.name).toBe('Token Bar');

    localStorage.setItem('pos_home_till_meta', JSON.stringify({ id: 99, name: 'Wrong Till' }));
    expect(readHomeTill()?.name).toBe('Token Bar');

    const unnamedToken = posToken(6, 2 * HOUR_SECONDS);
    setTokenInStorage(unnamedToken, 'pos_home_jwt_token');
    localStorage.removeItem('pos_home_till_meta');
    expect(readHomeTill()?.name).toBe('Till 6');
  });

  it('clears undecodable or non-POS home tokens on read and rejects missing pos id on save', () => {
    const futureExp = String(Math.floor(NOW.getTime() / 1000) + HOUR_SECONDS);
    localStorage.setItem(
      'pos_home_jwt_token',
      JSON.stringify({ token: 'not-a-jwt', expires: futureExp }),
    );
    expect(readHomeTill()).toBeNull();
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();

    localStorage.setItem(
      'pos_home_jwt_token',
      JSON.stringify({ token: memberToken(), expires: futureExp }),
    );
    expect(readHomeTill()).toBeNull();
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();

    const missingIdToken = jwt({
      exp: Math.floor(NOW.getTime() / 1000) + HOUR_SECONDS,
      user: { id: 50, type: 'POINT_OF_SALE', pointOfSale: {} },
    });
    expect(() => saveHomeTill(missingIdToken)).toThrow('pos_home_jwt_token');
  });

  it('handles syncHomeTillToken edge cases without corrupting stored home till', () => {
    syncHomeTillToken(posToken(5, 2 * HOUR_SECONDS, 'Bar'), 'Bar');
    expect(readHomeTill()).toBeNull();

    const initial = posToken(5, 2 * HOUR_SECONDS, 'Bar');
    saveHomeTill(initial, 'Main Bar');

    syncHomeTillToken('not-a-jwt', 'Ignored');
    expect(readHomeTill()?.token).toBe(initial);
    expect(readHomeTill()?.name).toBe('Main Bar');

    const noExpSameTill = jwt({
      user: { id: 55, type: 'POINT_OF_SALE', pointOfSale: { id: 5 } },
    });
    syncHomeTillToken(noExpSameTill, 'Ignored');
    expect(readHomeTill()?.token).toBe(initial);
    expect(readHomeTill()?.name).toBe('Main Bar');

    syncHomeTillToken(initial, '');
    expect(readHomeTill()?.token).toBe(initial);
    expect(readHomeTill()?.name).toBe('Main Bar');
  });
});

describe('renewStoredHomeTill', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
    localStorage.clear();
    configureApiClient({ baseUrl: 'http://api.test', tokenKey: 'pos_jwt_token' });
  });

  afterEach(() => {
    localStorage.clear();
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('returns none when no home till is stored or when stored token is expired', async () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    expect(await renewStoredHomeTill()).toBe('none');
    expect(fetchSpy).not.toHaveBeenCalled();

    saveHomeTill(posToken(5, 60), 'Bar');
    vi.setSystemTime(NOW.getTime() + 120_000);
    expect(await renewStoredHomeTill()).toBe('none');
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('refreshes and persists the new token on success', async () => {
    const initial = posToken(5, 2 * HOUR_SECONDS);
    const fresh = posToken(5, 24 * HOUR_SECONDS);
    saveHomeTill(initial, 'Bar');

    vi.stubGlobal('fetch', async (request: Request) => {
      expect(request.headers.get('Authorization')).toBe(`Bearer ${initial}`);
      return Response.json(authResponse(fresh, 5));
    });

    expect(await renewStoredHomeTill()).toBe('refreshed');
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(fresh);
    expect(readHomeTill()?.name).toBe('Bar');
  });

  it('clears storage and returns revoked on 401', async () => {
    saveHomeTill(posToken(5, 2 * HOUR_SECONDS), 'Bar');
    ensureHomeOverrideSince(NOW.getTime());

    vi.stubGlobal('fetch', async () =>
      Response.json({ code: 'INVALID_TOKEN' }, { status: 401 }),
    );

    expect(await renewStoredHomeTill()).toBe('revoked');
    expect(getTokenFromStorage('pos_home_jwt_token')).toBeNull();
    expect(localStorage.getItem('pos_home_till_meta')).toBeNull();
    expect(localStorage.getItem('pos_home_override_since')).toBeNull();
  });

  it('keeps stored token and returns failed on 500 or network error', async () => {
    const initial = posToken(5, 2 * HOUR_SECONDS);
    saveHomeTill(initial, 'Bar');

    vi.stubGlobal('fetch', async () =>
      Response.json({ message: 'Server error' }, { status: 500 }),
    );

    expect(await renewStoredHomeTill()).toBe('failed');
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(initial);

    vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('Failed to fetch')));

    expect(await renewStoredHomeTill()).toBe('failed');
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(initial);

    clearStoredHomeTill();
    expect(readHomeTill()).toBeNull();
  });

  it('returns none when the stored home token changes before renewal finishes', async () => {
    const first = posToken(5, 2 * HOUR_SECONDS);
    const replacement = posToken(7, 12 * HOUR_SECONDS);
    const fresh = posToken(5, 24 * HOUR_SECONDS);
    saveHomeTill(first, 'Bar');

    vi.stubGlobal('fetch', async () => {
      saveHomeTill(replacement, 'Borrel');
      return Response.json(authResponse(fresh, 5));
    });

    expect(await renewStoredHomeTill()).toBe('none');
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(replacement);

    const third = posToken(8, 12 * HOUR_SECONDS);
    vi.stubGlobal('fetch', async () => {
      saveHomeTill(third, 'Kantine');
      return Response.json({ code: 'INVALID_TOKEN' }, { status: 401 });
    });

    expect(await renewStoredHomeTill()).toBe('none');
    expect(getTokenFromStorage('pos_home_jwt_token')?.token).toBe(third);
  });
});
