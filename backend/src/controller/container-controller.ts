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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ContainerService from '../service/container-service';
import { parseGetContainerFilters } from './request/filters/container-filters';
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
import { ContainerErrorResponse, InternalServerErrorResponse, sendError, PolicyErrorResponse } from './response/error-response';
import UserService from '../service/user-service';
import ProductService from '../service/product-service';
import { NotFoundError } from '../errors';
import { ContainerWithProductsResponse, PaginatedContainerResponse } from './response/container-response';
import { PaginatedProductResponse } from './response/product-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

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
    globalAsyncValidatorRegistry.register(CreateContainerRequest, createContainerRequestSpec);
    globalAsyncValidatorRegistry.register(UpdateContainerRequest, baseContainerRequestSpec);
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
          body: { schema: CreateContainerRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', await ContainerController.postRelation(req), 'Container', ['*']),
          handler: this.createContainer.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await ContainerController.getRelation(req), 'Container', ['*']),
          handler: this.getSingleContainer.bind(this),
        },
        PUT: {
          body: { schema: UpdateContainerRequest },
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

  @Operation({
    method: 'get',
    path: '/containers',
    operationId: 'getAllContainers',
    summary: 'Returns all existing containers',
    tag: 'containers',
    query: {
      take: z.int().optional().meta({ description: 'How many containers the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many containers should be skipped (for pagination)' }),
      ownerId: z.int().optional().meta({ description: 'Filter by container owner ID' }),
      containerName: z.string().optional().meta({ description: 'Filter by partial match on container name' }),
      public: z.boolean().optional().meta({ description: 'Filter by public visibility' }),
    },
    responses: {
      200: [PaginatedContainerResponse, 'All existing containers'],
      400: [ContainerErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllContainers(req: RequestWithToken, res: Response<PaginatedContainerResponse>): Promise<void> {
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
      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('container.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/containers/{id}',
    operationId: 'getSingleContainer',
    summary: 'Returns the requested container',
    tag: 'containers',
    params: {
      id: z.int().meta({ description: 'The id of the container which should be returned' }),
    },
    responses: {
      200: [ContainerWithProductsResponse, 'The requested container'],
      403: [PolicyErrorResponse, 'Incorrect permissions'],
      404: [ContainerErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleContainer(req: RequestWithToken, res: Response<ContainerWithProductsResponse>): Promise<void> {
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
      res.json(ContainerService.asContainerWithProductsResponse(revisions[0]));
    } catch (error) {
      this.logger.error('container.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/containers/{id}/products',
    operationId: 'getProductsContainer',
    summary: 'Returns all the products in the container',
    tag: 'containers',
    params: {
      id: z.int().meta({ description: 'The id of the container which should be returned' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many products the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many products should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedProductResponse, 'All products in the container'],
      400: [ContainerErrorResponse, 'Validation error (`INVALID_FILTER`)'],
      404: [ContainerErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getProductsContainer(req: RequestWithToken, res: Response<PaginatedProductResponse>): Promise<void> {
    const { id } = req.params;
    const containerId = parseInt(id, 10);

    this.logger.trace('container.get_products', { id: containerId });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<ContainerErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const result = await new ContainerService().getContainerProducts(containerId, { take, skip });
      if (!result) {
        sendError<ContainerErrorResponse>(res, 404, 'CONTAINER_NOT_FOUND', 'Container not found.');
        return;
      }
      const [revisions, count] = result;
      const records = revisions.map((r) => ProductService.asProductResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('container.get_products.failed', { id: containerId }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/containers',
    operationId: 'createContainer',
    summary: 'Create a new container.',
    tag: 'containers',
    body: { schema: CreateContainerRequest, description: 'The container which should be created' },
    responses: {
      201: [ContainerWithProductsResponse, 'The created container entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [ContainerErrorResponse, 'Owner not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createContainer(req: RequestWithToken, res: Response<ContainerWithProductsResponse>): Promise<void> {
    const body = req.body as CreateContainerRequest;
    this.logger.trace('container.create', { request: body });

    // handle request
    try {
      const request: CreateContainerParams = {
        ...body,
        name: body.name.trim(),
        ownerId: body.ownerId,
      };

      const revision = await new ContainerService().createContainer(request, req.token.user);
      if (!revision) {
        sendError<ContainerErrorResponse>(res, 404, 'OWNER_NOT_FOUND', 'Container owner not found.');
        return;
      }
      res.status(201).json(ContainerService.asContainerWithProductsResponse(revision));
    } catch (error) {
      this.logger.error('container.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/containers/public',
    operationId: 'getPublicContainers',
    summary: 'Returns all public container',
    tag: 'containers',
    query: {
      take: z.int().optional().meta({ description: 'How many containers the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many containers should be skipped (for pagination)' }),
      ownerId: z.int().optional().meta({ description: 'Filter by container owner ID' }),
      containerName: z.string().optional().meta({ description: 'Filter by partial match on container name' }),
    },
    responses: {
      200: [PaginatedContainerResponse, 'All existing public containers'],
      400: [ContainerErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getPublicContainers(req: RequestWithToken, res: Response<PaginatedContainerResponse>): Promise<void> {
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
      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('container.list_public.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'put',
    path: '/containers/{id}',
    operationId: 'updateContainer',
    summary: 'Update an existing container.',
    tag: 'containers',
    params: {
      id: z.int().meta({ description: 'The id of the container which should be updated' }),
    },
    body: { schema: UpdateContainerRequest, description: 'The container which should be updated' },
    responses: {
      200: [ContainerWithProductsResponse, 'The created container entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [ContainerErrorResponse, 'Container not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateContainer(req: RequestWithToken, res: Response<ContainerWithProductsResponse>): Promise<void> {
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

      const revision = await new ContainerService().updateContainer(request, req.token.user);
      res.json(ContainerService.asContainerWithProductsResponse(revision));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<ContainerErrorResponse>(res, 404, 'CONTAINER_NOT_FOUND', 'Container not found.');
        return;
      }
      this.logger.error('container.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/containers/{id}',
    operationId: 'deleteContainer',
    summary: '(Soft) delete the given container. Cannot be undone.',
    tag: 'containers',
    params: {
      id: z.int().meta({ description: 'The id of the container which should be deleted' }),
    },
    responses: {
      204: 'Success',
      404: [ContainerErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteContainer(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('container.delete', { id });

    try {
      const containerId = parseInt(id, 10);

      await new ContainerService().deleteContainer(containerId, req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<ContainerErrorResponse>(res, 404, 'CONTAINER_NOT_FOUND', 'Container not found.');
        return;
      }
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
      const owner = await new UserService().getSingleUser(request.ownerId);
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
    const container = containerId === undefined ? null : await new ContainerService().getContainerWithOwner(containerId);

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
    const container = containerId === undefined ? null : await new ContainerService().getContainerWithOwner(containerId);

    // Nothing to protect: let anyone with organ-level rights through, so they get a 404 instead of a 403.
    if (!container) return 'organ';
    if (container.owner.id === req.token.user.id) return 'own';
    if (userTokenInOrgan(req, container.owner.id) && container.owner.productSelfService) return 'organ';
    return 'all';
  }
}
