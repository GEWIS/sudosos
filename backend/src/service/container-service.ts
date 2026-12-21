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
 * This is the module page of the container-service.
 *
 * @module catalogue/containers
 */

import { EntityManager, FindManyOptions, FindOptionsRelations, FindOptionsWhere, In, IsNull, Raw } from 'typeorm';
import {
  BaseContainerResponse,
  ContainerResponse,
  ContainerWithProductsResponse,
} from '../controller/response/container-response';
import Container from '../entity/container/container';
import ContainerRevision from '../entity/container/container-revision';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import ProductRevision from '../entity/product/product-revision';
import Product from '../entity/product/product';
import { PaginationParameters } from '../helpers/pagination';
import { RequestWithToken } from '../middleware/token-middleware';
import { asBoolean, asNumber, asString } from '../helpers/validators';
import { CreateContainerParams, UpdateContainerParams } from '../controller/request/container-request';
import User from '../entity/user/user';
import { UpdatePointOfSaleParams } from '../controller/request/point-of-sale-request';
import PointOfSaleService from './point-of-sale-service';
import ProductService from './product-service';
import AuthenticationService from './authentication-service';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import WithManager, { runInTransaction } from '../database/with-manager';
import { AppDataSource } from '../database/app-data-source';
import { NotFoundError } from '../errors';
import UserService from './user-service';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

interface ContainerVisibility {
  own: boolean;
  public: boolean;
}

/**
 * Define container filtering parameters used to filter query results.
 */
export interface ContainerFilterParameters {
  /**
   * Filter based on pointOfSale id.
   */
  posId?: number;
  /**
   * Filter based on pointOfSale revision.
   */
  posRevision?: number;
  /**
   * Whether to select public containers.
   */
  public?: boolean;
  /**
   * Filter based on container id.
   */
  containerId?: number;
  /**
   * Filter based on container revision.
   */
  containerRevision?: number;
  /**
   * Filter based on a partial match of the container name.
   */
  containerName?: string;
  /**
   * Filter based on container owner.
   */
  ownerId?: number;
  /**
   * Filter on containers related to the given user.
   */
  userId?: number;
  returnProducts?: boolean;
  productId?: number;
  returnPointsOfSale?: boolean;
}

/**
 * Parse container filter parameters from the query string of an HTTP GET request.
 */
export function parseGetContainerFilters(
  req: RequestWithToken,
  options: { includeOwnerId?: boolean; includePublic?: boolean } = {},
): ContainerFilterParameters {
  const { includeOwnerId = true, includePublic = true } = options;

  const filters: ContainerFilterParameters = {
    ownerId: includeOwnerId ? asNumber(req.query.ownerId) : undefined,
    containerName: asString(req.query.containerName),
    public: includePublic ? asBoolean(req.query.public) : undefined,
  };

  return filters;
}

/**
 * Service class for the `container` entity.
 */
export default class ContainerService extends WithManager {

  public static revisionToBaseResponse(revision: ContainerRevision): BaseContainerResponse {
    return {
      id: revision.containerId,
      name: revision.name,
      revision: revision.revision,
      public: revision.container.public,
    };
  }

  public static revisionToResponse(revision: ContainerRevision): ContainerResponse | ContainerWithProductsResponse {
    const response: ContainerResponse = {
      id: revision.containerId,
      revision: revision.revision,
      name: revision.name,
      createdAt: revision.container.createdAt.toISOString(),
      updatedAt: revision.container.updatedAt.toISOString(),
      public: revision.container.public,
      owner: {
        id: revision.container.owner.id,
        firstName: revision.container.owner.firstName,
        lastName: revision.container.owner.lastName,
      },
    };
    if (revision.products) {
      return {
        ...response,
        products: revision.products.map((p) => ProductService.revisionToResponse(p)),
      };
    }
    return response;
  }

  public static revisionSubQuery(revision?: number): string {
    if (revision) return `${revision}`;
    return AppDataSource.manager
      .createQueryBuilder(Container, 'container')
      .select('container.currentRevision')
      .where('`container`.`id` = `ContainerRevision`.`containerId`').getSql();
  }

