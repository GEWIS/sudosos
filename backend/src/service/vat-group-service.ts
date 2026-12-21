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
 * This is the module page of the vat-group-service.
 *
 * @module catalogue/vat
 */

import { FindManyOptions } from 'typeorm';
import { PaginationParameters } from '../helpers/pagination';
import VatGroup from '../entity/vat-group';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import { BaseVatGroupResponse, VatGroupResponse } from '../controller/response/vat-group-response';
import { UpdateVatGroupRequest, VatGroupRequest } from '../controller/request/vat-group-request';
import { RequestWithToken } from '../middleware/token-middleware';
import { asBoolean, asNumber } from '../helpers/validators';
import ProductService from './product-service';
import WithManager from '../database/with-manager';

interface VatGroupFilterParameters {
  vatGroupId?: number;
  name?: string;
  percentage?: number;
  deleted?: boolean;
  hidden?: boolean;
}

/**
 * Return whether a VAT group may be soft-deleted. A group is only deletable once no products
 * reference it, since a referenced group would leave `ProductRevision.vat` dangling.
 */
export async function canSetVatGroupToDeleted(vatGroupId: number): Promise<boolean> {
  const [products] = await new ProductService().getProducts({
    vatGroupId,
  });
  return products.length === 0;
}

/**
 * Parse VAT group filter parameters from the query string of an HTTP GET request.
 */
export function parseGetVatGroupsFilters(req: RequestWithToken): VatGroupFilterParameters {
  return {
    vatGroupId: asNumber(req.query.vatGroupId),
    name: req.query.name as string,
    percentage: asNumber(req.query.percentage),
    deleted: asBoolean(req.query.deleted),
    hidden: asBoolean(req.query.hidden),
  };
}

/**
 * Service class for the `vat group` entity.
 */
export default class VatGroupService extends WithManager {
  public static toBaseResponse(vatGroup: VatGroup): BaseVatGroupResponse {
    return {
      id: vatGroup.id,
      createdAt: vatGroup.createdAt.toISOString(),
      updatedAt: vatGroup.updatedAt.toISOString(),
      version: vatGroup.version,
      percentage: vatGroup.percentage,
      hidden: vatGroup.hidden,
    };
  }

  public static toResponse(vatGroup: VatGroup): VatGroupResponse {
    return {
      ...this.toBaseResponse(vatGroup),
      name: vatGroup.name,
      deleted: vatGroup.deleted,
    };
  }

  /**
   * Build FindManyOptions for VatGroup queries based on the given filter parameters.
   * @param params - The filtering parameters.
   */
  public static getOptions(params: VatGroupFilterParameters = {}): FindManyOptions<VatGroup> {
    const mapping: FilterMapping = {
      vatGroupId: 'id',
      name: 'name',
      percentage: 'percentage',
      deleted: 'deleted',
      hidden: 'hidden',
    };

    return {
      where: QueryFilter.createFilterWhereClause(mapping, params),
      order: { id: 'ASC' },
    };
  }

  /**
   * Returns all VAT groups with options.
   * @param filters - The filtering parameters.
   * @param pagination - The pagination options.
   */
  public async getVatGroups(
    filters: VatGroupFilterParameters, pagination: PaginationParameters = {},
  ): Promise<[VatGroup[], number]> {
    const { take, skip } = pagination;
    const options = VatGroupService.getOptions(filters);

    const vatGroups = await this.manager.find(VatGroup, {
      ...options,
      take,
      skip,
    }) as VatGroup[];

    const count = await this.manager.count(VatGroup, options);

    return [vatGroups, count];
  }

  /**
   * Returns a single VAT group.
   * @param id - The VAT group to return.
   */
  public async getSingleVatGroup(id: number): Promise<VatGroup | undefined> {
    return this.manager.findOne(VatGroup, { where: { id } });
  }

  /**
   * Save a new VAT group to the database
   * @param vatGroupReq
   */
  public async createVatGroup(vatGroupReq: VatGroupRequest): Promise<VatGroup> {
    const vatGroup = Object.assign(new VatGroup(), {
      name: vatGroupReq.name,
      percentage: vatGroupReq.percentage,
    });

    return this.manager.save(VatGroup, vatGroup);
  }

  /**
   * Update a VAT group
   * @param id
   * @param vatGroupReq
   */
  public async updateVatGroup(
    id: number, vatGroupReq: UpdateVatGroupRequest,
  ): Promise<VatGroup | undefined> {
    const vatGroup: VatGroup = await this.manager.findOne(VatGroup, { where: { id } });
    if (!vatGroup) {
      return undefined;
    }

    vatGroup.name = vatGroupReq.name;
    vatGroup.deleted = vatGroupReq.deleted;
    vatGroup.hidden = vatGroupReq.hidden;

    return this.manager.save(VatGroup, vatGroup);
  }
}
