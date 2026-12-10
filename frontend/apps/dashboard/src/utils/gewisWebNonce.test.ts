import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GEWISWEB_SSO_NONCE_KEY, buildGewisWebLoginUrl, createGewisWebNonce, takeGewisWebNonce } from './gewisWebNonce';

function createMemoryStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    clear() {
      store.clear();
    },
    getItem(key: string) {
      return store.get(key) ?? null;
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null;
    },
    removeItem(key: string) {
      store.delete(key);
    },
    setItem(key: string, value: string) {
      store.set(key, value);
    },
  };
}

describe('gewisWebNonce', () => {
  beforeEach(() => {
    vi.stubGlobal('sessionStorage', createMemoryStorage());
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('persists a generated nonce and appends it as ?nonce= to the GEWIS Web redirect URL', () => {
    const fixedNonce = '12345678-1234-4123-8123-123456789abc';
    vi.spyOn(crypto, 'randomUUID').mockReturnValue(fixedNonce);

    const url = buildGewisWebLoginUrl('public-token-123');

    expect(url).toBe(`https://gewis.nl/user/token/public-token-123?nonce=${encodeURIComponent(fixedNonce)}`);
    expect(sessionStorage.getItem(GEWISWEB_SSO_NONCE_KEY)).toBe(fixedNonce);
    expect(takeGewisWebNonce()).toBe(fixedNonce);
  });

  it('consumes the stored nonce on take so replayed callbacks return null', () => {
    const nonce = createGewisWebNonce();

    expect(nonce).toMatch(/^[0-9a-f-]{36}$/i);
    expect(takeGewisWebNonce()).toBe(nonce);
    expect(takeGewisWebNonce()).toBeNull();
    expect(sessionStorage.getItem(GEWISWEB_SSO_NONCE_KEY)).toBeNull();
  });

  it('overwrites an older nonce when a new login attempt starts', () => {
    vi.spyOn(crypto, 'randomUUID')
      .mockReturnValueOnce('11111111-1111-4111-8111-111111111111')
      .mockReturnValueOnce('22222222-2222-4222-8222-222222222222');

    createGewisWebNonce();
    const latestUrl = buildGewisWebLoginUrl('pub');

    expect(latestUrl).toBe('https://gewis.nl/user/token/pub?nonce=22222222-2222-4222-8222-222222222222');
    expect(takeGewisWebNonce()).toBe('22222222-2222-4222-8222-222222222222');
  });

  it('returns null when no nonce or an empty nonce is stored', () => {
    expect(takeGewisWebNonce()).toBeNull();

    sessionStorage.setItem(GEWISWEB_SSO_NONCE_KEY, '');
    expect(takeGewisWebNonce()).toBeNull();
    expect(sessionStorage.getItem(GEWISWEB_SSO_NONCE_KEY)).toBeNull();
  });

  it('handles sessionStorage write errors cleanly and clears any stale nonce', () => {
    sessionStorage.setItem(GEWISWEB_SSO_NONCE_KEY, 'stale-nonce');
    vi.spyOn(sessionStorage, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError');
    });

    expect(buildGewisWebLoginUrl('pub')).toBeNull();
    expect(sessionStorage.getItem(GEWISWEB_SSO_NONCE_KEY)).toBeNull();
  });

  it('handles sessionStorage read and remove errors cleanly', () => {
    vi.spyOn(sessionStorage, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(takeGewisWebNonce()).toBeNull();

    vi.restoreAllMocks();
    sessionStorage.setItem(GEWISWEB_SSO_NONCE_KEY, 'valid-nonce');
    vi.spyOn(sessionStorage, 'removeItem').mockImplementation(() => {
      throw new Error('SecurityError');
    });
    expect(takeGewisWebNonce()).toBeNull();
  });
});
