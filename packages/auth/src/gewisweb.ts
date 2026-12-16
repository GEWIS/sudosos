export const GEWISWEB_LOGIN_URL = 'https://gewis.nl/user/token/';
const STORAGE_KEY = 'sudosos_gewisweb_login';
const NONCE_BYTES = 32;

export interface GewiswebLoginState {
  nonce: string;
  next: string;
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

function defaultStorage(): StorageLike | null {
  return typeof sessionStorage === 'undefined' ? null : sessionStorage;
}

export function createNonce(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(NONCE_BYTES));
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

export function buildGewiswebLoginUrl(publicToken: string, nonce: string): string {
  const url = new URL(encodeURIComponent(publicToken), GEWISWEB_LOGIN_URL);
  url.searchParams.set('nonce', nonce);
  return url.toString();
}

export function storeGewiswebLogin(
  state: GewiswebLoginState,
  storage: StorageLike | null = defaultStorage(),
): void {
  storage?.setItem(STORAGE_KEY, JSON.stringify(state));
}

export function readGewiswebLogin(
  storage: StorageLike | null = defaultStorage(),
): GewiswebLoginState | null {
  const raw = storage?.getItem(STORAGE_KEY) ?? null;
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<GewiswebLoginState>;
    if (typeof parsed.nonce !== 'string' || typeof parsed.next !== 'string') return null;
    return { nonce: parsed.nonce, next: parsed.next };
  } catch {
    return null;
  }
}

export function clearGewiswebLogin(storage: StorageLike | null = defaultStorage()): void {
  storage?.removeItem(STORAGE_KEY);
}

export function readGewiswebCallbackToken(fragmentOrQuery: string): string | null {
  return new URLSearchParams(fragmentOrQuery.replace(/^[#?]/, '')).get('token') || null;
}
