import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { emailFormSchema, emailProblem } from './email-form.pure';

function messages(email: string, currentPassword = 'Old!Pass1') {
  const result = emailFormSchema.safeParse({ currentPassword, email });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('emailFormSchema', () => {
  it('requires the current password before sending', () => {
    expect(messages('lotte@example.test', '')).toEqual(['password.currentPasswordRequired']);
  });

  it('accepts an address of at most 64 characters, the length the backend stores', () => {
    const domain = '@example.test';
    const longest = 'a'.repeat(64 - domain.length) + domain;
    expect(messages(longest)).toEqual([]);
    expect(messages(`a${longest}`)).toEqual(['email.tooLong']);
  });

  it.each(['', 'lotte', 'lotte@', '@example.test', 'lotte@example', 'lotte lokaal@example.test'])(
    'refuses %j as malformed',
    (email) => {
      expect(messages(email)).toEqual(['email.invalid']);
    },
  );
});

describe('emailProblem', () => {
  it('maps current-password, taken, and malformed errors by backend code', () => {
    expect(emailProblem(new ApiError(403, 'x', { code: 'INVALID_CURRENT_PASSWORD' }))).toBe(
      'password.currentPasswordWrong',
    );
    expect(emailProblem(new ApiError(403, 'x', { code: 'CURRENT_PASSWORD_REQUIRED' }))).toBe(
      'password.currentPasswordRequired',
    );
    expect(emailProblem(new ApiError(409, 'x', { code: 'EMAIL_ALREADY_IN_USE' }))).toBe('email.taken');
    expect(emailProblem(new ApiError(400, 'x', { code: 'INVALID_FIELD' }))).toBe('email.invalid');
  });

  it('reads every other failure as a save that did not work', () => {
    expect(emailProblem(new ApiError(409, 'x', { code: 'PAYOUT_REQUEST_OPEN' }))).toBe('saveFailed');
    expect(emailProblem(new ApiError(500, 'x'))).toBe('saveFailed');
    expect(emailProblem(new TypeError('Failed to fetch'))).toBe('saveFailed');
  });

  it('has no problem without an error', () => {
    expect(emailProblem(null)).toBeNull();
  });
});
