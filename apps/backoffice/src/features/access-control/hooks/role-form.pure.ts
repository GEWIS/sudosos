import { rbacErrorKind, type RoleResponse } from '@sudosos/api';
import { z } from 'zod';

export const ROLE_NAME_MAX_LENGTH = 255;

export const roleNameFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, 'nameRequired')
    .max(ROLE_NAME_MAX_LENGTH, 'nameTooLong'),
});

export type RoleNameFormValues = z.infer<typeof roleNameFormSchema>;

export type RoleChangeError = 'changed-concurrently' | 'management-lockout' | 'failed';

export type RoleSaveError = 'changed-concurrently' | 'name-taken' | 'failed';

export type AddPermissionError =
  | 'duplicate-permission'
  | 'escalation'
  | 'changed-concurrently'
  | 'failed';

export function isRoleNameTaken(
  roles: readonly Pick<RoleResponse, 'id' | 'name'>[],
  name: string,
  ownRoleId?: number,
): boolean {
  const wanted = name.trim().toLowerCase();
  return roles.some((role) => role.id !== ownRoleId && role.name.trim().toLowerCase() === wanted);
}

export function roleChangeError(error: unknown): RoleChangeError {
  const kind = rbacErrorKind(error);
  return kind === 'changed-concurrently' || kind === 'management-lockout' ? kind : 'failed';
}

export function addPermissionError(error: unknown): AddPermissionError {
  const kind = rbacErrorKind(error);
  return kind === 'duplicate-permission' ||
    kind === 'escalation' ||
    kind === 'changed-concurrently'
    ? kind
    : 'failed';
}

export function roleSaveError(error: unknown): RoleSaveError {
  const kind = rbacErrorKind(error);
  if (kind === 'duplicate-name') return 'name-taken';
  return kind === 'changed-concurrently' ? kind : 'failed';
}
