import type { PermissionEntry } from '@sudosos/api';
import { describe, expect, it } from 'vitest';
import type { PermissionRow } from './permission-rows.pure';
import { selfLockout, type RoleChange } from './self-lockout.pure';

const manageRoles: PermissionRow = {
  entity: 'Role',
  action: 'update',
  relation: 'all',
  attributes: ['*'],
};
const removePermissions: PermissionRow = {
  entity: 'Permission',
  action: 'delete',
  relation: 'all',
  attributes: ['*'],
};
const adminsRole: readonly PermissionRow[] = [manageRoles, removePermissions];

function entry(row: PermissionRow): PermissionEntry {
  return {
    action: row.action,
    relation: row.relation,
    resource: row.entity,
    attributes: [...row.attributes],
  };
}

const ownBalance: PermissionEntry = {
  action: 'get',
  relation: 'own',
  resource: 'Balance',
  attributes: ['*'],
};

const onlyThroughAdmins: PermissionEntry[] = [ownBalance, ...adminsRole.map(entry)];

function lockout(
  change: RoleChange,
  sessionPermissions: readonly PermissionEntry[] = onlyThroughAdmins,
  sessionHoldsRole = true,
) {
  return selfLockout({
    sessionPermissions,
    rolePermissions: adminsRole,
    sessionHoldsRole,
    change,
  });
}

describe('selfLockout', () => {
  it('warns when deleting a role that is the only source of its grants', () => {
    expect(lockout({ kind: 'delete' })).toEqual({ what: adminsRole });
  });

  it('warns when removing a permission only this role gives', () => {
    expect(lockout({ kind: 'remove-permission', permission: removePermissions })).toEqual({
      what: [removePermissions],
    });
  });

  it('warns when removing yourself from the role', () => {
    expect(lockout({ kind: 'remove-person', personIsSelf: true })).toEqual({
      what: adminsRole,
    });
  });

  it('stays quiet when removing someone else', () => {
    expect(lockout({ kind: 'remove-person', personIsSelf: false })).toBeNull();
  });

  it('stays quiet when the session does not hold the role', () => {
    expect(lockout({ kind: 'delete' }, [ownBalance], false)).toBeNull();
  });

  it('stays quiet when another role gives the same grant', () => {
    const twice = [...onlyThroughAdmins, entry(removePermissions)];
    expect(lockout({ kind: 'remove-permission', permission: removePermissions }, twice)).toBeNull();
    expect(lockout({ kind: 'delete' }, twice)).toEqual({ what: [manageRoles] });
  });

  it('loses the same grants by removing yourself as by deleting the role', () => {
    const twice = [...onlyThroughAdmins, entry(removePermissions)];
    expect(lockout({ kind: 'remove-person', personIsSelf: true }, twice)).toEqual(
      lockout({ kind: 'delete' }, twice),
    );
  });

  it('counts a wider scope elsewhere as keeping the grant', () => {
    const ownScoped: PermissionRow = { ...removePermissions, relation: 'own' };
    const result = selfLockout({
      sessionPermissions: [entry(ownScoped), entry(removePermissions)],
      rolePermissions: [ownScoped],
      sessionHoldsRole: true,
      change: { kind: 'remove-permission', permission: ownScoped },
    });
    expect(result).toBeNull();
  });

  it('does not count named fields elsewhere as keeping all fields', () => {
    const namedFields: PermissionEntry = { ...entry(manageRoles), attributes: ['name'] };
    expect(lockout({ kind: 'delete' }, [...onlyThroughAdmins, namedFields])?.what).toEqual(
      adminsRole,
    );
  });

  it('stays quiet when removing a permission the role does not have', () => {
    expect(
      lockout({
        kind: 'remove-permission',
        permission: { entity: 'Invoice', action: 'get', relation: 'all' },
      }),
    ).toBeNull();
  });

  it('stays quiet for a role without permissions', () => {
    const result = selfLockout({
      sessionPermissions: [ownBalance],
      rolePermissions: [],
      sessionHoldsRole: true,
      change: { kind: 'delete' },
    });
    expect(result).toBeNull();
  });
});
