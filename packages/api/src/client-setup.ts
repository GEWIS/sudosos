import { client } from './generated/client.gen';
import { applyRotatedTokenHeader } from './http';
import { getValidToken, type TokenKey } from './token';

let configured = false;

export interface ConfigureApiClientOptions {
  baseUrl?: string;
  tokenKey?: TokenKey;
}

/**
 * Configure the generated Hey API fetch client with SudoSOS Bearer auth and
 * `Set-Authorization` response header token rotation. Safe to call repeatedly.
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

  client.interceptors.response.use((response) => {
    applyRotatedTokenHeader(response.headers, tokenKey);
    return response;
  });
}

export { client as apiClient };
