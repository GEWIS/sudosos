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
 * This is the module page of point-of-sale-controller.
 *
 * @module catalogue/point-of-sale
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import PointOfSaleService, { PointOfSaleParameters } from '../service/point-of-sale-service';
import ContainerService from '../service/container-service';
import { asNumber } from '../helpers/validators';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import {
  CreatePointOfSaleParams,
  CreatePointOfSaleRequest,
  UpdatePointOfSaleParams,
  UpdatePointOfSaleRequest,
} from './request/point-of-sale-request';
import {
  createPointOfSaleRequestSpecFactory,
  updatePointOfSaleRequestSpecFactory,
} from './request/validators/point-of-sale-request-spec';
import { parseGetPointOfSaleFilters } from './request/filters/point-of-sale-filters';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import userTokenInOrgan from '../helpers/token-helper';
import TransactionService from '../service/transaction-service';
import {
  PointOfSaleAssociateResponse,
  PointOfSaleAssociateUsersResponse,
  PointOfSaleWithContainersResponse,
  PaginatedPointOfSaleResponse,
} from './response/point-of-sale-response';
import UserService from '../service/user-service';
import ProductService from '../service/product-service';
import { InternalServerErrorResponse, PointOfSaleErrorResponse, sendError } from './response/error-response';
import { getRequestBody } from '../helpers/request-body';
import { NotFoundError } from '../errors';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import User from '../entity/user/user';
import { PaginatedContainerResponse } from './response/container-response';
import { PaginatedProductResponse } from './response/product-response';
import { PaginatedBaseTransactionResponse } from './response/transaction-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

/**
 * Controller for managing all routes related to the `point of sale` entity.
 */
export default class PointOfSaleController extends BaseController {
  private logger: Logger = log4js.getLogger('PointOfSaleController');

