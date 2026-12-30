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
import ProductRevision from '../entity/product/product-revision';
import ContainerService from './container-service';
import { PaginationParameters } from '../helpers/pagination';
import {
  CreatePointOfSaleParams,
  UpdatePointOfSaleParams,
  UpdatePointOfSaleWithRevisionParams,
} from '../controller/request/point-of-sale-request';
import AuthenticationService from './authentication-service';
import { ContainerWithProductsResponse } from '../controller/response/container-response';
import Role from '../entity/rbac/role';
import RBACService from './rbac-service';
import OrganSettingsStore from '../organ-settings/organ-settings-store';
import ServerSettingsStore from '../server-settings/server-settings-store';
import SettingsDefaults from '../server-settings/setting-defaults';
import { OpeningCategories } from '../entity/server-setting';
import OrganMembership from '../entity/organ/organ-membership';
import UserService from './user-service';
import QuickBuyService from './quick-buy-service';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import { ConflictError, NotFoundError } from '../errors';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import ProductOrdering from '../entity/point-of-sale/product-ordering';
import QRService from './qr-service';
import TillPairingService from './till-pairing-service';
import { currentRevisionSubQuery, nextRevision } from '../helpers/revisions';
import { lockRows } from '../helpers/lock-users';
import JsonWebToken from '../authentication/json-web-token';
import { applyCashierRoleAuthorization } from '../helpers/pos-authorization';
import TermsOfServiceService from './terms-of-service-service';

export interface PointOfSaleParameters {
  pointOfSaleId?: number;
  pointOfSaleRevision?: number;
  name?: string;
  ownerId?: number | number[];
  /**
   * Filter based on whether buyers have to authenticate themselves.
   */
  useAuthentication?: boolean;
  /**
   * If containers should be added to the response
   */
  returnContainers?: boolean
  /**
   * If products should be added to the response
   */
  returnProducts?: boolean
}

/**
 * The parts of a point of sale response that are not on the revision itself.
 */
export interface PointOfSaleDetails {
  /**
   * The theme of the POS owner, or null when it has none or was not looked up.
   */
  ownerTheme: string | null;
  containerCount: number;
  /**
   * The categories every POS opens on, from the server settings.
   */
  openingCategories: OpeningCategories;
}

export default class PointOfSaleService extends WithManager {

  public static asBasePointOfSaleInfoResponse(pos: PointOfSale): BasePointOfSaleInfoResponse {
    return {
      id: pos.id,
      revision: pos.currentRevision,
    };
  }

  public static asBasePointOfSaleResponse(revision: PointOfSaleRevision): BasePointOfSaleResponse {
    return {
      id: revision.pointOfSaleId,
      name: revision.name,
      revision: revision.revision,
      useAuthentication: revision.useAuthentication,
    };
  }

  /**
   * Transforms a point of sale revision into a response.
   * @param revision - The revision to convert, with its point of sale, owner, user and cashier roles loaded.
   * @param details - The theme of the POS owner, the number of containers and the opening categories. See
   * {@link getDetails} to load them for a list of revisions.
   * @private
   */
  public static asPointOfSaleResponse(
    revision: PointOfSaleRevision,
    details: PointOfSaleDetails = {
      ownerTheme: null,
      containerCount: revision.containers?.length,
      openingCategories: SettingsDefaults.openingCategories,
    },
  ): PointOfSaleResponse | PointOfSaleWithContainersResponse {
    const response: PointOfSaleResponse = {
      ...PointOfSaleService.asBasePointOfSaleResponse(revision),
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
      theme: PointOfSaleService.themeFor(revision, details.ownerTheme),
      themeOverride: revision.pointOfSale.themeOverride ?? null,
      containerCount: details.containerCount,
      openingCategories: details.openingCategories,
    };
    if (revision.containers) {
      return {
        ...response,
        containers: revision.containers.map((c) => ContainerService.asContainerResponse(c)) as ContainerWithProductsResponse[],
      };
    }
    return response;
  }

