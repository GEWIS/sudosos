/**
 *  SudoSOS back-end API service.
 *  Copyright (C) 2026 Study association GEWIS
 *
 *  This program is free software: you can redistribute it and/or modify
 *  it under the terms of the GNU Affero General Public License as published
 *  by the Free Software Foundation, either version 3 of the License, or
 *  (at your option) any later version.
 *
 *  This program is distributed in the hope that it will be useful,
 *  but WITHOUT ANY WARRANTY; without even the implied warranty of
 *  MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE.  See the
 *  GNU Affero General Public License for more details.
 *
 *  You should have received a copy of the GNU Affero General Public License
 *  along with this program.  If not, see <https://www.gnu.org/licenses/>.
 *
 *  @license
 */

import { expect } from 'chai';
import sinon from 'sinon';
import RoleManager from '../../../src/rbac/role-manager';
import { SELLER_ROLE } from '../../../src/rbac/default-roles';
import { ActionDefinition, AllowedAttribute } from '../../../src/rbac/role-definitions';
import { SeededRole } from '../../seed/rbac-seeder';
import { DataSource, EntityManager } from 'typeorm';
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import { UserFactory, ORGAN_USER } from '../../helpers/user-factory';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import { RbacSeeder } from '../../seed';
import Role from '../../../src/entity/rbac/role';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import Permission from '../../../src/entity/rbac/permission';
import User, { UserType } from '../../../src/entity/user/user';
import Config from '../../../src/config';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';

