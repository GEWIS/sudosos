/**
 * GEWIS Web single sign-on.
 *
 * The app sends the member to `https://gewis.nl/user/token/<app>?nonce=<nonce>`. GEWIS Web signs
 * a token whose `nonce` claim echoes ours and returns it to the app's callback in the fragment
 * (`#token=`). The backend rejects a token whose `nonce` differs from the one sent with it, so a
 * leaked token cannot be used from another browser.
 */

export const GEWISWEB_LOGIN_URL = 'https://gewis.nl/user/token/';
const STORAGE_KEY = 'sudosos_gewisweb_login';
/** GEWIS Web accepts nonces up to 128 characters. */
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

/** The pending login of this tab. Reading keeps it, so a re-run route guard reads the same. */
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

/** Forget the pending login once its nonce is used, so it is used at most once. */
export function clearGewiswebLogin(storage: StorageLike | null = defaultStorage()): void {
  storage?.removeItem(STORAGE_KEY);
}

/** The GEWIS Web token in a callback URL's fragment, with or without the leading `#`. */
export function readGewiswebCallbackToken(hash: string): string | null {
  return new URLSearchParams(hash.replace(/^#/, '')).get('token') || null;
}
