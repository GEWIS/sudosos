import {
  getValidToken,
  hasSameSessionClaims,
  isTokenExpired,
  type StoredToken,
  type TokenKey,
} from './token';

/**
 * Body of the backend's `403` for a token with a bad signature, an expired token, or a deleted
 * user's token (`backend/src/middleware/token-middleware.ts`). Other 403s (RBAC, ToS, lesser
 * token) keep the session.
 */
export const INVALID_TOKEN_MESSAGE = 'Invalid token supplied.';

type Listener = (rejectedToken: string | null) => void;
const invalidTokenListeners = new Set<Listener>();

type TokenRotatedListener = (tokenKey: TokenKey, token: string) => void;
const tokenRotatedListeners = new Set<TokenRotatedListener>();

export interface SessionStorageBridge {
  getActiveToken: () => string | null;
  syncFromStorage: () => void;
}

const sessionBridges = new Map<TokenKey, SessionStorageBridge>();

/**
 * Subscribe to "the backend rejected this token" (`string`) or "a 401 arrived while storage has
 * no token" (`null`, e.g. another tab logged out). Returns an unsubscribe function.
 */
export function onInvalidToken(listener: Listener): () => void {
  invalidTokenListeners.add(listener);
  return () => {
    invalidTokenListeners.delete(listener);
  };
}

export function emitInvalidToken(rejectedToken: string | null): void {
  for (const listener of invalidTokenListeners) listener(rejectedToken);
}

/**
 * Subscribe to same-tab `Set-Authorization` rotations so `SessionProvider` keeps its active
 * `state.token` in sync with `localStorage` (`localStorage.setItem` does not fire `storage` in
 * the writing tab).
 */
export function onTokenRotated(listener: TokenRotatedListener): () => void {
  tokenRotatedListeners.add(listener);
  return () => {
    tokenRotatedListeners.delete(listener);
  };
}

export function emitTokenRotated(tokenKey: TokenKey, token: string): void {
  for (const listener of tokenRotatedListeners) listener(tokenKey, token);
}

/**
 * Register the mounted `SessionProvider` for `tokenKey` so the HTTP request interceptor never
 * attaches another tab's replacement token to a request initiated by a stale React tree.
 */
export function registerSessionBridge(
  tokenKey: TokenKey,
  bridge: SessionStorageBridge,
): () => void {
  sessionBridges.set(tokenKey, bridge);
  return () => {
    if (sessionBridges.get(tokenKey) === bridge) {
      sessionBridges.delete(tokenKey);
    }
  };
}

/**
 * Token the HTTP request interceptor should attach for `tokenKey`.
 *
 * Without a mounted `SessionProvider` (boot restore, standalone tests), returns the valid stored
 * token directly. With a mounted provider, returns the stored token only if it matches the active
 * React session or shares the same session claims (sliding rotation); otherwise schedules a
 * storage sync and returns `null` so a stale tab cannot execute requests as another user.
 */
export function resolveRequestToken(tokenKey: TokenKey = 'jwt_token'): string | null {
  const stored = getValidToken(tokenKey);
  const bridge = sessionBridges.get(tokenKey);
  if (!bridge) return stored;

  const active = bridge.getActiveToken();
  if (active === stored) return stored;

  queueMicrotask(bridge.syncFromStorage);

  if (active !== null && stored !== null && hasSameSessionClaims(active, stored)) {
    return stored;
  }
  return null;
}

/**
 * Whether an invalid-token event should sign out the current React session.
 *
 * - A specific rejected token logs out only if it is still the stored token (or storage was
 *   cleared while React still holds that same token), so a late rejection never ends a newer login.
 * - A `null` event (401 with empty storage) logs out only if storage is still empty and React
 *   state is still non-anonymous (cross-tab logout).
 */
export function shouldLogoutOnInvalidToken(input: {
  rejected: string | null;
  storedToken: string | null;
  activeToken: string | null;
}): boolean {
  if (input.rejected === null) {
    return input.storedToken === null && input.activeToken !== null;
  }
  return (
    input.storedToken === input.rejected ||
    (input.storedToken === null && input.activeToken === input.rejected)
  );
}

/**
 * The token a response rejected, or `null`.
 *
 * A `403 Invalid token supplied.` rejects the token the request sent. A `401` means the request
 * sent no token, which happens once the stored token has expired: the client stops sending it.
 */
export function rejectedToken(input: {
  status: number;
  body: string;
  sentToken: string | null;
  storedToken: StoredToken | null;
  nowMs?: number;
}): string | null {
  if (input.status === 403) {
    return input.body.trim() === INVALID_TOKEN_MESSAGE ? input.sentToken : null;
  }
  if (
    input.status === 401 &&
    input.storedToken &&
    isTokenExpired(Number(input.storedToken.expires), input.nowMs)
  ) {
    return input.storedToken.token;
  }
  return null;
}
