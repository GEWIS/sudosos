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
import { request } from '../../helpers/request';

import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import RbacController from '../../../src/controller/rbac-controller';
import RoleResponse from '../../../src/controller/response/rbac/role-response';
import RoleManager from '../../../src/rbac/role-manager';
import Swagger from '../../../src/start/swagger';
import { DataSource, In } from 'typeorm';
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import DefaultRoles from '../../../src/rbac/default-roles';
import Role from '../../../src/entity/rbac/role';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import TokenHandler from '../../../src/authentication/token-handler';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import PermissionRule from '../../../src/rbac/permission-rule';
import { CreatePermissionParams, UpdateRoleRequest } from '../../../src/controller/request/rbac-request';
import PermissionResponse from '../../../src/controller/response/rbac/permission-response';
import Permission from '../../../src/entity/rbac/permission';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import { signTokenFor } from '../../helpers/user-factory';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import Config from '../../../src/config';
import sinon from 'sinon';

describe('RbacController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: RbacController,
    localUser: User,
    adminUser: User,
    userToken: string,
    adminToken: string,
    roles: Role[],
    assignments: AssignedRole[],
  };

  beforeAll(async () => {
    const connection = await database.initialize();
    const app = express();
    const specification = await Swagger.initialize(app);

    const [localUser, adminUser] = await User.save([{
      firstName: 'User',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    }, {
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    }]);

    const roles = await DefaultRoles.synchronize();
    const roleManager = await new RoleManager().initialize();

    const assignments = await AssignedRole.find();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(localUser, tokenHandler);

    const controller = new RbacController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/rbac', controller.getRouter());

    ctx = {
      connection,
      app,
      specification,
      controller,
      roles,
      localUser,
      adminUser,
      userToken,
      adminToken,
      assignments,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /rbac/roles', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'Array.<RoleResponse.model>',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all roles', async () => {
      const res = await request(ctx.app)
        .get('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const roles = res.body as RoleResponse[];

      expect(roles.every(
        (r: RoleResponse) => {
          const validation = ctx.specification.validateModel(
            'RoleResponse',
            r,
            false,
            true,
          );
          return validation.valid;
        },
      )).to.be.true;

      expect(roles.length).to.equal(ctx.roles.length);

      for (let role of roles) {
        const actualRole = ctx.roles.find((r) => r.name === role.name);
        expect(actualRole).to.not.be.undefined;
        expect(role.name).to.equal(actualRole.name);
        expect(role.systemDefault).to.equal(actualRole.systemDefault);
        expect(role.userTypes).to.deep.equal(actualRole.roleUserTypes.map((r) => r.userType));
        expect(role.permissions).to.be.undefined;
      }
    });
    it('should return an HTTP 403 if no permissions', async () => {
      const res = await request(ctx.app)
        .get('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return the AD group of roles managed by the LDAP sync', async () => {
      const managedRole = await Role.save(Object.assign(new Role(), {
        name: 'LDAP managed role',
        ldapGroup: 'LDAP managed role',
      }));
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: true, roleFilter: 'OU=SudoSOS Roles' },
      });
      try {
        const res = await request(ctx.app)
          .get('/rbac/roles')
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'Array.<RoleResponse.model>',
          res.body,
          false,
          true,
        ).valid).to.be.true;

        const roles = res.body as RoleResponse[];
        expect(roles.find((r) => r.id === managedRole.id).ldapGroup).to.equal('LDAP managed role');
        const unmanagedRoles = roles.filter((r) => r.id !== managedRole.id);
        expect(unmanagedRoles).to.not.be.empty;
        unmanagedRoles.forEach((r) => expect(r.ldapGroup).to.be.null);
      } finally {
        stub.restore();
        await Role.remove(managedRole);
      }
    });
  });

  describe('GET /rbac/roles/{id}', () => {
    it('should return an HTTP 200 with the role with its permissions', async () => {
      const actualRole = ctx.roles[0];
      const res = await request(ctx.app)
        .get(`/rbac/roles/${actualRole.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'RoleWithPermissionsResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;

      const role = res.body as RoleResponse;
      expect(role.name).to.equal(actualRole.name);
      expect(role.systemDefault).to.equal(actualRole.systemDefault);
      expect(role.userTypes).to.deep.equal(actualRole.roleUserTypes.map((r) => r.userType));

      const permissions: PermissionRule[] = role.permissions.map(({ entity, actions }) => {
        return actions.map(({ action, relations }) => {
          return relations.map(({ relation, attributes }: PermissionRule) => {
            return { entity, action, relation, attributes };
          });
        }).flat();
      }).flat();
      for (let permission of permissions) {
        const actualPerm = actualRole.permissions.find((p) => p.entity === permission.entity
          && p.action === permission.action
          && p.relation === permission.relation);
        expect(actualPerm).to.not.be.undefined;
        expect(actualPerm.attributes).to.deep.equal(permission.attributes);
      }
    });
    it('should return an HTTP 403 if no permissions', async () => {
      const actualRole = ctx.roles[0];
      const res = await request(ctx.app)
        .get(`/rbac/roles/${actualRole.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
    });
    it('should return a null AD group for a role the LDAP sync does not manage', async () => {
      const actualRole = ctx.roles[0];
      const res = await request(ctx.app)
        .get(`/rbac/roles/${actualRole.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect((res.body as RoleResponse).ldapGroup).to.be.null;
    });
    it('should return the AD group of a role managed by the LDAP sync', async () => {
      const managedRole = await Role.save(Object.assign(new Role(), {
        name: 'LDAP managed role',
        ldapGroup: 'LDAP managed role',
      }));
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: true, roleFilter: 'OU=SudoSOS Roles' },
      });
      try {
        const res = await request(ctx.app)
          .get(`/rbac/roles/${managedRole.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'RoleWithPermissionsResponse',
          res.body,
          false,
          true,
        ).valid).to.be.true;
        expect((res.body as RoleResponse).ldapGroup).to.equal('LDAP managed role');
      } finally {
        stub.restore();
        await Role.remove(managedRole);
      }
    });
    it('should hide the AD group when the LDAP role sync is disabled', async () => {
      const managedRole = await Role.save(Object.assign(new Role(), {
        name: 'Stale LDAP managed role',
        ldapGroup: 'BOARD',
      }));
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: false, roleFilter: 'OU=SudoSOS Roles' },
      });
      try {
        const res = await request(ctx.app)
          .get(`/rbac/roles/${managedRole.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect((res.body as RoleResponse).ldapGroup).to.be.null;
      } finally {
        stub.restore();
        await Role.remove(managedRole);
      }
    });
    it('should return an HTTP 404 if role does not exist', async () => {
      const id = ctx.roles.length + 1;

      const res = await request(ctx.app)
        .get(`/rbac/roles/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'ROLE_NOT_FOUND',
        message: 'Role not found.',
      });
    });
  });

  describe('GET /rbac/roles/{id}/users', () => {
    it('should return an HTTP 200 and correct model', async () => {
      const id = ctx.roles[0].id;

      const res = await request(ctx.app)
        .get(`/rbac/roles/${id}/users`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.be.equal(200);
      expect(ctx.specification.validateModel(
        'Array.<UserResponse.model>',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should adhere to pagination', async () => {
      const role = await Role.save(Object.assign(new Role(), { name: 'Role Users Paging', systemDefault: false }));
      const users = await User.save([1, 2, 3].map((nr) => Object.assign(new User(), {
        firstName: `Paging ${nr}`, type: UserType.LOCAL_USER, active: true, tosRequired: false,
      })));
      const assignments = await AssignedRole.save(users.map((u) => Object.assign(new AssignedRole(), {
        userId: u.id, roleId: role.id,
      })));
      const expectedIds = users.map((u) => u.id).sort((a, b) => b - a);

      try {
        const res = await request(ctx.app)
          .get(`/rbac/roles/${role.id}/users`)
          .query({ take: 2, skip: 1 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(res.body._pagination).to.deep.equal({ take: 2, skip: 1, count: 3 });
        expect(res.body.records.map((u: { id: number }) => u.id)).to.deep.equal(expectedIds.slice(1, 3));
      } finally {
        await AssignedRole.remove(assignments);
        await Role.remove(role);
        await User.remove(users);
      }
    });

    it('should return an HTTP 404 if role does not exist', async () => {
      const id = ctx.roles.length + 1;

      const res = await request(ctx.app)
        .get(`/rbac/roles/${id}/users`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'ROLE_NOT_FOUND',
        message: 'Role not found.',
      });
    });

    it('should return an HTTP 403 for a Seller role token with only User.get.all', async () => {
      const tokenHandler = new TokenHandler({
        algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
      });
      const sellerToken = await tokenHandler.signToken(
        { user: ctx.localUser, roles: ['Seller'], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED },
        'nonce',
      );

      const res = await request(ctx.app)
        .get(`/rbac/roles/${ctx.roles[0].id}/users`)
        .set('Authorization', `Bearer ${sellerToken}`);

      expect(res.status).to.equal(403);
    });

    it('should allow Roles.get.all and omit user emails without User.get.all.email', async () => {
      const customRole = await Role.save(Object.assign(new Role(), {
        name: 'Roles Reader Only',
        systemDefault: false,
      }));
      await Permission.save(Object.assign(new Permission(), {
        roleId: customRole.id,
        action: 'get',
        relation: 'all',
        entity: 'Roles',
        attributes: ['*'],
      }));
      const assigned = await AssignedRole.save(Object.assign(new AssignedRole(), {
        userId: ctx.localUser.id,
        roleId: customRole.id,
      }));
      const tokenHandler = new TokenHandler({
        algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
      });
      const rolesReaderToken = await tokenHandler.signToken(
        { user: ctx.localUser, roles: [customRole.name], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED },
        'nonce-roles-reader',
      );
      try {
        const res = await request(ctx.app)
          .get(`/rbac/roles/${customRole.id}/users`)
          .set('Authorization', `Bearer ${rolesReaderToken}`);

        expect(res.status).to.equal(200);
        expect(res.body.records).to.have.lengthOf(1);
        expect(res.body.records[0].id).to.equal(ctx.localUser.id);
        expect(res.body.records[0].email).to.be.undefined;
      } finally {
        await AssignedRole.remove(assigned);
        await Role.remove(customRole);
      }
    });
  });

  describe('POST /rbac/roles', () => {
    it('should return an HTTP 200 when creating new role', async () => {
      const params: UpdateRoleRequest = {
        name: '39th board',
      };
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(params);

      expect(res.status).to.equal(201);
      const validation = ctx.specification.validateModel(
        'RoleWithPermissionsResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;

      const role = res.body as RoleResponse;
      expect(role.name).to.equal(params.name);
      expect(role.systemDefault).to.be.false;
      expect(role.userTypes).to.deep.equal([]);
      expect(role.permissions).to.deep.equal([]);
      expect(await Role.count()).to.equal(ctx.roles.length + 1);

      await Role.delete({ name: role.name });
    });
    it('should return an HTTP 400 if name is empty', async () => {
      const params: UpdateRoleRequest = {
        name: '',
      };
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(params);

      expect(res.status).to.equal(400);
      expect(await Role.count()).to.equal(ctx.roles.length);
    });
    it('should return an HTTP 409 if name already exists', async () => {
      const params: UpdateRoleRequest = {
        name: ctx.roles[0].name,
      };
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(params);

      expect(res.status).to.equal(409);
      expect(await Role.count()).to.equal(ctx.roles.length);
    });
    it('should return an HTTP 403 if no permissions', async () => {
      const params: UpdateRoleRequest = {
        name: '39th board',
      };
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(params);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
  });

  describe('PUT /rbac/roles/{id}', () => {
    let newRole: Role;
    const params: UpdateRoleRequest = {
      name: '41st board',
    };

    beforeEach(async () => {
      newRole = await Role.save({ name: '39th board' });
      expect(newRole.systemDefault).to.be.false;
    });

    afterEach(async () => {
      if (!newRole) return;

      await Role.remove(newRole);

    });

    it('should return an HTTP 200 when updating role', async () => {
      const res = await request(ctx.app)
        .put(`/rbac/roles/${newRole.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(params);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'RoleWithPermissionsResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;

      const role = res.body as RoleResponse;
      expect(role.name).to.equal(params.name);
      expect(role.systemDefault).to.be.false;
    });
    it('should return an HTTP 400 when updating system default role', async () => {
      const role = ctx.roles.find((r) => r.systemDefault);
      expect(role).to.not.be.undefined;

      const res = await request(ctx.app)
        .put(`/rbac/roles/${role.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(params);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'SYSTEM_DEFAULT_ROLE',
        message: 'Cannot update system default role.',
      });

      const dbRole = await Role.findOne({ where: { id: role.id } });
      expect(dbRole.name).to.equal(role.name);
    });
    it('should return an HTTP 400 if name is empty', async () => {
      const invalidParams: UpdateRoleRequest = {
        ...params,
        name: '',
      };
      const res = await request(ctx.app)
        .put(`/rbac/roles/${newRole.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidParams);

      expect(res.status).to.equal(400);
      const dbRole = await Role.findOne({ where: { id: newRole.id } });
      expect(dbRole.name).to.equal(newRole.name);
    });
    it('should return an HTTP 409 if name already exists', async () => {
      const invalidParams: UpdateRoleRequest = {
        ...params,
        name: ctx.roles[0].name,
      };
      const res = await request(ctx.app)
        .put(`/rbac/roles/${newRole.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidParams);

      expect(res.status).to.equal(409);
      const dbRole = await Role.findOne({ where: { id: newRole.id } });
      expect(dbRole.name).to.equal(newRole.name);
    });
    it('should return an HTTP 404 if role does not exist', async () => {
      const id = ctx.roles.length + 1;

      const res = await request(ctx.app)
        .put(`/rbac/roles/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(params);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'ROLE_NOT_FOUND',
        message: 'Role not found.',
      });
    });
    it('should return an HTTP 403 if no permissions', async () => {
      const res = await request(ctx.app)
        .put(`/rbac/roles/${ctx.roles[0].id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(params);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
  });

  describe('DELETE /rbac/roles/{id}', () => {
    let newRole: Role;

    beforeEach(async () => {
      newRole = await Role.save({ name: '39th board' });
      expect(newRole.systemDefault).to.be.false;
    });

    afterEach(async () => {
      if (!newRole) return;

      await Role.remove(newRole);
    });

    it('should return an HTTP 200 and correctly delete role', async () => {
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${newRole.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbRole = await Role.findOne({ where: { id: newRole.id } });
      expect(dbRole).to.be.null;
    });
    it('should return an HTTP 400 when deleting system default role', async () => {
      const role = ctx.roles.find((r) => r.systemDefault);
      expect(role).to.not.be.undefined;

      const res = await request(ctx.app)
        .delete(`/rbac/roles/${role.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'SYSTEM_DEFAULT_ROLE',
        message: 'Cannot delete system default role.',
      });

      const dbRole = await Role.findOne({ where: { id: role.id } });
      expect(dbRole).to.not.be.null;
    });
    it('should return an HTTP 404 when deleting non existent role', async () => {
      const id = ctx.roles.length + 1;

      const res = await request(ctx.app)
        .delete(`/rbac/roles/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'ROLE_NOT_FOUND',
        message: 'Role not found.',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${newRole.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      const dbRole = await Role.findOne({ where: { id: newRole.id } });
      expect(dbRole).to.not.be.null;
    });
  });

  describe('POST /rbac/roles/{id}/permissions', () => {
    let newRole: Role;

    const newPermissions: CreatePermissionParams[] = [{
      entity: 'Invoice',
      action: 'get',
      relation: 'all',
      attributes: ['*'],
    }, {
      entity: 'Invoice',
      action: 'get',
      relation: 'own',
      attributes: ['*'],
    }, {
      entity: 'User',
      action: 'get',
      relation: 'all',
      attributes: ['email'],
    }];

    beforeEach(async () => {
      newRole = await Role.save({ name: '39th board' });
      expect(newRole.systemDefault).to.be.false;
    });

    async function expectNoPermissionsStored() {
      const dbPermissions = await Permission.find({ where: { roleId: newRole.id } });
      expect(dbPermissions).to.be.length(0);
    }

    afterEach(async () => {
      if (!newRole) return;

      await Role.remove(newRole);
    });

    it('should return an HTTP 200 and correctly add multiple permissions', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(newPermissions);

      expect(res.status).to.equal(201);
      const validation = ctx.specification.validateModel(
        'Array.<PermissionResponse>',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;

      const permissionResponses = res.body as PermissionResponse[];
      const nrEntities = newPermissions
        .filter((p1, index, all) => index === all
          .findIndex((p2) => p1.entity === p2.entity)).length;
      expect(permissionResponses.length).to.equal(nrEntities);
      for (let { entity, actions } of permissionResponses) {
        const entityPerms = newPermissions.filter((p) => p.entity === entity);
        expect(actions.length).to.be.at.least(1);
        for (let { action, relations } of actions) {
          const actionPerms = entityPerms.filter((p) => p.action === action);
          expect(relations.length).to.be.at.least(1);
          for (let { relation, attributes } of relations) {
            const relationPerms = actionPerms.filter((p) => p.relation === relation);
            expect(relationPerms.length).to.equal(1);
            expect(attributes.length).to.be.at.least(1);
            expect(attributes).to.deep.equal(relationPerms[0].attributes);
          }
        }
      }
    });
    it('should return an HTTP 200 when adding a single vocabulary permission', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([{ entity: 'Invoice', action: 'get', relation: 'all', attributes: ['*'] }]);

      expect(res.status).to.equal(201);
      const dbPermissions = await Permission.find({ where: { roleId: newRole.id } });
      expect(dbPermissions).to.be.length(1);
      expect(dbPermissions[0]).to.include({ entity: 'Invoice', action: 'get', relation: 'all' });
    });
    it('should return an HTTP 400 when the entity and action pair is not in the vocabulary', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([newPermissions[0], { entity: 'Bier', action: 'drink', relation: 'all', attributes: ['*'] }]);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('UNKNOWN_PERMISSION');
      expect(res.body.message).to.contain('Bier/drink/all');
      await expectNoPermissionsStored();
    });
    it('should return an HTTP 400 when the relation is not listed for the pair', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([{ entity: 'Invoice', action: 'get', relation: 'everyone', attributes: ['*'] }]);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('UNKNOWN_PERMISSION');
      expect(res.body.message).to.contain('Invoice/get/everyone');
      await expectNoPermissionsStored();
    });
    it('should return an HTTP 400 when a named attribute is not listed for the pair', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([{ entity: 'Invoice', action: 'get', relation: 'all', attributes: ['Vaasje'] }]);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('UNKNOWN_PERMISSION');
      expect(res.body.message).to.contain('Invoice/get/all');
      expect(res.body.message).to.contain('Vaasje');
      await expectNoPermissionsStored();
    });
    it('should return an HTTP 409 when permission already exists', async () => {
      let res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(newPermissions);
      expect(res.status).to.equal(201);

      res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(newPermissions);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('DUPLICATE_PERMISSIONS');
      expect(res.body.message).to.include(JSON.stringify(newPermissions));

      const dbRole = await Role.findOne({ where: { id: newRole.id }, relations: { permissions: true } });
      // No new permissions added
      expect(dbRole.permissions).to.be.length(newPermissions.length);
    });
    it('should return an HTTP 409 when sending duplicate permissions', async () => {
      let res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([newPermissions[0], newPermissions[0]]);

      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('DUPLICATE_PERMISSIONS');
      expect(res.body.message).to.include(JSON.stringify([newPermissions[0], newPermissions[0]]));

      const dbRole = await Role.findOne({ where: { id: newRole.id }, relations: { permissions: true } });
      // No new permissions added
      expect(dbRole.permissions).to.be.length(0);
    });
    it('should return an HTTP 400 when body is not an array', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(newPermissions[0]);

      expect(res.status).to.equal(400);

      const dbRole = await Role.findOne({ where: { id: newRole.id }, relations: { permissions: true } });
      // No new permissions added
      expect(dbRole.permissions).to.be.length(0);
    });
    it('should return an HTTP 400 when adding permissions to a system default role', async () => {
      const role = ctx.roles.find((r) => r.systemDefault);
      const res = await request(ctx.app)
        .post(`/rbac/roles/${role.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(newPermissions);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'SYSTEM_DEFAULT_ROLE',
        message: 'Cannot add permission to system default role.',
      });

      const dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      // No new permissions added
      expect(dbRole.permissions).to.be.length(role.permissions.length);
    });
    it('should return an HTTP 404 when role does not exist', async () => {
      const id = ctx.roles.length + 2;
      const res = await request(ctx.app)
        .post(`/rbac/roles/${id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(newPermissions);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'ROLE_NOT_FOUND',
        message: 'Role not found.',
      });
    });
    it('should return an HTTP 403 if no permissions', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${newRole.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(newPermissions);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return an HTTP 403 ROLE_ESCALATION when adding permissions the requester does not hold', async () => {
      const editorRole = await Role.save({ name: 'Limited permission editors', systemDefault: false });
      await Permission.save([
        { roleId: editorRole.id, entity: 'Permission', action: 'create', relation: 'all', attributes: ['*'] },
        { roleId: editorRole.id, entity: 'User', action: 'get', relation: 'all', attributes: ['*'] },
      ]);
      const tokenHandler = new TokenHandler({
        algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
      });
      const editorToken = await tokenHandler.signToken({
        user: ctx.localUser, roles: [editorRole.name], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
      }, 'nonce-editor');

      try {
        const denied = await request(ctx.app)
          .post(`/rbac/roles/${newRole.id}/permissions`)
          .set('Authorization', `Bearer ${editorToken}`)
          .send([{ entity: 'Transfer', action: 'create', relation: 'all', attributes: ['*'] }]);

        expect(denied.status).to.equal(403);
        expect(denied.body.code).to.equal('ROLE_ESCALATION');
        const dbRoleAfterDenied = await Role.findOne({ where: { id: newRole.id }, relations: { permissions: true } });
        expect(dbRoleAfterDenied.permissions).to.have.lengthOf(0);

        const allowed = await request(ctx.app)
          .post(`/rbac/roles/${newRole.id}/permissions`)
          .set('Authorization', `Bearer ${editorToken}`)
          .send([{ entity: 'User', action: 'get', relation: 'own', attributes: ['email'] }]);

        expect(allowed.status).to.equal(201);
        const dbRoleAfterAllowed = await Role.findOne({ where: { id: newRole.id }, relations: { permissions: true } });
        expect(dbRoleAfterAllowed.permissions).to.have.lengthOf(1);
      } finally {
        await Role.remove(editorRole);
      }
    });
  });

  describe('DELETE /rbac/roles/{id}/permissions/{entity}/{action}/{relation}', () => {
    let newRole: Role;
    let newPermissions: Permission[];

    beforeEach(async () => {
      newRole = await Role.save({ name: '39th board' });
      newPermissions = await Permission.save([{
        role: newRole,
        roleId: newRole.id,
        entity: 'Bier',
        action: 'drink',
        relation: 'all',
        attributes: ['*'],
      }, {
        role: newRole,
        roleId: newRole.id,
        entity: 'Bier',
        action: 'drink',
        relation: 'own',
        attributes: ['Vaasje', 'Fluitje'],
      }, {
        role: newRole,
        roleId: newRole.id,
        entity: 'Ketel 1',
        action: 'drink',
        relation: 'all',
        attributes: ['*'],
      }]);
      expect(newRole.systemDefault).to.be.false;
    });

    afterEach(async () => {
      if (!newRole) return;

      await Role.remove(newRole);
    });
    it('should return an HTTP 204 and correctly delete single permission', async () => {
      const perm = newPermissions[0];
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${newRole.id}/permissions/${perm.entity}/${perm.action}/${perm.relation}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbPermission = await Permission.findOne({ where: {
        roleId: perm.roleId,
        entity: perm.entity,
        action: perm.action,
        relation: perm.relation,
      } });
      expect(dbPermission).to.be.null;
    });
    it('should return an HTTP 400 when deleting permission from system default role', async () => {
      const role = ctx.roles.find((r) => r.systemDefault);
      const perm = role.permissions[0];
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${role.id}/permissions/${perm.entity}/${perm.action}/${perm.relation}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'SYSTEM_DEFAULT_ROLE',
        message: 'Cannot delete permission from system default role.',
      });

      const dbRole = await Role.findOne({ where: { id: role.id }, relations: { permissions: true } });
      expect(dbRole.permissions).to.be.length(role.permissions.length);
    });
    it('should return an HTTP 404 when role does not exist', async () => {
      const id = ctx.roles.length + 2;
      const perm = newPermissions[0];
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${id}/permissions/${perm.entity}/${perm.action}/${perm.relation}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'ROLE_NOT_FOUND',
        message: 'Role not found.',
      });
    });
    it('should return an HTTP 404 when permission does not exist', async () => {
      const perm = newPermissions[0];
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${newRole.id}/permissions/Aquarius/${perm.action}/${perm.relation}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'PERMISSION_NOT_FOUND',
        message: 'Permission not found.',
      });

      const dbRole = await Role.findOne({ where: { id: newRole.id }, relations: { permissions: true } });
      expect(dbRole.permissions).to.be.length(newPermissions.length);
    });
  });
  describe('role name validation', () => {
    afterEach(async () => {
      await Role.delete({ name: In(['Trimmed role', 'Case role']) });
    });

    it('should trim the role name', async () => {
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: '  Trimmed role  ' });
      expect(res.status).to.equal(201);
      expect((res.body as RoleResponse).name).to.equal('Trimmed role');
    });
    it('should refuse a blank name with INVALID_ROLE_NAME', async () => {
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: '   ' });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_ROLE_NAME');
    });
    it('should refuse a name longer than the column with INVALID_ROLE_NAME', async () => {
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'a'.repeat(256) });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_ROLE_NAME');
    });
    it('should refuse a name that differs from an existing one only in case with DUPLICATE_ROLE_NAME', async () => {
      await Role.save({ name: 'Case role' });
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'CASE ROLE' });
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('DUPLICATE_ROLE_NAME');
    });
    it('should refuse the name of a system default role with RESERVED_ROLE_NAME', async () => {
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'super admin' });
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('RESERVED_ROLE_NAME');
    });
    it('should let a role keep its own name on update', async () => {
      const role = await Role.save({ name: 'Case role' });
      const res = await request(ctx.app)
        .put(`/rbac/roles/${role.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'Case role' });
      expect(res.status).to.equal(200);
    });
    it('should record the creation in the audit log', async () => {
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'Trimmed role' });
      expect(res.status).to.equal(201);
      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.ROLE_CREATE, entityId: String(res.body.id) },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.ROLE);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({ name: 'Trimmed role' });
    });
  });

  describe('permission keys', () => {
    let role: Role;

    beforeEach(async () => {
      role = await Role.save({ name: 'Permission key role' });
      await Permission.save({ roleId: role.id, entity: 'Product', action: 'get', relation: 'all', attributes: ['name'] });
    });
    afterEach(async () => {
      await Role.remove(role);
    });

    it('should refuse a permission with an existing key and other attributes, and keep the existing one', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${role.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([{ entity: 'Product', action: 'get', relation: 'all', attributes: ['*'] }]);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('DUPLICATE_PERMISSIONS');

      const permission = await Permission.findOne({ where: { roleId: role.id, entity: 'Product', action: 'get', relation: 'all' } });
      expect(permission.attributes).to.deep.equal(['name']);
    });
    it('should refuse attributes that do not fit their column with INVALID_PERMISSION', async () => {
      const attributes = Array.from({ length: 30 }, (_, i) => `attribute${i}`);
      const res = await request(ctx.app)
        .post(`/rbac/roles/${role.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([{ entity: 'User', action: 'get', relation: 'all', attributes }]);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_PERMISSION');
    });
    it('should refuse an empty attribute with INVALID_PERMISSION', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${role.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([{ entity: 'User', action: 'get', relation: 'all', attributes: [' '] }]);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_PERMISSION');
    });
    it('should refuse a permission key differing only in case with DUPLICATE_PERMISSIONS', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${role.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([{ entity: 'product', action: 'GET', relation: 'all', attributes: ['*'] }]);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('DUPLICATE_PERMISSIONS');
    });
    it('should refuse null permission entries with 400 INVALID_PERMISSION', async () => {
      const res = await request(ctx.app)
        .post(`/rbac/roles/${role.id}/permissions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send([null]);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_PERMISSION');
    });
  });

  describe('role management lockout', () => {
    const managementRules = ['Role:create', 'Role:update', 'Role:delete', 'Permission:create',
      'Permission:delete', 'Roles:create', 'Roles:delete'].map((key) => {
      const [entity, action] = key.split(':');
      return { entity, action, relation: 'all', attributes: ['*'] };
    });
    let managers: Role;

    beforeEach(async () => {
      managers = await Role.save({ name: 'Role managers' });
      await Permission.save(managementRules.map((r) => Object.assign(new Permission(), { ...r, roleId: managers.id })));
      await AssignedRole.save({ roleId: managers.id, userId: ctx.localUser.id });
    });
    afterEach(async () => {
      await Role.delete({ name: In(['Role managers', 'Other managers']) });
    });

    it('should refuse to delete the last custom role that lets someone manage roles', async () => {
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${managers.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('ROLE_MANAGEMENT_LOCKOUT');
      expect(await Role.findOne({ where: { id: managers.id } })).to.not.be.null;
    });
    it('should refuse to delete the last grant of one role management permission', async () => {
      const res = await request(ctx.app)
        .delete(`/rbac/roles/${managers.id}/permissions/Roles/create/all`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('ROLE_MANAGEMENT_LOCKOUT');
    });
    it('should delete the role when another custom role still lets someone manage roles', async () => {
      const other = await Role.save({ name: 'Other managers' });
      await Permission.save(managementRules.map((r) => Object.assign(new Permission(), { ...r, roleId: other.id })));
      await AssignedRole.save({ roleId: other.id, userId: ctx.adminUser.id });

      const res = await request(ctx.app)
        .delete(`/rbac/roles/${managers.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
    });
    it('should not count a deleted user as someone who can manage roles', async () => {
      const other = await Role.save({ name: 'Other managers' });
      await Permission.save(managementRules.map((r) => Object.assign(new Permission(), { ...r, roleId: other.id })));
      const [deletedUser] = await User.save([{
        firstName: 'Deleted', type: UserType.LOCAL_USER, active: true, deleted: true,
      }]);
      await AssignedRole.save({ roleId: other.id, userId: deletedUser.id });

      try {
        const res = await request(ctx.app)
          .delete(`/rbac/roles/${managers.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
      } finally {
        await User.remove(deletedUser);
      }
    });
    it('should count an inactive LOCAL_USER as someone who can manage roles', async () => {
      const other = await Role.save({ name: 'Other managers' });
      await Permission.save(managementRules.map((r) => Object.assign(new Permission(), { ...r, roleId: other.id })));
      const [inactiveUser] = await User.save([{
        firstName: 'Inactive', type: UserType.LOCAL_USER, active: false, deleted: false,
      }]);
      await AssignedRole.save({ roleId: other.id, userId: inactiveUser.id });

      try {
        const res = await request(ctx.app)
          .delete(`/rbac/roles/${managers.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(204);
        expect(await Role.findOne({ where: { id: managers.id } })).to.be.null;
      } finally {
        await User.remove(inactiveUser);
      }
    });
    it('should not count an inactive LOCAL_ADMIN as someone who can manage roles', async () => {
      const other = await Role.save({ name: 'Other managers' });
      await Permission.save(managementRules.map((r) => Object.assign(new Permission(), { ...r, roleId: other.id })));
      const [inactiveAdmin] = await User.save([{
        firstName: 'Inactive Admin', type: UserType.LOCAL_ADMIN, active: false, deleted: false,
      }]);
      await AssignedRole.save({ roleId: other.id, userId: inactiveAdmin.id });

      try {
        const res = await request(ctx.app)
          .delete(`/rbac/roles/${managers.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('ROLE_MANAGEMENT_LOCKOUT');
      } finally {
        await User.remove(inactiveAdmin);
      }
    });
  });

  describe('validation error response', () => {
    it('should answer a body validation error with code VALIDATION_ERROR', async () => {
      const res = await request(ctx.app)
        .post('/rbac/roles')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({});
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('VALIDATION_ERROR');
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').that.is.not.empty;
    });
  });
});
