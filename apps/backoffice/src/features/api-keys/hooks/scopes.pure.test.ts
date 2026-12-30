import { can, type ApiKeyScopeOptionResponse, type CanCheck, type PermissionEntry } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  filterGroups,
  findScope,
  groupByEntity,
  holdsEveryScope,
  scopeGroups,
  scopeHelp,
  summarizeScopes,
  toggleAttribute,
  toggleScope,
} from './scopes.pure';

const NAMES = ['id', 'firstName', 'lastName'];
const option = (
  entity: string,
  action: string,
  attributes = ['*'],
  optionalAttributes: string[] = [],
): ApiKeyScopeOptionResponse => ({ entity, action, attributes, optionalAttributes });
const scope = (entity: string, action: string, attributes = ['*']) => ({ entity, action, attributes });

const OPTIONS = [
  option('User', 'get', NAMES, ['email']),
  option('Invoice', 'create'),
  option('Invoice', 'get'),
  option('Transfer', 'get'),
];

const everything: CanCheck = () => true;

function holding(...grants: [action: string, resource: string, attributes?: string[]][]): CanCheck {
  const permissions = grants.map(
    ([action, resource, attributes = ['*']]): PermissionEntry => ({
      action,
      relation: 'all',
      resource,
      attributes,
    }),
  );
  return (...args) => can(permissions, ...args);
}

const names = (groups: ReturnType<typeof scopeGroups>) =>
  groups.map(({ entity, choices }) => [entity, ...choices.map(({ action }) => action)]);

describe('scopeGroups', () => {
  it('groups what the server offers by resource, reading first', () => {
    expect(names(scopeGroups(OPTIONS, [], everything))).toEqual([
      ['Invoice', 'get', 'create'],
      ['Transfer', 'get'],
      ['User', 'get'],
    ]);
  });

  it('offers only what the admin holds, field by field', () => {
    const groups = scopeGroups(OPTIONS, [], holding(['get', 'Invoice'], ['get', 'User', NAMES]));
    expect(names(groups)).toEqual([
      ['Invoice', 'get'],
      ['User', 'get'],
    ]);
    expect(groups[1]?.choices[0]?.optional).toEqual([]);
    expect(names(scopeGroups(OPTIONS, [], holding(['get', 'User', ['id']])))).toEqual([]);
  });

  it('does not count a grant on some fields as the whole permission', () => {
    expect(names(scopeGroups(OPTIONS, [], holding(['get', 'Invoice', ['id']])))).toEqual([]);
  });

  it('keeps what the key already has, marked as not held', () => {
    const current = [scope('Transfer', 'get'), scope('User', 'get', [...NAMES, 'email'])];
    const groups = scopeGroups(OPTIONS, current, holding(['get', 'User', NAMES]));
    expect(names(groups)).toEqual([
      ['Transfer', 'get'],
      ['User', 'get'],
    ]);
    expect(groups[0]?.choices[0]?.held).toBe(false);
    expect(groups[1]?.choices[0]).toMatchObject({
      held: true,
      optional: [{ attribute: 'email', held: false }],
    });
  });
});

describe('holdsEveryScope', () => {
  it('needs every scope with every field', () => {
    const scopes = [scope('Invoice', 'get'), scope('User', 'get', [...NAMES, 'email'])];
    expect(holdsEveryScope(scopes, holding(['get', 'Invoice'], ['get', 'User']))).toBe(true);
    expect(holdsEveryScope(scopes, holding(['get', 'Invoice'], ['get', 'User', NAMES]))).toBe(false);
    expect(holdsEveryScope(scopes, holding(['get', 'User']))).toBe(false);
  });
});

describe('choosing scopes', () => {
  const people = scopeGroups(OPTIONS, [], everything)[2]!.choices[0]!;

  it('adds a scope without the optional fields', () => {
    const added = toggleScope([scope('Invoice', 'get')], people, true);
    expect(added).toEqual([scope('Invoice', 'get'), scope('User', 'get', NAMES)]);
    expect(toggleScope(added, people, false)).toEqual([scope('Invoice', 'get')]);
  });

  it('adds and removes an optional field of one scope only', () => {
    const chosen = [scope('Invoice', 'get'), scope('User', 'get', NAMES)];
    const withEmail = toggleAttribute(chosen, people, 'email', true);
    expect(findScope(withEmail, people)?.attributes).toEqual([...NAMES, 'email']);
    expect(withEmail[0]).toEqual(chosen[0]);
    expect(toggleAttribute(withEmail, people, 'email', false)).toEqual(chosen);
  });
});

describe('filterGroups', () => {
  const groups = scopeGroups(OPTIONS, [], everything);
  const actionName = (action: string) => ({ get: 'Bekijken', create: 'Aanmaken' })[action] ?? action;

  it('finds words of the resource and of the shown action', () => {
    expect(names(filterGroups(groups, ' inv ', actionName))).toEqual([['Invoice', 'get', 'create']]);
    expect(names(filterGroups(groups, 'AANMAKEN invoice', actionName))).toEqual([['Invoice', 'create']]);
    expect(filterGroups(groups, 'banner', actionName)).toEqual([]);
    expect(filterGroups(groups, '', actionName)).toEqual(groups);
  });
});

describe('showing scopes', () => {
  it('names the first two and counts the rest', () => {
    const scopes = [scope('User', 'get'), scope('Invoice', 'create'), scope('Invoice', 'get')];
    const { shown, hiddenCount } = summarizeScopes(scopes);
    expect(shown.map(({ entity, action }) => `${entity}:${action}`)).toEqual([
      'Invoice:get',
      'Invoice:create',
    ]);
    expect(hiddenCount).toBe(1);
    expect(summarizeScopes([scope('User', 'get')]).hiddenCount).toBe(0);
  });

  it('keeps an action it has no name for', () => {
    expect(groupByEntity([scope('Invoice', 'frobnicate')])[0]?.choices[0]?.action).toBe('frobnicate');
  });

  it('explains only the scopes that do more than their name says', () => {
    expect(scopeHelp(scope('WriteOff', 'create'))).toBe('closesAccounts');
    expect(scopeHelp(scope('Invoice', 'get'))).toBeUndefined();
  });
});
