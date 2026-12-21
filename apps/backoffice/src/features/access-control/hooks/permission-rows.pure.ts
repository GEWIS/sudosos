import type { PermissionResponse } from '@sudosos/api';

export interface PermissionKey {
  entity: string;
  action: string;
  relation: string;
}

export interface PermissionRow extends PermissionKey {
  attributes: readonly string[];
}

export interface PermissionGroup {
  entity: string;
  rows: readonly PermissionRow[];
}

export const KNOWN_SCOPES = ['own', 'organ', 'all'] as const;

export type KnownScope = (typeof KNOWN_SCOPES)[number];

export const KNOWN_ACTIONS = [
  'get',
  'create',
  'update',
  'delete',
  'acceptToS',
  'authenticate',
  'override',
  'notify',
  'approve',
  'cancel',
] as const;

export type KnownAction = (typeof KNOWN_ACTIONS)[number];

export function isKnownScope(relation: string): relation is KnownScope {
  return (KNOWN_SCOPES as readonly string[]).includes(relation);
}

export function isKnownAction(action: string): action is KnownAction {
  return (KNOWN_ACTIONS as readonly string[]).includes(action);
}

function rank(order: readonly string[], value: string): number {
  const index = order.indexOf(value);
  return index === -1 ? order.length : index;
}

function compareRows(a: PermissionRow, b: PermissionRow): number {
  return (
    a.entity.localeCompare(b.entity, 'en') ||
    rank(KNOWN_ACTIONS, a.action) - rank(KNOWN_ACTIONS, b.action) ||
    a.action.localeCompare(b.action, 'en') ||
    rank(KNOWN_SCOPES, a.relation) - rank(KNOWN_SCOPES, b.relation) ||
    a.relation.localeCompare(b.relation, 'en')
  );
}

export function permissionRows(permissions: readonly PermissionResponse[]): PermissionRow[] {
  return permissions
    .flatMap((permission) =>
      permission.actions.flatMap((action) =>
        action.relations.map((relation) => ({
          entity: permission.entity,
          action: action.action,
          relation: relation.relation,
          attributes: relation.attributes,
        })),
      ),
    )
    .sort(compareRows);
}

export function groupPermissionRows(rows: readonly PermissionRow[]): PermissionGroup[] {
  const groups: { entity: string; rows: PermissionRow[] }[] = [];
  for (const row of [...rows].sort(compareRows)) {
    const last = groups.at(-1);
    if (last?.entity === row.entity) last.rows.push(row);
    else groups.push({ entity: row.entity, rows: [row] });
  }
  return groups;
}

export function isSamePermission(a: PermissionKey, b: PermissionKey): boolean {
  return a.entity === b.entity && a.action === b.action && a.relation === b.relation;
}

export function hasPermission(rows: readonly PermissionKey[], key: PermissionKey): boolean {
  return rows.some((row) => isSamePermission(row, key));
}

export function permissionRowId(key: PermissionKey): string {
  return JSON.stringify([key.entity, key.action, key.relation]);
}
