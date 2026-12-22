// @vitest-environment happy-dom
import { setTokenInStorage, type SessionState } from '@sudosos/api';
import { createMemoryHistory, isRedirect } from '@tanstack/react-router';
import { afterEach, describe, expect, it } from 'vitest';
import { createBackofficeRouter, parseSearch, stringifySearch } from '../router';
import { redirectTo } from './guards';
import {
  BACKOFFICE_BASE,
  isWalletAppPath,
  publicBackofficeHref,
  readBackofficeNextParam,
  routeRedirect,
  safeBackofficeNext,
  SESSION_ENTRY_PATHS,
} from './route-access.pure';

const futureExp = Math.floor(Date.now() / 1000) + 3600;

function makeJwt(payload: object): string {
  return `${btoa('{"alg":"none"}')}.${btoa(JSON.stringify({ exp: futureExp, ...payload }))}.sig`;
}

const fullToken = makeJwt({ user: { id: 1, type: 'LOCAL_ADMIN' }, acceptedToS: 'ACCEPTED' });
const preTosToken = makeJwt({ user: { id: 1, type: 'LOCAL_ADMIN' }, acceptedToS: 'NOT_ACCEPTED' });
const posToken = makeJwt({ user: { id: 2, type: 'POINT_OF_SALE' }, acceptedToS: 'NOT_REQUIRED' });
const integrationToken = makeJwt({ user: { id: 3, type: 'INTEGRATION' }, acceptedToS: 'NOT_REQUIRED' });
const lesserToken = makeJwt({
  user: { id: 4, type: 'MEMBER' },
  acceptedToS: 'NOT_ACCEPTED',
  posId: 12,
});

const anonymous: Pick<SessionState, 'token' | 'user' | 'acceptedToS'> = {
  token: null,
  user: null,
  acceptedToS: null,
};

const authenticated: Pick<SessionState, 'token' | 'user' | 'acceptedToS'> = {
  token: fullToken,
  user: { id: 1, type: 'LOCAL_ADMIN' },
  acceptedToS: 'ACCEPTED',
};

const preTos: Pick<SessionState, 'token' | 'user' | 'acceptedToS'> = {
  token: preTosToken,
  user: { id: 1, type: 'LOCAL_ADMIN' },
  acceptedToS: 'NOT_ACCEPTED',
};

const posSession: Pick<SessionState, 'token' | 'user' | 'acceptedToS'> = {
  token: posToken,
  user: { id: 2, type: 'POINT_OF_SALE' },
  acceptedToS: 'NOT_REQUIRED',
};

const integrationSession: Pick<SessionState, 'token' | 'user' | 'acceptedToS'> = {
  token: integrationToken,
  user: { id: 3, type: 'INTEGRATION' },
  acceptedToS: 'NOT_REQUIRED',
};

const preTosLesserSession: Pick<SessionState, 'token' | 'user' | 'acceptedToS'> = {
  token: lesserToken,
  user: { id: 4, type: 'MEMBER' },
  acceptedToS: 'NOT_ACCEPTED',
};

function at(href: string, publicHref?: string) {
  return {
    href,
    publicHref,
    searchStr: href.includes('?') ? href.slice(href.indexOf('?')) : '',
  };
}

