import { describe, expect, it } from 'vitest';
import { passwordFormSchema } from './password-form.pure';

function messages(password: string, repeat = password, currentPassword = 'Old!Pass1') {
  const result = passwordFormSchema.safeParse({ currentPassword, password, repeat });
  return result.success ? [] : result.error.issues.map((issue) => `${issue.path.join('.')}: ${issue.message}`);
}

describe('passwordFormSchema', () => {
  it('accepts a current password and a strong new password typed twice', () => {
    expect(messages('Str0ng!Pass')).toEqual([]);
    expect(messages('Aa1!aaaa')).toEqual([]);
  });

  it('requires the current password', () => {
    expect(messages('Str0ng!Pass', 'Str0ng!Pass', '')).toEqual([
      'currentPassword: password.currentPasswordRequired',
    ]);
  });

  it.each(['password', 'Aa1!aaa', 'aa1!aaaa', 'AA1!AAAA', 'Aa!aaaaa', 'Aa1aaaaa', ''])(
    'shows the rule line for %j, which the backend would refuse',
    (password) => {
      expect(messages(password)).toEqual(['password: password.passwordRule']);
    },
  );

  it('requires both fields: an empty repeat of a strong password does not match', () => {
    expect(messages('Str0ng!Pass', '')).toEqual(['repeat: password.passwordMismatch']);
    expect(messages('', '')).toEqual(['password: password.passwordRule']);
  });

  it('says the passwords do not match only when the new one is strong', () => {
    expect(messages('Str0ng!Pass', 'Str0ng!Pas')).toEqual(['repeat: password.passwordMismatch']);
    expect(messages('password', 'Str0ng!Pass')).toEqual(['password: password.passwordRule']);
  });
});