  /**
   * Creates a new point of sale controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    globalAsyncValidatorRegistry.register(
      CreatePointOfSaleRequest,
      createPointOfSaleRequestSpecFactory,
    );
    globalAsyncValidatorRegistry.register(
      UpdatePointOfSaleRequest,
      updatePointOfSaleRequestSpecFactory,
      (req) => ({
        ...(req.body as UpdatePointOfSaleRequest),
        id: parseInt(req.params.id, 10),
      }),
    );
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'PointOfSale', ['*']),
          handler: this.returnAllPointsOfSale.bind(this),
          // The till switcher lists all tills with the signed-in operator's token when authorized.
          restrictions: { lesser: true },
        },
        POST: {
          body: { schema: CreatePointOfSaleRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', PointOfSaleController.postRelation(req), 'PointOfSale', ['*']),
          handler: this.createPointOfSale.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PointOfSaleController.getRelation(req), 'PointOfSale', ['*']),
          handler: this.returnSinglePointOfSale.bind(this),
        },
        PATCH: {
          body: { schema: UpdatePointOfSaleRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await PointOfSaleController.mutateRelation(req), 'PointOfSale', ['*']),
          handler: this.updatePointOfSale.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', await PointOfSaleController.mutateRelation(req), 'PointOfSale', ['*']),
          handler: this.deletePointOfSale.bind(this),
        },
      },
      '/:id(\\d+)/:revision(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PointOfSaleController.getRelation(req), 'PointOfSale', ['*']),
          handler: this.returnSinglePointOfSaleRevision.bind(this),
        },
      },
      '/:id(\\d+)/associates': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PointOfSaleController.getRelation(req), 'PointOfSale', ['*']),
          handler: this.returnPointOfSaleAssociates.bind(this),
        },
      },
      '/:id(\\d+)/transactions': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PointOfSaleController.getRelation(req), 'Transaction', ['*']),
          handler: this.returnPointOfSaleTransactions.bind(this),
        },
      },
      '/:id(\\d+)/containers': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PointOfSaleController.getRelation(req), 'Container', ['*']),
          handler: this.returnAllPointOfSaleContainers.bind(this),
        },
      },
      '/:id(\\d+)/products': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await PointOfSaleController.getRelation(req), 'PointOfSale', ['*']),
          handler: this.returnAllPointOfSaleProducts.bind(this),
        },
      },
    };
  }

  private async toPointOfSaleResponse(
    revision: PointOfSaleRevision,
  ): Promise<PointOfSaleWithContainersResponse> {
    const service = new PointOfSaleService();
    const details = await service.getDetails([revision]);
    return PointOfSaleService.asPointOfSaleResponse(revision, details.get(revision)) as PointOfSaleWithContainersResponse;
  }

  @Operation({
    method: 'post',
    path: '/points-of-sale',
    operationId: 'createPointOfSale',
    summary: 'Create a new Point of Sale.',
    tag: 'pointsOfSale',
    body: { schema: CreatePointOfSaleRequest, description: 'The point of sale which should be created' },
    responses: {
      201: [PointOfSaleWithContainersResponse, 'The created point of sale entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [PointOfSaleErrorResponse, 'Owner not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createPointOfSale(req: RequestWithToken, res: Response<PointOfSaleWithContainersResponse>): Promise<void> {
    const body = req.body as CreatePointOfSaleRequest;
    this.logger.trace('point_of_sale.create', { request: body });

    // handle request
    try {
      const params: CreatePointOfSaleParams = { ...body, name: body.name.trim() };
      const revision = await new PointOfSaleService().createPointOfSale(params, req.token.user);
      if (!revision) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'OWNER_NOT_FOUND', 'Point of sale owner not found.');
        return;
      }
      res.status(201).json(await this.toPointOfSaleResponse(revision));
    } catch (error) {
      this.logger.error('point_of_sale.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/points-of-sale',
    operationId: 'getAllPointsOfSale',
    summary: 'Returns all existing Point of Sales, sorted by name',
    tag: 'pointsOfSale',
    query: {
      take: z.int().optional().meta({ description: 'How many points of sale the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many points of sale should be skipped (for pagination)' }),
      name: z.string().optional().meta({ description: 'Filter by partial match on point of sale name' }),
      ownerId: z.int().optional().meta({ description: 'Filter by point of sale owner ID' }),
      useAuthentication: z.boolean().optional().meta({ description: 'Filter by whether buyers have to authenticate themselves' }),
    },
    responses: {
      200: [PaginatedPointOfSaleResponse, 'All existing point of sales'],
      400: [PointOfSaleErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllPointsOfSale(req: RequestWithToken, res: Response<PaginatedPointOfSaleResponse>): Promise<void> {
    let filters: PointOfSaleParameters;
    let take;
    let skip;
    try {
      filters = parseGetPointOfSaleFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<PointOfSaleErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    this.logger.trace('point_of_sale.list', { filters });

    // Handle request
    try {
      const service = new PointOfSaleService();
      const [revisions, count] = await service.getPointsOfSale(filters, { take, skip });
      const details = await service.getDetails(revisions);
      const records = revisions.map((r) => PointOfSaleService.asPointOfSaleResponse(r, details.get(r)));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('point_of_sale.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/points-of-sale/{id}',
    operationId: 'getSinglePointOfSale',
    summary: 'Returns the requested Point of Sale',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the Point of Sale which should be returned' }),
    },
    responses: {
      200: [PointOfSaleWithContainersResponse, 'The requested point of sale entity'],
      404: [PointOfSaleErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSinglePointOfSale(req: RequestWithToken, res: Response<PointOfSaleWithContainersResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('point_of_sale.get', { id });

    // handle request
    try {
      const pointOfSaleId = parseInt(id, 10);
      const [revisions] = await new PointOfSaleService()
        .getPointsOfSale({ pointOfSaleId, returnContainers: true, returnProducts: true });
      if (!revisions[0]) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }
      res.json(await this.toPointOfSaleResponse(revisions[0]));
    } catch (error) {
      this.logger.error('point_of_sale.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/points-of-sale/{id}/{revision}',
    operationId: 'getSinglePointOfSaleRevision',
    summary: 'Returns a specific revision of the requested Point of Sale',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the Point of Sale which should be returned' }),
      revision: z.int().meta({ description: 'The revision number of the Point of Sale' }),
    },
    responses: {
      200: [PointOfSaleWithContainersResponse, 'The requested point of sale revision'],
      404: [PointOfSaleErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSinglePointOfSaleRevision(req: RequestWithToken, res: Response<PointOfSaleWithContainersResponse>): Promise<void> {
    const { id, revision } = req.params;
    this.logger.trace('point_of_sale.get_revision', { id, revision });

    try {
      const pointOfSaleId = parseInt(id, 10);
      const pointOfSaleRevision = parseInt(revision, 10);

      const service = new PointOfSaleService();
      // Check if point of sale exists.
      if (!(await service.getSinglePointOfSale(pointOfSaleId))) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }

      const [revisions] = await service.getPointsOfSale({
        pointOfSaleId,
        pointOfSaleRevision,
        returnContainers: true,
        returnProducts: true,
      });

      if (!revisions[0]) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_REVISION_NOT_FOUND', 'Point of sale revision not found.');
        return;
      }

      res.json(await this.toPointOfSaleResponse(revisions[0]));
    } catch (error) {
      this.logger.error('point_of_sale.get_revision.failed', { id, revision }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'patch',
    path: '/points-of-sale/{id}',
    operationId: 'updatePointOfSale',
    summary: 'Update an existing Point of Sale.',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the Point of Sale which should be updated' }),
    },
    body: { schema: UpdatePointOfSaleRequest, description: 'The Point of Sale which should be updated' },
    responses: {
      200: [PointOfSaleWithContainersResponse, 'The updated Point of Sale entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [PointOfSaleErrorResponse, 'Point of Sale not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updatePointOfSale(req: RequestWithToken, res: Response<PointOfSaleWithContainersResponse>): Promise<void> {
    const body = req.body as UpdatePointOfSaleRequest;
    const { id } = req.params;
    const pointOfSaleId = Number.parseInt(id, 10);
    this.logger.trace('point_of_sale.update', { id, request: body });

    // handle request
    try {
      const params: UpdatePointOfSaleParams = {
        ...body,
        name: body.name.trim(),
        id: pointOfSaleId,
      };

      const revision = await new PointOfSaleService().updatePointOfSale(params, req.token.user);
      res.json(await this.toPointOfSaleResponse(revision));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }
      this.logger.error('point_of_sale.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/points-of-sale/{id}/containers',
    operationId: 'getAllPointOfSaleContainers',
    summary: 'Returns the containers of the current revision of the requested Point of Sale, empty list if POS does not exist',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the point of sale' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many containers the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many containers should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedContainerResponse, 'All containers of the requested Point of Sale'],
      400: [PointOfSaleErrorResponse, 'Validation error (`INVALID_FILTER`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllPointOfSaleContainers(req: RequestWithToken, res: Response<PaginatedContainerResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('point_of_sale.get_containers', { id });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<PointOfSaleErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // Handle request
    try {
      const [revisions, count] = await new ContainerService().getContainers({
        posId: parseInt(id, 10),
      }, { take, skip });
      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('point_of_sale.get_containers.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/points-of-sale/{id}/products',
    operationId: 'getAllPointOfSaleProducts',
    summary: 'Returns the products of the requested Point of Sale, empty list if POS does not exist',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the point of sale' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many products the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many products should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedProductResponse, 'All products of the requested Point of Sale'],
      400: [PointOfSaleErrorResponse, 'Validation error (`INVALID_FILTER`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllPointOfSaleProducts(req: RequestWithToken, res: Response<PaginatedProductResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('point_of_sale.get_products', { id });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<PointOfSaleErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // Handle request
    try {
      const pointOfSaleId = parseInt(id, 10);
      const [revisions, count] = await new PointOfSaleService().getPointOfSaleProducts(pointOfSaleId, { take, skip });
      const records = revisions.map((r) => ProductService.asProductResponse(r));
      res.json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('point_of_sale.get_products.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/points-of-sale/{id}/transactions',
    operationId: 'getTransactions',
    summary: 'Returns a Point of Sale transactions',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the Point of Sale of which to get the transactions.' }),
    },
    query: {
      take: z.int().optional().meta({ description: 'How many transactions the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many transactions should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedBaseTransactionResponse, 'The requested Point of Sale transactions'],
      400: [PointOfSaleErrorResponse, 'Validation error'],
      404: [PointOfSaleErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnPointOfSaleTransactions(req: RequestWithToken, res: Response<PaginatedBaseTransactionResponse>): Promise<void> {
    const { id } = req.params;
    const pointOfSaleId = parseInt(id, 10);
    this.logger.trace('point_of_sale.get_transactions', { id });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<PointOfSaleErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // handle request
    try {
      // Point of sale does not exist.
      if (!(await new PointOfSaleService().getSinglePointOfSale(pointOfSaleId))) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }

      const [transactions, count] = await new TransactionService().getTransactions(
        { pointOfSaleId }, { take, skip },
      );
      const records = transactions.map((t) => TransactionService.asBaseTransactionResponse(t));
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('point_of_sale.get_transactions.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/points-of-sale/{id}/associates',
    operationId: 'getPointOfSaleAssociates',
    summary: 'Returns a Point of Sale\'s associate users',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the Point of Sale of which to get the associate users.' }),
    },
    responses: {
      200: [PointOfSaleAssociateUsersResponse, 'The owner, owner members and cashiers of the Point of Sale'],
      404: [PointOfSaleErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnPointOfSaleAssociates(req: RequestWithToken, res: Response<PointOfSaleAssociateUsersResponse>): Promise<void> {
    const { id } = req.params;
    const pointOfSaleId = parseInt(id, 10);
    this.logger.trace('point_of_sale.get_associates', { id });

    try {
      // Point of sale does not exist.
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(pointOfSaleId);
      if (!associates) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }

      const { pointOfSale: pos, ownerMembers: organMemberships } = associates;
      const { owner } = pos;

      // Get cashiers (no indices needed)
      const [cashierUsers] = await new UserService().getUsers({
        assignedRoleIds: pos.cashierRoles.map((r) => r.id),
      });

      const canSeeEmail = await this.roleManager.can(req.token.roles, 'get', 'all', 'User', ['email']);
      const asAssociate = (user: User): PointOfSaleAssociateResponse => ({
        ...UserService.asBaseUserResponse(user, false),
        email: canSeeEmail ? user.email : undefined,
      });

      const response: PointOfSaleAssociateUsersResponse = {
        owner: asAssociate(owner),
        ownerMembers: organMemberships.map((om) => ({ ...asAssociate(om.user), index: om.index })),
        cashiers: cashierUsers.map(asAssociate),
      };
      res.json(response);
    } catch (error) {
      this.logger.error('point_of_sale.get_associates.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/points-of-sale/{id}',
    operationId: 'deletePointOfSale',
    summary: '(Soft) delete the given point of sale. Cannot be undone.',
    tag: 'pointsOfSale',
    params: {
      id: z.int().meta({ description: 'The id of the point of sale which should be deleted' }),
    },
    responses: {
      204: 'Success',
      404: [PointOfSaleErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deletePointOfSale(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('point_of_sale.delete', { id });

    try {
      const pointOfSaleId = parseInt(id, 10);

      await new PointOfSaleService().deletePointOfSale(pointOfSaleId, req.token.user);
      res.status(204).send();
      return;
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }
      this.logger.error('point_of_sale.delete.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Function to determine which credentials are needed to post POS
   *    'all' if user is not connected to POS
   *    'organ' if user is connected to POS via organ
   *    'own' if user is connected to POS
   * @param req - Request with CreatePointOfSaleRequest as body
   * @return whether POS is connected to user token
   */
  static postRelation(req: RequestWithToken): string {
    const request = getRequestBody<CreatePointOfSaleRequest>(req);
    if (request.ownerId && request.ownerId === req.token.user.id) return 'own';
    if (request.ownerId && userTokenInOrgan(req, request.ownerId)) return 'organ';
    return 'all';
  }

