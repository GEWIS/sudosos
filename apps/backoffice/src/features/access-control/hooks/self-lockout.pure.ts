import type { PermissionEntry } from '@sudosos/api';
import { isSamePermission, type PermissionKey, type PermissionRow } from './permission-rows.pure';

export type RoleChange =
  | { kind: 'delete' }
  | { kind: 'remove-permission'; permission: PermissionKey }
  | { kind: 'remove-person'; personIsSelf: boolean };

export interface SelfLockout {
  what: readonly PermissionRow[];
}

export interface SelfLockoutInput {
  sessionPermissions: readonly PermissionEntry[];
  rolePermissions: readonly PermissionRow[];
  sessionHoldsRole: boolean;
  change: RoleChange;
}

function sameAttributes(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((attribute) => b.includes(attribute));
}

function isEntryOf(entry: PermissionEntry, row: PermissionRow): boolean {
  return (
    entry.action === row.action &&
    entry.relation === row.relation &&
    entry.resource === row.entity &&
    sameAttributes(entry.attributes, row.attributes)
  );
}

function withoutOneEntryEach(
  sessionPermissions: readonly PermissionEntry[],
  removed: readonly PermissionRow[],
): PermissionEntry[] {
  const remaining = [...sessionPermissions];
  for (const row of removed) {
    const index = remaining.findIndex((entry) => isEntryOf(entry, row));
    if (index !== -1) remaining.splice(index, 1);
  }
  return remaining;
}

function attributesCover(granted: readonly string[], needed: readonly string[]): boolean {
  if (granted.includes('*')) return true;
  if (needed.includes('*')) return false;
  return needed.every((attribute) => granted.includes(attribute));
}

function isStillGranted(remaining: readonly PermissionEntry[], row: PermissionRow): boolean {
  return remaining.some(
    (entry) =>
      entry.action === row.action &&
      entry.resource === row.entity &&
      (entry.relation === row.relation || entry.relation === 'all') &&
      attributesCover(entry.attributes, row.attributes),
  );
}

function removedRows(
  rolePermissions: readonly PermissionRow[],
  change: RoleChange,
): readonly PermissionRow[] {
  if (change.kind === 'remove-permission') {
    return rolePermissions.filter((row) => isSamePermission(row, change.permission));
  }
  return rolePermissions;
}

export function selfLockout({
  sessionPermissions,
  rolePermissions,
  sessionHoldsRole,
  change,
}: SelfLockoutInput): SelfLockout | null {
  if (!sessionHoldsRole) return null;
  if (change.kind === 'remove-person' && !change.personIsSelf) return null;

  const removed = removedRows(rolePermissions, change);
  const remaining = withoutOneEntryEach(sessionPermissions, removed);
  const what = removed.filter((row) => !isStillGranted(remaining, row));
  if (what.length === 0) return null;

  return { what };
}
