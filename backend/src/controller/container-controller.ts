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
 * This is the module page of container-controller.
 *
 * @module catalogue/containers
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ContainerService, { parseGetContainerFilters } from '../service/container-service';
import ContainerRevision from '../entity/container/container-revision';
import Container from '../entity/container/container';
import { asNumber } from '../helpers/validators';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { baseContainerRequestSpec, createContainerRequestSpec } from './request/validators/container-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import {
  CreateContainerParams,
  CreateContainerRequest,
  UpdateContainerParams,
  UpdateContainerRequest,
} from './request/container-request';
import userTokenInOrgan from '../helpers/token-helper';
import { getRequestBody } from '../helpers/request-body';
import { ContainerErrorResponse, InternalServerErrorResponse, sendError } from './response/error-response';
import User from '../entity/user/user';
import UserService from '../service/user-service';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { AppDataSource } from '../database/app-data-source';
import { InvariantViolationError } from '../errors';

/**
 * The fields of a container revision recorded in the audit log when a container is updated.
 * @param revision - the revision, with its container and products loaded.
 */
function auditedContainerFields(revision: ContainerRevision | null): Record<string, unknown> {
  if (!revision) return {};
  return {
    revision: revision.revision,
    name: revision.name,
    public: revision.container?.public,
    products: (revision.products ?? []).map((p) => p.productId).sort((a, b) => a - b),
  };
}

/**
 * Controller for managing all routes related to the `container` entity.
 */
export default class ContainerController extends BaseController {
  private logger: Logger = log4js.getLogger('ContainerController');

