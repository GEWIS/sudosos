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

import { PermissionDefinition } from '../../../src/rbac/role-definitions';
import RBACService from '../../../src/service/rbac-service';
import Permission from '../../../src/entity/rbac/permission';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import { expect } from 'chai';
import PermissionRule from '../../../src/rbac/permission-rule';
import { DataSource, EntityManager } from 'typeorm';
import { SeededRole } from '../../seed/rbac-seeder';
import User, { UserType } from '../../../src/entity/user/user';
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import { UpdateRoleRequest } from '../../../src/controller/request/rbac-request';
import Role from '../../../src/entity/rbac/role';
import { RbacSeeder, UserSeeder } from '../../seed';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import UserService from '../../../src/service/user-service';
import RoleManager from '../../../src/rbac/role-manager';
import { RbacError } from '../../../src/errors';
import Config from '../../../src/config';
import sinon from 'sinon';

const all = { all: new Set<string>(['*']) };
const own = { own: new Set<string>(['*']) };
const allowAllRoleManager = { can: async () => true } as unknown as RoleManager;

describe('RBACService', () => {
  let ctx: {
    connection: DataSource;
    users: User[];
    roles: SeededRole[];
    newRules: PermissionRule[];
    assignments: AssignedRole[];
  };

  beforeAll(async () => {
    const connection = await database.initialize();
    const users = await new UserSeeder().seed();

    const roles = await new RbacSeeder().seed([{
      name: 'system-default-role',
      systemDefault: true,
      userTypes: [UserType.LOCAL_USER],
      permissions: {
        Product: { get: all, create: all },
      },
      assignmentCheck: async () => true,
    }, {
      name: 'custom-role',
      permissions: {
        Product: { get: all },
      },
      assignmentCheck: async () => true,
    }, {
      name: 'custom-role-2',
      permissions: {
        Product: { get: own },
      },
      assignmentCheck: async () => true,
    }], users);

    const assignments = await AssignedRole.find();

    const newRules: PermissionRule[] = [{
      entity: 'User',
      action: 'get',
      relation: 'all',
      attributes: ['*'],
    }, {
      entity: 'User',
      action: 'create',
      relation: 'all',
      attributes: ['*'],
    }];

    ctx = {
      connection,
      users,
      roles,
      newRules,
      assignments,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('#definitionToRules and #rulesToDefinition', () => {
    function testConversion(definition: PermissionDefinition, rules: PermissionRule[]) {
      const convertedRules = RBACService.definitionToRules(definition);
      expect(convertedRules.length).to.equal(rules.length);
      expect(convertedRules).to.deep.equal(rules);

      const convertedDefinition = RBACService.rulesToDefinition(rules);
      expect(convertedDefinition).to.deep.equal(definition);
    }

    it('should correctly convert single definition', async () => {
      const definition: PermissionDefinition = {
        User: {
          get: all,
        },
      };
      const rules: PermissionRule[] = [
        { entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
      ];
      testConversion(definition, rules);
    });
    it('should correctly convert single definition with multiple attributes', async () => {
      const definition: PermissionDefinition = {
        User: {
          get: { all: new Set<string>(['boardName', 'boardRating']) },
        },
      };
      const rules: PermissionRule[] = [
        { entity: 'User', action: 'get', relation: 'all', attributes: ['boardName', 'boardRating'] },
      ];
      testConversion(definition, rules);
    });
    it('should correctly convert entity and action with two relations', async () => {
      const definition: PermissionDefinition = {
        User: {
          get: { ...all, ...own },
        },
      };
      const rules: PermissionRule[] = [
        { entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
        { entity: 'User', action: 'get', relation: 'own', attributes: ['*'] },
      ];
      testConversion(definition, rules);
    });
    it('should correctly convert entity with two actions', async () => {
      const definition: PermissionDefinition = {
        User: {
          get: all,
          create: all,
        },
      };
      const rules: PermissionRule[] = [
        { entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
        { entity: 'User', action: 'create', relation: 'all', attributes: ['*'] },
      ];
      testConversion(definition, rules);
    });
    it('should correctly convert entity with two actions and two relations', async () => {
      const definition: PermissionDefinition = {
        User: {
          get: { ...all, ...own },
          create: { ...all, ...own },
        },
      };
      const rules: PermissionRule[] = [
        { entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
        { entity: 'User', action: 'get', relation: 'own', attributes: ['*'] },
        { entity: 'User', action: 'create', relation: 'all', attributes: ['*'] },
        { entity: 'User', action: 'create', relation: 'own', attributes: ['*'] },
      ];
      testConversion(definition, rules);
    });
    it('should correctly convert multiple entities', async () => {
      const definition: PermissionDefinition = {
        User: {
          get: all,
        },
        Product: {
          get: all,
        },
      };
      const rules: PermissionRule[] = [
        { entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
        { entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] },
      ];
      testConversion(definition, rules);
    });
    it('should correctly convert multiple entities with multiple actions', async () => {
      const definition: PermissionDefinition = {
        User: {
          get: all,
          create: all,
        },
        Product: {
          get: all,
          create: all,
        },
      };
      const rules: PermissionRule[] = [
        { entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
        { entity: 'User', action: 'create', relation: 'all', attributes: ['*'] },
        { entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] },
        { entity: 'Product', action: 'create', relation: 'all', attributes: ['*'] },
      ];
      testConversion(definition, rules);
    });
  });

  describe('#getRoles', () => {
    it('should return all roles', async () => {
      const [roles] = await new RBACService().getRoles();
      expect(roles.length).to.equal(ctx.roles.length);

      roles.forEach((role) => {
        const match = ctx.roles.find((r) => r.role.id === role.id);
        expect(match).to.not.be.undefined;
        expect(role.name).to.equal(match.role.name);
        expect(role.systemDefault).to.equal(match.role.systemDefault);
        expect(role.userTypes).to.deep.equal(match.role.userTypes);
        expect(role.permissions).to.be.undefined;
      });
    });
    it('should only return system default roles', async () => {
      const [roles] = await new RBACService().getRoles({ systemDefault: true });
      const actualRoles = ctx.roles.filter((r) => r.role.systemDefault);
      expect(roles.length).to.equal(actualRoles.length);
      actualRoles.forEach((role) => {
        expect(role.role.systemDefault).to.be.true;
      });
    });
    it('should not return system default roles', async () => {
      const [roles] = await new RBACService().getRoles({ systemDefault: false });
      const actualRoles = ctx.roles.filter((r) => !r.role.systemDefault);
      expect(roles.length).to.equal(actualRoles.length);
      actualRoles.forEach((role) => {
        expect(role.role.systemDefault).to.be.false;
      });
    });
    it('should return permissions', async () => {
      const [roles] = await new RBACService().getRoles({ returnPermissions: true });
      expect(roles.length).to.equal(ctx.roles.length);

      roles.forEach((role) => {
        const match = ctx.roles.find((r) => r.role.id === role.id);
        expect(match).to.not.be.undefined;
        expect(match.role.permissions).to.not.be.undefined;
        expect(match.role.permissions.length).to.equal(match.role.permissions.length);
      });
    });
    it('should get role with given ID', async () => {
      const roleId = ctx.roles[0].role.id;
      const [roles, count] = await new RBACService().getRoles({ roleId });
      expect(roles.length).to.equal(1);
      expect(count).to.equal(1);
      expect(roles[0].id).to.equal(roleId);
    });
    it('should adhere to pagination', async () => {
      let [roles, count] = await new RBACService().getRoles();
      expect(roles.length).to.equal(ctx.roles.length);
      expect(count).to.equal(ctx.roles.length);

      let take = 2;
      [roles, count] = await new RBACService().getRoles({}, { take });
      expect(roles.length).to.equal(take);
      expect(count).to.equal(ctx.roles.length);

      const skip = ctx.roles.length - 1;
      take = 2;
      [roles, count] = await new RBACService().getRoles({}, { skip, take });
      expect(roles.length).to.equal(1);
      expect(count).to.equal(ctx.roles.length);
    });
  });

  describe('#getRoleUsers', () => {
    it('should get all users from a role', async () => {
      const roleId = ctx.roles[0].role.id;

      const assignments = ctx.assignments.filter((asg) => asg.roleId == roleId);
      const userIds = assignments.map((asg) => asg.userId);

      const [expectedUsers] = await new UserService().getUsers({ id: userIds });

      const [users, count] = await new RBACService().getRoleUsers(roleId);
      expect(users.map((u) => u.id)).to.deep.equal(expectedUsers.map((u) => u.id));
      expect(count).to.equal(assignments.length);
    });

    it('should adhere to pagination', async () => {
      const roleId = ctx.roles[0].role.id;
      const totalAssignments = ctx.assignments.filter((asg) => asg.roleId == roleId).length;

      let take = 2;
      let [users, count] = await new RBACService().getRoleUsers(roleId, { take });
      expect(users.length).to.be.equal(take);
      expect(count).to.equal(totalAssignments);

      const skip = totalAssignments - 1;
      take = 2;
      [users, count] = await new RBACService().getRoleUsers(roleId, { skip, take });
      expect(users.length).to.be.equal(1);
      expect(count).to.equal(totalAssignments);
    });

    it('should return pages in a stable order by user id', async () => {
      const roleId = ctx.roles[0].role.id;
      const [allUsers, count] = await new RBACService().getRoleUsers(roleId);
      const allIds = allUsers.map((u) => u.id);
      expect(allIds).to.deep.equal([...allIds].sort((a, b) => b - a));

      const take = 3;
      const pagedIds: number[] = [];
      for (let skip = 0; skip < count; skip += take) {
        const [page] = await new RBACService().getRoleUsers(roleId, { take, skip });
        pagedIds.push(...page.map((u) => u.id));
      }
      expect(pagedIds).to.deep.equal(allIds);
    });

    it('should not return or count deleted and point of sale users', async () => {
      const role = await Role.save(Object.assign(new Role(), { name: 'role-users-filter-test', systemDefault: false }));
      const [visible, deleted, pos] = await User.save([
        Object.assign(new User(), {
          firstName: 'Visible', type: UserType.LOCAL_USER, active: true, tosRequired: false,
        }),
        Object.assign(new User(), {
          firstName: 'Deleted', type: UserType.LOCAL_USER, active: false, deleted: true,
          tosRequired: false,
        }),
        Object.assign(new User(), {
          firstName: 'POS', type: UserType.POINT_OF_SALE, active: true, tosRequired: false,
        }),
      ]);
      const assignments = await AssignedRole.save([visible, deleted, pos].map((u) => Object.assign(new AssignedRole(), {
        userId: u.id, roleId: role.id,
      })));

      try {
        const [users, count] = await new RBACService().getRoleUsers(role.id);
        expect(users.map((u) => u.id)).to.deep.equal([visible.id]);
        expect(count).to.equal(1);

        const [page, pageCount] = await new RBACService().getRoleUsers(role.id, { take: 1, skip: 0 });
        expect(page.map((u) => u.id)).to.deep.equal([visible.id]);
        expect(pageCount).to.equal(1);
      } finally {
        await AssignedRole.remove(assignments);
        await Role.remove(role);
        await User.remove([visible, deleted, pos]);
      }
    });

    it('should return an empty list and zero count for a role with no assignments', async () => {
      const role = await Role.save(Object.assign(new Role(), { name: 'role-users-empty-test', systemDefault: false }));

      try {
        const [users, count] = await new RBACService().getRoleUsers(role.id);
        expect(users).to.deep.equal([]);
        expect(count).to.equal(0);
      } finally {
        await Role.remove(role);
      }
    });
  });

  describe('#createRole', () => {
    it('should create a new role', async () => {
      const newRoleParams: UpdateRoleRequest = {
        name: 'New role',
      };
      const role = await new RBACService().createRole(newRoleParams, ctx.users[0]);
      expect(role.name).to.equal(newRoleParams.name);

      const dbRole = await Role.findOne({ where: { id: role.id } });
      expect(dbRole).to.not.be.null;
      expect(dbRole.name).to.equal(role.name);

      await Role.delete(role.id);
    });
  });

  describe('#updateRole', () => {
    it('should update an existing role', async () => {
      const updateRoleRequest: UpdateRoleRequest = {
        name: 'Updated role',
      };

      const existingRole = ctx.roles.find((r) => !r.role.systemDefault).role;
      const role = await new RBACService().updateRole(existingRole.id, updateRoleRequest, ctx.users[0]);
      expect(role.name).to.equal(updateRoleRequest.name);

      const dbRole = await Role.findOne({ where: { id: role.id } });
      expect(dbRole).to.not.be.null;
      expect(dbRole.name).to.equal(role.name);

      await Role.update(role.id, { name: existingRole.name });
    });
    it('should clear ldapGroup when renaming an LDAP-managed role', async () => {
      const managedRole = await Role.save(Object.assign(new Role(), {
        name: 'LDAP managed rename role',
        ldapGroup: 'LDAP managed rename role',
      }));
      try {
        const updated = await new RBACService().updateRole(managedRole.id, { name: 'Renamed local role' }, ctx.users[0]);
        expect(updated.name).to.equal('Renamed local role');
        expect(updated.ldapGroup).to.be.null;
      } finally {
        await Role.delete(managedRole.id);
      }
    });
    it('should keep ldapGroup when renaming only the case of an LDAP-managed role', async () => {
      const managedRole = await Role.save(Object.assign(new Role(), {
        name: 'Board',
        ldapGroup: 'BOARD',
      }));
      try {
        const updated = await new RBACService().updateRole(managedRole.id, { name: 'board' }, ctx.users[0]);
        expect(updated.name).to.equal('board');
        expect(updated.ldapGroup).to.equal('BOARD');
      } finally {
        await AuditLogEntry.delete({ entityType: AuditEntityType.ROLE, entityId: String(managedRole.id) });
        await Role.delete(managedRole.id);
      }
    });
    it('should throw when role does not exist', async () => {
      const roleId = ctx.roles.length + 1;
      await expect(new RBACService().updateRole(roleId, { name: 'yee' }, ctx.users[0]))
        .to.eventually.be.rejectedWith('Role not found.');
    });
    it('should throw when role is system default', async () => {
      const roleId = ctx.roles.find((r) => r.role.systemDefault).role.id;
      await expect(new RBACService().updateRole(roleId, { name: 'yee' }, ctx.users[0]))
        .to.eventually.be.rejectedWith('Cannot update system default role.');
    });
  });

  describe('#removeRole', async () => {
    it('should delete an existing role', async () => {
      const [newRole] = await new RbacSeeder().seed([{
        name: 'Role to delete',
        permissions: {},
        assignmentCheck: async () => true,
      }]);
      let dbRole = await Role.findOne({ where: { id: newRole.role.id } });
      expect(dbRole).to.not.be.null;

      await new RBACService().removeRole(newRole.role.id, ctx.users[0]);

      dbRole = await Role.findOne({ where: { id: newRole.role.id } });
      expect(dbRole).to.be.null;
    });
    it('should throw when role does not exist', async () => {
      const roleId = ctx.roles.length + 1;
      await expect(new RBACService().removeRole(roleId, ctx.users[0]))
        .to.eventually.be.rejectedWith('Role not found.');
    });
    it('should throw when role is system default', async () => {
      const roleId = ctx.roles.find((r) => r.role.systemDefault).role.id;
      await expect(new RBACService().removeRole(roleId, ctx.users[0]))
        .to.eventually.be.rejectedWith('Cannot delete system default role.');
    });
  });

  describe('#addPermissions', async () => {
    it('should correctly create two new permissions', async () => {
      const [{ role }] = await new RbacSeeder().seed([{
        name: 'Test role add perms',
        permissions: {},
        assignmentCheck: async () => true,
      }]);

      let dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      expect(dbRole.permissions).to.be.lengthOf(0);

      const permissions = await new RBACService().addPermissions(
        dbRole.id, ctx.newRules, ctx.users[0], allowAllRoleManager, ['Admin'],
      );
      expect(permissions).to.be.lengthOf(ctx.newRules.length);

      dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      expect(dbRole.permissions).to.be.lengthOf(ctx.newRules.length);
      dbRole.permissions.forEach((perm => {
        const match = ctx.newRules.find((r) => r.action === perm.action
        && r.entity === perm.entity
        && r.relation === perm.relation);
        expect(match).to.not.be.undefined;
        expect(perm.relation).to.deep.equal(match.relation);
      }));

      await Role.delete(role.id);
    });
    it('should throw when role does not exist', async () => {
      const roleId = ctx.roles.length + 1;
      await expect(new RBACService().addPermissions(roleId, ctx.newRules, ctx.users[0], allowAllRoleManager, ['Admin']))
        .to.eventually.be.rejectedWith('Role not found.');
    });
    it('should refuse permissions beyond what the actor holds and allow held permissions', async () => {
      const [actor] = ctx.users;
      const roleManager = await new RoleManager().initialize();
      const actorRole = await Role.save({ name: 'Limited permission editor' });
      const targetRole = await Role.save({ name: 'Target role for escalation' });
      await Permission.save([
        { roleId: actorRole.id, entity: 'Permission', action: 'create', relation: 'all', attributes: ['*'] },
        { roleId: actorRole.id, entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
      ]);

      try {
        await expect(new RBACService().addPermissions(
          targetRole.id,
          [{ entity: 'Transfer', action: 'create', relation: 'all', attributes: ['*'] }],
          actor,
          roleManager,
          [actorRole.name],
        )).to.eventually.be.rejectedWith(RbacError, /Cannot add permissions you do not have/)
          .and.include({ code: 'ROLE_ESCALATION' });

        expect(await Permission.count({ where: { roleId: targetRole.id } })).to.equal(0);

        const added = await new RBACService().addPermissions(
          targetRole.id,
          [{ entity: 'User', action: 'get', relation: 'own', attributes: ['email'] }],
          actor,
          roleManager,
          [actorRole.name],
        );
        expect(added).to.have.lengthOf(1);
        expect(await Permission.count({ where: { roleId: targetRole.id } })).to.equal(1);
      } finally {
        await Role.remove([actorRole, targetRole]);
      }
    });
    it('should pass the transaction entity manager to roleManager.can in addPermissions', async () => {
      const [actor] = ctx.users;
      const role = await Role.save({ name: 'Tx checked addPermissions role' });

      let seenManager: EntityManager | undefined;
      const fakeRoleManager = {
        can: async (
          _roles: string[], _action: string, _relation: string, _entity: string,
          _attributes: string[], manager?: EntityManager,
        ) => {
          seenManager = manager;
          return true;
        },
      } as unknown as RoleManager;

      try {
        await new RBACService().addPermissions(
          role.id,
          [{ entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] }],
          actor,
          fakeRoleManager,
          ['Admin'],
        );
        expect(seenManager).to.be.instanceOf(EntityManager);
        expect(seenManager).to.not.equal(ctx.connection.manager);
      } finally {
        await Role.remove(role);
      }
    });
  });

  describe('#deletePermission', () => {
    it('should correctly delete a permission', async () => {
      const { role } = ctx.roles.filter((r) => !r.role.systemDefault)[0];
      const permission = role.permissions[0];

      let dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      expect(dbRole).to.not.be.null;
      expect(dbRole.permissions).to.be.length(role.permissions.length);

      // PermissionRule is subset of Permission, so this call works
      await new RBACService().removePermission(role.id, permission, ctx.users[0]);

      dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      expect(dbRole).to.not.be.null;
      expect(dbRole.permissions).to.be.length(role.permissions.length - 1);
      const match = dbRole.permissions.find((perm) => perm.entity === permission.entity
        && perm.action === permission.action
        && perm.relation === permission.relation);
      expect(match).to.be.undefined;
    });
    it('should throw when role does not exist', async () => {
      const roleId = ctx.roles.length + 1;
      const { role } = ctx.roles.filter((r) => !r.role.systemDefault)[1];
      const permission = role.permissions[0];
      await expect(new RBACService().removePermission(roleId, permission, ctx.users[0])).to.eventually.be.rejectedWith('Role not found.');
    });
    it('should throw when permission does not exist', async () => {
      const { role } = ctx.roles.filter((r) => !r.role.systemDefault)[0];
      await expect(new RBACService().removePermission(role.id, {
        entity: '39', action: 'Destroy', relation: 'all',
      }, ctx.users[0])).to.eventually.be.rejectedWith('Permission not found.');
    });
    it('should throw when deleting permission from systemDefault role', async () => {
      const { role } = ctx.roles.filter((r) => r.role.systemDefault)[0];
      const permission = role.permissions[0];
      await expect(new RBACService().removePermission(role.id, permission, ctx.users[0])).to.eventually.be.rejectedWith('Cannot delete permission from system default role.');
    });
  });

  describe('#assignRoleToUser and #unassignRoleFromUser', () => {
    it('should assign and unassign a role and record both in the audit log', async () => {
      const [actor, user] = ctx.users;
      const role = await Role.save({ name: 'Assignable role' });

      try {
        await new RBACService().assignRoleToUser(user.id, role.id, actor, allowAllRoleManager, ['Admin']);
        // Repeating the assignment is a no-op and must not write a duplicate audit entry.
        await new RBACService().assignRoleToUser(user.id, role.id, actor, allowAllRoleManager, ['Admin']);
        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.not.be.null;
        await new RBACService().unassignRoleFromUser(user.id, role.id, actor);
        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.be.null;

        const entries = await AuditLogEntry.find({ where: { entityType: AuditEntityType.ROLE, entityId: String(role.id) } });
        expect(entries.map((e) => e.action).sort()).to.deep.equal([AuditAction.ROLE_ASSIGN, AuditAction.ROLE_UNASSIGN].sort());
      } finally {
        await Role.remove(role);
      }
    });
    it('should handle concurrent assignRoleToUser calls without a unique-constraint error', async () => {
      const [actor, user] = ctx.users;
      const role = await Role.save({ name: 'Concurrent assignable role' });

      try {
        await Promise.all([
          new RBACService().assignRoleToUser(user.id, role.id, actor, allowAllRoleManager, ['Admin']),
          new RBACService().assignRoleToUser(user.id, role.id, actor, allowAllRoleManager, ['Admin']),
        ]);
        expect(await AssignedRole.count({ where: { userId: user.id, roleId: role.id } })).to.equal(1);
        const audits = await AuditLogEntry.find({
          where: { action: AuditAction.ROLE_ASSIGN, entityType: AuditEntityType.ROLE, entityId: String(role.id) },
        });
        expect(audits).to.have.lengthOf(1);
      } finally {
        await AssignedRole.delete({ userId: user.id, roleId: role.id });
        await Role.remove(role);
      }
    });
    it('should refuse to unassign the last holder of a role management permission', async () => {
      const [actor, user] = ctx.users;
      const role = await Role.save({ name: 'Only managers' });
      await Permission.save({ roleId: role.id, entity: 'Role', action: 'update', relation: 'all', attributes: ['*'] });
      await AssignedRole.save({ roleId: role.id, userId: user.id });

      try {
        await expect(new RBACService().unassignRoleFromUser(user.id, role.id, actor))
          .to.eventually.be.rejectedWith(RbacError, /Role:update/);
        expect(await AssignedRole.findOne({ where: { userId: user.id, roleId: role.id } })).to.not.be.null;
      } finally {
        await Role.remove(role);
      }
    });
    it('should refuse to unassign the last manager when the only holder is an inactive LOCAL_USER', async () => {
      const [actor] = ctx.users;
      const role = await Role.save({ name: 'Inactive manager role' });
      const [inactiveManager] = await User.save([
        Object.assign(new User(), {
          firstName: 'Inactive Manager', type: UserType.LOCAL_USER, active: false, deleted: false, tosRequired: false,
        }),
      ]);
      await Permission.save({ roleId: role.id, entity: 'Role', action: 'update', relation: 'all', attributes: ['*'] });
      await AssignedRole.save({ roleId: role.id, userId: inactiveManager.id });

      try {
        await expect(new RBACService().unassignRoleFromUser(inactiveManager.id, role.id, actor))
          .to.eventually.be.rejectedWith(RbacError, /Role:update/)
          .and.include({ code: 'ROLE_MANAGEMENT_LOCKOUT' });
        expect(await AssignedRole.findOne({ where: { userId: inactiveManager.id, roleId: role.id } })).to.not.be.null;
      } finally {
        await Role.remove(role);
        await User.remove(inactiveManager);
      }
    });
    it('should allow unassigning the only holder when it is an inactive LOCAL_ADMIN', async () => {
      const [actor] = ctx.users;
      const role = await Role.save({ name: 'Inactive admin role' });
      const [inactiveAdmin] = await User.save([
        Object.assign(new User(), {
          firstName: 'Inactive Admin', type: UserType.LOCAL_ADMIN, active: false, deleted: false, tosRequired: false,
        }),
      ]);
      await Permission.save({ roleId: role.id, entity: 'Role', action: 'update', relation: 'all', attributes: ['*'] });
      await AssignedRole.save({ roleId: role.id, userId: inactiveAdmin.id });

      try {
        await new RBACService().unassignRoleFromUser(inactiveAdmin.id, role.id, actor);
        expect(await AssignedRole.findOne({ where: { userId: inactiveAdmin.id, roleId: role.id } })).to.be.null;
      } finally {
        await Role.remove(role);
        await User.remove(inactiveAdmin);
      }
    });
    it('should refuse to assign a system default role', async () => {
      const [actor, user] = ctx.users;
      const systemRole = ctx.roles.find((r) => r.role.systemDefault).role;

      await expect(new RBACService().assignRoleToUser(user.id, systemRole.id, actor, allowAllRoleManager, ['Admin']))
        .to.eventually.be.rejectedWith(RbacError, /Cannot assign system default role/);
    });
  });

  describe('#validatePermissions and #assertNoLockout edge cases', () => {
    it('should match permission keys case-insensitively and reject non-object items', async () => {
      const [actor] = ctx.users;
      const role = await Role.save({ name: 'Case permission role' });
      await new RBACService().addPermissions(role.id, [
        { entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] },
      ], actor, allowAllRoleManager, ['Admin']);

      await expect(new RBACService().addPermissions(role.id, [
        { entity: 'product', action: 'GET', relation: 'ALL', attributes: ['*'] },
      ], actor, allowAllRoleManager, ['Admin'])).to.eventually.be.rejectedWith(RbacError, /duplicates/);

      await expect(new RBACService().addPermissions(role.id, [null as any], actor, allowAllRoleManager, ['Admin']))
        .to.eventually.be.rejectedWith(RbacError, /Permission must be an object/);

      const addAudit = await AuditLogEntry.findOne({
        where: { action: AuditAction.ROLE_ADD_PERMISSIONS, entityId: String(role.id) },
      });
      expect(addAudit).to.not.be.null;
      expect(addAudit.changes).to.deep.equal({
        permissions: [{ entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] }],
      });

      await new RBACService().updateRole(role.id, { name: 'Case permission role renamed' }, actor);
      expect(await AuditLogEntry.findOne({
        where: { action: AuditAction.ROLE_UPDATE, entityId: String(role.id) },
      })).to.not.be.null;

      await new RBACService().removePermission(role.id, { entity: 'Product', action: 'get', relation: 'all' }, actor);
      expect(await AuditLogEntry.findOne({
        where: { action: AuditAction.ROLE_DELETE_PERMISSION, entityId: String(role.id) },
      })).to.not.be.null;

      await new RBACService().removeRole(role.id, actor);
      expect(await AuditLogEntry.findOne({
        where: { action: AuditAction.ROLE_DELETE, entityId: String(role.id) },
      })).to.not.be.null;
    });
    it('should reject permissions outside the vocabulary with UNKNOWN_PERMISSION', async () => {
      const [actor] = ctx.users;
      const role = await Role.save({ name: 'Vocabulary check role' });

      try {
        await expect(new RBACService().addPermissions(role.id, [
          { entity: 'Invoice', action: 'get', relation: 'all', attributes: ['*'] },
          { entity: 'Bier', action: 'drink', relation: 'all', attributes: ['*'] },
        ], actor, allowAllRoleManager, ['Admin']))
          .to.eventually.be.rejectedWith(RbacError, /Bier\/drink\/all/)
          .and.include({ code: 'UNKNOWN_PERMISSION' });

        await expect(new RBACService().addPermissions(role.id, [
          { entity: 'Invoice', action: 'get', relation: 'everyone', attributes: ['*'] },
        ], actor, allowAllRoleManager, ['Admin']))
          .to.eventually.be.rejectedWith(RbacError, /Invoice\/get\/everyone/)
          .and.include({ code: 'UNKNOWN_PERMISSION' });

        await expect(new RBACService().addPermissions(role.id, [
          { entity: 'Invoice', action: 'get', relation: 'all', attributes: ['Vaasje'] },
        ], actor, allowAllRoleManager, ['Admin']))
          .to.eventually.be.rejectedWith(RbacError, /Vaasje/)
          .and.include({ code: 'UNKNOWN_PERMISSION' });

        expect(await Permission.count({ where: { roleId: role.id } })).to.equal(0);
      } finally {
        await Role.remove(role);
      }
    });
    it('should exclude permission case-insensitively in assertNoLockout', async () => {
      const [user] = ctx.users;
      const role = await Role.save({ name: 'Case lockout managers' });
      await Permission.save({ roleId: role.id, entity: 'Role', action: 'delete', relation: 'all', attributes: ['*'] });
      await AssignedRole.save({ roleId: role.id, userId: user.id });

      await expect(new RBACService(ctx.connection.manager).assertNoLockout({
        permission: { roleId: role.id, entity: 'role', action: 'DELETE', relation: 'ALL' },
      })).to.eventually.be.rejectedWith(RbacError, /Role:delete/);

      await Role.remove(role);
    });
    it('should treat mixed-case role management permissions across roles as equivalent coverage', async () => {
      const [user] = ctx.users;
      const first = await Role.save({ name: 'Canonical managers' });
      const second = await Role.save({ name: 'Lowercase managers' });
      await Permission.save([
        { roleId: first.id, entity: 'Role', action: 'create', relation: 'all', attributes: ['*'] },
        { roleId: second.id, entity: 'role', action: 'CREATE', relation: 'ALL', attributes: ['*'] },
      ]);
      await AssignedRole.save([
        { roleId: first.id, userId: user.id },
        { roleId: second.id, userId: user.id },
      ]);

      try {
        await expect(new RBACService(ctx.connection.manager).assertNoLockout({ roleId: second.id }))
          .to.eventually.be.fulfilled;
        await Role.remove(second);
        await expect(new RBACService(ctx.connection.manager).assertNoLockout({ roleId: first.id }))
          .to.eventually.be.rejectedWith(RbacError, /Role:create/);
      } finally {
        await Role.remove([first, second].filter((r) => r.id));
      }
    });
    it('should pass the transaction entity manager to roleManager.can in assignRoleToUser', async () => {
      const [actor, user] = ctx.users;
      const role = await Role.save({ name: 'Tx checked role' });
      await Permission.save({ roleId: role.id, entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] });

      let seenManager: EntityManager | undefined;
      const fakeRoleManager = {
        can: async (
          _roles: string[], _action: string, _relation: string, _entity: string,
          _attributes: string[], manager?: EntityManager,
        ) => {
          seenManager = manager;
          return true;
        },
      } as any;

      try {
        await new RBACService().assignRoleToUser(user.id, role.id, actor, fakeRoleManager, ['Admin']);
        expect(seenManager).to.be.instanceOf(EntityManager);
        expect(seenManager).to.not.equal(ctx.connection.manager);
      } finally {
        await AssignedRole.delete({ userId: user.id, roleId: role.id });
        await Role.remove(role);
      }
    });
    it('should validate lookups and allow unassigning deleted users in unassignRoleFromUser', async () => {
      const [actor] = ctx.users;
      const role = await Role.save({ name: 'Cleanup role' });
      const deletedUser = await User.save(Object.assign(new User(), {
        firstName: 'Deleted Holder', type: UserType.LOCAL_USER, active: true, tosRequired: false, deleted: true,
      }));
      await AssignedRole.save({ roleId: role.id, userId: deletedUser.id });

      try {
        await expect(new RBACService().unassignRoleFromUser(999999, role.id, actor))
          .to.eventually.be.rejectedWith(RbacError, /User not found/)
          .and.have.property('code', 'USER_NOT_FOUND');
        await expect(new RBACService().unassignRoleFromUser(deletedUser.id, 999999, actor))
          .to.eventually.be.rejectedWith(RbacError, /Role not found/)
          .and.have.property('code', 'ROLE_NOT_FOUND');

        await new RBACService().unassignRoleFromUser(deletedUser.id, role.id, actor);
        expect(await AssignedRole.findOne({ where: { userId: deletedUser.id, roleId: role.id } })).to.be.null;
      } finally {
        await AssignedRole.delete({ userId: deletedUser.id, roleId: role.id });
        await Role.remove(role);
        await User.remove(deletedUser);
      }
    });
  });

  describe('#asRoleResponse', () => {
    const role = {
      id: 1,
      createdAt: new Date('2020-01-01T00:00:00.000Z'),
      updatedAt: new Date('2020-01-01T00:00:00.000Z'),
      version: 1,
      name: 'Board',
      systemDefault: false,
      userTypes: [],
      ldapGroup: 'BOARD',
    } as Role;

    it('should hide ldapGroup when the LDAP role sync is disabled', () => {
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: false, roleFilter: 'OU=SudoSOS Roles' },
      });
      try {
        expect(RBACService.asRoleResponse(role).ldapGroup).to.be.null;
      } finally {
        stub.restore();
      }
    });
    it('should hide ldapGroup when the role filter is not configured', () => {
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: true, roleFilter: undefined },
      });
      try {
        expect(RBACService.asRoleResponse(role).ldapGroup).to.be.null;
      } finally {
        stub.restore();
      }
    });
    it('should expose ldapGroup when LDAP role sync is enabled and configured', () => {
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: true, roleFilter: 'OU=SudoSOS Roles' },
      });
      try {
        expect(RBACService.asRoleResponse(role).ldapGroup).to.equal('BOARD');
      } finally {
        stub.restore();
      }
    });
  });

  describe('#asPermissionResponse', () => {
    it('should union and deduplicate attributes across rows sharing entity, action, and relation', () => {
      const result = RBACService.asPermissionResponse([
        { entity: 'User', action: 'get', relation: 'own', attributes: ['firstName', 'email'] },
        { entity: 'User', action: 'get', relation: 'own', attributes: ['email', 'nickname'] },
      ] as any);

      expect(result).to.deep.equal([{
        entity: 'User',
        actions: [{
          action: 'get',
          relations: [{
            relation: 'own',
            attributes: ['firstName', 'email', 'nickname'],
          }],
        }],
      }]);
    });
  });
});
