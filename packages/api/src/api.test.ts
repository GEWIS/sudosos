import { describe, expect, it } from 'vitest';
import { ApiError, can, createSudososQueryClient, isTokenExpired, setTokenInStorage } from './index';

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
});

describe('@sudosos/api token guards', () => {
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
