import type { CanCheck, RbacAction, RbacRelation } from '@sudosos/api';
import type { PermissionKey, PermissionRow } from './permission-rows.pure';

const ROLE_MANAGEMENT_ENTITIES: readonly string[] = ['Role', 'Permission', 'Roles'];
const WRITE_ACTIONS: readonly string[] = ['create', 'update', 'delete'];

export function managesRoles(rolePermissions: readonly PermissionKey[]): boolean {
  return rolePermissions.some(
    (row) => ROLE_MANAGEMENT_ENTITIES.includes(row.entity) && WRITE_ACTIONS.includes(row.action),
  );
}

export function grantsSessionLacks(
  rolePermissions: readonly PermissionRow[],
  can: CanCheck,
): PermissionRow[] {
  return rolePermissions.filter((row) => {
    const action = row.action as RbacAction;
    const relation = row.relation as RbacRelation;
    return !(
      can(action, relation, row.entity) &&
      row.attributes.every((attribute) => can(action, relation, row.entity, attribute))
    );
  });
}
