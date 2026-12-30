import {
  can,
  type CanCheck,
  type PermissionEntry,
  type PermissionVocabularyResponse,
} from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  chooseAction,
  chooseEntity,
  chooseScope,
  draftOptions,
  EMPTY_PERMISSION_DRAFT,
  permissionChoices,
  permissionFormSchema,
  permissionToAdd,
} from './vocabulary.pure';

const vocabulary: PermissionVocabularyResponse[] = [
  { entity: 'AuditLog', action: 'get', relations: ['all'], attributes: [] },
  { entity: 'Container', action: 'get', relations: ['own', 'organ', 'public', 'all'], attributes: [] },
  { entity: 'Invoice', action: 'create', relations: ['all'], attributes: [] },
  { entity: 'Invoice', action: 'get', relations: ['own', 'all'], attributes: [] },
  { entity: 'Invoice', action: 'frobnicate', relations: ['all'], attributes: [] },
  { entity: 'User', action: 'get', relations: ['own', 'organ', 'all'], attributes: ['email', 'firstName', 'id'] },
];

function grant(
  action: string,
  relation: string,
  resource: string,
  attributes: string[] = ['*'],
): PermissionEntry {
  return { action, relation, resource, attributes };
}

function holding(...permissions: PermissionEntry[]): CanCheck {
  return (...args) => can(permissions, ...args);
}

const everything = holding(
  grant('get', 'all', 'AuditLog'),
  grant('get', 'all', 'Container'),
  grant('get', 'all', 'Invoice'),
  grant('create', 'all', 'Invoice'),
  grant('get', 'all', 'User'),
);

describe('permissionChoices', () => {
  it('groups the vocabulary by resource and lists actions in the order of the permissions table', () => {
    const choices = permissionChoices(vocabulary, everything);
    expect(
      choices.map(({ entity, actions }) => [entity, actions.map(({ action }) => action)]),
    ).toEqual([
      ['AuditLog', ['get']],
      ['Container', ['get']],
      ['Invoice', ['get', 'create']],
      ['User', ['get']],
    ]);
  });

  it('offers the retry of a task', () => {
    const retry = { entity: 'Task', action: 'retry', relations: ['all'], attributes: [] };
    expect(permissionChoices([retry], holding(grant('retry', 'all', 'Task')))).toMatchObject([
      { entity: 'Task', actions: [{ action: 'retry' }] },
    ]);
  });

  it("offers every scope the vocabulary lists to a holder of everyone's grant", () => {
    const choices = permissionChoices(vocabulary, everything);
    const invoice = draftOptions(choices, { ...EMPTY_PERMISSION_DRAFT, entity: 'Invoice', action: 'get' });
    expect(invoice.scopes).toEqual([
      { relation: 'own', allFields: true, attributes: [] },
      { relation: 'all', allFields: true, attributes: [] },
    ]);
  });

  it('offers only the scopes that have a name on the page', () => {
    const choices = permissionChoices(vocabulary, everything);
    const container = draftOptions(choices, { ...EMPTY_PERMISSION_DRAFT, entity: 'Container', action: 'get' });
    expect(container.scopes.map(({ relation }) => relation)).toEqual(['own', 'organ', 'all']);
  });

  it("does not turn an own or organ grant into another scope", () => {
    expect(
      permissionChoices(vocabulary, holding(grant('get', 'organ', 'User'), grant('get', 'own', 'Invoice'))),
    ).toEqual([
      {
        entity: 'Invoice',
        actions: [{ action: 'get', scopes: [{ relation: 'own', allFields: true, attributes: [] }] }],
      },
      {
        entity: 'User',
        actions: [
          {
            action: 'get',
            scopes: [
              { relation: 'organ', allFields: true, attributes: ['email', 'firstName', 'id'] },
            ],
          },
        ],
      },
    ]);
  });

  it('offers only the named fields of a field grant, joining the grants of several roles', () => {
    const choices = permissionChoices(
      vocabulary,
      holding(
        grant('get', 'all', 'User', ['id', 'nickname']),
        grant('get', 'own', 'User', ['email']),
      ),
    );
    expect(choices).toEqual([
      {
        entity: 'User',
        actions: [
          {
            action: 'get',
            scopes: [
              { relation: 'own', allFields: false, attributes: ['email', 'id'] },
              { relation: 'organ', allFields: false, attributes: ['id'] },
              { relation: 'all', allFields: false, attributes: ['id'] },
            ],
          },
        ],
      },
    ]);
  });

  it('leaves out a field grant that covers none of the named fields', () => {
    expect(
      permissionChoices(
        vocabulary,
        holding(grant('get', 'all', 'User', ['nickname']), grant('get', 'all', 'Invoice', ['id'])),
      ),
    ).toEqual([]);
  });

  it('offers nothing to a session without permissions', () => {
    expect(permissionChoices(vocabulary, holding())).toEqual([]);
  });
});

