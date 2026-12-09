import { getValidToken, setTokenInStorage, type TokenKey } from './token';

export class ApiError extends Error {
  public readonly status: number;
  public readonly details: unknown;

  public constructor(status: number, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.details = details;
  }
}

export interface ApiFetchOptions extends Omit<RequestInit, 'body'> {
  baseUrl?: string;
  body?: unknown;
  tokenKey?: TokenKey;
  skipAuth?: boolean;
}

const DEFAULT_BASE_URL = '/api/v1';

export function applyRotatedTokenHeader(headers: Headers, tokenKey: TokenKey = 'jwt_token'): void {
  const rotated = headers.get('Set-Authorization');
  if (rotated) {
    setTokenInStorage(rotated, tokenKey);
  }
}

export async function apiFetch<TResponse>(
  path: string,
  options: ApiFetchOptions = {},
): Promise<TResponse> {
  const {
    baseUrl = DEFAULT_BASE_URL,
    body,
    tokenKey = 'jwt_token',
    skipAuth = false,
    headers: rawHeaders,
    ...rest
  } = options;

  const headers = new Headers(rawHeaders);
  if (!skipAuth) {
    const token = getValidToken(tokenKey);
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
  }
  if (body !== undefined && !(body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const url = `${baseUrl.replace(/\/$/, '')}/${path.replace(/^\//, '')}`;
  const response = await fetch(url, {
    ...rest,
    headers,
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });

  applyRotatedTokenHeader(response.headers, tokenKey);

  if (!response.ok) {
    let details: unknown;
    try {
      details = await response.json();
    } catch {
      details = await response.text().catch(() => undefined);
    }
    const message =
      typeof details === 'object' &&
      details !== null &&
      'message' in details &&
      typeof (details as { message: unknown }).message === 'string'
        ? (details as { message: string }).message
        : `Request failed with status ${response.status}`;
    throw new ApiError(response.status, message, details);
  }

  if (response.status === 204) {
    return undefined as TResponse;
  }

  const contentType = response.headers.get('Content-Type') ?? '';
  if (contentType.includes('application/json')) {
    return (await response.json()) as TResponse;
  }
  return (await response.text()) as TResponse;
}
