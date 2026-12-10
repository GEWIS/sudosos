import { client } from './generated/client.gen';
import { emitInvalidToken, rejectedToken } from './auth-events';
import { applyRotatedTokenHeader, toApiError } from './http';
import { getTokenFromStorage, getValidToken, type TokenKey } from './token';

let configured = false;

export interface ConfigureApiClientOptions {
  baseUrl?: string;
  tokenKey?: TokenKey;
}

function bearerToken(headers: Headers): string | null {
  const value = headers.get('Authorization');
  return value?.startsWith('Bearer ') ? value.slice('Bearer '.length) : null;
}

/**
 * Configure the generated Hey API client: Bearer auth, `Set-Authorization` rotation, an
 * invalid-token event for rejected tokens, and `ApiError`s that keep the HTTP status. Safe to
 * call repeatedly.
 */
export function configureApiClient(options: ConfigureApiClientOptions = {}): void {
  const { baseUrl = '/api/v1', tokenKey = 'jwt_token' } = options;
  client.setConfig({ baseUrl });

  if (configured) return;
  configured = true;

  client.interceptors.request.use((request) => {
    const token = getValidToken(tokenKey);
    if (token && !request.headers.has('Authorization')) {
      request.headers.set('Authorization', `Bearer ${token}`);
    }
    return request;
  });

  client.interceptors.response.use(async (response, request) => {
    applyRotatedTokenHeader(response.headers, tokenKey);
    if (response.status === 401 || response.status === 403) {
      const storedToken = getTokenFromStorage(tokenKey);
      const rejected = rejectedToken({
        status: response.status,
        body: response.status === 403 ? await response.clone().text() : '',
        sentToken: bearerToken(request.headers),
        storedToken,
      });
      if (rejected) {
        emitInvalidToken(rejected);
      } else if (response.status === 401 && storedToken === null) {
        // Another tab may have signed out while this tab still holds an in-memory session.
        emitInvalidToken(null);
      }
    }
    return response;
  });

  client.interceptors.error.use((error, response) => toApiError(error, response));
}

export { client as apiClient };
