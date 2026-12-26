export type RbacAction =
  | 'get'
  | 'create'
  | 'update'
  | 'delete'
  | 'acceptToS'
  | 'authenticate'
  | 'override'
  | 'notify'
  | 'approve'
  | 'retry'
  | 'cancel';
export type RbacRelation = 'own' | 'organ' | 'all';

export interface PermissionEntry {
  action: string;
  relation: string;
  resource: string;
  attributes: string[];
}

export function can(
  permissions: readonly PermissionEntry[],
  action: RbacAction,
  relation: RbacRelation | readonly RbacRelation[],
  resource: string,
  attribute?: string,
): boolean {
  const relations: readonly string[] = Array.isArray(relation) ? relation : [relation];
  const matching = permissions.filter(
    (entry) =>
      entry.action === action &&
      entry.resource === resource &&
      (entry.relation === 'all' || relations.includes(entry.relation)),
  );
  if (matching.length === 0) return false;
  if (attribute === undefined) return true;
  return matching.some(
    (entry) => entry.attributes.includes('*') || entry.attributes.includes(attribute),
  );
}