  /**
   * The theme a POS shows. A theme picked for the POS itself always wins. Otherwise a POS without
   * authentication is the organ's own till, so it shows the owner's theme, and a POS with
   * authentication shows the default theme.
   * @param revision - The POS revision
   * @param ownerTheme - The theme of the POS owner, or null if it has none
   * @returns The theme key, or null for the default theme
   */
  public static themeFor(revision: PointOfSaleRevision, ownerTheme: string | null): string | null {
    return revision.pointOfSale.themeOverride ?? (revision.useAuthentication ? null : ownerTheme);
  }

  /**
   * Loads the theme of the POS owner, the number of containers and the opening categories for each
   * point of sale revision. Uses one query for each of the three. The theme query only looks
   * up owners of POSs without authentication.
   * @param revisions - The revisions to load details for
   */
  public async getDetails(
    revisions: PointOfSaleRevision[],
  ): Promise<Map<PointOfSaleRevision, PointOfSaleDetails>> {
    const ownerIds = Array.from(new Set(revisions
      .filter((r) => !r.useAuthentication)
      .map((r) => r.pointOfSale.owner.id)));
    const branding = await new OrganSettingsStore().getBranding(ownerIds);
    const themes = new Map(branding.map((b) => [b.organId, b.theme]));
    const containerCounts = await this.countContainers(revisions.filter((r) => !r.containers));
    const openingCategories = await ServerSettingsStore.getSettingFromDatabase('openingCategories')
      ?? SettingsDefaults.openingCategories;
    return new Map(revisions.map((r) => [r, {
      ownerTheme: themes.get(r.pointOfSale.owner.id) ?? null,
      containerCount: r.containers?.length ?? containerCounts.get(`${r.pointOfSaleId}-${r.revision}`) ?? 0,
      openingCategories,
    }]));
  }

  /**
   * Counts the containers of point of sale revisions in one query. Counts the same containers as
   * {@link getOptions} loads, so a count always matches the containers of the single POS.
   * @param revisions - The revisions to count the containers of
   * @returns The counts by `pointOfSaleId-revision`. Revisions without containers are left out.
   */
  private async countContainers(revisions: PointOfSaleRevision[]): Promise<Map<string, number>> {
    if (revisions.length === 0) return new Map();
    const counts = await this.manager.createQueryBuilder(PointOfSaleRevision, 'posRevision')
      .withDeleted()
      .select('posRevision.pointOfSaleId', 'pointOfSaleId')
      .addSelect('posRevision.revision', 'revision')
      .addSelect('COUNT(DISTINCT container.id)', 'count')
      .innerJoin('posRevision.containers', 'containerRevision')
      .innerJoin('containerRevision.container', 'container')
      .leftJoin('containerRevision.products', 'productRevision')
      .leftJoin('productRevision.product', 'product')
      .whereInIds(revisions.map(({ pointOfSaleId, revision }) => ({ pointOfSaleId, revision })))
      .andWhere('container.deletedAt IS NULL')
      .andWhere('product.deletedAt IS NULL')
      .groupBy('posRevision.pointOfSaleId')
      .addGroupBy('posRevision.revision')
      .getRawMany<{ pointOfSaleId: number, revision: number, count: number | string }>();
    return new Map(counts.map((c) => [`${c.pointOfSaleId}-${c.revision}`, Number(c.count)]));
  }

  /**
   * SQL for the current revision id of a point of sale, or the given revision when one is supplied.
   * @param revision - An explicit revision to use instead of the current one.
   */
  public static revisionSubQuery(revision?: number): string {
    return currentRevisionSubQuery(PointOfSale, 'PointOfSaleRevision.pointOfSaleId', revision);
  }

  /**
   * Query to return current point of sales, sorted by name.
   * @param filters - Parameters to query the point of sales with.
   * @param pagination - Page to return; the count covers all pages.
   * @param user - Only return points of sale owned by this user or their organs. Overrides `filters.ownerId`.
   */
  public async getPointsOfSale(
    filters: PointOfSaleParameters = {}, pagination: PaginationParameters = {}, user?: User,
  ): Promise<[PointOfSaleRevision[], number]> {
    const { take, skip } = pagination;

    const ownerId = user
      ? (await new AuthenticationService(this.manager).getMemberAuthenticators(user)).map((u) => u.id)
      : filters.ownerId;
    const options = PointOfSaleService.getOptions({ ...filters, ownerId });
    return this.manager.findAndCount(PointOfSaleRevision, { ...options, take, skip });
  }