  /**
   * Query for getting all containers.
   * @param filters
   * @param pagination
   * @param user
   */
  public async getContainers(
    filters: ContainerFilterParameters = {}, pagination: PaginationParameters = {}, user?: User,
  ): Promise<[ContainerRevision[], number]> {
    const { take, skip } = pagination;

    const options = await ContainerService.getOptions(filters, user, this.manager);
    return this.manager.findAndCount(ContainerRevision, { ...options, take, skip });
  }

  public async getSingleContainer(filters: ContainerFilterParameters = {}): Promise<ContainerRevision | undefined> {
    const options = await ContainerService.getOptions(filters, undefined, this.manager);
    const container = await this.manager.findOne(ContainerRevision, { ...options });
    return container ?? undefined;
  }

  /**
   * The fields of a container revision recorded in the audit log when a container is updated.
   * @param revision - the revision, with its container and products loaded.
   */
  private static auditedFields(revision: ContainerRevision | null): Record<string, unknown> {
    if (!revision) return {};
    return {
      revision: revision.revision,
      name: revision.name,
      public: revision.container?.public,
      products: (revision.products ?? []).map((p) => p.productId).sort((a, b) => a - b),
    };
  }

  /**
   * Creates a new container, together with the audit entry for it.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param container - The params that describe the container to be created.
   * @param actor - The user creating the container, recorded in the audit log.
   * @returns The first revision of the container, or undefined if the owner does not exist.
   */
  public async createContainer(container: CreateContainerParams, actor: User)
    : Promise<ContainerRevision | undefined> {
    return runInTransaction(this.manager, async (m) => {
      const owner = await m.findOne(User, UserService.getOptions({ id: container.ownerId }));

      if (!owner) return undefined;

      const base = Object.assign(new Container(), {
        public: container.public,
        owner,
      });

      // Save the base.
      await m.save(base);

      const update: UpdateContainerParams = {
        ...container,
        id: base.id,
      };

      const created = await new ContainerService(m).reviseContainer(update);
      await new AuditService(m).log(actor, {
        action: AuditAction.CONTAINER_CREATE,
        entityType: AuditEntityType.CONTAINER,
        entityId: created.containerId,
        changes: {
          name: container.name,
          public: container.public,
          ownerId: container.ownerId,
          products: ContainerService.auditedFields(created).products,
        },
      });
      return created;
    });
  }

  /**
   * Updates a container on behalf of a user, together with the audit entry for it.
   * See {@link reviseContainer}.
   * @param update - The container update
   * @param actor - The user updating the container, recorded in the audit log.
   * @throws NotFoundError when the container does not exist.
   */
  public async updateContainer(update: UpdateContainerParams, actor: User): Promise<ContainerRevision> {
    return runInTransaction(this.manager, async (m) => {
      const container = await m.findOne(Container, { where: { id: update.id } });
      if (!container) throw new NotFoundError('Container not found.');

      const previous = await m.findOne(ContainerRevision, {
        where: { containerId: update.id, revision: container.currentRevision },
        relations: { container: true, products: true },
      });
      const updated = await new ContainerService(m).reviseContainer(update);
      await new AuditService(m).log(actor, {
        action: AuditAction.CONTAINER_UPDATE,
        entityType: AuditEntityType.CONTAINER,
        entityId: update.id,
        changes: AuditService.diff(ContainerService.auditedFields(previous), ContainerService.auditedFields(updated)),
      });
      return updated;
    });
  }

  /**
   * Updates a container by directly creating a revision, and propagates the new
   * revision to the points of sale that hold the container. Writes no audit entry:
   * use it to propagate a change made elsewhere, such as a product update.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param update - The container update
   */
  public async reviseContainer(update: UpdateContainerParams): Promise<ContainerRevision> {
    return runInTransaction(this.manager, async (m) => {
      const base = await m.findOne(Container, { where: { id: update.id } });

      if (base == null) throw new NotFoundError('Container not found.');

      // Get the latest revisions of the products that are not deleted.
      const opt = await ProductService.getOptions({});
      const productWhere = opt.where as FindOptionsWhere<ProductRevision>;
      const where: FindOptionsWhere<ProductRevision> = {
        ...productWhere,
        product: {
          ...(productWhere.product as FindOptionsWhere<Product>),
          id: In(update.products),
        },
      };
      const productRevisions = await m.find(ProductRevision, { ...opt, where });

      // Set base container and apply new revision.
      const containerRevision: ContainerRevision = Object.assign(new ContainerRevision(), {
        container: base,
        products: productRevisions,
        name: update.name,
        // Increment revision.
        revision: base.currentRevision ? base.currentRevision + 1 : 1,
      });

      // First save revision.
      await m.save(containerRevision);

      // Increment current revision.
      base.currentRevision = base.currentRevision ? base.currentRevision + 1 : 1;
      base.public = update.public;
      await m.save(base);
      await new ContainerService(m).propagateContainerUpdate(base.id);

      const options = await ContainerService.getOptions({ containerId: base.id, returnProducts: true });
      return m.findOne(ContainerRevision, { ...options });
    });
  }

