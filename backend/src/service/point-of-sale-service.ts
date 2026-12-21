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
 * This is the module page of the point-of-sale-service.
 *
 * @module catalogue/point-of-sale
 */

import { FindManyOptions, FindOptionsRelations, FindOptionsWhere, In, IsNull, Raw } from 'typeorm';
import {
  BasePointOfSaleInfoResponse,
  BasePointOfSaleResponse,
  PointOfSaleResponse,
  PointOfSaleWithContainersResponse,
} from '../controller/response/point-of-sale-response';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import User, { UserType } from '../entity/user/user';
import Container from '../entity/container/container';
import ContainerRevision from '../entity/container/container-revision';
import ContainerService from './container-service';
import { PaginationParameters } from '../helpers/pagination';
import { CreatePointOfSaleParams, UpdatePointOfSaleParams } from '../controller/request/point-of-sale-request';
import AuthenticationService from './authentication-service';
import { ContainerWithProductsResponse } from '../controller/response/container-response';
import Role from '../entity/rbac/role';
import RBACService from './rbac-service';
import OrganSettingsStore from '../organ-settings/organ-settings-store';
import OrganMembership from '../entity/organ/organ-membership';
import UserService from './user-service';
import WithManager, { runInTransaction } from '../database/with-manager';
import { AppDataSource } from '../database/app-data-source';
import { NotFoundError } from '../errors';

/**
 * Define point of sale filtering parameters used to filter query results.
 */
export interface PointOfSaleParameters {
  /**
   * Filter based on point of sale id.
   */
  pointOfSaleId?: number;
  /**
   * Filter based on point of sale revision.
   */
  pointOfSaleRevision?: number;
  /**
   * Filter based on point of sale owner.
   */
  ownerId?: number;
  /**
   * If containers should be added to the response
   */
  returnContainers?: boolean
  /**
   * If products should be added to the response
   */
  returnProducts?: boolean
  /**
   * Whether to select public points of sale.
   */
  public?: boolean;
}

/**
 * Service class for the `point of sale` entity.
 */
export default class PointOfSaleService extends WithManager {

  public static toBaseInfoResponse(pos: PointOfSale): BasePointOfSaleInfoResponse {
    return {
      id: pos.id,
      revision: pos.currentRevision,
    };
  }

  public static revisionToBaseResponse(revision: PointOfSaleRevision): BasePointOfSaleResponse {
    return {
      id: revision.pointOfSaleId,
      name: revision.name,
      revision: revision.revision,
      useAuthentication: revision.useAuthentication,
    };
  }

  /**
   * Transforms a point of sale revision into a response.
   * @param revision
   * @param ownerTheme - The theme of the POS owner, if known. See {@link revisionsToResponses}.
   * @private
   */
  public static revisionToResponse(
    revision: PointOfSaleRevision, ownerTheme: string | null = null,
  ): PointOfSaleResponse | PointOfSaleWithContainersResponse {
    const response: PointOfSaleResponse = {
      ...PointOfSaleService.revisionToBaseResponse(revision),
      createdAt: revision.pointOfSale.createdAt.toISOString(),
      updatedAt: revision.pointOfSale.updatedAt.toISOString(),
      revision: revision.revision,
      useAuthentication: revision.useAuthentication,
      owner: {
        id: revision.pointOfSale.owner.id,
        firstName: revision.pointOfSale.owner.firstName,
        lastName: revision.pointOfSale.owner.lastName,
      },
      user: {
        id: revision.pointOfSale.user.id,
        firstName: revision.pointOfSale.user.firstName,
        lastName: revision.pointOfSale.user.lastName,
      },
      cashierRoles: revision.pointOfSale.cashierRoles.map((r) => RBACService.asRoleResponse(r)),
      theme: PointOfSaleService.themeFor(revision, ownerTheme),
    };
    if (revision.containers) {
      return {
        ...response,
        containers: revision.containers.map((c) => ContainerService.revisionToResponse(c)) as ContainerWithProductsResponse[],
      };
    }
    return response;
  }

  /**
   * The theme a POS shows. A POS without authentication is the organ's own till, so it shows the
   * owner's theme. A POS with authentication always shows the default theme.
   * @param revision - The POS revision
   * @param ownerTheme - The theme of the POS owner, or null if it has none
   * @returns The theme key, or null for the default theme
   */
  public static themeFor(revision: PointOfSaleRevision, ownerTheme: string | null): string | null {
    return revision.useAuthentication ? null : ownerTheme;
  }

