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

import { DataSource } from 'typeorm';
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import RBACService from '../../../src/service/rbac-service';
import DefaultRoles, { SELLER_ROLE } from '../../../src/rbac/default-roles';
import { expect } from 'chai';
import Role from '../../../src/entity/rbac/role';
import Permission from '../../../src/entity/rbac/permission';
import PermissionRule from '../../../src/rbac/permission-rule';
import RoleUserType from '../../../src/entity/rbac/role-user-type';
import { UserType } from '../../../src/entity/user/user';
import RoleManager from '../../../src/rbac/role-manager';
import { ensureProductionRoles } from '../../helpers/user-factory';

describe('DefaultRoles', () => {
  let ctx: {
    connection: DataSource,
  };

  beforeAll(async () => {
    ctx = {
      connection: await database.initialize(),
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  function findPermission(permissions: PermissionRule[], toFind: PermissionRule): PermissionRule | undefined {
    return permissions.find((p2) => toFind.entity === p2.entity
      && toFind.action === p2.action
      && toFind.relation === p2.relation
      && JSON.stringify(toFind.attributes) === JSON.stringify(p2.attributes));
  }

  describe('#definitions', () => {
    it('should not contain duplicate rules for same UserType', async () => {
      // Check all roles except SuperAdmin, because that one obviously has all permissions
      const definitions = DefaultRoles.definitions.filter((d) => d.name !== 'Super admin');

      definitions.forEach((definition) => {
        const otherDefs = definitions.filter((d) => d.name !== definition.name);
        const rules = RBACService.definitionToRules(definition.permissions);

        otherDefs.forEach((otherDef) => {
          // If there is no overlap between the user types of the two roles, we don't care that there are duplicates
          if (!otherDef.userTypes.some((u1) => definition.userTypes.includes(u1))) return;

          const otherRules = RBACService.definitionToRules(otherDef.permissions);
          rules.forEach((p1) => {
            const match = findPermission(otherRules, p1);
            expect(
              match, `Roles "${definition.name}" and "${otherDef.name}" have the same RBAC rule: ${p1.entity} - ${p1.action} - ${p1.relation} - ${JSON.stringify(p1.attributes)}`,
            ).to.be.undefined;
          });
        });
      });
    });

    it('should grant Seller get:all:ProductCategory and not dead organ grants', () => {
      const seller = DefaultRoles.definitions.find((d) => d.name === 'Seller');
      expect(seller).to.not.be.undefined;
      expect(seller.permissions.ProductCategory?.get).to.have.property('all');
      expect(seller.permissions.ProductCategory?.get).to.not.have.property('organ');
      expect(seller.permissions).to.not.have.property('PayoutRequest');
    });

    it('should grant Seller only get:organ:SellerPayout', () => {
      const seller = DefaultRoles.definitions.find((d) => d.name === 'Seller');
      expect(seller.permissions.SellerPayout).to.have.all.keys('get');
      expect(seller.permissions.SellerPayout.get).to.have.all.keys('organ');
    });

    it('should not grant the FinancialOverview permission that no endpoint checks', () => {
      DefaultRoles.definitions.forEach((definition) => {
        expect(definition.permissions, `Role "${definition.name}"`).to.not.have.property('FinancialOverview');
      });
    });
  });

  describe('#synchronize', () => {
    afterEach(async () => {
      await truncateAllTables(ctx.connection);
    });

    it('should correctly process roles', async () => {
      const defaultRoles = DefaultRoles.definitions;
      const rulesPerRole = defaultRoles.map((d) => ({
        name: d.name,
        userTypes: d.userTypes,
        permissions: RBACService.definitionToRules(d.permissions),
      }));

      const roles = await DefaultRoles.synchronize();
      expect(roles.length).to.equal(rulesPerRole.length);
      roles.forEach((role) => {
        const definition = rulesPerRole.find((d) => d.name === role.name);
        expect(definition).to.not.be.undefined;
        expect(role.systemDefault).to.be.true;
        expect(role.userTypes).to.deep.equalInAnyOrder(definition.userTypes);
        expect(role.permissions).to.deep.equalInAnyOrder(definition.permissions.map((p) => ({
          ...p, roleId: role.id,
        })));
      });
    });
    it('should correctly put roles in database', async () => {
      const defaultRoles = DefaultRoles.definitions;
      const rulesPerRole = defaultRoles.map((d) => ({
        name: d.name,
        userTypes: d.userTypes,
        permissions: RBACService.definitionToRules(d.permissions),
      }));

      await DefaultRoles.synchronize();
      expect(await Role.count()).to.equal(defaultRoles.length);
      for (const roleDefinition of rulesPerRole) {
        const { name, permissions, userTypes } = roleDefinition;
        const role = await Role.findOne({ where: { name }, relations: { permissions: true } });
        expect(role.userTypes).to.deep.equalInAnyOrder(userTypes);
        role.permissions.forEach((p1) => {
          const match = findPermission(permissions, p1);
          expect(match).to.not.be.undefined;
        });
      }
    });
    it('should correctly remove old permissions', async () => {
      const roles = await DefaultRoles.synchronize();
      const [role] = roles;

      const extraPermission = await Permission.save({
        role: role,
        roleId: role.id,
        entity: 'TEST ENTITY',
        action: 'TEST ACTION',
        relation: 'all',
        attributes: ['*'],
      });

      let dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      let match = findPermission(dbRole.permissions, extraPermission);
      expect(match).to.not.be.undefined;

      await DefaultRoles.synchronize();

      dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      match = findPermission(dbRole.permissions, extraPermission);
      expect(match).to.be.undefined;
    });
    it('should correctly remove old UserTypes', async () => {
      const userType = UserType.LOCAL_ADMIN;
      const roles = await DefaultRoles.synchronize();
      const role = roles.find((r) => !r.userTypes.includes(userType));

      await RoleUserType.save({
        role,
        roleId: role.id,
        userType,
      });

      let dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      expect(dbRole.userTypes).to.include(userType);

      await DefaultRoles.synchronize();

      dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      expect(dbRole.userTypes).to.not.include(userType);
    });
    it('should not adopt a custom role that has the name of a default role', async () => {
      // The Seller role has no user types, so it can be deleted without touching RoleUserType.
      const name = SELLER_ROLE;
      await Role.delete({ name });
      const custom = await Role.save({ name, systemDefault: false });
      await Permission.save({
        roleId: custom.id, entity: 'Custom', action: 'get', relation: 'all', attributes: ['*'],
      });

      const roles = await DefaultRoles.synchronize();
      expect(roles.map((r) => r.name)).to.not.include(name);

      const dbRole = await Role.findOne({ where: { id: custom.id }, relations: { permissions: true } });
      expect(dbRole.systemDefault).to.be.false;
      expect(dbRole.permissions.map((p) => p.entity)).to.deep.equal(['Custom']);

      // Once the custom role is renamed, the default role is created again.
      await Role.update(custom.id, { name: `${name} (custom)` });
      expect((await DefaultRoles.synchronize()).map((r) => r.name)).to.include(name);
      await Role.delete(custom.id);
    });
    it('should not adopt a custom role whose name matches a default role case-insensitively', async () => {
      const lowercaseName = SELLER_ROLE.toLowerCase();
      await Role.delete({ name: SELLER_ROLE });
      const custom = await Role.save({ name: lowercaseName, systemDefault: false });
      await Permission.save({
        roleId: custom.id, entity: 'Custom', action: 'get', relation: 'all', attributes: ['*'],
      });

      const roles = await DefaultRoles.synchronize();
      expect(roles.map((r) => r.name)).to.not.include(SELLER_ROLE);

      const dbRole = await Role.findOne({ where: { id: custom.id }, relations: { permissions: true } });
      expect(dbRole.systemDefault).to.be.false;
      expect(dbRole.name).to.equal(lowercaseName);
      expect(dbRole.permissions.map((p) => p.entity)).to.deep.equal(['Custom']);

      // Once the custom role is renamed, the default role is created again.
      await Role.update(custom.id, { name: `${lowercaseName} (custom)` });
      expect((await DefaultRoles.synchronize()).map((r) => r.name)).to.include(SELLER_ROLE);
      await Role.delete(custom.id);
    });
    it('should give an existing role the permissions that were added to its definition', async () => {
      await DefaultRoles.synchronize();
      const { id } = await Role.findOneByOrFail({ name: 'User' });
      await Permission.delete({ roleId: id, entity: 'PayoutRequest' });
      const before = await Permission.countBy({ roleId: id });

      await DefaultRoles.synchronize();

      expect((await Permission.findBy({ roleId: id, entity: 'PayoutRequest' })).map((p) => `${p.action}:${p.relation}`))
        .to.have.members(['get:own', 'create:own', 'update:own']);
      expect(await Permission.countBy({ roleId: id })).to.equal(before + 3);
    });
    it('should update the attributes of a default permission in place', async () => {
      const [role] = await DefaultRoles.synchronize();
      const [permission] = role.permissions;
      await Permission.update(
        { roleId: role.id, entity: permission.entity, action: permission.action, relation: permission.relation },
        { attributes: ['stale'] },
      );

      await DefaultRoles.synchronize();

      const dbPermission = await Permission.findOne({ where: {
        roleId: role.id, entity: permission.entity, action: permission.action, relation: permission.relation,
      } });
      expect(dbPermission).to.not.be.null;
      expect(dbPermission.attributes).to.deep.equal(permission.attributes);
    });
  });

  describe('Authenticator delete grants', () => {
    let manager: RoleManager;

    beforeAll(async () => {
      await ensureProductionRoles();
      manager = await new RoleManager().initialize();
    });

    afterAll(async () => {
      await truncateAllTables(ctx.connection);
    });

    it('should deny a check without attributes when no permission matches', async () => {
      await expect(manager.can(['Point of Sale'], 'delete', 'all', 'Authenticator', [])).to.eventually.be.false;
      await expect(manager.can(['User'], 'delete', 'own', 'Authenticator', [])).to.eventually.be.false;
    });
    it('should let a buyer unlink only their own nfc', async () => {
      await expect(manager.can(['User', 'Buyer'], 'delete', 'own', 'Authenticator', ['nfcCode'])).to.eventually.be.true;
      await expect(manager.can(['User', 'Buyer'], 'delete', 'all', 'Authenticator', ['nfcCode'])).to.eventually.be.false;
      await expect(manager.can(['User', 'Buyer'], 'delete', 'own', 'Authenticator', ['key'])).to.eventually.be.false;
    });
    it('should let a super admin unlink any nfc', async () => {
      await expect(manager.can(['Super admin'], 'delete', 'all', 'Authenticator', ['nfcCode'])).to.eventually.be.true;
    });
  });
});