describe('RoleManager', (): void => {
  let ctx: {
    connection: DataSource,
    wildcard: Set<AllowedAttribute>,
    attrOne: Set<AllowedAttribute>,
    attrTwo: Set<AllowedAttribute>,
    attrBoth: Set<AllowedAttribute>,
    own: string,
    created: string,
    rels: string[],
    action: ActionDefinition,
    manager: RoleManager,
    roles: SeededRole[],
  };

  beforeAll(async () => {
    ctx = {
      connection: await database.initialize(),
      wildcard: new Set(['*']),
      attrOne: new Set(['attrOne']),
      attrTwo: new Set(['attrTwo']),
      attrBoth: new Set(['attrOne', 'attrTwo']),
      own: 'own',
      created: 'created',
      rels: ['own', 'created'],
      action: {},
      manager: undefined,
      roles: [],
    };
    ctx.action.own = ctx.attrOne;
    ctx.action.created = ctx.wildcard;
    ctx.action.all = ctx.attrTwo;
    ctx.roles = await new RbacSeeder().seed([{
      name: 'Role1',
      permissions: {
        Entity1: {
          create: {
            own: ctx.attrOne,
          },
        },
      },
      assignmentCheck: async () => true,
    }, {
      name: 'Role2',
      permissions: {
        Entity2: {
          create: {
            all: ctx.attrOne,
          },
        },
      },
      assignmentCheck: async () => true,
    }]);
    ctx.manager = await new RoleManager().initialize();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('#can', () => {
    it('should return true when any role has allowed', async () => {
      const r = ctx.manager.can(['Role1'], 'create', 'own', 'Entity1', [...ctx.attrOne]);
      await expect(r).to.eventually.be.true;
    });
    it('should return true when all relation is defined', async () => {
      const r = ctx.manager.can(['Role2'], 'create', 'own', 'Entity2', [...ctx.attrOne]);
      await expect(r).to.eventually.be.true;
    });
    it('should support multiple relations as argument', async () => {
      const r = ctx.manager.can(['Role2'], 'create', ['own', 'created'], 'Entity2', [...ctx.attrOne]);
      await expect(r).to.eventually.be.true;
    });
    it('should not modify the given relations array', async () => {
      const relations = ['own', 'created'];
      await ctx.manager.can(['Role2'], 'create', relations, 'Entity2', [...ctx.attrOne]);
      expect(relations).to.deep.equal(['own', 'created']);
    });
    it('should support querying all relation', async () => {
      const r = ctx.manager.can(['Role2'], 'create', 'all', 'Entity2', [...ctx.attrOne]);
      await expect(r).to.eventually.be.true;
    });
    it('should support single string role as argument', async () => {
      const r = ctx.manager.can('Role1', 'create', 'own', 'Entity1', [...ctx.attrOne]);
      await expect(r).to.eventually.be.true;
    });
    it('should return false when no role has allowed', async () => {
      const r = ctx.manager.can(['Role1'], 'create', 'own', 'Entity1', [...ctx.attrTwo]);
      await expect(r).to.eventually.be.false;
    });
    it('should ignore undefined role', async () => {
      const r = ctx.manager.can(['undefined'], 'create', 'own', 'Entity1', [...ctx.attrTwo]);
      await expect(r).to.eventually.be.false;
    });
    it('should ignore undefined entity', async () => {
      const r = ctx.manager.can(['Role1'], 'create', 'own', 'undefined', [...ctx.attrTwo]);
      await expect(r).to.eventually.be.false;
    });
    it('should ignore undefined action', async () => {
      const r = ctx.manager.can(['Role1'], 'undefined', 'own', 'Entity1', [...ctx.attrTwo]);
      await expect(r).to.eventually.be.false;
    });
    it('should ignore undefined relation', async () => {
      const r = ctx.manager.can(['Role1'], 'create', 'created', 'Entity1', [...ctx.attrTwo]);
      await expect(r).to.eventually.be.false;
    });
    it('should return false for no attributes when no permission matches', async () => {
      const r = ctx.manager.can(['Role1'], 'delete', 'own', 'Entity1', []);
      await expect(r).to.eventually.be.false;
    });
    it('should return true for no attributes when a permission matches', async () => {
      const r = ctx.manager.can(['Role1'], 'create', 'own', 'Entity1', []);
      await expect(r).to.eventually.be.true;
    });
    it('should enforce permissions in development too', async () => {
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({ ...original, app: { ...original.app, isDevelopment: true } });
      try {
        await expect(ctx.manager.can(['Role1'], 'delete', 'own', 'Entity1', [])).to.eventually.be.false;
      } finally {
        stub.restore();
      }
    });
  });

  describe('#getRoles', () => {
    it('should return list of role names', async () => {
      const { user } = await UserFactory();
      const [role] = await new RbacSeeder().seed([{
        name: 'Everybody',
        permissions: {},
        assignmentCheck: async () => true,
      }]);
      await new RbacSeeder().assignRoles(user, [...ctx.roles, role]);

      const roles = await ctx.manager.getRoles(user);
      const roleNames = roles.map((r) => r.name);
      expect(roles.length).to.equal(3);
      expect(roleNames).to.contain('Role1');
      expect(roleNames).to.contain('Role2');
      expect(roleNames).to.contain('Everybody');
    });
    it('should not return role which fails assignment check', async () => {
      const { user } = await UserFactory();
      const [role] = await new RbacSeeder().seed([{
        name: 'Nobody',
        permissions: {},
        assignmentCheck: async () => false,
      }]);
      await new RbacSeeder().assignRoles(user, [...ctx.roles, role]);

      const roles = await ctx.manager.getRoles(user);
      const roleNames = roles.map((r) => r.name);
      expect(roles.length).to.equal(2);
      expect(roleNames).to.contain('Role1');
      expect(roleNames).to.contain('Role2');
    });
    it('should use knownOrgans without re-querying organs', async () => {
      const [user] = await (await UserFactory()).clone(1);
      const [organ] = await (await UserFactory(await ORGAN_USER())).clone(1);
      const [seller] = await new RbacSeeder().seed([{
        name: SELLER_ROLE,
        permissions: {},
        systemDefault: true,
        assignmentCheck: async () => false,
      }]);
      await OrganMembership.save(
        Object.assign(new OrganMembership(), { userId: user.id, organId: organ.id, index: 0 }),
      );

      const getUserOrgansSpy = sinon.spy(ctx.manager, 'getUserOrgans');
      try {
        const rolesWithKnownOrgans = await ctx.manager.getRoles(user, false, [organ]);
        expect(rolesWithKnownOrgans.map((r) => r.name)).to.contain(SELLER_ROLE);
        expect(getUserOrgansSpy.called).to.be.false;

        const rolesWithEmptyOrgans = await ctx.manager.getRoles(user, false, []);
        expect(rolesWithEmptyOrgans.map((r) => r.name)).to.not.contain(SELLER_ROLE);
        expect(getUserOrgansSpy.called).to.be.false;
      } finally {
        getUserOrgansSpy.restore();
        await Role.remove(seller.role);
      }
    });
    it('should not grant a custom role named Seller or push null for organ members', async () => {
      const [member] = await (await UserFactory()).clone(1);
      const [organ] = await (await UserFactory(await ORGAN_USER())).clone(1);
      await OrganMembership.save(
        Object.assign(new OrganMembership(), { userId: member.id, organId: organ.id, index: 0 }),
      );
      const customSeller = await Role.save({ name: SELLER_ROLE, systemDefault: false });

      try {
        const roles = await ctx.manager.getRoles(member);
        expect(roles).to.deep.equal([]);
      } finally {
        await Role.remove(customSeller);
      }
    });
  });

  describe('#getUserOrgans', () => {
    it('should exclude soft-deleted organs', async () => {
      const [member] = await (await UserFactory()).clone(1);
      const [activeOrgan, deletedOrgan] = await (await UserFactory(await ORGAN_USER())).clone(2);
      deletedOrgan.deleted = true;
      await deletedOrgan.save();

      await OrganMembership.save([
        Object.assign(new OrganMembership(), { userId: member.id, organId: activeOrgan.id, index: 0 }),
        Object.assign(new OrganMembership(), { userId: member.id, organId: deletedOrgan.id, index: 1 }),
      ]);

      const organs = await ctx.manager.getUserOrgans(member);
      expect(organs.map((o) => o.id)).to.deep.equal([activeOrgan.id]);
    });
  });
  describe('#setRoleUsers', () => {
    it('should find the role by name ignoring case', async () => {
      const [user] = await (await UserFactory()).clone(1);
      const role = await Role.save({ name: 'LDAP case role' });
      try {
        await ctx.manager.setRoleUsers([user], 'ldap CASE role', SystemActor.LDAP_SYNC);
        expect(await AssignedRole.findOne({ where: { roleId: role.id, userId: user.id } })).to.not.be.null;
      } finally {
        await AuditLogEntry.delete({ entityType: AuditEntityType.ROLE, entityId: String(role.id) });
        await Role.remove(role);
      }
    });
    it('should replace the assignments of a custom role with only the difference, skipping deleted users', async () => {
      const [kept, removed, added, deleted] = await (await UserFactory()).clone(4);
      await User.update(deleted.id, { deleted: true });
      const role = await Role.save({ name: 'LDAP synced role' });
      const past = new Date('2020-01-01T00:00:00.000Z');
      await AssignedRole.save([
        AssignedRole.create({ roleId: role.id, userId: kept.id, createdAt: past }),
        AssignedRole.create({ roleId: role.id, userId: removed.id }),
      ]);
      const keptBefore = await AssignedRole.findOne({ where: { roleId: role.id, userId: kept.id } });
      expect(keptBefore.createdAt.getTime()).to.be.below(Date.now() - 60_000);

      await ctx.manager.setRoleUsers([kept, added, { ...deleted, deleted: true } as User], role.name, SystemActor.LDAP_SYNC);

      const assignments = await AssignedRole.find({ where: { roleId: role.id } });
      expect(assignments.map((a) => a.userId).sort()).to.deep.equal([kept.id, added.id].sort());
      // The kept assignment was never deleted and re-inserted.
      const keptAfter = assignments.find((a) => a.userId === kept.id);
      expect(keptAfter.createdAt.getTime()).to.equal(keptBefore.createdAt.getTime());
      await Role.remove(role);
    });
    it('should roll back new assignments when removing old ones fails', async () => {
      const [kept, removed, added] = await (await UserFactory()).clone(3);
      const role = await Role.save({ name: 'LDAP rollback role' });
      await AssignedRole.save([{ roleId: role.id, userId: kept.id }, { roleId: role.id, userId: removed.id }]);

      const deleteStub = sinon.stub(EntityManager.prototype, 'delete').rejects(new Error('delete failed'));
      try {
        await expect(ctx.manager.setRoleUsers([kept, added], role.name, SystemActor.LDAP_SYNC)).to.be.rejectedWith('delete failed');
      } finally {
        deleteStub.restore();
      }

      try {
        const assignments = await AssignedRole.find({ where: { roleId: role.id } });
        expect(assignments.map((a) => a.userId).sort()).to.deep.equal([kept.id, removed.id].sort());
      } finally {
        await Role.remove(role);
      }
    });
    it('should leave system default roles alone', async () => {
      const [user] = await (await UserFactory()).clone(1);
      const role = await Role.save({ name: 'LDAP system role', systemDefault: true });

      const result = await ctx.manager.setRoleUsers([user], role.name, SystemActor.LDAP_SYNC);

      expect(result).to.be.undefined;
      expect(await AssignedRole.count({ where: { roleId: role.id } })).to.equal(0);
      await Role.remove(role);
    });
    it('should record role assign and unassign entries with the system actor and skip unchanged calls', async () => {
      const [removed, added] = await (await UserFactory()).clone(2);
      const role = await Role.save({ name: 'LDAP audited role' });
      await AssignedRole.save({ roleId: role.id, userId: removed.id });

      try {
        await ctx.manager.setRoleUsers([added], role.name, SystemActor.LDAP_SYNC);

        const entries = await AuditLogEntry.find({
          where: { entityType: AuditEntityType.ROLE, entityId: String(role.id) },
        });
        expect(entries).to.have.length(2);
        const unassign = entries.find((e) => e.action === AuditAction.ROLE_UNASSIGN);
        const assign = entries.find((e) => e.action === AuditAction.ROLE_ASSIGN);
        expect(unassign.systemActor).to.equal(SystemActor.LDAP_SYNC);
        expect(unassign.changes).to.deep.equal({ userId: removed.id });
        expect(assign.systemActor).to.equal(SystemActor.LDAP_SYNC);
        expect(assign.changes).to.deep.equal({ userId: added.id });

        await ctx.manager.setRoleUsers([added], role.name, SystemActor.LDAP_SYNC);
        expect(await AuditLogEntry.count({
          where: { entityType: AuditEntityType.ROLE, entityId: String(role.id) },
        })).to.equal(2);
      } finally {
        await AuditLogEntry.delete({ entityId: String(role.id) });
        await Role.remove(role);
      }
    });
    describe('when the role lets its users manage roles', () => {
      const makeManagerRole = async (name: string, holders: User[]): Promise<Role> => {
        const role = await Role.save({ name });
        await Permission.save({
          roleId: role.id, entity: 'Role', action: 'update', relation: 'all', attributes: ['*'],
        });
        await AssignedRole.save(holders.map((user) => AssignedRole.create({ roleId: role.id, userId: user.id })));
        return role;
      };
      const holderIds = async (role: Role): Promise<number[]> => (
        await AssignedRole.find({ where: { roleId: role.id } })
      ).map((a) => a.userId);
      const cleanUp = async (...roles: Role[]) => {
        for (const role of roles) {
          await AuditLogEntry.delete({ entityType: AuditEntityType.ROLE, entityId: String(role.id) });
          await Role.remove(role);
        }
      };

      it('should keep the last role managers and record nothing when the new list is empty', async () => {
        const holders = await (await UserFactory()).clone(2);
        const role = await makeManagerRole('LDAP last managers', holders);
        try {
          const result = await ctx.manager.setRoleUsers([], role.name, SystemActor.LDAP_SYNC);

          expect(result).to.deep.equal([]);
          expect(await holderIds(role)).to.have.members(holders.map((u) => u.id));
          expect(await AuditLogEntry.count({
            where: { entityType: AuditEntityType.ROLE, entityId: String(role.id) },
          })).to.equal(0);
        } finally {
          await cleanUp(role);
        }
      });
      it('should replace the last role manager by a new active one', async () => {
        const [previous, next] = await (await UserFactory()).clone(2);
        const role = await makeManagerRole('LDAP replaced manager', [previous]);
        try {
          await ctx.manager.setRoleUsers([next], role.name, SystemActor.LDAP_SYNC);

          expect(await holderIds(role)).to.deep.equal([next.id]);
        } finally {
          await cleanUp(role);
        }
      });
      it('should replace the last role manager by an inactive MEMBER', async () => {
        const [previous, inactive] = await (await UserFactory()).clone(2);
        await User.update(inactive.id, { active: false });
        const role = await makeManagerRole('LDAP inactive manager', [previous]);
        try {
          await ctx.manager.setRoleUsers([inactive], role.name, SystemActor.LDAP_SYNC);

          expect(await holderIds(role)).to.deep.equal([inactive.id]);
        } finally {
          await cleanUp(role);
        }
      });
      it('should keep the last active role manager when the replacement is an inactive LOCAL_ADMIN', async () => {
        const [previous, inactiveAdmin] = await (await UserFactory()).clone(2);
        await User.update(inactiveAdmin.id, { type: UserType.LOCAL_ADMIN, active: false });
        const role = await makeManagerRole('LDAP inactive admin manager', [previous]);
        try {
          await ctx.manager.setRoleUsers([inactiveAdmin], role.name, SystemActor.LDAP_SYNC);

          expect(await holderIds(role)).to.have.members([previous.id, inactiveAdmin.id]);
        } finally {
          await cleanUp(role);
        }
      });
      it('should remove every user when another role still lets someone manage roles', async () => {
        const [holder, other] = await (await UserFactory()).clone(2);
        const role = await makeManagerRole('LDAP emptied managers', [holder]);
        const otherRole = await makeManagerRole('Other managers', [other]);
        try {
          await ctx.manager.setRoleUsers([], role.name, SystemActor.LDAP_SYNC);

          expect(await holderIds(role)).to.deep.equal([]);
        } finally {
          await cleanUp(role, otherRole);
        }
      });
    });
    it('should record removed users even when no users are added', async () => {
      const [removed] = await (await UserFactory()).clone(1);
      const role = await Role.save({ name: 'LDAP removal only role' });
      await AssignedRole.save({ roleId: role.id, userId: removed.id });

      try {
        await ctx.manager.setRoleUsers([], role.name, SystemActor.LDAP_SYNC);

        const entry = await AuditLogEntry.findOne({
          where: { action: AuditAction.ROLE_UNASSIGN, entityType: AuditEntityType.ROLE, entityId: String(role.id) },
        });
        expect(entry).to.not.be.null;
        expect(entry.systemActor).to.equal(SystemActor.LDAP_SYNC);
        expect(entry.changes).to.deep.equal({ userId: removed.id });
      } finally {
        await AuditLogEntry.delete({ entityId: String(role.id) });
        await Role.remove(role);
      }
    });
  });
});
