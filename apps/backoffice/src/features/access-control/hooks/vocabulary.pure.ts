import type { CanCheck, PermissionVocabularyResponse } from '@sudosos/api';
import { z } from 'zod';
import { compareActions, isKnownAction, type KnownAction } from '../../../lib/permission-actions.pure';
import {
  KNOWN_SCOPES,
  type KnownScope,
  type PermissionRow,
} from './permission-rows.pure';

export const PERMISSION_FIELDS_MAX_LENGTH = 255;

export interface ScopeChoice {
  relation: KnownScope;
  allFields: boolean;
  attributes: readonly string[];
}

export interface ActionChoice {
  action: KnownAction;
  scopes: readonly ScopeChoice[];
}

export interface PermissionChoice {
  entity: string;
  actions: readonly ActionChoice[];
}

export interface DraftOptions {
  actions: readonly ActionChoice[];
  scopes: readonly ScopeChoice[];
  scope: ScopeChoice | null;
}

export const EMPTY_PERMISSION_DRAFT: PermissionRow = {
  entity: '',
  action: '',
  relation: '',
  attributes: [],
};

export const permissionFormSchema = z.object({
  entity: z.string().min(1),
  action: z.string().min(1),
  relation: z.enum(KNOWN_SCOPES),
  attributes: z
    .array(z.string().min(1))
    .min(1)
    .refine(
      (attributes) => JSON.stringify(attributes).length <= PERMISSION_FIELDS_MAX_LENGTH,
    ),
});

export function permissionChoices(
  vocabulary: readonly PermissionVocabularyResponse[],
  can: CanCheck,
): PermissionChoice[] {
  const actionsByEntity = new Map<string, ActionChoice[]>();
  for (const { entity, action, relations, attributes } of vocabulary) {
    if (!isKnownAction(action)) continue;
    const scopes: ScopeChoice[] = [];
    for (const relation of KNOWN_SCOPES) {
      if (!relations.includes(relation)) continue;
      const allFields = can(action, relation, entity, '*');
      const held = allFields
        ? attributes
        : attributes.filter((attribute) => can(action, relation, entity, attribute));
      if (allFields || held.length > 0) scopes.push({ relation, allFields, attributes: held });
    }
    if (scopes.length === 0) continue;
    const actions = actionsByEntity.get(entity);
    if (actions) actions.push({ action, scopes });
    else actionsByEntity.set(entity, [{ action, scopes }]);
  }
  return Array.from(actionsByEntity, ([entity, actions]) => ({
    entity,
    actions: actions.sort((a, b) => compareActions(a.action, b.action)),
  }));
}

export function draftOptions(
  choices: readonly PermissionChoice[],
  draft: PermissionRow,
): DraftOptions {
  const actions = choices.find((choice) => choice.entity === draft.entity)?.actions ?? [];
  const scopes = actions.find((choice) => choice.action === draft.action)?.scopes ?? [];
  const scope = scopes.find((choice) => choice.relation === draft.relation) ?? null;
  return { actions, scopes, scope };
}

export function chooseEntity(
  choices: readonly PermissionChoice[],
  entity: string,
): PermissionRow {
  const draft = { ...EMPTY_PERMISSION_DRAFT, entity };
  const { actions } = draftOptions(choices, draft);
  const [first] = actions;
  return first && actions.length === 1 ? chooseAction(choices, draft, first.action) : draft;
}

export function chooseAction(
  choices: readonly PermissionChoice[],
  draft: PermissionRow,
  action: string,
): PermissionRow {
  const next = { ...EMPTY_PERMISSION_DRAFT, entity: draft.entity, action };
  const { scopes } = draftOptions(choices, next);
  const [first] = scopes;
  return first && scopes.length === 1 ? chooseScope(choices, next, first.relation) : next;
}

export function chooseScope(
  choices: readonly PermissionChoice[],
  draft: PermissionRow,
  relation: string,
): PermissionRow {
  const { scope } = draftOptions(choices, { ...draft, relation });
  if (!scope) return draft;
  const named = draft.attributes.filter((attribute) => scope.attributes.includes(attribute));
  return {
    ...draft,
    relation,
    attributes: named.length === 0 && scope.allFields ? ['*'] : named,
  };
}

export function permissionToAdd(
  choices: readonly PermissionChoice[],
  draft: PermissionRow,
): PermissionRow | null {
  const { scope } = draftOptions(choices, draft);
  if (!scope) return null;
  const offered = draft.attributes.every((attribute) =>
    attribute === '*' ? scope.allFields : scope.attributes.includes(attribute),
  );
  const parsed = permissionFormSchema.safeParse(draft);
  return offered && parsed.success ? parsed.data : null;
}