describe('choosing a permission', () => {
  const choices = permissionChoices(vocabulary, everything);
  const userRow = chooseScope(choices, chooseEntity(choices, 'User'), 'all');

  it('fills in an action and a scope that leave no choice', () => {
    expect(chooseEntity(choices, 'AuditLog')).toEqual({
      entity: 'AuditLog',
      action: 'get',
      relation: 'all',
      attributes: ['*'],
    });
    expect(chooseAction(choices, chooseEntity(choices, 'Invoice'), 'create')).toEqual({
      entity: 'Invoice',
      action: 'create',
      relation: 'all',
      attributes: ['*'],
    });
  });

  it('leaves a real choice open and starts over when the resource or action changes', () => {
    expect(chooseEntity(choices, 'Invoice')).toEqual({
      ...EMPTY_PERMISSION_DRAFT,
      entity: 'Invoice',
    });
    expect(
      chooseAction(
        choices,
        { entity: 'Invoice', action: 'create', relation: 'all', attributes: ['*'] },
        'get',
      ),
    ).toEqual({ ...EMPTY_PERMISSION_DRAFT, entity: 'Invoice', action: 'get' });
  });

  it('starts at all fields and keeps the named fields when only the scope changes', () => {
    expect(userRow.attributes).toEqual(['*']);
    const named = { ...userRow, attributes: ['email', 'id'] };
    expect(chooseScope(choices, named, 'organ')).toEqual({
      entity: 'User',
      action: 'get',
      relation: 'organ',
      attributes: ['email', 'id'],
    });
  });

  it('starts without fields when the session holds only named fields, and drops fields it lacks', () => {
    const limited = permissionChoices(
      vocabulary,
      holding(grant('get', 'all', 'User', ['id']), grant('get', 'own', 'User', ['email'])),
    );
    const own = chooseScope(limited, chooseEntity(limited, 'User'), 'own');
    expect(own.attributes).toEqual([]);
    expect(
      chooseScope(limited, { ...own, attributes: ['email', 'id'] }, 'all').attributes,
    ).toEqual(['id']);
  });

  it('ignores a scope that is not offered', () => {
    expect(chooseScope(choices, userRow, 'public')).toBe(userRow);
  });
});

describe('permissionToAdd', () => {
  const limited = permissionChoices(vocabulary, holding(grant('get', 'all', 'User', ['id'])));
  const row = { entity: 'User', action: 'get', relation: 'all' };

  it('returns a complete choice', () => {
    expect(permissionToAdd(limited, { ...row, attributes: ['id'] })).toEqual({
      ...row,
      attributes: ['id'],
    });
  });

  it.each([
    ['no scope chosen', { ...row, relation: '', attributes: [] }],
    ['no field chosen', { ...row, attributes: [] }],
    ['all fields while the session holds some', { ...row, attributes: ['*'] }],
    ['a field the session lacks', { ...row, attributes: ['id', 'email'] }],
    ['a resource that is not offered', { ...row, entity: 'Invoice', attributes: ['*'] }],
  ])('returns nothing for %s', (_case, draft) => {
    expect(permissionToAdd(limited, draft)).toBeNull();
  });
});

describe('permissionFormSchema', () => {
  const row = { entity: 'User', action: 'get', relation: 'all' };
  const storedAs = (length: number) => ['a'.repeat(length - '[""]'.length)];

  it('allows 255 stored characters of fields and refuses 256', () => {
    expect(permissionFormSchema.safeParse({ ...row, attributes: storedAs(255) }).success).toBe(true);
    expect(permissionFormSchema.safeParse({ ...row, attributes: storedAs(256) }).success).toBe(false);
  });

  it('refuses an unknown scope, an empty field and an empty list', () => {
    expect(permissionFormSchema.safeParse({ ...row, relation: 'public', attributes: ['*'] }).success).toBe(false);
    expect(permissionFormSchema.safeParse({ ...row, attributes: [''] }).success).toBe(false);
    expect(permissionFormSchema.safeParse({ ...row, attributes: [] }).success).toBe(false);
  });
});
