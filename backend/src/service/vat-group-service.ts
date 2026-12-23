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
 * @module catalogue/vat
 */

import { FindManyOptions } from 'typeorm';
import { PaginationParameters } from '../helpers/pagination';
import VatGroup from '../entity/vat-group';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import { BaseVatGroupResponse, VatGroupResponse } from '../controller/response/vat-group-response';
import { UpdateVatGroupRequest, VatGroupRequest } from '../controller/request/vat-group-request';
import ProductService from './product-service';
import WithManager, { runInTransaction } from '../database/with-manager';
import User from '../entity/user/user';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

export interface VatGroupFilterParameters {
  vatGroupId?: number;
  name?: string;
  percentage?: number;
  deleted?: boolean;
  hidden?: boolean;
}

/**
 * Returns whether a VAT group may be marked as deleted: true when no non-deleted product's
 * current revision references it.
 */
export async function canSetVatGroupToDeleted(vatGroupId: number): Promise<boolean> {
  const [products] = await new ProductService().getProducts({
    vatGroupId,
  });
  return products.length === 0;
}

export default class VatGroupService extends WithManager {
  public static asBaseVatGroupResponse(vatGroup: VatGroup): BaseVatGroupResponse {
    return {
      id: vatGroup.id,
      createdAt: vatGroup.createdAt.toISOString(),
      updatedAt: vatGroup.updatedAt.toISOString(),
      version: vatGroup.version,
      percentage: vatGroup.percentage,
      hidden: vatGroup.hidden,
    };
  }

  public static asVatGroupResponse(vatGroup: VatGroup): VatGroupResponse {
    return {
      ...this.asBaseVatGroupResponse(vatGroup),
      name: vatGroup.name,
      deleted: vatGroup.deleted,
    };
  }

  private static auditedFields(vatGroup: VatGroup): Record<string, unknown> {
    return {
      name: vatGroup.name,
      hidden: vatGroup.hidden,
      deleted: vatGroup.deleted,
    };
  }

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

  public async getSingleVatGroup(id: number): Promise<VatGroup | undefined> {
    return this.manager.findOne(VatGroup, { where: { id } });
  }

  /**
   * Save a new VAT group to the database, together with the audit entry for it.
   * @param vatGroupReq - The name, percentage and visibility of the new VAT group.
   * @param actor - The user recorded in the audit log.
   */
  public async createVatGroup(vatGroupReq: VatGroupRequest, actor: User): Promise<VatGroup> {
    return runInTransaction(this.manager, async (m) => {
      const vatGroup = Object.assign(new VatGroup(), {
        name: vatGroupReq.name,
        percentage: vatGroupReq.percentage,
        hidden: vatGroupReq.hidden,
      });

      const saved = await m.save(VatGroup, vatGroup);
      await new AuditService(m).log(actor, {
        action: AuditAction.VAT_GROUP_CREATE,
        entityType: AuditEntityType.VAT_GROUP,
        entityId: saved.id,
        changes: { name: saved.name, percentage: saved.percentage, hidden: saved.hidden },
      });
      return saved;
    });
  }

  /**
   * Update a VAT group, together with the audit entry for it.
   * @param id - The id of the VAT group to update.
   * @param vatGroupReq - The new values of the mutable fields.
   * @param actor - The user recorded in the audit log.
   * @returns The updated VAT group, or `undefined` when it does not exist.
   */
  public async updateVatGroup(
    id: number, vatGroupReq: UpdateVatGroupRequest, actor: User,
  ): Promise<VatGroup | undefined> {
    return runInTransaction(this.manager, async (m) => {
      const vatGroup: VatGroup = await m.findOne(VatGroup, { where: { id } });
      if (!vatGroup) {
        return undefined;
      }

      const before = VatGroupService.auditedFields(vatGroup);
      vatGroup.name = vatGroupReq.name;
      vatGroup.deleted = vatGroupReq.deleted;
      vatGroup.hidden = vatGroupReq.hidden;

      const saved = await m.save(VatGroup, vatGroup);
      await new AuditService(m).log(actor, {
        action: AuditAction.VAT_GROUP_UPDATE,
        entityType: AuditEntityType.VAT_GROUP,
        entityId: id,
        changes: AuditService.diff(before, VatGroupService.auditedFields(saved)),
      });
      return saved;
    });
  }
}