  /**
   * (Soft) delete a container, and remove it from the points of sale that hold it.
   * The audit entry is written in the same transaction.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param containerId - The container to delete
   * @param actor - The user deleting the container, recorded in the audit log.
   * @throws NotFoundError when the container does not exist.
   */
  public async deleteContainer(containerId: number, actor: User): Promise<void> {
    return runInTransaction(this.manager, async (m) => {
      const options = await ContainerService.getOptions({ containerId: containerId, returnPointsOfSale: true });
      const containerRevision = await m.findOne(ContainerRevision, options);

      if (containerRevision == null) {
        throw new NotFoundError('Container not found');
      }

      // Propagate deletion to points of sale: explicitly remove this (just deleted) container
      const { pointsOfSale } = containerRevision;
      pointsOfSale.forEach((p) => p.containers = p.containers.filter((c) => c.containerId !== containerId));

      // Make sure to filter out deleted and non-current pos
      const current = pointsOfSale
        .filter((p) => p.pointOfSale.deletedAt == null && p.revision === p.pointOfSale.currentRevision)
        .filter((p, index, self) => (
          index === self.findIndex((p2) => p.pointOfSale.id === p2.pointOfSale.id)
        ));
      await new ContainerService(m).executePropagation(current);

      await m.softRemove(containerRevision.container);
      await new AuditService(m).log(actor, {
        action: AuditAction.CONTAINER_DELETE,
        entityType: AuditEntityType.CONTAINER,
        entityId: containerId,
        // A container is soft deleted, so its last revision still says what it was.
        changes: { revision: containerRevision.container.currentRevision },
      });
    });
  }

  /**
   * @returns the container with its owner, or null when it does not exist or is deleted.
   */
  public async getContainerWithOwner(containerId: number): Promise<Container | null> {
    return this.manager.findOne(Container, { where: { id: containerId }, relations: { owner: true } });
  }

  /**
   * Returns a single container, or undefined when it does not exist or is deleted.
   * @param containerId - The container to return.
   */
  public async getContainerById(containerId: number): Promise<Container | undefined> {
    return (await this.getContainerWithOwner(containerId)) ?? undefined;
  }

  /**
   * Returns all non-deleted containers with their owners.
   * @param containerIds - The containers to return.
   */
  public async getContainersByIds(containerIds: number[]): Promise<Container[]> {
    if (containerIds.length === 0) return [];
    return this.manager.find(Container, {
      where: { id: In(containerIds) },
      relations: { owner: true },
    });
  }

  /**
   * Given a set of points of sale, update those point of sale
   * (for example when one of their containers are updated/deleted)
   * @param pointsOfSale - The points of sale to revise
   * @private
   */
  private async executePropagation(pointsOfSale: PointOfSaleRevision[]) {
    // Deleted points of sale might still be given, so we filter these manually to prevent unnecessary updates
    const pos = pointsOfSale.filter((p) => p.pointOfSale && p.pointOfSale.deletedAt == null);
    for (const p of pos) {
      const update: UpdatePointOfSaleParams = {
        containers: p.containers.filter((c) => c.container.deletedAt == null).map((c: ContainerRevision) => c.container.id),
        useAuthentication: p.useAuthentication,
        name: p.name,
        id: p.pointOfSale.id,
      };
      await new PointOfSaleService(this.manager).revisePointOfSale(update);
    }
  }