describe('safeBackofficeNext and path helpers', () => {
  it('preserves safe same-origin paths including queries and falls back to /backoffice', () => {
    expect(safeBackofficeNext('/backoffice/users?page=2')).toBe('/backoffice/users?page=2');
    expect(safeBackofficeNext('/backoffice/?ref=1')).toBe('/backoffice/?ref=1');
    expect(safeBackofficeNext('/profile')).toBe('/profile');
    expect(safeBackofficeNext('/')).toBe('/');
    expect(safeBackofficeNext(undefined)).toBe(BACKOFFICE_BASE);
    expect(safeBackofficeNext('')).toBe(BACKOFFICE_BASE);
    expect(safeBackofficeNext('https://evil.example')).toBe(BACKOFFICE_BASE);
    expect(safeBackofficeNext('//evil.example')).toBe(BACKOFFICE_BASE);
    expect(safeBackofficeNext('/\\evil.example')).toBe(BACKOFFICE_BASE);
    expect(safeBackofficeNext('/\t/evil.example')).toBe(BACKOFFICE_BASE);
  });

  it('rejects every session entry path in both apps to prevent redirect loops', () => {
    for (const entry of SESSION_ENTRY_PATHS) {
      expect(safeBackofficeNext(entry)).toBe(BACKOFFICE_BASE);
      expect(safeBackofficeNext(`${entry}/`)).toBe(BACKOFFICE_BASE);
      expect(safeBackofficeNext(`${entry}?next=%2Fbackoffice`)).toBe(BACKOFFICE_BASE);
    }
    expect(readBackofficeNextParam('?next=%2Fbackoffice%2Flogin')).toBe(BACKOFFICE_BASE);
    expect(readBackofficeNextParam('?next=%2Fbackoffice%2Fusers%3Fpage%3D3')).toBe(
      '/backoffice/users?page=3',
    );
    expect(readBackofficeNextParam('')).toBe(BACKOFFICE_BASE);
  });

  it('identifies wallet paths outside /backoffice', () => {
    expect(isWalletAppPath('/')).toBe(true);
    expect(isWalletAppPath('/profile')).toBe(true);
    expect(isWalletAppPath('/activity?page=2')).toBe(true);
    expect(isWalletAppPath('/backofficer')).toBe(true);
    expect(isWalletAppPath('/backoffice')).toBe(false);
    expect(isWalletAppPath('/backoffice/')).toBe(false);
    expect(isWalletAppPath('/backoffice/login?next=%2F')).toBe(false);
    expect(isWalletAppPath('/backoffice/users?page=2')).toBe(false);
  });

  it('derives public backoffice hrefs from both TanStack publicHref and relative href', () => {
    expect(publicBackofficeHref({ href: '/?ref=1', publicHref: '/backoffice/?ref=1' })).toBe(
      '/backoffice/?ref=1',
    );
    expect(publicBackofficeHref({ href: '/users?page=2' })).toBe('/backoffice/users?page=2');
    expect(publicBackofficeHref({ href: 'users' })).toBe('/backoffice/users');
    expect(publicBackofficeHref({ href: '/backoffice/users?page=2' })).toBe(
      '/backoffice/users?page=2',
    );
    expect(publicBackofficeHref({ href: '/backoffice' })).toBe('/backoffice');
  });
});

describe('routeRedirect', () => {
  it('redirects anonymous visitors away from authenticated and pre-tos trees', () => {
    expect(routeRedirect('public', anonymous, at('/login'))).toBeNull();
    expect(routeRedirect('guest', anonymous, at('/login'))).toBeNull();
    expect(
      routeRedirect('authenticated', anonymous, at('/?ref=1', '/backoffice/?ref=1')),
    ).toBe('/backoffice/login?next=%2Fbackoffice%2F%3Fref%3D1');
    expect(routeRedirect('authenticated', anonymous, at('/users?page=2'))).toBe(
      '/backoffice/login?next=%2Fbackoffice%2Fusers%3Fpage%3D2',
    );
    expect(routeRedirect('pre-tos', anonymous, at('/tos?next=%2Fbackoffice%2Fusers'))).toBe(
      '/backoffice/login?next=%2Fbackoffice%2Fusers',
    );
  });

  it('locks valid pre-ToS backoffice sessions to /backoffice/tos', () => {
    expect(routeRedirect('public', preTos, at('/login'))).toBeNull();
    expect(routeRedirect('authenticated', preTos, at('/users', '/backoffice/users'))).toBe(
      '/backoffice/tos?next=%2Fbackoffice%2Fusers',
    );
    expect(routeRedirect('guest', preTos, at('/login?next=%2Fbackoffice%2Fusers'))).toBe(
      '/backoffice/tos?next=%2Fbackoffice%2Fusers',
    );
    expect(routeRedirect('pre-tos', preTos, at('/tos?next=%2Fbackoffice%2Fusers'))).toBeNull();
  });

  it('lets authenticated backoffice sessions in and moves them past guest and pre-tos trees', () => {
    expect(routeRedirect('public', authenticated, at('/login'))).toBeNull();
    expect(routeRedirect('authenticated', authenticated, at('/', '/backoffice/'))).toBeNull();
    expect(
      routeRedirect('guest', authenticated, at('/login?next=%2Fbackoffice%2Fusers')),
    ).toBe('/backoffice/users');
    expect(routeRedirect('guest', authenticated, at('/login?next=%2Fprofile'))).toBe('/profile');
    expect(routeRedirect('guest', authenticated, at('/login'))).toBe(BACKOFFICE_BASE);
    expect(
      routeRedirect('pre-tos', authenticated, at('/tos?next=%2Fbackoffice%2Fusers')),
    ).toBe('/backoffice/users');
  });

  it('checks isBackofficeSession before pre-ToS redirect so lesser and non-person tokens are never trapped on /backoffice/tos', () => {
    for (const nonBackoffice of [preTosLesserSession, posSession, integrationSession]) {
      expect(routeRedirect('authenticated', nonBackoffice, at('/', '/backoffice/'))).toBeNull();
      expect(routeRedirect('pre-tos', nonBackoffice, at('/tos', '/backoffice/tos'))).toBe(
        BACKOFFICE_BASE,
      );
      expect(routeRedirect('guest', nonBackoffice, at('/login', '/backoffice/login'))).toBe(
        BACKOFFICE_BASE,
      );
      expect(routeRedirect('public', nonBackoffice, at('/other'))).toBeNull();
    }
  });
});

