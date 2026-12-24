import { emitSessionClaimsChanged, emitTokenRotated } from './auth-events';
import {
  getTokenFromStorage,
  rotationChangesSessionClaims,
  setTokenInStorage,
  shouldApplyRotatedToken,
  type TokenKey,
} from './token';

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

function errorMessage(error: unknown, status: number): string {
  if (typeof error === 'string' && error.length > 0) return error;
  if (
    typeof error === 'object' &&
    error !== null &&
    'message' in error &&
    typeof error.message === 'string'
  ) {
    return error.message;
  }
  return `Request failed with status ${status}`;
}

export function errorDetail(error: ApiError, key: string): unknown {
  const { details } = error;
  return typeof details === 'object' && details !== null
    ? (details as Record<string, unknown>)[key]
    : undefined;
}

export function toApiError(error: unknown, response: Response | undefined): ApiError {
  if (error instanceof ApiError) return error;
  const status = response?.status ?? 0;
  return new ApiError(status, errorMessage(error, status), error);
}

export interface SdkResult<T> {
  data?: T;
  error?: unknown;
  response?: Response;
}

export async function unwrap<T>(request: Promise<SdkResult<T>>): Promise<T> {
  const { data, error, response } = await request;
  if (!response?.ok) throw toApiError(error, response);
  return data as T;
}

export function applyRotatedTokenHeader(headers: Headers, tokenKey: TokenKey = 'jwt_token'): void {
  const rotated = headers.get('Set-Authorization');
  if (!rotated) return;
  const current = getTokenFromStorage(tokenKey)?.token ?? null;
  if (shouldApplyRotatedToken(current, rotated)) {
    try {
      setTokenInStorage(rotated, tokenKey);
      emitTokenRotated(tokenKey, rotated);
    } catch {
    }
  } else if (rotationChangesSessionClaims(current, rotated)) {
    emitSessionClaimsChanged(tokenKey);
  }
}
