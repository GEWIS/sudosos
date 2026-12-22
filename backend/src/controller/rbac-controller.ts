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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import RBACService from '../service/rbac-service';
import { RequestWithToken } from '../middleware/token-middleware';
import { CreatePermissionParams, UpdateRoleRequest, CreatePermissionsRequest } from './request/rbac-request';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { InternalServerErrorResponse, RbacErrorResponse, rbacErrorStatus, sendError } from './response/error-response';
import UserService from '../service/user-service';
import { PERMISSION_VOCABULARY } from '../rbac/permission-vocabulary';
import PermissionVocabularyResponse from './response/rbac/permission-vocabulary-response';
import { isRbacWriteError } from '../errors';
import PermissionResponse from './response/rbac/permission-response';
import { RoleWithPermissionsResponse } from './response/rbac/role-response';
import RoleResponse from './response/rbac/role-response';
import { PaginatedUserResponse } from './response/user-response';
import { Operation } from '../openapi/operation';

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
  }

  /**
   * Answer a rejected RBAC write with its code, or with a 500 for any other error.
   * @param res - the express response.
   * @param error - the caught error.
   * @param logMessage - the log message for an unexpected error.
   * @param logContext - the log context for an unexpected error.
   */
  private handleWriteError(res: Response, error: unknown, logMessage: string, logContext: object = {}): void {
    if (isRbacWriteError(error)) {
      sendError<RbacErrorResponse>(res, rbacErrorStatus(error.code), error.code, error.message);
      return;
    }
    this.logger.error(logMessage, logContext, error);
    sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
  }

  /**
   * Whether the requester may read role definitions: as a role manager (`Role`)
   * or as someone who can see the role assignments of every user (`Roles`).
   * @param req - the request to check.
   */
  private async canGetRoles(req: RequestWithToken): Promise<boolean> {
    const [canGetRole, canGetRoles] = await Promise.all([
      this.roleManager.can(req.token.roles, 'get', 'all', 'Role', ['*']),
      this.roleManager.can(req.token.roles, 'get', 'all', 'Roles', ['*']),
    ]);
    return canGetRole || canGetRoles;
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/vocabulary': {
        GET: {
          policy: async (req) => this.canGetRoles(req),
          handler: this.getPermissionVocabulary.bind(this),
        },
      },
      '/roles': {
        GET: {
          policy: async (req) => this.canGetRoles(req),
          handler: this.getAllRoles.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Role', ['*']),
          handler: this.createRole.bind(this),
          body: { schema: UpdateRoleRequest },
        },
      },
      '/roles/:id(\\d+)': {
        GET: {
          policy: async (req) => this.canGetRoles(req),
          handler: this.getSingleRole.bind(this),
        },
        PUT: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Role', ['*']),
          handler: this.updateRole.bind(this),
          body: { schema: UpdateRoleRequest },
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Role', ['*']),
          handler: this.deleteRole.bind(this),
        },
      },
      '/roles/:id(\\d+)/users': {
        GET: {
          policy: async (req) => this.canGetRoles(req),
          handler: this.getRoleUsers.bind(this),
        },
      },
      '/roles/:id(\\d+)/permissions': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Permission', ['*']),
          handler: this.addPermissions.bind(this),
          body: { schema: CreatePermissionsRequest },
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

  @Operation({
    method: 'get',
    path: '/rbac/roles',
    operationId: 'getAllRoles',
    summary: 'Get all existing roles',
    tag: 'rbac',
    responses: {
      200: [z.array(RoleResponse), 'All existing roles'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllRoles(req: RequestWithToken, res: Response<RoleResponse[]>): Promise<void> {
    this.logger.trace('rbac.list_roles');

    // handle request
    try {
      const [roles] = await new RBACService().getRoles();

      // Map every role to response
      const responses = roles.map((r) => RBACService.asRoleResponse(r));
      res.json(responses);
    } catch (error) {
      this.logger.error('rbac.list_roles.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/rbac/vocabulary',
    operationId: 'getPermissionVocabulary',
    summary: 'Get every resource and action pair that permissions are checked for',
    tag: 'rbac',
    responses: {
      200: [z.array(PermissionVocabularyResponse), 'The permission vocabulary, sorted by entity and action'],
    },
  })
  public async getPermissionVocabulary(req: RequestWithToken, res: Response<PermissionVocabularyResponse[]>): Promise<void> {
    this.logger.trace('rbac.get_vocabulary');

    const responses: PermissionVocabularyResponse[] = PERMISSION_VOCABULARY.map((e) => ({
      entity: e.entity,
      action: e.action,
      relations: [...e.relations],
      attributes: [...e.attributes],
    }));
    res.json(responses);
  }

  @Operation({
    method: 'get',
    path: '/rbac/roles/{id}',
    operationId: 'getSingleRole',
    summary: 'Get a single existing role with its permissions',
    tag: 'rbac',
    params: {
      id: z.int().meta({ description: 'The ID of the role that should be returned' }),
    },
    responses: {
      200: [RoleWithPermissionsResponse, 'Role with its permissions'],
      404: [RbacErrorResponse, 'Role not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleRole(req: RequestWithToken, res: Response<RoleWithPermissionsResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('rbac.get_role', { id });

    try {
      const roleId = Number(id);
      const [[role]] = await new RBACService().getRoles({ roleId, returnPermissions: true });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }

      res.json(RBACService.asRoleWithPermissionsResponse(role));
    } catch (error) {
      this.logger.error('rbac.get_role.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/rbac/roles/{id}/users',
    operationId: 'getRoleUsers',
    summary: 'Get all users linked to a specific role',
    tag: 'rbac',
    params: {
      id: z.int().meta({ description: 'The ID of the role that the users are linked to' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many users the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many users should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedUserResponse, 'A list of all users linked to this role'],
      404: [RbacErrorResponse, 'Role not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getRoleUsers(req: RequestWithToken, res: Response<PaginatedUserResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('rbac.get_role_users', { id });

    try {
      const roleId = Number(id);

      const [[role]] = await new RBACService().getRoles({ roleId });
      if (!role) {
        sendError<RbacErrorResponse>(res, 404, 'ROLE_NOT_FOUND', 'Role not found.');
        return;
      }

      const pagination = parseRequestPagination(req);
      const [users, count] = await new RBACService().getRoleUsers(roleId, pagination);
      const records = users.map((u) => UserService.asUserResponse(u, true));
      if (!await this.roleManager.can(req.token.roles, 'get', 'all', 'User', ['email'])) {
        records.forEach((u) => { u.email = undefined; });
      }
      res.json(toResponse(records, count, pagination));
    } catch (error) {
      this.logger.error('rbac.get_role_users.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/rbac/roles',
    operationId: 'createRole',
    summary: 'Create a new role',
    tag: 'rbac',
    body: { schema: UpdateRoleRequest, description: 'The role which should be created' },
    responses: {
      201: [RoleWithPermissionsResponse, 'The created role'],
      400: [RbacErrorResponse, 'Validation error, or the name is invalid (`INVALID_ROLE_NAME`)'],
      409: [RbacErrorResponse, 'The name is taken or reserved (`DUPLICATE_ROLE_NAME`, `RESERVED_ROLE_NAME`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createRole(req: RequestWithToken, res: Response<RoleWithPermissionsResponse>): Promise<void> {
    const { body } = req;
    this.logger.trace('rbac.create_role');

    try {
      const request = { ...body } as UpdateRoleRequest;
      const role = await new RBACService().createRole(request, req.token.user);
      res.status(201).json(RBACService.asRoleWithPermissionsResponse(role));
    } catch (error) {
      this.handleWriteError(res, error, 'rbac.create_role.failed');
    }
  }

  @Operation({
    method: 'put',
    path: '/rbac/roles/{id}',
    operationId: 'updateRole',
    summary: 'Update an existing role',
    tag: 'rbac',
    params: {
      id: z.int().meta({ description: 'The ID of the role which should be updated' }),
    },
    body: { schema: UpdateRoleRequest, description: 'The role which should be updated' },
    responses: {
      200: [RoleWithPermissionsResponse, 'The updated role'],
      400: [RbacErrorResponse, 'Validation error, a system default role, or the name is invalid (`SYSTEM_DEFAULT_ROLE`, `INVALID_ROLE_NAME`)'],
      404: [RbacErrorResponse, 'Role not found error'],
      409: [RbacErrorResponse, 'The name is taken or reserved (`DUPLICATE_ROLE_NAME`, `RESERVED_ROLE_NAME`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateRole(req: RequestWithToken, res: Response<RoleWithPermissionsResponse>): Promise<void> {
    const { id } = req.params;
    const { body } = req;
    this.logger.trace('rbac.update_role', { id });

    try {
      const request = { ...body } as UpdateRoleRequest;
      const role = await new RBACService().updateRole(Number(id), request, req.token.user);
      res.json(RBACService.asRoleWithPermissionsResponse(role));
    } catch (error) {
      this.handleWriteError(res, error, 'rbac.update_role.failed', { id });
    }
  }

  @Operation({
    method: 'delete',
    path: '/rbac/roles/{id}',
    operationId: 'deleteRole',
    summary: 'Delete an existing role',
    tag: 'rbac',
    params: {
      id: z.int().meta({ description: 'The ID of the role which should be deleted' }),
    },
    responses: {
      204: 'Success',
      400: [RbacErrorResponse, 'Cannot delete a system default role'],
      404: [RbacErrorResponse, 'Role not found error'],
      409: [RbacErrorResponse, 'Deleting the role would leave nobody able to manage roles'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteRole(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('rbac.delete_role', { id });

    try {
      await new RBACService().removeRole(Number(id), req.token.user);
      res.status(204).send();
    } catch (error) {
      this.handleWriteError(res, error, 'rbac.delete_role.failed', { id });
    }
  }

  @Operation({
    method: 'post',
    path: '/rbac/roles/{id}/permissions',
    operationId: 'addPermissions',
    summary: 'Add new permissions to an existing role. A permission is identified by its entity, action and relation; adding one that the role already has is refused, never merged. Only permissions the requester already has may be added.',
    tag: 'rbac',
    params: {
      id: z.int().meta({ description: 'The ID of the role which should get the new permissions' }),
    },
    body: { schema: CreatePermissionsRequest, description: 'The permissions that need to be added' },
    responses: {
      201: [z.array(PermissionResponse), 'The created permissions'],
      400: [RbacErrorResponse, 'Validation error, a system default role, or an invalid or unknown (`SYSTEM_DEFAULT_ROLE`, `INVALID_PERMISSION`, `UNKNOWN_PERMISSION`) permission'],
      403: [RbacErrorResponse, 'One or more permissions exceed what the requester holds (`ROLE_ESCALATION`)'],
      404: [RbacErrorResponse, 'Role not found error (`ROLE_NOT_FOUND`)'],
      409: [RbacErrorResponse, 'One or more permissions already exist or are duplicates (`DUPLICATE_PERMISSIONS`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async addPermissions(req: RequestWithToken, res: Response<PermissionResponse[]>): Promise<void> {
    const { id } = req.params;
    const { body } = req;
    this.logger.trace('rbac.add_permissions', { id });

    try {
      const params: CreatePermissionParams[] = Array.isArray(body) ? [...body] : body;
      const permissions = await new RBACService().addPermissions(
        Number(id), params, req.token.user, this.roleManager, req.token.roles,
      );
      res.status(201).json(RBACService.asPermissionResponse(permissions));
    } catch (error) {
      this.handleWriteError(res, error, 'rbac.add_permissions.failed', { id });
    }
  }

  @Operation({
    method: 'delete',
    path: '/rbac/roles/{id}/permissions/{entity}/{action}/{relation}',
    operationId: 'deletePermission',
    summary: 'Delete a permission from an existing role',
    tag: 'rbac',
    params: {
      id: z.int().meta({ description: 'The ID of the role' }),
      entity: z.string().meta({ description: 'The entity of the permission' }),
      action: z.string().meta({ description: 'The action of the permission' }),
      relation: z.string().meta({ description: 'The relation of the permission' }),
    },
    responses: {
      204: 'Success',
      400: [RbacErrorResponse, 'Cannot delete permission from system default role'],
      404: [RbacErrorResponse, 'Role or permission not found error'],
      409: [RbacErrorResponse, 'Deleting the permission would leave nobody able to manage roles'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deletePermission(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id, action, entity, relation } = req.params;
    this.logger.trace('rbac.delete_permission', { id, action, relation, entity });

    try {
      await new RBACService().removePermission(Number(id), { entity, action, relation }, req.token.user);
      res.status(204).send();
    } catch (error) {
      this.handleWriteError(res, error, 'rbac.delete_permission.failed', { id, action, relation, entity });
    }
  }
}
