import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { getApiErrorCode } from './api-error.pure';

describe('getApiErrorCode', () => {
  it('extracts structured API error codes safely', () => {
    expect(
      getApiErrorCode(new ApiError(403, 'No saved NFC.', { code: 'NO_SAVED_NFC' })),
    ).toBe('NO_SAVED_NFC');
    expect(
      getApiErrorCode(new ApiError(409, 'Pending deposit', { code: 'DEPOSIT_PENDING' })),
    ).toBe('DEPOSIT_PENDING');
    expect(getApiErrorCode(new ApiError(400, 'Plain error', null))).toBeNull();
    expect(getApiErrorCode(new ApiError(400, 'No code', { message: 'x' }))).toBeNull();
    expect(getApiErrorCode(new ApiError(400, 'Bad code', { code: 123 }))).toBeNull();
    expect(getApiErrorCode(new Error('non-api'))).toBeNull();
  });
});
