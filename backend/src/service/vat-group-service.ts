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
import ProductRevision from '../entity/product/product-revision';
import { PaginationParameters } from '../helpers/pagination';
import VatGroup from '../entity/vat-group';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import { BaseVatGroupResponse, VatGroupResponse } from '../controller/response/vat-group-response';
import { UpdateVatGroupRequest, VatGroupRequest } from '../controller/request/vat-group-request';
import ProductService from './product-service';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import { runInTransactionWithLockedServerSetting } from '../helpers/lock-server-setting';
import { lockRows } from '../helpers/lock-users';
import { VatGroupNotDeletableError } from '../errors';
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
   *
   * The VAT group is locked first, so a product cannot take it while it is being deleted
   * (see `ProductService.lockVatGroupForUse`). Deleting it also locks the `highVatGroupId`
   * setting, so it cannot become the high VAT group in the meantime.
   * @param id - The id of the VAT group to update.
   * @param vatGroupReq - The new values of the mutable fields.
   * @param actor - The user recorded in the audit log.
   * @returns The updated VAT group, or `undefined` when it does not exist.
   * @throws VatGroupNotDeletableError when it would be deleted while it is the high VAT group
   * in the server settings, or while the current revision of a product that is not deleted uses it.
   */
  public async updateVatGroup(
    id: number, vatGroupReq: UpdateVatGroupRequest, actor: User,
  ): Promise<VatGroup | undefined> {
    if (!vatGroupReq.deleted) {
      return runInSerialTransaction(this.manager, (m) => new VatGroupService(m).lockAndUpdate(id, vatGroupReq, actor));
    }
    return runInTransactionWithLockedServerSetting(this.manager, 'highVatGroupId', (m, setting) => (
      new VatGroupService(m).lockAndUpdate(id, vatGroupReq, actor, setting.value)
    ));
  }

  /**
   * Call it inside a transaction that has not read anything yet, so the checks see what
   * earlier lock holders committed.
   */
  private async lockAndUpdate(
    id: number, vatGroupReq: UpdateVatGroupRequest, actor: User, highVatGroupId?: number,
  ): Promise<VatGroup | undefined> {
    await lockRows(this.manager, VatGroup, [id]);
    const vatGroup = await this.getSingleVatGroup(id);
    if (!vatGroup) return undefined;

    if (vatGroupReq.deleted) await this.assertDeletable(id, highVatGroupId);

    const before = VatGroupService.auditedFields(vatGroup);
    vatGroup.name = vatGroupReq.name;
    vatGroup.deleted = vatGroupReq.deleted;
    vatGroup.hidden = vatGroupReq.hidden;

    const saved = await this.manager.save(VatGroup, vatGroup);
    await new AuditService(this.manager).log(actor, {
      action: AuditAction.VAT_GROUP_UPDATE,
      entityType: AuditEntityType.VAT_GROUP,
      entityId: id,
      changes: AuditService.diff(before, VatGroupService.auditedFields(saved)),
    });
    return saved;
  }

  private async assertDeletable(id: number, highVatGroupId?: number): Promise<void> {
    if (id === highVatGroupId) {
      throw new VatGroupNotDeletableError('VAT_GROUP_CONFIGURED', 'Cannot set "deleted" to true, because the VAT group is configured for write-offs and the fine and inactive administrative cost reports.');
    }
    if (await this.manager.exists(ProductRevision, ProductService.getOptions({ vatGroupId: id }))) {
      throw new VatGroupNotDeletableError('VAT_GROUP_IN_USE', 'Cannot set "deleted" to true, because the VAT group is still used by one or more products.');
    }
  }
}
