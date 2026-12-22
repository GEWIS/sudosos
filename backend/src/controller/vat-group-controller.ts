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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import VatGroupService, { canSetVatGroupToDeleted } from '../service/vat-group-service';
import { parseGetVatGroupsFilters } from './request/filters/vat-group-filters';
import { InternalServerErrorResponse, VatGroupErrorResponse, sendError } from './response/error-response';
import { UpdateVatGroupRequest, VatGroupRequest } from './request/vat-group-request';
import { PaginatedVatGroupResponse, VatGroupResponse } from './response/vat-group-response';
import { Operation } from '../openapi/operation';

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
          body: { schema: VatGroupRequest },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'VatGroup', ['*']),
          handler: this.getSingleVatGroup.bind(this),
        },
        PUT: {
          body: { schema: UpdateVatGroupRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'VatGroup', ['*']),
          handler: this.updateVatGroup.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/vat-groups',
    operationId: 'getAllVatGroups',
    summary: 'Get a list of all VAT groups',
    tag: 'vatGroups',
    query: {
      vatGroupId: z.int().optional().meta({ description: 'ID of the VAT group' }),
      name: z.string().optional().meta({ description: 'Name of the VAT group' }),
      percentage: z.number().optional().meta({ description: 'VAT percentage' }),
      deleted: z.boolean().optional().meta({ description: 'Filter on whether the VAT group is soft-deleted' }),
      hidden: z.boolean().optional().meta({ description: 'Filter on whether the VAT group is hidden' }),
      take: z.int().optional().meta({ description: 'How many VAT groups the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many VAT groups should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedVatGroupResponse, 'A list of all VAT groups'],
      400: [VatGroupErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllVatGroups(req: RequestWithToken, res: Response<PaginatedVatGroupResponse>): Promise<void> {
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
      res.status(200).json(toResponse(vatGroups.map((v) => VatGroupService.asVatGroupResponse(v)), count, { take, skip }));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('vat_group.list.failed', e);
    }
  }

  @Operation({
    method: 'get',
    path: '/vat-groups/{id}',
    operationId: 'getSingleVatGroup',
    summary: 'Returns the requested VAT group',
    tag: 'vatGroups',
    params: {
      id: z.int().meta({ description: 'The ID of the VAT group which should be returned' }),
    },
    responses: {
      200: [VatGroupResponse, 'The requested VAT group entity'],
      404: [VatGroupErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleVatGroup(req: RequestWithToken, res: Response<VatGroupResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('vat_group.get', { id });

    try {
      const [vatGroups] = await new VatGroupService().getVatGroups({
        vatGroupId: Number.parseInt(id, 10),
      });
      if (vatGroups.length > 0) {
        res.json(VatGroupService.asVatGroupResponse(vatGroups[0]));
      } else {
        sendError<VatGroupErrorResponse>(res, 404, 'VAT_GROUP_NOT_FOUND', 'VAT group not found.');
      }
    } catch (error) {
      this.logger.error('vat_group.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/vat-groups',
    operationId: 'createVatGroup',
    summary: 'Create a new VAT group',
    tag: 'vatGroups',
    body: { schema: VatGroupRequest, description: 'The VAT group which should be created' },
    responses: {
      201: [VatGroupResponse, 'The created VAT group entity'],
      400: [VatGroupErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createVatGroup(req: RequestWithToken, res: Response<VatGroupResponse>): Promise<void> {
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
      const vatGroup = await new VatGroupService().createVatGroup(body, req.token.user);
      res.status(201).json(VatGroupService.asVatGroupResponse(vatGroup));
    } catch (e) {
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      this.logger.error('vat_group.create.failed', e);
    }
  }

  @Operation({
    method: 'put',
    path: '/vat-groups/{id}',
    operationId: 'updateVatGroup',
    summary: 'Create a new VAT group',
    tag: 'vatGroups',
    params: {
      id: z.int().meta({ description: 'The ID of the VAT group which should be updated' }),
    },
    body: { schema: UpdateVatGroupRequest, description: 'The VAT group information' },
    responses: {
      200: [VatGroupResponse, 'The created VAT group entity'],
      400: [VatGroupErrorResponse, 'Validation error (`INVALID_VAT_GROUP`)'],
      404: [VatGroupErrorResponse, 'Not found error'],
      409: [VatGroupErrorResponse, 'The VAT group is still used by one or more products (`VAT_GROUP_IN_USE`)'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateVatGroup(req: RequestWithToken, res: Response<VatGroupResponse>): Promise<void> {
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
          sendError<VatGroupErrorResponse>(res, 409, 'VAT_GROUP_IN_USE', 'Cannot set "deleted" to true, because the VAT group is still used by one or more products.');
          return;
        }
      }

      const vatGroup = await new VatGroupService().updateVatGroup(id, body, req.token.user);
      res.status(200).json(VatGroupService.asVatGroupResponse(vatGroup));
    } catch (error) {
      this.logger.error('vat_group.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
