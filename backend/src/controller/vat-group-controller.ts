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
 * This is the module page of the vat-group-controller.
 *
 * @module catalogue/vat
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import VatGroupService, {
  canSetVatGroupToDeleted,
  parseGetVatCalculationValuesParams,
  parseGetVatGroupsFilters,
} from '../service/vat-group-service';
import { InternalServerErrorResponse, VatGroupErrorResponse, sendError } from './response/error-response';
import { UpdateVatGroupRequest, VatGroupRequest } from './request/vat-group-request';

function verifyUpdateVatGroup(vr: UpdateVatGroupRequest): boolean {
  return vr.name !== ''
    && typeof vr.deleted === 'boolean';
}

function verifyVatGroup(vr: VatGroupRequest): boolean {
  return verifyUpdateVatGroup(vr)
    && typeof vr.percentage === 'number'
    && vr.percentage >= 0;
}

/**
 * Controller for managing all routes related to the `vat group` entity.
 */
export default class VatGroupController extends BaseController {
  private logger: Logger = log4js.getLogger('VatGroupController');

  /**
   * Creates a new VAT Group controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'VatGroup', ['*']),
          handler: this.getAllVatGroups.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'VatGroup', ['*']),
          handler: this.createVatGroup.bind(this),
          body: { modelName: 'VatGroupRequest' },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'VatGroup', ['*']),
          handler: this.getSingleVatGroup.bind(this),
        },
        PATCH: {
          body: { modelName: 'UpdateVatGroupRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'VatGroup', ['*']),
          handler: this.updateVatGroup.bind(this),
        },
      },
      '/declaration': {
        GET: {
          policy: async (req) => {
            const [canGetVatGroups, canGetTransactions] = await Promise.all([
              this.roleManager.can(req.token.roles, 'get', 'all', 'VatGroup', ['*']),
              this.roleManager.can(req.token.roles, 'get', 'all', 'Transaction', ['*']),
            ]);
            return canGetVatGroups && canGetTransactions;
          },
          handler: this.getVatDeclarationAmounts.bind(this),
        },
      },
    };
  }

  /**
   * GET /vatgroups
   * @summary Get a list of all VAT groups
   * @operationId getAllVatGroups
   * @tags vatGroups - Operations of the VAT groups controller
   * @security JWT
   * @param {integer} vatGroupId.query - ID of the VAT group
   * @param {string} name.query - Name of the VAT group
   * @param {number} percentage.query - VAT percentage
   * @param {boolean} deleted.query - Filter on whether the VAT group is soft-deleted
   * @param {boolean} hidden.query - Filter on whether the VAT group is hidden
   * @param {integer} take.query - How many VAT groups the endpoint should return
   * @param {integer} skip.query - How many VAT groups should be skipped (for pagination)
   * @return {PaginatedVatGroupResponse} 200 - A list of all VAT groups
   * @return {VatGroupErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllVatGroups(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('vat_group.list');

    // Parse the filters given in the query parameters. If there are any issues,
    // the parse method will throw an exception. We will then return a 400 error.
    let filters;
    let take;
    let skip;
    try {
      filters = parseGetVatGroupsFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<VatGroupErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [vatGroups, count] = await new VatGroupService().getVatGroups(filters, { take, skip });
      res.status(200).json(toResponse(vatGroups.map((v) => VatGroupService.toResponse(v)), count, { take, skip }));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('vat_group.list.failed', e);
    }
  }

  /**
   * GET /vatgroups/{id}
   * @summary Returns the requested VAT group
   * @operationId getSingleVatGroup
   * @tags vatGroups - Operations of the VAT groups controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the VAT group which should be returned
   * @return {VatGroupResponse} 200 - The requested VAT group entity
   * @return {VatGroupErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleVatGroup(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('vat_group.get', { id });

    try {
      const [vatGroups] = await new VatGroupService().getVatGroups({
        vatGroupId: Number.parseInt(id, 10),
      });
      if (vatGroups.length > 0) {
        res.json(VatGroupService.toResponse(vatGroups[0]));
      } else {
        sendError<VatGroupErrorResponse>(res, 404, 'VAT_GROUP_NOT_FOUND', 'VAT group not found.');
      }
    } catch (error) {
      this.logger.error('vat_group.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /vatgroups
   * @summary Create a new VAT group
   * @operationId createVatGroup
   * @tags vatGroups - Operations of the VAT group controller
   * @param {VatGroupRequest} request.body.required - The VAT group which should be created
   * @security JWT
   * @return {VatGroupResponse} 201 - The created VAT group entity
   * @return {VatGroupErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createVatGroup(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as VatGroupRequest;
    this.logger.trace('vat_group.create', { request: body });

    const validBody = verifyVatGroup(body);
    if (!validBody) {
      sendError<VatGroupErrorResponse>(res, 400, 'INVALID_VAT_GROUP', 'Invalid VAT group.');
      return;
    }

    if (body.deleted) {
      sendError<VatGroupErrorResponse>(res, 400, 'CANNOT_CREATE_DELETED', 'Don\'t already soft delete a new VAT group, that\'s stupid.');
      return;
    }

    try {
      const vatGroup = await new VatGroupService().createVatGroup(body);
      res.status(201).json(VatGroupService.toResponse(vatGroup));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('vat_group.create.failed', e);
    }
  }

  /**
   * PATCH /vatgroups/{id}
   * @summary Create a new VAT group
   * @operationId updateVatGroup
   * @tags vatGroups - Operations of the VAT group controller
   * @param {integer} id.path.required - The ID of the VAT group which should be updated
   * @param {UpdateVatGroupRequest} request.body.required - The VAT group information
   * @security JWT
   * @return {VatGroupResponse} 200 - The created VAT group entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {VatGroupErrorResponse} 400 - Validation error
   * @return {VatGroupErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateVatGroup(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdateVatGroupRequest;
    const id = Number.parseInt(req.params.id, 10);
    this.logger.trace('vat_group.update', { id });

    const validBody = verifyUpdateVatGroup(body);
    if (!validBody) {
      sendError<VatGroupErrorResponse>(res, 400, 'INVALID_VAT_GROUP', 'Invalid VAT group.');
      return;
    }

    try {
      const [vatGroups] = await new VatGroupService().getVatGroups({ vatGroupId: id });
      if (vatGroups.length === 0) {
        sendError<VatGroupErrorResponse>(res, 404, 'VAT_GROUP_NOT_FOUND', 'VAT group not found.');
        return;
      }

      if (body.deleted) {
        const canDelete = await canSetVatGroupToDeleted(id);
        if (!canDelete) {
          sendError<VatGroupErrorResponse>(res, 400, 'VAT_GROUP_IN_USE', 'Cannot set "deleted" to true, because the VAT group is still used by one or more products.');
          return;
        }
      }

      const vatGroup = await new VatGroupService().updateVatGroup(id, body);
      res.status(200).json(VatGroupService.toResponse(vatGroup));
    } catch (error) {
      this.logger.error('vat_group.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /vatgroups/declaration
   * @summary Get the VAT collections needed for VAT declarations
   * @operationId getVatDeclarationAmounts
   * @tags vatGroups - Operations of the VAT groups controller
   * @security JWT
   * @param {number} year.query.required - Calendar year for VAT declarations
   * @param {string} period.query.required - Period for VAT declarations
   * @return {VatDeclarationResponse} 200 - The VAT collected per VAT group in each period
   * @return {VatGroupErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getVatDeclarationAmounts(req: RequestWithToken, res: Response): Promise<void> {
    let params;
    try {
      params = parseGetVatCalculationValuesParams(req);
    } catch (e) {
      sendError<VatGroupErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    if (params.year === undefined || params.period === undefined) {
      sendError<VatGroupErrorResponse>(res, 400, 'MISSING_PARAMETER', 'Missing year or period.');
      return;
    }

    try {
      const vatGroups = await new VatGroupService().calculateVatDeclaration(params);
      res.status(200).json(vatGroups);
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('vat_group.get_declaration.failed', e);
    }
  }
}
