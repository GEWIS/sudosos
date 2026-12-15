import type { QueryClient } from '@tanstack/react-query';
import { configureApiClient } from './client-setup';
import { pingOptions } from './generated/@tanstack/react-query.gen';
import { refreshToken } from './generated/sdk.gen';
import type { AuthenticationResponse } from './generated/types.gen';
import {
  clearTokenInStorage,
  decodeSudososToken,
  getTokenFromStorage,
  isTokenExpired,
  setTokenInStorage,
  type TokenKey,
} from './token';

/** Pin the request to the token being restored, even if storage changes before dispatch. */
export function refreshSessionToken(token: string) {
  return refreshToken({ headers: { Authorization: `Bearer ${token}` } });
}

export interface RestoreSessionOptions {
  queryClient: QueryClient;
  tokenKey?: TokenKey;
  baseUrl?: string;
}

/**
 * Refresh the stored token once per page load, before the app renders. A stored token's claims
 * are a snapshot and it carries no permissions, so route guards would otherwise act on an old
 * ToS status or roles.
 *
 * Returns the fresh session for `SudososApiProvider`'s `initialSession`, or `null`: no token, an
 * expired, corrupt or rejected token (removed), or a refresh that failed. A `503` keeps the token
 * and loads `/ping`, so the maintenance notice shows on the first render.
 */
export async function restoreSession({
  queryClient,
  tokenKey = 'jwt_token',
  baseUrl,
}: RestoreSessionOptions): Promise<AuthenticationResponse | null> {
  configureApiClient({ baseUrl, tokenKey });
  const stored = getTokenFromStorage(tokenKey);
  if (!stored) return null;
  if (isTokenExpired(Number(stored.expires))) {
    clearTokenInStorage(tokenKey);
    return null;
  }
  try {
    decodeSudososToken(stored.token);
  } catch {
    clearTokenInStorage(tokenKey);
    return null;
  }

  let data: AuthenticationResponse | undefined;
  let response: Response | undefined;
  try {
    ({ data, response } = await refreshSessionToken(stored.token));
  } catch {
    return null;
  }
  // A logout or replacement login in another tab supersedes success and rejection alike.
  if (getTokenFromStorage(tokenKey)?.token !== stored.token) return null;
  if (response?.ok && data) {
    try {
      setTokenInStorage(data.token, tokenKey);
    } catch {
      return null;
    }
    return data;
  }
  if (response?.status === 503) {
    await queryClient.prefetchQuery(pingOptions()).catch(() => undefined);
  } else if (response?.status === 401 || response?.status === 403) {
    clearTokenInStorage(tokenKey);
  }
  return null;
}