  /**
   * Propagates the container update to all point of sales.
   *
   * All POS that contain the previous version of this container
   * will be revised to include the new revision. A private container is instead removed
   * from the POS of other owners, as those may not hold it.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param containerId - The container to propagate
   */
  public async propagateContainerUpdate(containerId: number): Promise<void> {
    return runInTransaction(this.manager, async (m) => {
      const container = await m.findOne(Container, { where: { id: containerId } });
      if (!container) return;

      // Retrieve all outdated POS with this container where any of those container revisions are lower than
      // the current container revision
      const outdated = await m.createQueryBuilder(PointOfSaleRevision, 'posRevision')
        .innerJoin('posRevision.pointOfSale', 'pos',
          'pos.currentRevision = posRevision.revision and pos.deletedAt IS null')
        .innerJoin('posRevision.containers', 'containerRevision',
          'containerRevision.containerId = :containerId AND containerRevision.revision < :revision',
          { containerId, revision: container.currentRevision })
        .getMany();
      if (outdated.length === 0) return;

      const pos = await m.find(PointOfSaleRevision, {
        where: outdated.map((p) => ({ pointOfSaleId: p.pointOfSaleId, revision: p.revision })),
        relations: { pointOfSale: { owner: true }, containers: true },
        withDeleted: true,
      });

      if (!container.public) {
        pos.filter((p) => p.pointOfSale.owner.id !== container.owner.id)
          .forEach((p) => { p.containers = p.containers.filter((c) => c.containerId !== containerId); });
      }

      await new ContainerService(m).executePropagation(pos);
    });
  }

  /**
   * Test to see if the user can view a specified container
   * @param userId - The User to test
   * @param container - The container to view
   */
  public static async canViewContainer(userId: number, container: Container)
    : Promise<ContainerVisibility> {
    const result: ContainerVisibility = { own: false, public: false };
    if (!container) return result;
    if (container.owner.id === userId) result.own = true;
    if (container.public) result.public = true;
    return result;
  }

  /**
   * Returns the options for the query
   * @param params
   * @param user
   * @param manager
   */
  public static async getOptions(
    params: ContainerFilterParameters,
    user?: User,
    manager: EntityManager = AppDataSource.manager,
  ): Promise<FindManyOptions<ContainerRevision>> {
    const filterMapping: FilterMapping = {
      containerId: 'containerId',
      containerName: '%name%',
    };

    const relations: FindOptionsRelations<ContainerRevision> = {
      container: {
        owner: true,
      },
    };

    if (params.returnPointsOfSale) relations.pointsOfSale = {
      pointOfSale: true,
      containers: true,
    };

    if (params.returnProducts) relations.products = {
      product: {
        image: true,
        owner: true,
      },
      vat: true,
      category: true,
    };

    let owner: FindOptionsWhere<User> = {};
    if (user) {
      const organIds = (await new AuthenticationService().getMemberAuthenticators(user)).map((u) => u.id);
      owner = { id: In(organIds) };
    } else if (params.ownerId !== undefined) {
      owner = { id: params.ownerId };
    }

    let revisionFilter: any = {};
    // Do not filter on revision if we are getting a specific POS
    if (!params.posId && !params.posRevision) {
      revisionFilter.revision = Raw(alias => `${alias} = (${this.revisionSubQuery(params.containerRevision)})`);
    }

    let posRevision = params.posRevision;
    let matchesPointOfSale = true;
    // Without an explicit POS revision, scope to the POS's current revision.
    if (params.posId !== undefined && posRevision === undefined) {
      const pointOfSale = await manager.findOne(PointOfSale, {
        where: { id: params.posId },
      });
      if (pointOfSale?.currentRevision == null) {
        matchesPointOfSale = false;
      } else {
        posRevision = pointOfSale.currentRevision;
      }
    }

    let where: FindOptionsWhere<ContainerRevision> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      ...(!matchesPointOfSale ? { containerId: In([]) } : {}),
      ...revisionFilter,
      pointsOfSale: {
        pointOfSaleId: params.posId,
        revision: posRevision,
      },
      container: {
        deletedAt: IsNull(),
        owner,
        ...(params.public !== undefined ? { public: params.public } : {}),
      },
      products: {
        product: {
          deletedAt: IsNull(),
        },
      },
    };

    const options: FindManyOptions<ContainerRevision> = {
      where,
      order: { createdAt: 'ASC' },
      withDeleted: true,
    };

    return { ...options, relations };
  }
}
