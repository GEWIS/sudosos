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

/**
 * This is the module page of rbac-controller.
 *
 * @module rbac
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import RBACService from '../service/rbac-service';
import { RequestWithToken } from '../middleware/token-middleware';
import { CreatePermissionParams, UpdateRoleRequest } from './request/rbac-request';
import { createPermissionsRequestSpecFactory, updateRoleRequestSpecFactory } from './request/validators/rbac-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import Permission from '../entity/rbac/permission';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { InternalServerErrorResponse, RbacErrorResponse, sendError } from './response/error-response';
import { asUserResponse } from '../service/user-service';

/**
 * Controller for the `rbac` module. Read/write surface for {@link rbac!Role | Role} records
 * and their {@link rbac!Permission | Permission} rows; assigning a role to a specific user
 * happens through {@link rbac!AssignedRole | AssignedRole} writes elsewhere or falls out of
 * the `UserType` -> `RoleUserType` mapping. See the {@link rbac | module page} for the
 * permission tuple, dev-mode bypass, and the list of production roles.
 */
export default class RbacController extends BaseController {
  private logger: Logger = log4js.getLogger('RbacController');

  /**
   * Creates a new rbac controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register('UpdateRoleRequest', updateRoleRequestSpecFactory);
    globalAsyncValidatorRegistry.register('CreatePermissionsRequest', createPermissionsRequestSpecFactory);
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/roles': {
        GET: {
          policy: async () => true,
          handler: this.getAllRoles.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Role', ['*']),
          handler: this.createRole.bind(this),
          body: { modelName: 'UpdateRoleRequest' },
        },
      },
      '/roles/:id(\\d+)': {
        GET: {
          policy: async () => true,
          handler: this.getSingleRole.bind(this),
        },
        PATCH: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Role', ['*']),
          handler: this.updateRole.bind(this),
          body: { modelName: 'UpdateRoleRequest' },
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Role', ['*']),
          handler: this.deleteRole.bind(this),
        },
      },
      '/roles/:id(\\d+)/users': {
        GET: {
          policy: async (req) => {
            const [canGetRole, canGetRoles] = await Promise.all([
              this.roleManager.can(req.token.roles, 'get', 'all', 'Role', ['*']),
              this.roleManager.can(req.token.roles, 'get', 'all', 'Roles', ['*']),
            ]);
            return canGetRole || canGetRoles;
          },
          handler: this.getRoleUsers.bind(this),
        },
      },
      '/roles/:id(\\d+)/permissions': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Permission', ['*']),
          handler: this.addPermissions.bind(this),
          body: { modelName: 'CreatePermissionsRequest' },
        },
      },
      '/roles/:id(\\d+)/permissions/:entity/:action/:relation': {
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Permission', ['*']),
          handler: this.deletePermission.bind(this),
        },
      },
    };
  }

  /**
   * GET /rbac/roles
   * @summary Get all existing roles
   * @operationId getAllRoles
   * @tags rbac - Operations of rbac controller
   * @security JWT
   * @return {Array.<RoleResponse>} 200 - All existing roles
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllRoles(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('rbac.list_roles');

    // handle request
    try {
      const [roles] = await RBACService.getRoles();

      // Map every role to response
      const responses = roles.map((r) => RBACService.asRoleResponse(r));
      res.json(responses);
    } catch (error) {
      this.logger.error('rbac.list_roles.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /rbac/roles/{id}
   * @summary Get a single existing role with its permissions
   * @operationId getSingleRole
   * @tags rbac - Operations of the rbac controller
   * @param {integer} id.path.required - The ID of the role that should be returned
   * @security JWT
   * @return {RoleWithPermissionsResponse} 200 - Role with its permissions
   * @return {RbacErrorResponse} 404 - Role not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleRole(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('rbac.get_role', { id });

    try {
      const roleId = Number(id);
      const [[role]] = await RBACService.getRoles({ roleId, returnPermissions: true });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }

      res.json(RBACService.asRoleResponse(role));
    } catch (error) {
      this.logger.error('rbac.get_role.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /rbac/roles/{id}/users
   * @summary Get all users linked to a specific role
   * @operationId getRoleUsers
   * @tags rbac - Operations of the rbac controller
   * @param {integer} id.path.required - The ID of the role that the users are linked to
   * @param {integer} take.query - How many users the endpoint should return
   * @param {integer} skip.query - How many users should be skipped (for pagination)
   * @security JWT
   * @return {PaginatedUserResponse} 200 - A list of all users linked to this role
   * @return {RbacErrorResponse} 404 - Role not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getRoleUsers(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('rbac.get_role_users', { id });

    try {
      const roleId = Number(id);

      const [[role]] = await RBACService.getRoles({ roleId });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }

      const pagination = parseRequestPagination(req);
      const [users, count] = await RBACService.getRoleUsers(roleId, pagination);
      const records = users.map((u) => asUserResponse(u, true));
      if (!await this.roleManager.can(req.token.roles, 'get', 'all', 'User', ['email'])) {
        records.forEach((u) => { u.email = undefined; });
      }
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('rbac.get_role_users.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /rbac/roles
   * @summary Create a new role
   * @operationId createRole
   * @tags rbac - Operations of the rbac controller
   * @param {UpdateRoleRequest} request.body.required - The role which should be created
   * @security JWT
   * @return {RoleResponse} 200 - The created role
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createRole(req: RequestWithToken, res: Response): Promise<void> {
    const { body } = req;
    this.logger.trace('rbac.create_role');

    try {
      const request = { ...body } as UpdateRoleRequest;

      const role = await RBACService.createRole(request);
      const response = RBACService.asRoleResponse(role);
      res.json(response);
    } catch (error) {
      this.logger.error('rbac.create_role.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /rbac/roles/{id}
   * @summary Update an existing role
   * @operationId updateRole
   * @tags rbac - Operations of the rbac controller
   * @param {integer} id.path.required - The ID of the role which should be updated
   * @param {UpdateRoleRequest} request.body.required - The role which should be updated
   * @security JWT
   * @return {RoleResponse} 200 - The created role
   * @return {RbacErrorResponse} 400 - Validation error
   * @return {RbacErrorResponse} 404 - Role not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateRole(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const { body } = req;
    this.logger.trace('rbac.update_role', { id });

    try {
      const roleId = Number(id);
      const request = { ...body } as UpdateRoleRequest;

      let [[role]] = await RBACService.getRoles({ roleId }, { take: 1 });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }
      if (role.systemDefault) {
        sendError<RbacErrorResponse>(res, 400, 'SYSTEM_DEFAULT_ROLE', 'Cannot update system default role.');
        return;
      }

      role = await RBACService.updateRole(roleId, request);
      const response = RBACService.asRoleResponse(role);
      res.json(response);
    } catch (error) {
      this.logger.error('rbac.update_role.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /rbac/roles/{id}
   * @summary Delete an existing role
   * @operationId deleteRole
   * @tags rbac - Operations of the rbac controller
   * @param {integer} id.path.required - The ID of the role which should be deleted
   * @security JWT
   * @return {string} 204 - Success
   * @return {RbacErrorResponse} 400 - Validation error
   * @return {RbacErrorResponse} 404 - Role not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteRole(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('rbac.delete_role', { id });

    try {
      const roleId = Number(id);

      let [[role]] = await RBACService.getRoles({ roleId }, { take: 1 });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }
      if (role.systemDefault) {
        sendError<RbacErrorResponse>(res, 400, 'SYSTEM_DEFAULT_ROLE', 'Cannot delete system default role.');
        return;
      }

      await RBACService.removeRole(roleId);
      res.status(204).json();
    } catch (error) {
      this.logger.error('rbac.delete_role.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /rbac/roles/{id}/permissions
   * @summary Add new permissions to an existing role
   * @operationId addPermissions
   * @security JWT
   * @tags rbac - Operations of the rbac controller
   * @param {integer} id.path.required - The ID of the role which should get the new permissions
   * @param {Array.<CreatePermissionParams>} request.body.required - The permissions that need to be added
   * @return {Array.<PermissionResponse>} 200 - The created permissions
   * @return {RbacErrorResponse} 400 - Validation error
   * @return {RbacErrorResponse} 404 - Role not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async addPermissions(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const { body } = req;
    this.logger.trace('rbac.add_permissions', { id });

    try {
      const roleId = Number(id);

      let [[role]] = await RBACService.getRoles({ roleId, returnPermissions: true }, { take: 1 });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }
      if (role.systemDefault) {
        sendError<RbacErrorResponse>(res, 400, 'SYSTEM_DEFAULT_ROLE', 'Cannot add permission to system default role.');
        return;
      }

      const params: CreatePermissionParams[] = [...body];

      // Check for duplicates in the request body / existing permissions
      const invalidPermissions = params.filter((p, index) => {
        const existingMatch = RBACService.findPermission(role.permissions, p);
        if (existingMatch) return true;
        const bodyWithoutCurrentPermission = [...params];
        bodyWithoutCurrentPermission.splice(index, 1);
        const bodyMatch = RBACService.findPermission(bodyWithoutCurrentPermission, p);
        return !!bodyMatch;
      });
      if (invalidPermissions.length > 0) {
        sendError<RbacErrorResponse>(res, 400, 'DUPLICATE_PERMISSIONS', `Follow permissions are duplicates. They either already exist as permissions, or are duplicate in the request body: ${JSON.stringify(invalidPermissions)}`);
        return;
      }

      const permissions = await RBACService.addPermissions(roleId, params);
      const response = RBACService.asPermissionResponse(permissions);
      res.json(response);
      return;
    } catch (error) {
      this.logger.error('rbac.add_permissions.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /rbac/roles/{id}/permissions/{entity}/{action}/{relation}
   * @summary Delete a permission from an existing role
   * @operationId deletePermission
   * @security JWT
   * @tags rbac - Operations of the rbac controller
   * @param {integer} id.path.required - The ID of the role
   * @param {string} entity.path.required - The entity of the permission
   * @param {string} action.path.required - The action of the permission
   * @param {string} relation.path.required - The relation of the permission
   * @return {string} 204 - Success
   * @return {RbacErrorResponse} 400 - Cannot delete permission from system default role
   * @return {RbacErrorResponse} 404 - Role or permission not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deletePermission(req: RequestWithToken, res: Response): Promise<void> {
    const { id, action, entity, relation } = req.params;
    this.logger.trace('rbac.delete_permission', { id, action, relation, entity });

    try {
      const roleId = Number(id);

      let [[role]] = await RBACService.getRoles({ roleId }, { take: 1 });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }
      if (role.systemDefault) {
        sendError<RbacErrorResponse>(res, 400, 'SYSTEM_DEFAULT_ROLE', 'Cannot delete permission from system default role.');
        return;
      }

      const permission = await Permission.findOne({ where: { roleId, entity, action, relation } });
      if (!permission) {
        sendError<RbacErrorResponse>(res, 404, 'PERMISSION_NOT_FOUND', 'Permission not found.');
        return;
      }

      await RBACService.removePermission(roleId, { entity, action, relation });
      res.status(204).json();
    } catch (error) {
      this.logger.error('rbac.delete_permission.failed', { id, action, relation, entity }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
