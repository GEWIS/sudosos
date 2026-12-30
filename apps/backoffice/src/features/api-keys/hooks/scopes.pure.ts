import type { ApiKeyScopeOptionResponse, ApiKeyScopeResponse, CanCheck } from '@sudosos/api';
import { compareActions, isKnownAction } from '../../../lib/permission-actions.pure';

export interface OptionalAttribute {
  attribute: string;
  held: boolean;
}

export interface ScopeChoice {
  entity: string;
  action: string;
  attributes: readonly string[];
  optional: readonly OptionalAttribute[];
  held: boolean;
}

export interface ScopeGroup {
  entity: string;
  choices: readonly ScopeChoice[];
}

type ScopePair = Pick<ApiKeyScopeResponse, 'entity' | 'action'>;

export const SCOPE_HELP = {
  'UserDataExport:get': 'personalData',
  'User:get': 'accountDetails',
  'WriteOff:create': 'closesAccounts',
  'PayoutRequest:update': 'closesAccounts',
  'PayoutRequest:create': 'deactivatesAccount',
  'Transaction:create': 'needsCashierRole',
} as const;

export type ScopeHelp = (typeof SCOPE_HELP)[keyof typeof SCOPE_HELP];

const HELP_BY_PAIR: Readonly<Record<string, ScopeHelp | undefined>> = SCOPE_HELP;

const SUMMARY_LENGTH = 2;

export function scopeHelp({ entity, action }: ScopePair): ScopeHelp | undefined {
  return HELP_BY_PAIR[`${entity}:${action}`];
}

function isSamePair(a: ScopePair, b: ScopePair): boolean {
  return a.entity === b.entity && a.action === b.action;
}

function holds(can: CanCheck, { entity, action }: ScopePair, attributes: readonly string[]): boolean {
  return (
    isKnownAction(action) &&
    attributes.every((attribute) => can(action, 'all', entity, attribute))
  );
}

export function findScope<T extends ScopePair>(scopes: readonly T[], pair: ScopePair): T | undefined {
  return scopes.find((scope) => isSamePair(scope, pair));
}

export function holdsEveryScope(scopes: readonly ApiKeyScopeResponse[], can: CanCheck): boolean {
  return scopes.every((scope) => holds(can, scope, scope.attributes));
}

export function sortScopes<T extends ScopePair>(scopes: readonly T[]): T[] {
  return [...scopes].sort(
    (a, b) => a.entity.localeCompare(b.entity, 'en') || compareActions(a.action, b.action),
  );
}

export function groupByEntity<T extends ScopePair>(scopes: readonly T[]): { entity: string; choices: T[] }[] {
  const groups = new Map<string, T[]>();
  for (const scope of sortScopes(scopes)) {
    groups.set(scope.entity, [...(groups.get(scope.entity) ?? []), scope]);
  }
  return [...groups].map(([entity, choices]) => ({ entity, choices }));
}

export function scopeGroups(
  options: readonly ApiKeyScopeOptionResponse[],
  current: readonly ApiKeyScopeResponse[],
  can: CanCheck,
): ScopeGroup[] {
  const choices = options.map(({ entity, action, attributes, optionalAttributes }): ScopeChoice => {
    const pair = { entity, action };
    const kept = findScope(current, pair)?.attributes ?? [];
    return {
      ...pair,
      attributes,
      held: holds(can, pair, attributes),
      optional: optionalAttributes
        .map((attribute) => ({ attribute, held: holds(can, pair, [attribute]) }))
        .filter(({ attribute, held }) => held || kept.includes(attribute)),
    };
  });
  return groupByEntity(choices.filter((choice) => choice.held || findScope(current, choice)));
}

export function filterGroups(
  groups: readonly ScopeGroup[],
  query: string,
  actionName: (action: string) => string,
): ScopeGroup[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  return groups.flatMap(({ entity, choices }) => {
    const matching = choices.filter(({ action }) => {
      const text = `${entity} ${actionName(action)}`.toLowerCase();
      return words.every((word) => text.includes(word));
    });
    return matching.length > 0 ? [{ entity, choices: matching }] : [];
  });
}

export function toggleScope(
  scopes: readonly ApiKeyScopeResponse[],
  { entity, action, attributes }: ScopeChoice,
  checked: boolean,
): ApiKeyScopeResponse[] {
  const others = scopes.filter((scope) => !isSamePair(scope, { entity, action }));
  return checked ? [...others, { entity, action, attributes: [...attributes] }] : others;
}

export function toggleAttribute(
  scopes: readonly ApiKeyScopeResponse[],
  pair: ScopePair,
  attribute: string,
  checked: boolean,
): ApiKeyScopeResponse[] {
  return scopes.map((scope) => {
    if (!isSamePair(scope, pair)) return scope;
    const others = scope.attributes.filter((name) => name !== attribute);
    return { ...scope, attributes: checked ? [...others, attribute] : others };
  });
}

export function summarizeScopes(scopes: readonly ApiKeyScopeResponse[]): {
  shown: ApiKeyScopeResponse[];
  hiddenCount: number;
} {
  const sorted = sortScopes(scopes);
  return {
    shown: sorted.slice(0, SUMMARY_LENGTH),
    hiddenCount: Math.max(0, sorted.length - SUMMARY_LENGTH),
  };
}