  /**
   * Transforms point of sale revisions into responses, including the theme of each POS.
   * Loads the themes of all owners in one query.
   * @param revisions - The revisions to transform
   */
  public static async revisionsToResponses(
    revisions: PointOfSaleRevision[],
  ): Promise<(PointOfSaleResponse | PointOfSaleWithContainersResponse)[]> {
    const ownerIds = Array.from(new Set(revisions
      .filter((r) => !r.useAuthentication)
      .map((r) => r.pointOfSale.owner.id)));
    const branding = await new OrganSettingsStore().getBranding(ownerIds);
    const themes = new Map(branding.map((b) => [b.organId, b.theme]));
    return revisions.map((r) => PointOfSaleService.revisionToResponse(r, themes.get(r.pointOfSale.owner.id) ?? null));
  }

  /**
   * Raw sql to deal with current revision.
   * @param revision
   */
  public static revisionSubQuery(revision?: number): string {
    if (revision) return `${revision}`;
    return AppDataSource.manager
      .createQueryBuilder(PointOfSale, 'pos')
      .select('pos.currentRevision')
      .where('pos.id = PointOfSaleRevision.pointOfSaleId').getSql();
  }

  /**
   * Query to return current point of sales.
   * @param filters - Parameters to query the point of sales with.
   * @param pagination
   * @param user
   */
  public async getPointsOfSale(
    filters: PointOfSaleParameters = {}, pagination: PaginationParameters = {}, user?: User,
  ): Promise<[PointOfSaleRevision[], number]> {
    const { take, skip } = pagination;

    const options = await PointOfSaleService.getOptions(filters, user);
    return this.manager.findAndCount(PointOfSaleRevision, { ...options, take, skip });
  }

  /**
   * Returns a single point of sale, or undefined when it does not exist or is soft-deleted.
   * @param pointOfSaleId - The point of sale to return.
   */
  public async getSinglePointOfSale(pointOfSaleId: number): Promise<PointOfSale | undefined> {
    return this.manager.findOne(PointOfSale, { where: { id: pointOfSaleId } });
  }

  /**
   * Returns a point of sale with its POS user, for relation checks.
   * @param pointOfSaleId - The point of sale to return.
   */
  public async getSinglePointOfSaleWithUser(pointOfSaleId: number): Promise<PointOfSale | undefined> {
    return this.manager.findOne(PointOfSale, {
      where: { id: pointOfSaleId },
      relations: { owner: true, user: true },
    });
  }

  /**
   * Returns the point of sale a point of sale user authenticates for.
   * @param userId - The point of sale user.
   */
  public async getPointOfSaleByUserId(userId: number): Promise<PointOfSale | undefined> {
    return this.manager.findOne(PointOfSale, { where: { user: { id: userId } } });
  }

  /**
   * Returns a point of sale and its owner's organ memberships, for the associates endpoint.
   * Memberships of deleted users are left out; the rest are sorted by index.
   * @param pointOfSaleId - The point of sale to return.
   */
  public async getPointOfSaleAssociates(
    pointOfSaleId: number,
  ): Promise<{ pointOfSale: PointOfSale; ownerMembers: OrganMembership[] } | undefined> {
    const pointOfSale = await this.manager.findOne(PointOfSale, {
      where: { id: pointOfSaleId },
      relations: { cashierRoles: true, ...UserService.getRelations<PointOfSale>({ base: 'owner' }) },
    });
    if (!pointOfSale) return undefined;
    const ownerMembers = await this.manager.find(OrganMembership, {
      where: { organId: pointOfSale.owner.id, user: { deleted: false } },
      relations: UserService.getRelations<OrganMembership>(),
      order: { index: 'ASC' },
    });
    return { pointOfSale, ownerMembers };
  }

