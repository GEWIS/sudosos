import {
  getValidToken,
  hasSameSessionClaims,
  isTokenExpired,
  type StoredToken,
  type TokenKey,
} from './token';

export const INVALID_TOKEN_CODE = 'INVALID_TOKEN';

function isInvalidTokenBody(body: string): boolean {
  try {
    const parsed: unknown = JSON.parse(body);
    return (
      typeof parsed === 'object' &&
      parsed !== null &&
      'code' in parsed &&
      parsed.code === INVALID_TOKEN_CODE
    );
  } catch {
    return false;
  }
}

type Listener = (rejectedToken: string | null) => void;
const invalidTokenListeners = new Set<Listener>();

type TokenRotatedListener = (tokenKey: TokenKey, token: string) => void;
const tokenRotatedListeners = new Set<TokenRotatedListener>();

export interface SessionStorageBridge {
  getActiveToken: () => string | null;
  syncFromStorage: () => void;
}

const sessionBridges = new Map<TokenKey, SessionStorageBridge>();

export function onInvalidToken(listener: Listener): () => void {
  invalidTokenListeners.add(listener);
  return () => {
    invalidTokenListeners.delete(listener);
  };
}

export function emitInvalidToken(rejectedToken: string | null): void {
  for (const listener of invalidTokenListeners) listener(rejectedToken);
}

export function onTokenRotated(listener: TokenRotatedListener): () => void {
  tokenRotatedListeners.add(listener);
  return () => {
    tokenRotatedListeners.delete(listener);
  };
}

export function emitTokenRotated(tokenKey: TokenKey, token: string): void {
  for (const listener of tokenRotatedListeners) listener(tokenKey, token);
}

type ClaimsChangedListener = (tokenKey: TokenKey) => void;
const claimsChangedListeners = new Set<ClaimsChangedListener>();

export function onSessionClaimsChanged(listener: ClaimsChangedListener): () => void {
  claimsChangedListeners.add(listener);
  return () => {
    claimsChangedListeners.delete(listener);
  };
}

export function emitSessionClaimsChanged(tokenKey: TokenKey): void {
  for (const listener of claimsChangedListeners) listener(tokenKey);
}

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

export function rejectedToken(input: {
  status: number;
  body: string;
  sentToken: string | null;
  storedToken: StoredToken | null;
  nowMs?: number;
}): string | null {
  if (input.status === 403) {
    return isInvalidTokenBody(input.body) ? input.sentToken : null;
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
