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
 * @module catalogue/point-of-sale
 */

import { Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import PointOfSaleService, { PointOfSaleParameters } from '../service/point-of-sale-service';
import ContainerService from '../service/container-service';
import { asNumber, asStrictBoolean } from '../helpers/validators';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import {
  CreatePointOfSaleParams,
  CreatePointOfSaleRequest,
  UpdatePointOfSaleWithRevisionParams,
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
} from './response/point-of-sale-response';
import UserService from '../service/user-service';
import ProductService from '../service/product-service';
import { InternalServerErrorResponse, PointOfSaleErrorResponse, sendError } from './response/error-response';
import { getRequestBody } from '../helpers/request-body';
import { getConfiguredLogger } from '../helpers/logging';
import { ConflictError, InvalidInputError, NotFoundError } from '../errors';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import User from '../entity/user/user';

export default class PointOfSaleController extends BaseController {
  private logger = getConfiguredLogger('PointOfSaleController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    globalAsyncValidatorRegistry.register(
      'CreatePointOfSaleRequest',
      createPointOfSaleRequestSpecFactory,
    );
    globalAsyncValidatorRegistry.register(
      'UpdatePointOfSaleRequest',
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
          body: { modelName: 'CreatePointOfSaleRequest' },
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
          body: { modelName: 'UpdatePointOfSaleRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await PointOfSaleController.mutateRelation(req), 'PointOfSale', ['*']),
          handler: this.updatePointOfSale.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', await PointOfSaleController.mutateRelation(req), 'PointOfSale', ['*']),
          handler: this.deletePointOfSale.bind(this),
        },
      },
      '/:id(\\d+)/unpair': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await PointOfSaleController.mutateRelation(req), 'PointOfSale', ['*']),
          handler: this.unpairPointOfSale.bind(this),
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

  /**
   * POST /points-of-sale
   * @summary Create a new Point of Sale.
   * @operationId createPointOfSale
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {CreatePointOfSaleRequest} request.body.required -
   * The point of sale which should be created
   * @security JWT
   * @return {PointOfSaleWithContainersResponse} 201 - The created point of sale entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {PointOfSaleErrorResponse} 404 - Owner not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createPointOfSale(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreatePointOfSaleRequest;
    this.logger.trace('point_of_sale.create', { request: body });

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

  /**
   * GET /points-of-sale
   * @summary Returns all existing Point of Sales, sorted by name
   * @operationId getAllPointsOfSale
   * @tags pointsOfSale - Operations of the point of sale controller
   * @security JWT
   * @param {integer} take.query - How many points of sale the endpoint should return
   * @param {integer} skip.query - How many points of sale should be skipped (for pagination)
   * @param {string} name.query - Filter by partial match on point of sale name
   * @param {integer} ownerId.query - Filter by point of sale owner ID
   * @param {boolean} useAuthentication.query - Filter by whether buyers have to authenticate themselves
   * @return {PaginatedPointOfSaleResponse} 200 - All existing point of sales
   * @return {PointOfSaleErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllPointsOfSale(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /points-of-sale/{id}
   * @summary Returns the requested Point of Sale
   * @operationId getSinglePointOfSale
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {integer} id.path.required - The id of the Point of Sale which should be returned
   * @security JWT
   * @return {PointOfSaleWithContainersResponse} 200 - The requested point of sale entity
   * @return {PointOfSaleErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSinglePointOfSale(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('point_of_sale.get', { id });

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

  /**
   * GET /points-of-sale/{id}/{revision}
   * @summary Returns a specific revision of the requested Point of Sale
   * @operationId getSinglePointOfSaleRevision
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {integer} id.path.required - The id of the Point of Sale which should be returned
   * @param {integer} revision.path.required - The revision number of the Point of Sale
   * @security JWT
   * @return {PointOfSaleWithContainersResponse} 200 - The requested point of sale revision
   * @return {PointOfSaleErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSinglePointOfSaleRevision(req: RequestWithToken, res: Response): Promise<void> {
    const { id, revision } = req.params;
    this.logger.trace('point_of_sale.get_revision', { id, revision });

    try {
      const pointOfSaleId = parseInt(id, 10);
      const pointOfSaleRevision = parseInt(revision, 10);

      const service = new PointOfSaleService();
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

  /**
   * PATCH /points-of-sale/{id}
   * @summary Update an existing Point of Sale.
   * @operationId updatePointOfSale
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {integer} id.path.required - The id of the Point of Sale which should be updated
   * @param {UpdatePointOfSaleRequest} request.body.required -
   *    The Point of Sale which should be updated
   * @security JWT
   * @return {PointOfSaleWithContainersResponse} 200 - The updated Point of Sale entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {PointOfSaleErrorResponse} 404 - Point of Sale not found error
   * @return {PointOfSaleErrorResponse} 409 - Point of sale has a newer revision (`POS_REVISION_OUTDATED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updatePointOfSale(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdatePointOfSaleRequest;
    const { id } = req.params;
    const pointOfSaleId = Number.parseInt(id, 10);
    this.logger.trace('point_of_sale.update', { id, request: body });

    try {
      const params: UpdatePointOfSaleWithRevisionParams = {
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
      if (error instanceof ConflictError) {
        sendError<PointOfSaleErrorResponse>(res, 409, 'POS_REVISION_OUTDATED', 'Point of sale was updated by someone else. Reload it and try again.');
        return;
      }
      this.logger.error('point_of_sale.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /points-of-sale/{id}/containers
   * @summary Returns the containers of the current revision of the requested Point of Sale, empty list if POS does not exist
   * @operationId getAllPointOfSaleContainers
   * @tags pointsOfSale - Operations of the point of sale controller
   * @security JWT
   * @param {integer} id.path.required - The id of the point of sale
   * @param {integer} take.query - How many containers the endpoint should return
   * @param {integer} skip.query - How many containers should be skipped (for pagination)
   * @return {PaginatedContainerResponse} 200 - All containers of the requested Point of Sale
   * @return {PointOfSaleErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllPointOfSaleContainers(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /points-of-sale/{id}/products
   * @summary Returns the products of the requested Point of Sale, empty list if POS does not exist
   * @operationId getAllPointOfSaleProducts
   * @tags pointsOfSale - Operations of the point of sale controller
   * @security JWT
   * @param {integer} id.path.required - The id of the point of sale
   * @param {integer} take.query - How many products the endpoint should return
   * @param {integer} skip.query - How many products should be skipped (for pagination)
   * @return {PaginatedProductResponse} 200 - All products of the requested Point of Sale
   * @return {PointOfSaleErrorResponse} 400 - Validation error (`INVALID_FILTER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllPointOfSaleProducts(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /points-of-sale/{id}/transactions
   * @summary Returns a Point of Sale transactions
   * @operationId getTransactions
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {integer} id.path.required - The id of the Point of Sale of which to get the transactions.
   * @param {integer} take.query - How many transactions the endpoint should return
   * @param {integer} skip.query - How many transactions should be skipped (for pagination)
   * @param {integer} fromId.query - Only return transactions with this buyer
   * @param {boolean} includeProducts.query - Include products, containers and sellers for each transaction (defaults to false)
   * @security JWT
   * @return {PaginatedBaseTransactionResponse} 200 - The requested Point of Sale transactions
   * @return {PointOfSaleErrorResponse} 400 - Validation error
   * @return {PointOfSaleErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnPointOfSaleTransactions(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const pointOfSaleId = parseInt(id, 10);
    this.logger.trace('point_of_sale.get_transactions', { id });

    let take;
    let skip;
    let fromId;
    let includeProducts;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
      fromId = asNumber(req.query.fromId);
      if (fromId !== undefined && !Number.isInteger(fromId)) {
        throw new InvalidInputError('fromId must be an integer.');
      }
      includeProducts = asStrictBoolean(req.query.includeProducts, 'includeProducts') ?? false;
    } catch (e) {
      sendError<PointOfSaleErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      if (!(await new PointOfSaleService().getSinglePointOfSale(pointOfSaleId))) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }

      const [transactions, count] = await new TransactionService().getTransactions(
        { pointOfSaleId, ...(fromId !== undefined ? { fromId } : {}) },
        { take, skip },
        undefined,
        undefined,
        { includeProducts },
      );
      const records = transactions.map((t) => TransactionService.asBaseTransactionResponse(t));
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('point_of_sale.get_transactions.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /points-of-sale/{id}/associates
   * @summary Returns a Point of Sale's associate users
   * @operationId getPointOfSaleAssociates
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {integer} id.path.required - The id of the Point of Sale of which to get the associate users.
   * @security JWT
   * @return {PointOfSaleAssociateUsersResponse} 200 - The owner, owner members and cashiers of the Point of Sale
   * @return {PointOfSaleErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnPointOfSaleAssociates(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const pointOfSaleId = parseInt(id, 10);
    this.logger.trace('point_of_sale.get_associates', { id });

    try {
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(pointOfSaleId);
      if (!associates) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }

      const { pointOfSale: pos, ownerMembers: organMemberships } = associates;
      const { owner } = pos;

      // Cashiers have no membership index, unlike owner members.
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

  /**
   * DELETE /points-of-sale/{id}
   * @summary (Soft) delete the given point of sale. Cannot be undone.
   * @operationId deletePointOfSale
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {integer} id.path.required - The id of the point of sale which should be deleted
   * @security JWT
   * @return 204 - Success
   * @return {PointOfSaleErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deletePointOfSale(req: RequestWithToken, res: Response): Promise<void> {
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
   * POST /points-of-sale/{id}/unpair
   * @summary End all tokens of the point of sale and remove its API key, without deleting it.
   * @operationId unpairPointOfSale
   * @tags pointsOfSale - Operations of the point of sale controller
   * @param {integer} id.path.required - The id of the point of sale which should be unpaired
   * @security JWT
   * @return 204 - Success
   * @return {PointOfSaleErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async unpairPointOfSale(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('point_of_sale.unpair', { id });

    try {
      const pointOfSaleId = parseInt(id, 10);

      await new PointOfSaleService().unpairPointOfSale(pointOfSaleId, req.token.user);
      res.status(204).send();
      return;
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<PointOfSaleErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }
      this.logger.error('point_of_sale.unpair.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Determines which credentials are needed to post a POS:
   *    'own' if the requester is the owner,
   *    'organ' if the owner is one of the requester's organs,
   *    'all' otherwise.
   * @param req - Request with CreatePointOfSaleRequest as body
   * @returns the required relation
   */
  static postRelation(req: RequestWithToken): string {
    const request = getRequestBody<CreatePointOfSaleRequest>(req);
    if (request.ownerId && request.ownerId === req.token.user.id) return 'own';
    if (request.ownerId && userTokenInOrgan(req, request.ownerId)) return 'organ';
    return 'all';
  }

  /**
   * Determines which credentials are needed to get a POS:
   *    'own' if the user owns the POS or is the user it authenticates as,
   *    'organ' if the owner is one of the user's organs, or if the POS does not exist
   *    (or is soft deleted), so the handler can return 404,
   *    'all' otherwise.
   * @param req - Request with POS id as param
   * @returns the required relation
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
   * Determines which credentials are needed to update or delete a POS:
   *    'own' if the user owns the POS,
   *    'organ' if the owner is one of the user's organs, or if the POS does not exist
   *    (or is soft deleted), so the handler can return 404,
   *    'all' otherwise.
   * Unlike {@link getRelation}, the user a POS authenticates as does not own it here.
   * @param req - Request with POS id as param
   * @returns the required relation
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