  /**
   * Creates a new product controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register('CreateContainerRequest', createContainerRequestSpec);
    globalAsyncValidatorRegistry.register('UpdateContainerRequest', baseContainerRequestSpec);
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Container', ['*']),
          handler: this.getAllContainers.bind(this),
        },
        POST: {
          body: { modelName: 'CreateContainerRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', await ContainerController.postRelation(req), 'Container', ['*']),
          handler: this.createContainer.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await ContainerController.getRelation(req), 'Container', ['*']),
          handler: this.getSingleContainer.bind(this),
        },
        PATCH: {
          body: { modelName: 'UpdateContainerRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await ContainerController.mutateRelation(req), 'Container', ['*']),
          handler: this.updateContainer.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', await ContainerController.mutateRelation(req), 'Container', ['*']),
          handler: this.deleteContainer.bind(this),
        },
      },
      '/:id(\\d+)/products': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await ContainerController.getRelation(req), 'Container', ['*']),
          handler: this.getProductsContainer.bind(this),
        },
      },
      '/public': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'public', 'Container', ['*']),
          handler: this.getPublicContainers.bind(this),
        },
      },
    };
  }

  /**
   * GET /containers
   * @summary Returns all existing containers
   * @operationId getAllContainers
   * @tags containers - Operations of container controller
   * @security JWT
   * @param {integer} take.query - How many containers the endpoint should return
   * @param {integer} skip.query - How many containers should be skipped (for pagination)
   * @param {integer} ownerId.query - Filter by container owner ID
   * @param {string} containerName.query - Filter by partial match on container name
   * @param {boolean} public.query - Filter by public visibility
   * @return {PaginatedContainerResponse} 200 - All existing containers
   * @return {ContainerErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllContainers(req: RequestWithToken, res: Response): Promise<void> {
    let filters;
    let take;
    let skip;
    try {
      filters = parseGetContainerFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<ContainerErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    this.logger.trace('container.list', { filters });

    // Handle request
    try {
      const [revisions, count] = await new ContainerService().getContainers(
        filters, { take, skip },
      );
      const records = revisions.map((r) => ContainerService.revisionToResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('container.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /containers/{id}
   * @summary Returns the requested container
   * @operationId getSingleContainer
   * @tags containers - Operations of container controller
   * @param {integer} id.path.required - The id of the container which should be returned
   * @security JWT
   * @return {ContainerWithProductsResponse} 200 - The requested container
   * @return {ContainerErrorResponse} 404 - Not found error
   * @return {PolicyErrorResponse} 403 - Incorrect permissions
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleContainer(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('container.get', { id });

    const containerId = parseInt(id, 10);

    // Handle request
    try {
      const [revisions] = await new ContainerService()
        .getContainers({ containerId, returnProducts: true });
      if (!revisions.length) {
        sendError<ContainerErrorResponse>(res, 404, 'CONTAINER_NOT_FOUND', 'Container not found.');
        return;
      }
      res.json(ContainerService.revisionToResponse(revisions[0]));
    } catch (error) {
      this.logger.error('container.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /containers/{id}/products
   * @summary Returns all the products in the container
   * @operationId getProductsContainer
   * @tags containers - Operations of container controller
   * @param {integer} id.path.required - The id of the container which should be returned
   * @security JWT
   * @return {Array.<ProductResponse>} 200 - All products in the container
   * @return {ContainerErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getProductsContainer(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const containerId = parseInt(id, 10);

    this.logger.trace('container.get_products', { id: containerId });

    try {
      // Check if we should return a 404.
      const exist = await ContainerRevision.findOne({ where: { container: { id: containerId } } });
      if (!exist) {
        sendError<ContainerErrorResponse>(res, 404, 'CONTAINER_NOT_FOUND', 'Container not found.');
        return;
      }

      const revision = await new ContainerService().getSingleContainer({ containerId, returnProducts: true });
      const response = revision ? ContainerService.revisionToResponse(revision) : undefined;
      const products = response && 'products' in response ? response.products : [];
      res.json(products);
    } catch (error) {
      this.logger.error('container.get_products.failed', { id: containerId }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /containers
   * @summary Create a new container.
   * @operationId createContainer
   * @tags containers - Operations of container controller
   * @param {CreateContainerRequest} request.body.required -
   *    The container which should be created
   * @security JWT
   * @return {ContainerWithProductsResponse} 201 - The created container entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {ContainerErrorResponse} 404 - Owner not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createContainer(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateContainerRequest;
    this.logger.trace('container.create', { request: body });

    // handle request
    try {
      const request: CreateContainerParams = {
        ...body,
        name: body.name.trim(),
        ownerId: body.ownerId,
      };

      const revision = await AppDataSource.manager.transaction(async (manager) => {
        const created = await new ContainerService(manager).createContainer(request);
        if (!created) return undefined;
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.CONTAINER_CREATE,
          entityType: AuditEntityType.CONTAINER,
          entityId: created.containerId,
          changes: {
            name: request.name,
            public: request.public,
            ownerId: request.ownerId,
            products: auditedContainerFields(created).products,
          },
        });
        return created;
      });
      if (!revision) {
        sendError<ContainerErrorResponse>(res, 404, 'OWNER_NOT_FOUND', 'Container owner not found.');
        return;
      }
      res.status(201).json(ContainerService.revisionToResponse(revision));
    } catch (error) {
      this.logger.error('container.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /containers/public
   * @summary Returns all public container
   * @operationId getPublicContainers
   * @tags containers - Operations of container controller
   * @security JWT
   * @param {integer} take.query - How many containers the endpoint should return
   * @param {integer} skip.query - How many containers should be skipped (for pagination)
   * @param {integer} ownerId.query - Filter by container owner ID
   * @param {string} containerName.query - Filter by partial match on container name
   * @return {PaginatedContainerResponse} 200 - All existing public containers
   * @return {ContainerErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getPublicContainers(req: RequestWithToken, res: Response): Promise<void> {
    let filters;
    let take;
    let skip;
    try {
      filters = {
        ...parseGetContainerFilters(req, { includePublic: false }),
        public: true,
      };
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<ContainerErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    this.logger.trace('container.list_public', { filters });

    // Handle request
    try {
      const [revisions, count] = await new ContainerService().getContainers(
        filters, { take, skip },
      );
      const records = revisions.map((r) => ContainerService.revisionToResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('container.list_public.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /containers/{id}
   * @summary Update an existing container.
   * @operationId updateContainer
   * @tags containers - Operations of container controller
   * @param {integer} id.path.required - The id of the container which should be updated
   * @param {UpdateContainerRequest} request.body.required -
   *    The container which should be updated
   * @security JWT
   * @return {ContainerWithProductsResponse} 200 - The created container entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {ContainerErrorResponse} 404 - Container not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateContainer(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdateContainerRequest;
    const { id } = req.params;
    const containerId = Number.parseInt(id, 10);
    this.logger.trace('container.update', { id, request: body });

    // handle request
    try {
      const request: UpdateContainerParams = {
        ...body,
        name: body.name.trim(),
        id: containerId,
      };

      const revision = await AppDataSource.manager.transaction(async (manager) => {
        const container = await manager.findOne(Container, { where: { id: containerId } });
        if (!container) return undefined;

        const previous = await manager.findOne(ContainerRevision, {
          where: { containerId, revision: container.currentRevision },
          relations: { container: true, products: true },
        });
        const updated = await new ContainerService(manager).updateContainer(request);
        if (!updated) throw new InvariantViolationError('Could not update container.');
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.CONTAINER_UPDATE,
          entityType: AuditEntityType.CONTAINER,
          entityId: containerId,
          changes: AuditService.diff(auditedContainerFields(previous), auditedContainerFields(updated)),
        });
        return updated;
      });
      if (!revision) {
        sendError<ContainerErrorResponse>(res, 404, 'CONTAINER_NOT_FOUND', 'Container not found.');
        return;
      }
      res.json(ContainerService.revisionToResponse(revision));
    } catch (error) {
      this.logger.error('container.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /containers/{id}
   * @summary (Soft) delete the given container. Cannot be undone.
   * @operationId deleteContainer
   * @tags containers - Operations of container controller
   * @param {integer} id.path.required - The id of the container which should be deleted
   * @security JWT
   * @return 204 - Success
   * @return {ContainerErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteContainer(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('container.delete', { id });

    try {
      const containerId = parseInt(id, 10);

      const deleted = await AppDataSource.manager.transaction(async (manager) => {
        const container = await manager.findOne(Container, { where: { id: containerId } });
        if (container == null) return false;

        await new ContainerService(manager).deleteContainer(containerId);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.CONTAINER_DELETE,
          entityType: AuditEntityType.CONTAINER,
          entityId: containerId,
          // A container is soft deleted, so its last revision still says what it was.
          changes: { revision: container.currentRevision },
        });
        return true;
      });
      if (!deleted) {
        sendError<ContainerErrorResponse>(res, 404, 'CONTAINER_NOT_FOUND', 'Container not found.');
        return;
      }
      res.status(204).send();
      return;
    } catch (error) {
      this.logger.error('container.delete.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Function to determine which credentials are needed to create a container
   *          'all' if user is not connected to the target organ
   *          'organ' if user is connected to the target organ via an organ that allows product self-service
   *          'own' if the target organ is the requesting user itself
   * @param req - Request with CreateContainerRequest as body
   * @return whether container is connected to user token
   */
  static async postRelation(req: RequestWithToken): Promise<string> {
    const request = getRequestBody<CreateContainerRequest>(req);
    if (request.ownerId === req.token.user.id) return 'own';
    if (request.ownerId && userTokenInOrgan(req, request.ownerId)) {
      const owner = await User.findOne(UserService.getOptions({ id: request.ownerId }));
      if (owner?.productSelfService) return 'organ';
    }
    return 'all';
  }

