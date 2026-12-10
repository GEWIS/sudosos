import { isTokenExpired, type StoredToken } from './token';

/**
 * Body of the backend's `403` for a token with a bad signature, an expired token, or a deleted
 * user's token (`backend/src/middleware/token-middleware.ts`). Other 403s (RBAC, ToS, lesser
 * token) keep the session.
 */
export const INVALID_TOKEN_MESSAGE = 'Invalid token supplied.';

type Listener = (rejectedToken: string | null) => void;
const invalidTokenListeners = new Set<Listener>();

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