  /**
   * Updates a PointOfSale by creating a new revision with the current revisions of its containers.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param update - The update to apply
   */
  public async updatePointOfSale(update: UpdatePointOfSaleParams): Promise<PointOfSaleRevision> {
    return runInTransaction(this.manager, async (m) => {
      const base = await m.findOne(PointOfSale, { where: { id: update.id } });
      if (base == null) throw new NotFoundError('Point of sale not found.');
      const containers = await m.findBy(Container, {
        id: In(update.containers),
      });
      const missing = [...new Set(update.containers)].filter((id) => !containers.some((c) => c.id === id));
      if (missing.length > 0) throw new NotFoundError(`Containers not found: ${missing.join(', ')}.`);

      const containerIds: { revision: number, container: { id: number } }[] = (
        containers.map((container) => (
          ({ revision: container.currentRevision, container: { id: container.id } }))));
      const containerRevisions: ContainerRevision[] = containerIds.length > 0
        ? await m.find(ContainerRevision, { where: containerIds })
        : [];
      const pointOfSaleRevision: PointOfSaleRevision = Object.assign(new PointOfSaleRevision(), {
        pointOfSale: base,
        containers: containerRevisions,
        name: update.name,
        // Increment revision.
        revision: base.currentRevision ? base.currentRevision + 1 : 1,
        useAuthentication: update.useAuthentication,
      });

      // First save revision.
      await m.save(pointOfSaleRevision);

      // Set roles
      if (Array.isArray(update.cashierRoleIds)) {
        base.cashierRoles = await m.find(Role, { where: { id: In(update.cashierRoleIds) } });
      }
      // Increment current revision.
      base.currentRevision = base.currentRevision ? base.currentRevision + 1 : 1;
      await m.save(base);

      const options = await PointOfSaleService.getOptions({ pointOfSaleId: base.id, returnContainers: true, returnProducts: true });
      return m.findOne(PointOfSaleRevision, { ...options });
    });
  }

  /**
   * Creates a new PointOfSale, together with the user it acts as.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param posRequest - The POS to be created.
   * @returns The first revision of the POS, or undefined if the owner does not exist.
   */
  public async createPointOfSale(
    posRequest: CreatePointOfSaleParams,
  ): Promise<PointOfSaleRevision | undefined> {
    return runInTransaction(this.manager, async (m) => {
      const owner = await m.findOne(User, UserService.getOptions({ id: posRequest.ownerId }));

      if (!owner) return undefined;

      const posUser = await m.save(User, {
        firstName: 'Point of Sale',
        type: UserType.POINT_OF_SALE,
        active: true,
        tosRequired: false,
      });
      const base = Object.assign(new PointOfSale(), {
        owner,
        user: posUser,
      });

      // Save the base and update.
      await m.save(base);
      const update: UpdatePointOfSaleParams = {
        ...posRequest,
        id: base.id,
      };
      return new PointOfSaleService(m).updatePointOfSale(update);
    });
  }

  /**
   * (Soft) delete a point of sale
   * @param pointOfSaleId
   */
  public async deletePointOfSale(pointOfSaleId: number): Promise<void> {
    const pointOfSale = await this.manager.findOne(PointOfSale, { where: { id: pointOfSaleId } });
    if (pointOfSale == null) {
      throw new NotFoundError('Point of sale not found');
    }
    await this.manager.softRemove(PointOfSale, pointOfSale);
  }

  /**
   * Test to see if the user can view a specified Point of Sale
   * @param userId - The User to test
   * @param pointOfSale - The Point of Sale to view
   */
  public static async canViewPointOfSale(userId: number, pointOfSale: PointOfSale)
    : Promise<boolean> {
    if (!pointOfSale) return false;
    return pointOfSale.owner.id === userId || pointOfSale.user?.id === userId;
  }

  public static async getOptions(params: PointOfSaleParameters, user?: User): Promise<FindManyOptions<PointOfSaleRevision>> {
    const filterMapping: FilterMapping = {
      pointOfSaleId: 'pointOfSaleId',
    };

    const relations: FindOptionsRelations<PointOfSaleRevision> = {
      pointOfSale: {
        owner: true,
        user: true,
        cashierRoles: true,
      },
    };

    if (params.returnContainers) {
      relations.containers = {
        container: {
          owner: true,
        },
      };
      if (params.returnProducts) {
        relations.containers.products = {
          product: {
            image: true,
            owner: true,
          },
          category: true,
          vat: true,
        };
      }
    }


    let revisionFilter: any = {};
    revisionFilter.revision = Raw(alias => `${alias} = (${this.revisionSubQuery(params.pointOfSaleRevision)})`);

    let owner: FindOptionsWhere<User> = {};
    if (user) {
      const organIds = (await new AuthenticationService().getMemberAuthenticators(user)).map((u) => u.id);
      owner = { id: In(organIds) };
    } else if (params.ownerId) {
      owner = { id: params.ownerId };
    }

    let where: FindOptionsWhere<PointOfSaleRevision> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      ...revisionFilter,
      pointOfSale: {
        deletedAt: IsNull(),
        owner,
      },
      containers: {
        container: {
          deletedAt: IsNull(),
        },
        products: {
          product: {
            deletedAt: IsNull(),
          },
        },
      },
    };

    const options: FindManyOptions<PointOfSaleRevision> = {
      where,
      order: { createdAt: 'ASC' },
      withDeleted: true,
    };

    return { ...options, relations };
  }
}