  /**
   * Function to determine which credentials are needed to get container
   *          'all' if user is not connected to container, or the container does not exist
   *          'organ' if user is a member of the organ that owns the container
   *          'own' if user owns the container
   *          'public' if the container is public
   * @param req
   * @return whether container is connected to used token
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const containerId = asNumber(req.params.id);
    const container: Container = await Container.findOne({ where: { id: containerId }, relations: {
      owner: true,
    } });

    if (!container) return 'all';
    if (userTokenInOrgan(req, container.owner.id)) return 'organ';

    const containerVisibility = await ContainerService.canViewContainer(
      req.token.user.id, container,
    );
    if (containerVisibility.own) return 'own';
    if (containerVisibility.public) return 'public';
    return 'all';
  }

  /**
   * Function to determine which credentials are needed to update or delete container
   *          'all' if user is not connected to container
   *          'organ' if user is connected to container via an organ that allows product self-service,
   *                  or if the container does not exist (or is soft deleted), so the handler can return 404
   *          'own' if user owns the container
   * Unlike {@link getRelation}, this never returns 'public': being public only grants read access.
   * @param req
   * @return whether container is connected to used token
   */
  static async mutateRelation(req: RequestWithToken): Promise<string> {
    const containerId = asNumber(req.params.id);
    const container: Container = await Container.findOne({ where: { id: containerId }, relations: {
      owner: true,
    } });

    // Nothing to protect: let anyone with organ-level rights through, so they get a 404 instead of a 403.
    if (!container) return 'organ';
    if (container.owner.id === req.token.user.id) return 'own';
    if (userTokenInOrgan(req, container.owner.id) && container.owner.productSelfService) return 'organ';
    return 'all';
  }
}
