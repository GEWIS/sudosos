import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiError,
  can,
  createSudososQueryClient,
  getTokenFromStorage,
  getValidToken,
  hasSameSessionClaims,
  isTokenExpired,
  parseToken,
  setTokenInStorage,
} from './index';

function toBase64Url(value: string): string {
  return btoa(value).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function makeFakeJwt(payload: Record<string, unknown>): string {
  const header = toBase64Url(JSON.stringify({ alg: 'none', typ: 'JWT' }));
  const body = toBase64Url(JSON.stringify(payload));
  return `${header}.${body}.sig`;
}

describe('@sudosos/api RBAC', () => {
  const permissions = [
    { action: 'get', relation: 'own', resource: 'Balance', attributes: ['*'] },
    { action: 'get', relation: 'organ', resource: 'Invoice', attributes: ['amount', 'status'] },
    { action: 'update', relation: 'all', resource: 'Transaction', attributes: ['*'] },
  ];

  it('matches exact resource, relation, and attribute', () => {
    expect(can(permissions, 'get', 'own', 'Balance')).toBe(true);
    expect(can(permissions, 'get', 'all', 'Balance')).toBe(false);
    expect(can(permissions, 'get', 'own', 'Invoice', 'status')).toBe(false);
    expect(can(permissions, 'get', 'organ', 'Invoice', 'status')).toBe(true);
    expect(can(permissions, 'get', 'organ', 'Invoice', 'secret')).toBe(false);
    expect(can(permissions, 'update', 'own', 'Transaction')).toBe(true);
    expect(can(permissions, 'update', 'organ', 'Transaction')).toBe(true);
    expect(can(permissions, 'update', 'all', 'Transaction')).toBe(true);
  });

  it('supports non-CRUD RbacAction verbs, relation arrays, and empty attributes like RoleManager.can', () => {
    const extended = [
      { action: 'acceptToS', relation: 'own', resource: 'User', attributes: ['*'] },
      { action: 'authenticate', relation: 'organ', resource: 'User', attributes: ['pointOfSale'] },
      { action: 'override', relation: 'all', resource: 'Maintenance', attributes: ['*'] },
      { action: 'notify', relation: 'all', resource: 'Fine', attributes: ['*'] },
      { action: 'approve', relation: 'all', resource: 'PayoutRequest', attributes: ['*'] },
      { action: 'cancel', relation: 'own', resource: 'TerminalPayment', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'EmptyAttr', attributes: [] },
    ];
    expect(can(extended, 'acceptToS', 'own', 'User', '*')).toBe(true);
    expect(can(extended, 'authenticate', ['organ', 'all'], 'User', 'pointOfSale')).toBe(true);
    expect(can(extended, 'override', 'all', 'Maintenance', '*')).toBe(true);
    expect(can(extended, 'notify', 'all', 'Fine', '*')).toBe(true);
    expect(can(extended, 'approve', 'all', 'PayoutRequest', '*')).toBe(true);
    expect(can(extended, 'cancel', 'own', 'TerminalPayment', '*')).toBe(true);
    expect(can(extended, 'get', 'all', 'EmptyAttr', 'id')).toBe(false);
    expect(can(extended, 'get', 'all', 'EmptyAttr')).toBe(true);
  });

  it('never treats a stored "*" action, resource or relation as a wildcard', () => {
    const wildcards = [
      { action: '*', relation: 'all', resource: '*', attributes: ['*'] },
      { action: 'get', relation: '*', resource: 'Invoice', attributes: ['*'] },
    ];
    expect(can(wildcards, 'delete', 'all', 'User', '*')).toBe(false);
    expect(can(wildcards, 'get', 'own', 'Invoice')).toBe(false);
    expect(can(wildcards, 'get', 'all', 'Invoice')).toBe(false);
  });

  it('lets an organ grant satisfy only organ requests, and an all grant every relation', () => {
    const grants = [
      { action: 'get', relation: 'organ', resource: 'Balance', attributes: ['*'] },
      { action: 'get', relation: 'all', resource: 'Product', attributes: ['name'] },
    ];
    expect(can(grants, 'get', 'own', 'Balance')).toBe(false);
    expect(can(grants, 'get', ['own', 'organ'], 'Balance')).toBe(true);
    expect(can(grants, 'get', 'own', 'Product', 'name')).toBe(true);
    expect(can(grants, 'get', 'own', 'Product', 'price')).toBe(false);
  });
});

describe('@sudosos/api token guards', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('rejects non-POS tokens written to pos_jwt_token', () => {
    const userJwt = makeFakeJwt({ exp: Math.floor(Date.now() / 1000) + 3600, user: { id: 1 } });
    expect(() => setTokenInStorage(userJwt, 'pos_jwt_token')).toThrow(/user\.pointOfSale/);
  });

  it('accepts POS tokens carrying user.pointOfSale', () => {
    const posJwt = makeFakeJwt({
      exp: Math.floor(Date.now() / 1000) + 3600,
      user: { id: 9, pointOfSale: { id: 1, name: 'Bar' } },
    });
    const stored = setTokenInStorage(posJwt, 'pos_jwt_token');
    expect(stored.token).toBe(posJwt);
  });

  it('treats millisecond-corrupted or past expiry timestamps as expired', () => {
    expect(isTokenExpired(1000, 2_000_000)).toBe(true);
    expect(isTokenExpired(2_000_000_000_000, 1_700_000_000_000)).toBe(true);
    expect(isTokenExpired(2_000_000_000, 1_700_000_000_000)).toBe(false);
  });

  it('rejects tokens missing a numeric exp claim and undecodable claim comparisons', () => {
    const noExpJwt = makeFakeJwt({ user: { id: 1 } });
    expect(() => parseToken(noExpJwt)).toThrow(/exp/);
    expect(hasSameSessionClaims('not-a-jwt', noExpJwt)).toBe(false);
  });

  it('returns null from storage helpers on malformed JSON, invalid shape, or expired tokens', () => {
    const store = new Map<string, string>();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => {
        store.set(key, value);
      },
      removeItem: (key: string) => {
        store.delete(key);
      },
    });

    store.set('jwt_token', '{not-json');
    expect(getTokenFromStorage('jwt_token')).toBeNull();

    store.set('jwt_token', JSON.stringify({ token: 123, expires: '9999999999' }));
    expect(getTokenFromStorage('jwt_token')).toBeNull();

    store.set('jwt_token', JSON.stringify({ token: 'old', expires: '1000' }));
    expect(getValidToken('jwt_token', 2_000_000)).toBeNull();
  });
});

describe('@sudosos/api QueryClient defaults', () => {
  it('defaults to staleTime 0 and does not retry 4xx or 503 ApiError responses', () => {
    const client = createSudososQueryClient();
    const defaults = client.getDefaultOptions().queries;
    expect(defaults?.staleTime).toBe(0);
    const retry = defaults?.retry;
    expect(typeof retry).toBe('function');
    if (typeof retry === 'function') {
      expect(retry(0, new ApiError(403, 'Forbidden'))).toBe(false);
      expect(retry(0, new ApiError(503, 'Unavailable'))).toBe(false);
      expect(retry(0, new ApiError(500, 'Server error'))).toBe(true);
    }
  });
});
