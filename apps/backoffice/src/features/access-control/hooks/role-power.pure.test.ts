import { can, type PermissionEntry } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import type { PermissionRow } from './permission-rows.pure';
import { grantsSessionLacks, managesRoles } from './role-power.pure';

function row(
  action: string,
  relation: string,
  entity: string,
  attributes: readonly string[] = ['*'],
): PermissionRow {
  return { action, relation, entity, attributes };
}

function lacks(rolePermissions: readonly PermissionRow[], held: readonly PermissionRow[]) {
  const session: PermissionEntry[] = held.map(({ action, relation, entity, attributes }) => ({
    action,
    relation,
    resource: entity,
    attributes: [...attributes],
  }));
  return grantsSessionLacks(rolePermissions, (...args) => can(session, ...args));
}

describe('managesRoles', () => {
  it.each([
    ['create', 'Role'],
    ['update', 'Role'],
    ['delete', 'Role'],
    ['create', 'Permission'],
    ['delete', 'Permission'],
    ['create', 'Roles'],
    ['delete', 'Roles'],
  ])('is true for a role that may %s %s', (action, entity) => {
    expect(managesRoles([row('get', 'all', 'Invoice'), row(action, 'all', entity)])).toBe(true);
  });

  it('is false for a role that only reads roles or writes something else', () => {
    expect(
      managesRoles([
        row('get', 'all', 'Role'),
        row('get', 'all', 'Roles'),
        row('create', 'all', 'Invoice'),
      ]),
    ).toBe(false);
    expect(managesRoles([])).toBe(false);
  });
});

describe('grantsSessionLacks', () => {
  const getInvoices = row('get', 'all', 'Invoice');

  it('is empty for a role without permissions and for grants the session holds', () => {
    expect(lacks([], [])).toEqual([]);
    expect(lacks([getInvoices], [getInvoices])).toEqual([]);
  });

  it('names only the grants the session lacks', () => {
    const createInvoices = row('create', 'all', 'Invoice');
    expect(lacks([getInvoices, createInvoices], [getInvoices])).toEqual([createInvoices]);
  });

  it('accepts everyone for a narrower scope, but no other scope for it', () => {
    const own = row('get', 'own', 'Invoice');
    const organ = row('get', 'organ', 'Invoice');
    expect(lacks([own, organ], [getInvoices])).toEqual([]);
    expect(lacks([own], [organ])).toEqual([own]);
    expect(lacks([getInvoices], [own, organ])).toEqual([getInvoices]);
  });

  it('needs all fields to give all fields', () => {
    expect(lacks([getInvoices], [row('get', 'all', 'Invoice', ['amount'])])).toEqual([getInvoices]);
  });

  it('adds up named fields over every grant of the session, like the server', () => {
    const named = row('get', 'own', 'User', ['firstName', 'email']);
    const firstName = row('get', 'own', 'User', ['firstName']);
    const email = row('get', 'all', 'User', ['email']);
    expect(lacks([named], [firstName, email])).toEqual([]);
    expect(lacks([named], [firstName])).toEqual([named]);
    expect(lacks([named], [row('get', 'own', 'User')])).toEqual([]);
  });

  it('needs the grant itself even when the role grants no field', () => {
    const noFields = row('get', 'all', 'User', []);
    expect(lacks([noFields], [])).toEqual([noFields]);
    expect(lacks([noFields], [row('get', 'all', 'User', ['id'])])).toEqual([]);
  });
});