  /**
   * Function to determine which credentials are needed to get POS
   *    'all' if user is not connected to POS
   *    'organ' if user is connected to POS via organ,
   *            or if the POS does not exist (or is soft deleted), so the handler can return 404
   *    'own' if user owns the POS or is the user it authenticates as
   * @param req
   * @return whether POS is connected to used token
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const pointOfSaleId = asNumber(req.params.id);
    const pos = await new PointOfSaleService().getSinglePointOfSaleWithUser(pointOfSaleId);

    // Nothing to protect: let anyone with organ-level rights through, so they get a 404 instead of a 403.
    if (!pos) return 'organ';
    if (userTokenInOrgan(req, pos.owner.id)) return 'organ';

    const canViewPointOfSale = await PointOfSaleService.canViewPointOfSale(
      req.token.user.id, pos,
    );

    if (canViewPointOfSale) {
      return 'own';
    }

    return 'all';
  }

  /**
   * Function to determine which credentials are needed to update or delete POS
   *    'all' if user is not connected to POS
   *    'organ' if user is connected to POS via organ,
   *            or if the POS does not exist (or is soft deleted), so the handler can return 404
   *    'own' if user owns the POS
   * Unlike {@link getRelation}, the user a POS authenticates as does not own it here.
   * @param req
   * @return whether POS is connected to used token
   */
  static async mutateRelation(req: RequestWithToken): Promise<string> {
    const pointOfSaleId = asNumber(req.params.id);
    const pos = await new PointOfSaleService().getSinglePointOfSaleWithUser(pointOfSaleId);

    // Nothing to protect: let anyone with organ-level rights through, so they get a 404 instead of a 403.
    if (!pos) return 'organ';
    if (pos.owner.id === req.token.user.id) return 'own';
    if (userTokenInOrgan(req, pos.owner.id)) return 'organ';
    return 'all';
  }
}