describe('redirectTo and router basepath integration', () => {
  afterEach(() => {
    if (typeof localStorage !== 'undefined') localStorage.clear();
  });

  it('enables reloadDocument only for wallet app paths', () => {
    let walletRedirect: unknown;
    try {
      redirectTo('/profile');
    } catch (error) {
      walletRedirect = error;
    }
    expect(isRedirect(walletRedirect)).toBe(true);
    if (isRedirect(walletRedirect)) {
      expect(walletRedirect.options.href).toBe('/profile');
      expect(walletRedirect.options.reloadDocument).toBe(true);
    }

    let backofficeRedirect: unknown;
    try {
      redirectTo('/backoffice/login?next=%2Fbackoffice');
    } catch (error) {
      backofficeRedirect = error;
    }
    expect(isRedirect(backofficeRedirect)).toBe(true);
    if (isRedirect(backofficeRedirect)) {
      expect(backofficeRedirect.options.href).toBe('/backoffice/login?next=%2Fbackoffice');
      expect(backofficeRedirect.options.reloadDocument).toBe(false);
    }
  });

  it('preserves raw strings, repeated keys, and blocks unsafe keys in search helpers', () => {
    expect(parseSearch('?token=1e5&tag=a&tag=b&__proto__=bad&constructor=bad')).toEqual({
      token: '1e5',
      tag: ['a', 'b'],
    });
    expect(
      stringifySearch({
        token: '1e5',
        tag: ['a', 'b', null, undefined],
        empty: undefined,
        nothing: null,
      }),
    ).toBe('?token=1e5&tag=a&tag=b');
    expect(stringifySearch({})).toBe('');
  });

  it('redirects anonymous /backoffice/?ref=1 to /backoffice/login without double-prefixing /backoffice', async () => {
    const history = createMemoryHistory({ initialEntries: ['/backoffice/?ref=1'] });
    const router = createBackofficeRouter({
      history,
      isServer: false,
      origin: 'http://localhost',
    });
    await router.load();

    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.publicHref).toBe('/backoffice/login?next=%2Fbackoffice%2F%3Fref%3D1');
    expect(history.location.href).toBe('/backoffice/login?next=%2Fbackoffice%2F%3Fref%3D1');
  });

  it('redirects pre-ToS admin to /backoffice/tos without double-prefixing', async () => {
    const storage = new Map<string, string>();
    const prevStorage = globalThis.localStorage;
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: {
        getItem: (key: string) => storage.get(key) ?? null,
        setItem: (key: string, value: string) => {
          storage.set(key, value);
        },
        removeItem: (key: string) => {
          storage.delete(key);
        },
        clear: () => storage.clear(),
      },
    });
    try {
      setTokenInStorage(preTosToken);
      const history = createMemoryHistory({ initialEntries: ['/backoffice/?ref=1'] });
      const router = createBackofficeRouter({
        history,
        isServer: false,
        origin: 'http://localhost',
      });
      await router.load();

      expect(router.state.location.pathname).toBe('/tos');
      expect(router.state.location.publicHref).toBe(
        '/backoffice/tos?next=%2Fbackoffice%2F%3Fref%3D1',
      );
      expect(history.location.href).toBe('/backoffice/tos?next=%2Fbackoffice%2F%3Fref%3D1');

      setTokenInStorage(lesserToken);
      const lesserHistory = createMemoryHistory({ initialEntries: ['/backoffice/'] });
      const lesserRouter = createBackofficeRouter({
        history: lesserHistory,
        isServer: false,
        origin: 'http://localhost',
      });
      await lesserRouter.load();
      expect(lesserRouter.state.location.pathname).toBe('/');
      expect(lesserRouter.state.location.publicHref).toBe('/backoffice/');

      const lesserTosHistory = createMemoryHistory({ initialEntries: ['/backoffice/tos'] });
      const lesserTosRouter = createBackofficeRouter({
        history: lesserTosHistory,
        isServer: false,
        origin: 'http://localhost',
      });
      await lesserTosRouter.load();
      expect(lesserTosRouter.state.location.pathname).toBe('/');
      expect(lesserTosRouter.state.location.publicHref).toBe('/backoffice/');

      setTokenInStorage(fullToken);
      const loginHistory = createMemoryHistory({
        initialEntries: ['/backoffice/login?next=%2Fbackoffice%2F%3Fref%3D1'],
      });
      const loginRouter = createBackofficeRouter({
        history: loginHistory,
        isServer: false,
        origin: 'http://localhost',
      });
      await loginRouter.load();
      expect(loginRouter.state.location.pathname).toBe('/');
      expect(loginRouter.state.location.publicHref).toBe('/backoffice/?ref=1');
    } finally {
      Object.defineProperty(globalThis, 'localStorage', {
        configurable: true,
        value: prevStorage,
      });
    }
  });
});
