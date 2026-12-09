export type RbacAction = 'get' | 'create' | 'update' | 'delete' | '*';
export type RbacRelation = 'own' | 'organ' | 'all' | '*';

export interface PermissionEntry {
  action: string;
  relation?: string;
  resource: string;
  attributes?: string[];
}

function relationSatisfies(granted: string | undefined, required: RbacRelation): boolean {
  if (!granted || granted === '*' || granted === 'all') return true;
  if (required === '*') return true;
  if (granted === required) return true;
  return granted === 'organ' && required === 'own';
}

function attributesSatisfy(granted: string[] | undefined, required?: string): boolean {
  if (!required || required === 'any') return true;
  if (!granted || granted.length === 0) return false;
  if (granted.includes('*')) return true;
  return granted.includes(required);
}

/**
 * Evaluate SudoSOS RBAC permissions (`action:relation:resource:attributes`).
 */
export function can(
  permissions: readonly PermissionEntry[],
  action: RbacAction,
  relation: RbacRelation | readonly RbacRelation[],
  resource: string,
  attribute?: string,
): boolean {
  const requiredRelations = Array.isArray(relation) ? relation : [relation];

  return permissions.some((entry) => {
    const actionMatch = entry.action === '*' || entry.action === action;
    const resourceMatch = entry.resource === '*' || entry.resource === resource;
    if (!actionMatch || !resourceMatch) return false;

    const relationMatch = requiredRelations.some((req) => relationSatisfies(entry.relation, req));
    if (!relationMatch) return false;

    return attributesSatisfy(entry.attributes, attribute);
  });
}
