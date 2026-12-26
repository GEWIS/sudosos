import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import { emailFormSchema, emailProblem } from './email-form.pure';

function messages(email: string) {
  const result = emailFormSchema.safeParse({ email });
  return result.success ? [] : result.error.issues.map((issue) => issue.message);
}

describe('emailFormSchema', () => {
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
  it('names a taken and a malformed address only by the backend error code', () => {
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
