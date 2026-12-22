import { ApiError } from '@sudosos/api';

export function getApiErrorCode(error: unknown): string | null {
  if (!(error instanceof ApiError)) return null;
  if (typeof error.details !== 'object' || error.details === null) return null;
  if (!('code' in error.details)) return null;
  return typeof error.details.code === 'string' ? error.details.code : null;
}
