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

export function refreshSessionToken(token: string, signal?: AbortSignal) {
  return refreshToken({ headers: { Authorization: `Bearer ${token}` }, signal });
}

export interface RestoreSessionOptions {
  queryClient: QueryClient;
  tokenKey?: TokenKey;
  baseUrl?: string;
}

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
