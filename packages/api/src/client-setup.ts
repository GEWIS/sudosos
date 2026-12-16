import { client } from './generated/client.gen';
import { emitInvalidToken, rejectedToken, resolveRequestToken } from './auth-events';
import { applyRotatedTokenHeader, toApiError } from './http';
import { getTokenFromStorage, type TokenKey } from './token';

let configured = false;
let activeTokenKey: TokenKey = 'jwt_token';

export interface ConfigureApiClientOptions {
  baseUrl?: string;
  tokenKey?: TokenKey;
}

function bearerToken(headers: Headers): string | null {
  const value = headers.get('Authorization');
  return value?.startsWith('Bearer ') ? value.slice('Bearer '.length) : null;
}

export function configureApiClient(options: ConfigureApiClientOptions = {}): void {
  const { baseUrl = '/api/v1', tokenKey = 'jwt_token' } = options;
  activeTokenKey = tokenKey;
  client.setConfig({ baseUrl });

  if (configured) return;
  configured = true;

  client.interceptors.request.use((request) => {
    if (!request.headers.has('Authorization')) {
      const token = resolveRequestToken(activeTokenKey);
      if (token) {
        request.headers.set('Authorization', `Bearer ${token}`);
      }
    }
    return request;
  });

  client.interceptors.response.use(async (response, request, options) => {
    const sentToken = bearerToken(request.headers);
    if (
      options.url !== '/authentication/refreshToken' &&
      response.headers.has('Set-Authorization') &&
      sentToken === getTokenFromStorage(activeTokenKey)?.token
    ) {
      applyRotatedTokenHeader(response.headers, activeTokenKey);
    }
    if (response.status === 401 || response.status === 403) {
      const storedToken = getTokenFromStorage(activeTokenKey);
      const rejected = rejectedToken({
        status: response.status,
        body: response.status === 403 ? await response.clone().text() : '',
        sentToken,
        storedToken,
      });
      if (rejected) {
        emitInvalidToken(rejected);
      } else if (response.status === 401 && storedToken === null) {
        emitInvalidToken(null);
      }
    }
    return response;
  });

  client.interceptors.error.use((error, response) => toApiError(error, response));
}

export { client as apiClient };