  /**
   * Returns the products in the current revision of a point of sale.
   * A product that appears in multiple containers of the point of sale is returned once.
   * @param pointOfSaleId - The point of sale whose products to return.
   * @param pagination - Pagination parameters.
   * @returns The product revisions and total count, or an empty list when the point of sale
   * does not exist, is soft deleted or has no current revision.
   */
  public async getPointOfSaleProducts(
    pointOfSaleId: number, pagination: PaginationParameters = {},
  ): Promise<[ProductRevision[], number]> {
    const pointOfSale = await this.manager.findOne(PointOfSale, { where: { id: pointOfSaleId } });
    if (!pointOfSale || pointOfSale.currentRevision == null) return [[], 0];

    const { take, skip } = pagination;
    return this.manager.findAndCount(ProductRevision, {
      where: {
        containers: {
          container: { deletedAt: IsNull() },
          pointsOfSale: { pointOfSaleId, revision: pointOfSale.currentRevision },
        },
        product: { deletedAt: IsNull() },
      },
      relations: { product: { owner: true, image: true }, vat: true, category: true },
      order: { name: 'ASC', productId: 'ASC' },
      withDeleted: true,
      take,
      skip,
    });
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
   */
  public async getPointOfSaleByUserId(userId: number): Promise<PointOfSale | undefined> {
    return this.manager.findOne(PointOfSale, { where: { user: { id: userId } } });
  }

  /**
   * Returns the current revisions of the points of sale that the given users authenticate for, in
   * one query. Includes soft-deleted points of sale, so that history can still name them.
   * @param userIds - The users to look up. Users that are not of a point of sale are left out.
   * @returns The revisions by the id of the user, with only the ids of `pointOfSale` and its `user` loaded.
   */
  public async getCurrentRevisionsByUserIds(userIds: number[]): Promise<Map<number, PointOfSaleRevision>> {
    if (userIds.length === 0) return new Map();
    // Compares with the joined point of sale: revisionSubQuery finds no revision of a deleted one.
    const revisions = await this.manager.createQueryBuilder(PointOfSaleRevision, 'revision')
      .withDeleted()
      .innerJoin('revision.pointOfSale', 'pointOfSale')
      .innerJoin('pointOfSale.user', 'user')
      .addSelect(['pointOfSale.id', 'user.id'])
      .where('user.id IN (:...userIds)', { userIds })
      .andWhere('revision.revision = pointOfSale.currentRevision')
      .getMany();
    return new Map(revisions.map((r) => [r.pointOfSale.user.id, r]));
  }

  /**
   * Resolves the point of sale that applies to a token: the one named by `posId` for a
   * lesser token, or the one a `POINT_OF_SALE` user authenticates for. Includes
   * soft-deleted points of sale, so deleting one after unpairing cannot revive its tokens.
   * @param posId - The point of sale scoped by a lesser token, if any.
   * @param user - The user the token belongs to.
   * @returns The point of sale token version, or `undefined` when the token is not
   * related to a point of sale or no such point of sale exists.
   */
  public async getTokenVersion(posId: number | undefined, user: User): Promise<number | undefined> {
    if (posId === undefined && user.type !== UserType.POINT_OF_SALE) return undefined;
    const pointOfSale = await this.manager.findOne(PointOfSale, {
      where: posId !== undefined ? { id: posId } : { user: { id: user.id } },
      select: { id: true, tokenVersion: true },
      loadEagerRelations: false,
      withDeleted: true,
    });
    return pointOfSale?.tokenVersion;
  }

  /**
   * Whether unpairing the token's point of sale revoked it. A token without the claim
   * was signed before token versions existed and counts as version 0. When no point of
   * sale applies or exists, this check does not revoke the token.
   * @param token - The token to check.
   */
  public async isTokenRevoked(token: JsonWebToken): Promise<boolean> {
    const version = await this.getTokenVersion(token.posId, token.user);
    return version !== undefined && (token.posTokenVersion ?? 0) !== version;
  }

  /**
   * Returns a point of sale and the users who may ring up a sale for someone else on it:
   * eligible members of the owning organ, ordered by index, and eligible users authorised
   * through its cashier roles, for the associates endpoint. Leaves out integrations, because nobody
   * else can record a sale in their name.
   * @param pointOfSaleId - The point of sale to return.
   */
  public async getPointOfSaleAssociates(
    pointOfSaleId: number,
  ): Promise<{
    pointOfSale: PointOfSale;
    ownerMembers: OrganMembership[];
    cashiers: User[];
  } | undefined> {
    const pointOfSale = await this.manager.findOne(PointOfSale, {
      where: { id: pointOfSaleId },
      relations: { cashierRoles: true, ...UserService.getRelations<PointOfSale>({ base: 'owner' }) },
    });
    if (!pointOfSale) return undefined;

    const ownerMemberships = await this.manager.find(OrganMembership, {
      where: { organId: pointOfSale.owner.id, user: { deleted: false } },
      relations: UserService.getRelations<OrganMembership>(),
      order: { index: 'ASC' },
    });

    const cashierCandidates = await applyCashierRoleAuthorization(
      this.manager.createQueryBuilder(User, 'user')
        .leftJoinAndSelect('user.pointOfSale', 'pointOfSale')
        .leftJoinAndSelect('user.memberUser', 'memberUser')
        .where('user.type NOT IN (:...systemTypes)', { systemTypes: [UserType.POINT_OF_SALE, UserType.INTEGRATION] })
        .orderBy('user.id', 'DESC'),
      'user',
      pointOfSale,
    ).getMany();

    const eligibleIds = await this.eligibleAssociateUserIds([
      ...ownerMemberships.map((membership) => membership.user),
      ...cashierCandidates,
    ]);

    return {
      pointOfSale,
      ownerMembers: ownerMemberships.filter((membership) => eligibleIds.has(membership.userId)),
      cashiers: cashierCandidates.filter((user) => eligibleIds.has(user.id)),
    };
  }

  /**
   * The ids of the users who may take part in a new sale: active, not deleted, and having
   * accepted the current terms of service when they are required to.
   * @param users - The candidate users.
   */
  private async eligibleAssociateUserIds(users: User[]): Promise<Set<number>> {
    const active = users.filter((user) => user.active && !user.deleted);
    if (active.length === 0) return new Set();
    return new TermsOfServiceService(this.manager).getUsersAcceptedCurrent(active);
  }

  /**
   * The fields of the current revision of a point of sale recorded in the audit log.
   * @param pointOfSale - The point of sale, with its cashier roles loaded.
   */
  private async auditedFields(pointOfSale: PointOfSale): Promise<Record<string, unknown>> {
    const revision = await this.manager.findOne(PointOfSaleRevision, {
      where: { pointOfSaleId: pointOfSale.id, revision: pointOfSale.currentRevision },
      relations: { containers: true },
    });
    return {
      revision: pointOfSale.currentRevision,
      name: revision?.name,
      useAuthentication: revision?.useAuthentication,
      containers: (revision?.containers ?? []).map((c) => c.containerId).sort((a, b) => a - b),
      cashierRoles: pointOfSale.cashierRoles.map((r) => r.id).sort((a, b) => a - b),
      themeOverride: pointOfSale.themeOverride ?? null,
    };
  }

  /**
   * Updates a point of sale on behalf of a user, together with the audit entry for it.
   * See {@link revisePointOfSale}.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param update - The update to apply
   * @param actor - The user updating the point of sale, recorded in the audit log.
   * @throws NotFoundError when the point of sale or one of the containers does not exist.
   * @throws ConflictError when the point of sale has a newer revision than the update.
   */
  public async updatePointOfSale(update: UpdatePointOfSaleWithRevisionParams, actor: User): Promise<PointOfSaleRevision> {
    return runInSerialTransaction(this.manager, async (m) => {
      await lockRows(m, PointOfSale, [update.id]);
      const pointOfSale = await m.findOne(PointOfSale, {
        where: { id: update.id }, relations: { cashierRoles: true },
      });
      if (!pointOfSale) throw new NotFoundError('Point of sale not found.');
      if (pointOfSale.currentRevision !== update.revision) {
        throw new ConflictError('Point of sale was updated by someone else. Reload it and try again.');
      }

      const service = new PointOfSaleService(m);
      const previous = await service.auditedFields(pointOfSale);
      const updated = await service.revisePointOfSale(update);
      await new AuditService(m).log(actor, {
        action: AuditAction.POINT_OF_SALE_UPDATE,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: update.id,
        changes: AuditService.diff(previous, await service.auditedFields(updated.pointOfSale)),
      });
      return updated;
    });
  }

  /**
   * Updates a PointOfSale by creating a new revision with the current revisions of its containers.
   * Writes no audit entry: use it to propagate a change made elsewhere, such as a container update.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param update - The update to apply
   */
  public async revisePointOfSale(update: UpdatePointOfSaleParams): Promise<PointOfSaleRevision> {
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
      const revision = nextRevision(base);
      const pointOfSaleRevision: PointOfSaleRevision = Object.assign(new PointOfSaleRevision(), {
        pointOfSale: base,
        containers: containerRevisions,
        name: update.name,
        revision,
        useAuthentication: update.useAuthentication,
      });

      await m.save(pointOfSaleRevision);

      if (Array.isArray(update.cashierRoleIds)) {
        base.cashierRoles = await m.find(Role, { where: { id: In(update.cashierRoleIds) } });
      }
      if (update.themeOverride !== undefined) base.themeOverride = update.themeOverride;
      base.currentRevision = revision;
      await m.save(base);

      const options = PointOfSaleService.getOptions({ pointOfSaleId: base.id, returnContainers: true, returnProducts: true });
      return m.findOne(PointOfSaleRevision, { ...options });
    });
  }

  /**
   * Creates a new PointOfSale, together with the user it acts as and the audit entry for it.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param posRequest - The POS to be created.
   * @param actor - The user creating the point of sale, recorded in the audit log.
   * @returns The first revision of the POS, or undefined if the owner does not exist.
   */
  public async createPointOfSale(
    posRequest: CreatePointOfSaleParams, actor: User,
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

      await m.save(base);
      const update: UpdatePointOfSaleParams = {
        ...posRequest,
        id: base.id,
      };
      const service = new PointOfSaleService(m);
      const created = await service.revisePointOfSale(update);
      const {
        name, useAuthentication, containers, cashierRoles, themeOverride,
      } = await service.auditedFields(created.pointOfSale);
      await new AuditService(m).log(actor, {
        action: AuditAction.POINT_OF_SALE_CREATE,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: base.id,
        changes: { name, useAuthentication, ownerId: owner.id, containers, cashierRoles, themeOverride },
      });
      return created;
    });
  }

  /**
   * Ends all tokens of a point of sale without deleting it: increments its token version,
   * removes the API key of its user, cancels its QR login sessions that are pending or can still
   * be claimed, and closes its approved till pairing sessions. Writes the audit entry in the same
   * transaction.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param pointOfSaleId - The point of sale to unpair.
   * @param actor - The user unpairing the point of sale, recorded in the audit log.
   * @throws NotFoundError when the point of sale does not exist or is soft-deleted.
   */
  public async unpairPointOfSale(pointOfSaleId: number, actor: User): Promise<void> {
    return runInSerialTransaction(this.manager, async (m) => {
      await lockRows(m, PointOfSale, [pointOfSaleId]);
      const pointOfSale = await m.findOne(PointOfSale, {
        where: { id: pointOfSaleId }, relations: { user: true },
      });
      if (pointOfSale == null) {
        throw new NotFoundError('Point of sale not found');
      }
      await m.increment(PointOfSale, { id: pointOfSaleId }, 'tokenVersion', 1);
      await new AuthenticationService(m).deleteKeyAuthenticator(pointOfSale.user.id, actor);
      await new QRService(m).cancelOpenSessions(pointOfSaleId);
      await new TillPairingService(m).closeSessions(pointOfSaleId);
      await new AuditService(m).log(actor, {
        action: AuditAction.POINT_OF_SALE_UNPAIR,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: pointOfSaleId,
      });
    });
  }

  /**
   * (Soft) delete a point of sale, increment its token version and close the user it acts as.
   * That revokes the tokens of the point of sale and lesser tokens scoped to it at once. Its API
   * key, product order and quick-buy spots are removed, its open QR login sessions are cancelled and its approved
   * till pairing sessions are closed. The audit entry is written in the same transaction.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param pointOfSaleId - The point of sale to delete
   * @param actor - The user deleting the point of sale, recorded in the audit log.
   * @throws NotFoundError when the point of sale does not exist.
   */
  public async deletePointOfSale(pointOfSaleId: number, actor: User): Promise<void> {
    return runInSerialTransaction(this.manager, async (m) => {
      await lockRows(m, PointOfSale, [pointOfSaleId]);
      const pointOfSale = await m.findOne(PointOfSale, {
        where: { id: pointOfSaleId }, relations: { user: true },
      });
      if (pointOfSale == null) {
        throw new NotFoundError('Point of sale not found');
      }
      await m.increment(PointOfSale, { id: pointOfSaleId }, 'tokenVersion', 1);
      await new TillPairingService(m).closeSessions(pointOfSaleId);
      await m.softRemove(PointOfSale, pointOfSale);

      // Not UserService.closeUser: it checks the balance, which POS users do not have.
      const { user } = pointOfSale;
      await m.update(User, user.id, { deleted: true, active: false, canGoIntoDebt: false });
      await new AuthenticationService(m).deleteKeyAuthenticator(user.id, actor);
      await new QRService(m).cancelOpenSessions(pointOfSaleId);
      await m.delete(ProductOrdering, { posId: pointOfSaleId });
      await new QuickBuyService(m).deleteSpotsOfPointOfSale(pointOfSaleId);
      await new AuditService(m).log(actor, {
        action: AuditAction.POINT_OF_SALE_DELETE,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: pointOfSaleId,
        // A point of sale is soft deleted, so its last revision still says what it was.
        changes: { revision: pointOfSale.currentRevision },
      });
    });
  }

  /**
   * Records that a user exchanged their session for a token of the point of sale. The token itself
   * is not stored, so this entry is the only trace of who set up a till.
   * @param pointOfSaleId - The point of sale the token was issued for.
   * @param actor - The user whose session was exchanged.
   * @param authenticatedAtPointOfSaleId - The till the user signed in at, for a lesser token.
   */
  public async recordTokenExchange(
    pointOfSaleId: number, actor: User, authenticatedAtPointOfSaleId?: number,
  ): Promise<void> {
    await new AuditService(this.manager).log(actor, {
      action: AuditAction.POINT_OF_SALE_PAIR,
      entityType: AuditEntityType.POINT_OF_SALE,
      entityId: pointOfSaleId,
      changes: { method: 'token_exchange', authenticatedAtPointOfSaleId },
    });
  }

  /**
   * A user can view a point of sale when they own it or are its POS user.
   */
  public static async canViewPointOfSale(userId: number, pointOfSale: PointOfSale)
  : Promise<boolean> {
    if (!pointOfSale) return false;
    return pointOfSale.owner.id === userId || pointOfSale.user?.id === userId;
  }

  public static getOptions(params: PointOfSaleParameters): FindManyOptions<PointOfSaleRevision> {
    const filterMapping: FilterMapping = {
      pointOfSaleId: 'pointOfSaleId',
      name: '%name%',
      useAuthentication: 'useAuthentication',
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
    if (params.ownerId !== undefined) {
      owner = { id: Array.isArray(params.ownerId) ? In(params.ownerId) : params.ownerId };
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
      order: { name: 'ASC', pointOfSaleId: 'ASC' },
      withDeleted: true,
    };

    return { ...options, relations };
  }
}
