import type { PermissionResponse } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import {
  groupPermissionRows,
  hasPermission,
  isKnownAction,
  isKnownScope,
  permissionRowId,
  permissionRows,
} from './permission-rows.pure';

const permissions: PermissionResponse[] = [
  {
    entity: 'Invoice',
    actions: [
      { action: 'delete', relations: [{ relation: 'all', attributes: ['*'] }] },
      {
        action: 'get',
        relations: [
          { relation: 'all', attributes: ['*'] },
          { relation: 'own', attributes: ['id', 'amount'] },
        ],
      },
    ],
  },
  {
    entity: 'Banner',
    actions: [{ action: 'notify', relations: [{ relation: 'organ', attributes: ['*'] }] }],
  },
  {
    entity: 'Invoice',
    actions: [{ action: 'approve', relations: [{ relation: 'all', attributes: ['*'] }] }],
  },
];

describe('permissionRows', () => {
  it('flattens one row per entity, action and relation in a stable order', () => {
    expect(permissionRows(permissions)).toEqual([
      { entity: 'Banner', action: 'notify', relation: 'organ', attributes: ['*'] },
      { entity: 'Invoice', action: 'get', relation: 'own', attributes: ['id', 'amount'] },
      { entity: 'Invoice', action: 'get', relation: 'all', attributes: ['*'] },
      { entity: 'Invoice', action: 'delete', relation: 'all', attributes: ['*'] },
      { entity: 'Invoice', action: 'approve', relation: 'all', attributes: ['*'] },
    ]);
  });

  it('returns nothing for a role without permissions', () => {
    expect(permissionRows([])).toEqual([]);
  });
});

describe('groupPermissionRows', () => {
  it('groups rows by resource, merging split entries of the same resource', () => {
    const groups = groupPermissionRows(permissionRows(permissions));
    expect(groups.map((group) => group.entity)).toEqual(['Banner', 'Invoice']);
    expect(groups[1]?.rows.map((row) => `${row.action}:${row.relation}`)).toEqual([
      'get:own',
      'get:all',
      'delete:all',
      'approve:all',
    ]);
  });
});

describe('hasPermission', () => {
  const rows = permissionRows(permissions);

  it('treats entity, action and relation as the key, whatever the fields', () => {
    expect(hasPermission(rows, { entity: 'Invoice', action: 'get', relation: 'own' })).toBe(true);
    expect(hasPermission(rows, { entity: 'Invoice', action: 'get', relation: 'organ' })).toBe(false);
    expect(hasPermission(rows, { entity: 'invoice', action: 'get', relation: 'own' })).toBe(false);
  });

  it('gives each key its own row id', () => {
    const ids = rows.map(permissionRowId);
    expect(new Set(ids).size).toBe(ids.length);
    expect(permissionRowId({ entity: 'a:b', action: 'c', relation: 'd' })).not.toBe(
      permissionRowId({ entity: 'a', action: 'b:c', relation: 'd' }),
    );
  });
});

describe('known labels', () => {
  it('recognises the scopes and actions that have a translation', () => {
    expect(isKnownScope('organ')).toBe(true);
    expect(isKnownScope('*')).toBe(false);
    expect(isKnownAction('acceptToS')).toBe(true);
    expect(isKnownAction('frobnicate')).toBe(false);
  });
});
