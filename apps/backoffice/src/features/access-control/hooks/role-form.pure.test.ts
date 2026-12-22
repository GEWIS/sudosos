import { ApiError } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  addPermissionError,
  isRoleNameTaken,
  roleChangeError,
  roleNameFormSchema,
  roleSaveError,
} from './role-form.pure';

describe('roleNameFormSchema', () => {
  it('trims the name', () => {
    expect(roleNameFormSchema.parse({ name: '  Treasurer ' })).toEqual({ name: 'Treasurer' });
  });

  it('refuses an empty name', () => {
    const result = roleNameFormSchema.safeParse({ name: '   ' });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.message).toBe('nameRequired');
  });

  it('allows 255 characters after trimming and refuses 256', () => {
    expect(roleNameFormSchema.safeParse({ name: ` ${'a'.repeat(255)} ` }).success).toBe(true);
    const result = roleNameFormSchema.safeParse({ name: 'a'.repeat(256) });
    expect(result.error?.issues[0]?.message).toBe('nameTooLong');
  });
});

describe('isRoleNameTaken', () => {
  const roles = [
    { id: 1, name: 'Treasurer' },
    { id: 2, name: 'Super admin' },
  ];

  it('finds a taken name ignoring case and surrounding spaces', () => {
    expect(isRoleNameTaken(roles, ' treasurer ')).toBe(true);
    expect(isRoleNameTaken(roles, 'SUPER ADMIN')).toBe(true);
    expect(isRoleNameTaken(roles, 'Treasury')).toBe(false);
  });

  it('ignores the role being renamed', () => {
    expect(isRoleNameTaken(roles, 'TREASURER', 1)).toBe(false);
    expect(isRoleNameTaken(roles, 'super admin', 1)).toBe(true);
  });
});

describe('save errors', () => {
  it.each(['DUPLICATE_ROLE_NAME', 'RESERVED_ROLE_NAME'])('reads %s as a taken name', (code) => {
    const error = new ApiError(400, 'Bad request', { code, message: 'taken' });
    expect(roleSaveError(error)).toBe('name-taken');
    expect(roleChangeError(error)).toBe('failed');
  });

  it('reads a validation 400 as a failed save, not a taken name', () => {
    expect(
      roleSaveError(new ApiError(400, 'Bad request', { code: 'VALIDATION_ERROR', message: 'bad' })),
    ).toBe('failed');
    expect(
      roleSaveError(new ApiError(400, 'Bad request', { code: 'INVALID_ROLE_NAME', message: 'bad' })),
    ).toBe('failed');
    expect(roleSaveError(new ApiError(400, 'Bad request', { valid: false, errors: ['bad'] }))).toBe(
      'failed',
    );
  });

  it('reads a refused lockout as its own state when deleting or removing a permission', () => {
    const error = new ApiError(409, 'Conflict', { code: 'ROLE_MANAGEMENT_LOCKOUT', message: 'no' });
    expect(roleChangeError(error)).toBe('management-lockout');
    expect(roleSaveError(error)).toBe('failed');
  });

  it('reads a missing role or permission as a concurrent change', () => {
    expect(roleSaveError(new ApiError(404, 'Gone', { code: 'ROLE_NOT_FOUND' }))).toBe(
      'changed-concurrently',
    );
    expect(roleChangeError(new ApiError(404, 'Gone', { code: 'PERMISSION_NOT_FOUND' }))).toBe(
      'changed-concurrently',
    );
  });

  it.each([
    [400, 'DUPLICATE_PERMISSIONS', 'duplicate-permission'],
    [403, 'ROLE_ESCALATION', 'escalation'],
    [404, 'ROLE_NOT_FOUND', 'changed-concurrently'],
    [400, 'UNKNOWN_PERMISSION', 'failed'],
    [403, 'INSUFFICIENT_PERMISSIONS', 'failed'],
    [409, 'ROLE_MANAGEMENT_LOCKOUT', 'failed'],
  ])('reads %i %s while adding a permission as %s', (status, code, expected) => {
    expect(addPermissionError(new ApiError(status, 'Refused', { code, message: 'no' }))).toBe(expected);
  });

  it('reads anything else as a failed save', () => {
    expect(
      roleChangeError(new ApiError(400, 'Bad request', { code: 'SYSTEM_DEFAULT_ROLE', message: 'no' })),
    ).toBe('failed');
    expect(roleSaveError(new ApiError(500, 'Server error'))).toBe('failed');
    expect(roleSaveError(new TypeError('Failed to fetch'))).toBe('failed');
    expect(addPermissionError(new TypeError('Failed to fetch'))).toBe('failed');
  });
});
