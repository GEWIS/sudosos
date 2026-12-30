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

import { DataSource, In, IsNull, Not } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import sinon from 'sinon';
import User, { UserType } from '../../../src/entity/user/user';
import TermsOfServiceAcceptance from '../../../src/entity/user/terms-of-service-acceptance';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import Container from '../../../src/entity/container/container';
import ContainerRevision from '../../../src/entity/container/container-revision';
import ProductRevision from '../../../src/entity/product/product-revision';
import Product from '../../../src/entity/product/product';
import Role from '../../../src/entity/rbac/role';
import RoleUserType from '../../../src/entity/rbac/role-user-type';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import TransactionService from '../../../src/service/transaction-service';
import { SELLER_ROLE } from '../../../src/rbac/default-roles';
import { ConflictError, NotFoundError } from '../../../src/errors';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import {
  PointOfSaleResponse,
  PointOfSaleWithContainersResponse,
} from '../../../src/controller/response/point-of-sale-response';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import {
  CreatePointOfSaleParams,
  UpdatePointOfSaleParams,
  UpdatePointOfSaleWithRevisionParams,
} from '../../../src/controller/request/point-of-sale-request';
import AuthenticationService from '../../../src/service/authentication-service';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import ProductOrdering from '../../../src/entity/point-of-sale/product-ordering';
import QRAuthenticator, { QRAuthenticatorStatus } from '../../../src/entity/authenticator/qr-authenticator';
import QRService from '../../../src/service/qr-service';
import AuditService from '../../../src/service/audit-service';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import KeyAuthenticator from '../../../src/entity/authenticator/key-authenticator';
import JsonWebToken from '../../../src/authentication/json-web-token';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import RbacSeeder, { SeededRole } from '../../seed/rbac-seeder';
import { ContainerSeeder, PointOfSaleSeeder, ProductSeeder, UserSeeder } from '../../seed';
import { acceptCurrentTos } from '../../helpers/user-factory';

/**
 * Test if all the point of sale responses are part of the point of sale set array.
 */
function pointOfSaleSuperset(response: PointOfSaleResponse[], superset: PointOfSale[]): Boolean {
  return response.every((searchPOS: PointOfSaleResponse) => (
    superset.find((supersetPOS: PointOfSale) => (
      supersetPOS.id === searchPOS.id
          && supersetPOS.owner.id === searchPOS.owner.id
    )) !== undefined
  ));
}

/**
 * Checks that a creation response carries the fields of the creation request.
 */
function requestUpdatedResponseEqual(request: CreatePointOfSaleParams,
  response: PointOfSaleWithContainersResponse) {
  expect(request.name).to.equal(response.name);
  if (response.containers) expect(request.containers).to.deep.equalInAnyOrder(response.containers.map((c) => c.id));
  expect(request.ownerId).to.equal(response.owner.id);
  expect(request.cashierRoleIds).to.deep.equalInAnyOrder(response.cashierRoles.map((r) => r.id));
}

function updateResponseEqual(update: UpdatePointOfSaleParams,
  response: PointOfSaleWithContainersResponse) {
  expect(update.id).to.equal(response.id);
  expect(update.name).to.equal(response.name);
  expect(update.containers).to.deep.equalInAnyOrder(response.containers.map((c) => c.id));
  expect(update.cashierRoleIds).to.deep.equalInAnyOrder(response.cashierRoles.map((r) => r.id));
}

describe('PointOfSaleService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    users: User[],
    products: Product[],
    pointsOfSale: PointOfSale[],
    deletedPointsOfSale: PointOfSale[],
    validPOSParams: CreatePointOfSaleParams,
    roles: SeededRole[],
    feut1: User,
    feut2: User,
    bestuur1: User,
  };

  beforeAll(async function beforeAll() {

    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const {
      products,
      productRevisions,
    } = await new ProductSeeder().seed(users);
    const {
      containers,
      containerRevisions,
    } = await new ContainerSeeder().seed(users, productRevisions);
    const {
      pointsOfSale,
    } = await new PointOfSaleSeeder().seed(users, containerRevisions);

    const feut1 = users.filter((u) => u.type === UserType.MEMBER)[0];
    const feut2 = users.filter((u) => u.type === UserType.MEMBER)[1];
    const bestuur1 = users.filter((u) => u.type === UserType.MEMBER)[2];
    const roles = await new RbacSeeder().seed([{
      name: 'BAC Feuten',
      permissions: {},
      assignmentCheck: async (user) => user.id === feut1.id || user.id === feut2.id,
    }, {
      name: 'Bestuur',
      permissions: {},
      assignmentCheck: async (user) => user.id === bestuur1.id,
    }]);

    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(express.json());

    const validPOSParams: CreatePointOfSaleParams = {
      containers: containers.filter((c) => c.deletedAt == null).map((c) => c.id),
      name: 'Valid POS',
      useAuthentication: true,
      ownerId: 1,
      cashierRoleIds: [roles[0].role.id],
    };

    ctx = {
      connection,
      app,
      specification,
      users,
      products,
      pointsOfSale: pointsOfSale.filter((p) => p.deletedAt == null),
      deletedPointsOfSale: pointsOfSale.filter((p) => p.deletedAt != null),
      validPOSParams,
      roles,
      feut1,
      feut2,
      bestuur1,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getPointsOfSale function', () => {
    it('should return all point of sales with no input specification', async () => {
      const service = new PointOfSaleService();
      const [revisions, count] = await service.getPointsOfSale();
      const details = await service.getDetails(revisions);
      const records = revisions.map((r) => PointOfSaleService.asPointOfSaleResponse(r, details.get(r)));

      const withRevisions = ctx.pointsOfSale.filter((c) => c.currentRevision > 0);
      expect(records).to.be.length(withRevisions.length);
      expect(pointOfSaleSuperset(records, ctx.pointsOfSale)).to.be.true;
      expect(records.every(
        (c: PointOfSaleResponse) => ctx.specification.validateModel('PointOfSaleResponse', c, false, true).valid,
      )).to.be.true;

      expect(count).to.equal(withRevisions.length);
    });
    it('should return points of sale with ownerId specified', async () => {
      const [revisions] = await new PointOfSaleService().getPointsOfSale({
        ownerId: ctx.pointsOfSale[0].owner.id,
      });
      const records = revisions.map((r) => PointOfSaleService.asPointOfSaleResponse(r));

      const withRevisions = ctx.pointsOfSale.filter((c) => c.currentRevision > 0);
      expect(pointOfSaleSuperset(records, ctx.pointsOfSale)).to.be.true;
      const belongsToOwner = records.every((pointOfSale: PointOfSaleResponse) => (
        pointOfSale.owner.id === ctx.pointsOfSale[0].owner.id));
      expect(belongsToOwner).to.be.true;

      const { length } = withRevisions.filter((pointOfSale) => (
        pointOfSale.owner.id === ctx.pointsOfSale[0].owner.id));
      expect(records).to.be.length(length);
    });
    it('should return single point of sale if pointOfSaleId is specified', async () => {
      const [revisions] = await new PointOfSaleService().getPointsOfSale({
        pointOfSaleId: ctx.pointsOfSale[0].id,
      });

      expect(revisions).to.be.length(1);
      expect(revisions[0].pointOfSaleId).to.be.equal(ctx.pointsOfSale[0].id);
    });
    it('should return no points of sale if userId and containerId do not match', async () => {
      const [revisions] = await new PointOfSaleService().getPointsOfSale({
        ownerId: ctx.pointsOfSale[10].owner.id,
        pointOfSaleId: ctx.pointsOfSale[0].id,
      });

      expect(revisions).to.be.length(0);
    });
    it('should count the same containers as the single point of sale returns', async () => {
      const service = new PointOfSaleService();
      const [revisions] = await service.getPointsOfSale();
      const details = await service.getDetails(revisions);
      const records = revisions.map((r) => PointOfSaleService.asPointOfSaleResponse(r, details.get(r)));
      expect(records.some((r) => r.containerCount > 0)).to.be.true;

      for (const record of records) {
        const [[detail]] = await new PointOfSaleService().getPointsOfSale({
          pointOfSaleId: record.id, returnContainers: true, returnProducts: true,
        });
        expect(record.containerCount, record.name).to.equal(detail.containers.length);
      }
    });
    it('should adhere to pagination', async () => {
      const take = 3;
      const skip = 2;
      const [revisions, count] = await new PointOfSaleService().getPointsOfSale({}, {
        take, skip,
      });

      const withRevisions = ctx.pointsOfSale.filter((c) => c.currentRevision > 0);
      expect(count).to.equal(withRevisions.length);
      expect(revisions.length).to.be.at.most(take);
    });
    it('should return all points of sale involving a single user and its memberAuthenticator users', async () => {
      const usersOwningAPos = [...new Set(ctx.pointsOfSale.map((pos) => pos.owner))];
      const owner = usersOwningAPos[0];
      const organ = usersOwningAPos.find((u) => u.type === UserType.ORGAN && u.id !== owner.id);

      // Sanity check
      const memberAuthenticators = await OrganMembership.find({
        where: { user: { id: owner.id } },
      });
      expect(memberAuthenticators.length).to.equal(0);

      let [revisions] = await new PointOfSaleService().getPointsOfSale({}, {}, owner);
      const originalLength = revisions.length;
      revisions.forEach((rev) => {
        expect(rev.pointOfSale.owner.id).to.equal(owner.id);
      });

      await new AuthenticationService().setMemberAuthenticator([owner], organ, SystemActor.LDAP_SYNC);

      const ownerIds = [owner, organ].map((o) => o.id);
      [revisions] = await new PointOfSaleService().getPointsOfSale({}, {}, owner);
      expect(revisions.length).to.be.greaterThan(originalLength);
      revisions.forEach((rev) => {
        expect(ownerIds).to.include(rev.pointOfSale.owner.id);
      });

      await OrganMembership.delete({ user: { id: owner.id } });
    });
  });
  describe('getPointOfSaleProducts function', () => {
    async function createPointOfSaleWithContainers(productLists: ProductRevision[][], owner: User) {
      const user = await User.save(Object.assign(new User(), {
        firstName: 'Products POS user',
        type: UserType.POINT_OF_SALE,
        active: true,
        tosRequired: false,
      }));
      const pointOfSale = await PointOfSale.save(Object.assign(new PointOfSale(), {
        owner,
        user,
      }));
      const containers: Container[] = [];
      const containerRevisions: ContainerRevision[] = [];
      for (const products of productLists) {
        const container = await Container.save(Object.assign(new Container(), {
          owner,
          public: true,
        }));
        containers.push(container);
        containerRevisions.push(await ContainerRevision.save(Object.assign(new ContainerRevision(), {
          container,
          revision: 1,
          name: `Products container ${containers.length}`,
          products,
        })));
      }
      await PointOfSale.update(pointOfSale.id, { currentRevision: 1 });
      await PointOfSaleRevision.save(Object.assign(new PointOfSaleRevision(), {
        pointOfSale,
        revision: 1,
        name: 'Products POS',
        useAuthentication: false,
        containers: containerRevisions,
      }));
      return {
        pointOfSale,
        cleanup: async () => {
          await PointOfSaleRevision.delete({ pointOfSaleId: pointOfSale.id });
          await PointOfSale.delete({ id: pointOfSale.id });
          await User.delete(user.id);
          await ContainerRevision.delete({ containerId: In(containers.map((c) => c.id)) });
          await Container.delete({ id: In(containers.map((c) => c.id)) });
        },
      };
    }

    it('should return the products of the current revision with a full count', async () => {
      const pointOfSale = ctx.pointsOfSale[0];
      const [revisions, count] = await new PointOfSaleService().getPointOfSaleProducts(pointOfSale.id);

      expect(revisions).to.not.be.empty;
      expect(count).to.equal(revisions.length);
      const keys = revisions.map((r) => `${r.productId}-${r.revision}`);
      expect(new Set(keys).size).to.equal(keys.length);
      revisions.forEach((revision) => {
        expect(revision.product.deletedAt).to.be.null;
        expect(revision.product.owner).to.not.be.undefined;
        expect(revision.vat).to.not.be.undefined;
        expect(revision.category).to.not.be.undefined;
      });
      const pairs = revisions.map((r) => ({ name: r.name, productId: r.productId }));
      expect(pairs).to.deep.equal([...pairs]
        .sort((a, b) => a.name.localeCompare(b.name) || a.productId - b.productId));
    });
    it('should adhere to pagination and return the full count', async () => {
      const pointOfSale = ctx.pointsOfSale[0];
      const [all, total] = await new PointOfSaleService().getPointOfSaleProducts(pointOfSale.id);
      expect(all.length).to.be.greaterThan(1);

      const [page, count] = await new PointOfSaleService()
        .getPointOfSaleProducts(pointOfSale.id, { take: 1, skip: 1 });
      expect(count).to.equal(total);
      expect(page.map((r) => `${r.productId}-${r.revision}`))
        .to.deep.equal(all.slice(1, 2).map((r) => `${r.productId}-${r.revision}`));
    });
    it('should return an empty list for a missing, deleted or unrevisioned point of sale', async () => {
      const missingId = (await PointOfSale.count({ withDeleted: true })) + 1000;
      expect(await new PointOfSaleService().getPointOfSaleProducts(missingId)).to.deep.equal([[], 0]);
      expect(await new PointOfSaleService().getPointOfSaleProducts(ctx.deletedPointsOfSale[0].id))
        .to.deep.equal([[], 0]);

      const pointOfSale = ctx.pointsOfSale[0];
      const { currentRevision } = await PointOfSale.findOne({ where: { id: pointOfSale.id } });
      await PointOfSale.update(pointOfSale.id, { currentRevision: null });
      try {
        expect(await new PointOfSaleService().getPointOfSaleProducts(pointOfSale.id)).to.deep.equal([[], 0]);
      } finally {
        await PointOfSale.update(pointOfSale.id, { currentRevision });
      }
    });
    it('should return a product in two containers of a point of sale once', async () => {
      const productRevision = await ProductRevision.findOne({
        where: { product: { deletedAt: IsNull() } },
        relations: { product: { owner: true } },
      });
      const owner = productRevision.product.owner;

      const fixture = await createPointOfSaleWithContainers([[productRevision], [productRevision]], owner);
      try {
        const [revisions, count] = await new PointOfSaleService()
          .getPointOfSaleProducts(fixture.pointOfSale.id);
        expect(count).to.equal(1);
        expect(revisions.map((r) => r.productId)).to.deep.equal([productRevision.productId]);
      } finally {
        await fixture.cleanup();
      }
    });
    it('should leave out a soft-deleted product', async () => {
      const activeRevision = await ProductRevision.findOne({
        where: { product: { deletedAt: IsNull() } },
        relations: { product: { owner: true } },
      });
      const owner = activeRevision.product.owner;
      const deletedProduct = await Product.findOne({
        where: { deletedAt: Not(IsNull()) },
        withDeleted: true,
      });
      const deletedRevision = await ProductRevision.findOne({
        where: { productId: deletedProduct.id, revision: deletedProduct.currentRevision },
      });

      const fixture = await createPointOfSaleWithContainers(
        [[activeRevision, deletedRevision]], owner,
      );
      try {
        const [revisions, count] = await new PointOfSaleService()
          .getPointOfSaleProducts(fixture.pointOfSale.id);
        expect(count).to.equal(1);
        expect(revisions.map((r) => r.productId)).to.deep.equal([activeRevision.productId]);
      } finally {
        await fixture.cleanup();
      }
    });
  });
  describe('createPointOfSale function', () => {
    it('should create a new PointOfSale', async () => {
      const count = await PointOfSale.count();
      const revision = await new PointOfSaleService().createPointOfSale(ctx.validPOSParams, ctx.users[0]);
      const res = PointOfSaleService.asPointOfSaleResponse(revision) as PointOfSaleWithContainersResponse;

      expect(await PointOfSale.count()).to.equal(count + 1);

      const updatedPointOfSale = await PointOfSaleRevision.findOne({ where: { pointOfSale: { id: res.id }, revision: res.revision }, relations: {
        containers: true,
      } });
      const containers = updatedPointOfSale.containers.map((container) => container.container.id);
      expect(ctx.validPOSParams.containers).to.deep.equalInAnyOrder(containers);

      expect(updatedPointOfSale.name).to.equal(ctx.validPOSParams.name);

      requestUpdatedResponseEqual(ctx.validPOSParams, res);
    });
  });
  describe('directPointOfSaleUpdate function', () => {
    async function createEmptyPointOfSale() {
      const created = await new PointOfSaleService().createPointOfSale({
        ...ctx.validPOSParams, containers: [], cashierRoleIds: [],
      }, ctx.users[0]);
      return {
        created,
        cleanup: async () => {
          await PointOfSaleRevision.delete({ pointOfSaleId: created.pointOfSale.id });
          await PointOfSale.delete({ id: created.pointOfSale.id });
          await User.delete(created.pointOfSale.user.id);
        },
      };
    }
    it('should revise the point of sale without creating a UpdatedPointOfSale', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: {} });
      const update: UpdatePointOfSaleWithRevisionParams = {
        containers: [3],
        id: pointOfSale.id,
        name: 'Pos Updated Name',
        useAuthentication: true,
        cashierRoleIds: [ctx.roles[1].role.id],
        revision: pointOfSale.currentRevision,
      };

      const revision = await new PointOfSaleService().updatePointOfSale(update, ctx.users[0]);
      const response = PointOfSaleService.asPointOfSaleResponse(revision) as PointOfSaleWithContainersResponse;
      updateResponseEqual(update, response);
    });
    it('should throw NotFoundError if the point of sale does not exist', async () => {
      const update: UpdatePointOfSaleWithRevisionParams = {
        containers: [],
        id: (await PointOfSale.count({ withDeleted: true })) + 1000,
        name: 'Missing POS',
        useAuthentication: false,
        revision: 1,
      };
      await expect(new PointOfSaleService().updatePointOfSale(update, ctx.users[0])).to.be.rejectedWith(NotFoundError);
    });
    it('should throw NotFoundError and create no revision for a missing container', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: {} });
      const missingId = (await Container.count({ withDeleted: true })) + 1000;
      const update: UpdatePointOfSaleWithRevisionParams = {
        containers: [3, missingId],
        id: pointOfSale.id,
        name: 'Pos With Missing Container',
        useAuthentication: false,
        revision: pointOfSale.currentRevision,
      };

      await expect(new PointOfSaleService().updatePointOfSale(update, ctx.users[0])).to.be.rejectedWith(NotFoundError, String(missingId));
      const reloaded = await PointOfSale.findOne({ where: { id: pointOfSale.id } });
      expect(reloaded.currentRevision).to.equal(pointOfSale.currentRevision);
    });
    it('should throw NotFoundError for a soft-deleted container', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: {} });
      const deleted = await Container.findOne({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deleted).to.not.be.null;
      const update: UpdatePointOfSaleWithRevisionParams = {
        containers: [deleted.id],
        id: pointOfSale.id,
        name: 'Pos With Deleted Container',
        useAuthentication: false,
        revision: pointOfSale.currentRevision,
      };

      await expect(new PointOfSaleService().updatePointOfSale(update, ctx.users[0])).to.be.rejectedWith(NotFoundError);
    });
    it('should throw ConflictError and keep the current revision when the revision is outdated', async () => {
      const { created, cleanup } = await createEmptyPointOfSale();
      try {
        await new PointOfSaleService().updatePointOfSale({
          id: created.pointOfSale.id,
          name: 'Fresh POS',
          containers: [],
          useAuthentication: false,
          revision: created.revision,
        }, ctx.users[0]);

        const stale: UpdatePointOfSaleWithRevisionParams = {
          id: created.pointOfSale.id,
          name: 'Stale POS',
          containers: [],
          useAuthentication: true,
          revision: created.revision,
        };
        await expect(new PointOfSaleService().updatePointOfSale(stale, ctx.users[0]))
          .to.be.rejectedWith(ConflictError);

        const reloaded = await PointOfSale.findOne({ where: { id: created.pointOfSale.id } });
        expect(reloaded.currentRevision).to.equal(created.revision + 1);
        const current = await PointOfSaleRevision.findOne({
          where: { pointOfSaleId: created.pointOfSale.id, revision: reloaded.currentRevision },
        });
        expect(current.name).to.equal('Fresh POS');
        expect(current.useAuthentication).to.be.false;
      } finally {
        await cleanup();
      }
    });
    it('should apply only one of two simultaneous updates with the same revision', async () => {
      const { created, cleanup } = await createEmptyPointOfSale();
      const update = (name: string): UpdatePointOfSaleWithRevisionParams => ({
        id: created.pointOfSale.id,
        name,
        containers: [],
        useAuthentication: false,
        revision: created.revision,
      });
      try {
        const results = await Promise.allSettled([
          new PointOfSaleService().updatePointOfSale(update('First update'), ctx.users[0]),
          new PointOfSaleService().updatePointOfSale(update('Second update'), ctx.users[0]),
        ]);

        const fulfilled = results.filter((result) => result.status === 'fulfilled');
        const rejected = results.filter((result) => result.status === 'rejected');
        expect(fulfilled).to.have.lengthOf(1);
        expect(rejected).to.have.lengthOf(1);
        if (rejected[0].status === 'rejected') {
          expect(rejected[0].reason).to.be.instanceOf(ConflictError);
        }
        const reloaded = await PointOfSale.findOne({ where: { id: created.pointOfSale.id } });
        expect(reloaded.currentRevision).to.equal(created.revision + 1);
      } finally {
        await cleanup();
      }
    });
  });
  describe('deletePointOfSale function', () => {
    it('should soft delete pointOfSale', async () => {
      const start = Math.floor(new Date().getTime() / 1000) * 1000;
      const pointOfSale = ctx.pointsOfSale[0];
      let dbPointOfSale = await PointOfSale.findOne({ where: { id: pointOfSale.id }, withDeleted: true });
      // Sanity check
      expect(dbPointOfSale).to.not.be.null;
      expect(dbPointOfSale.deletedAt).to.be.null;

      await new PointOfSaleService().deletePointOfSale(pointOfSale.id, ctx.users[0]);

      dbPointOfSale = await PointOfSale.findOne({
        where: { id: pointOfSale.id },
        withDeleted: true,
        relations: { user: true },
      });
      expect(dbPointOfSale).to.not.be.null;
      expect(dbPointOfSale.deletedAt).to.not.be.null;
      expect(dbPointOfSale.deletedAt.getTime()).to.be.greaterThanOrEqual(start);
      expect(dbPointOfSale.user.deleted).to.be.true;
      expect(dbPointOfSale.user.active).to.be.false;

      const deletedPointsOfSale = await PointOfSale.find({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deletedPointsOfSale.length).to.equal(ctx.deletedPointsOfSale.length + 1);

      // Restore the point of sale and its user so later tests see the seeded state.
      await dbPointOfSale.recover();
      await User.update(dbPointOfSale.user.id, { deleted: false, active: true });
    });
    it('should throw error for non existent pointOfSale', async () => {
      const pointOfSaleId = ctx.pointsOfSale.length + ctx.deletedPointsOfSale.length + 2;
      let dbPointOfSale = await PointOfSale.findOne({ where: { id: pointOfSaleId }, withDeleted: true });
      // Sanity check
      expect(dbPointOfSale).to.be.null;

      await expect(new PointOfSaleService().deletePointOfSale(pointOfSaleId, ctx.users[0])).to.eventually.be.rejectedWith('Point of sale not found');

      const deletedPointsOfSale = await PointOfSale.find({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deletedPointsOfSale.length).to.equal(ctx.deletedPointsOfSale.length);
    });
    it('should throw error when soft deleting pointOfSale twice', async () => {
      const pointOfSale = ctx.pointsOfSale[0];
      let dbPointOfSale = await PointOfSale.findOne({ where: { id: pointOfSale.id }, withDeleted: true });
      // Sanity check
      expect(dbPointOfSale).to.not.be.null;
      expect(dbPointOfSale.deletedAt).to.be.null;

      await new PointOfSaleService().deletePointOfSale(pointOfSale.id, ctx.users[0]);

      dbPointOfSale = await PointOfSale.findOne({
        where: { id: pointOfSale.id },
        withDeleted: true,
        relations: { user: true },
      });
      expect(dbPointOfSale).to.not.be.null;
      expect(dbPointOfSale.deletedAt).to.not.be.null;

      await expect(new PointOfSaleService().deletePointOfSale(pointOfSale.id, ctx.users[0])).to.eventually.be.rejectedWith('Point of sale not found');

      // Restore the point of sale and its user so later tests see the seeded state.
      await dbPointOfSale.recover();
      await User.update(dbPointOfSale.user.id, { deleted: false, active: true });
    });
    it('should cancel open QR sessions and remove only its product orderings', async () => {
      const pointOfSale = ctx.pointsOfSale[0];
      const otherPointOfSale = ctx.pointsOfSale[1];
      const session = await new QRService().create(pointOfSale);
      const otherSession = await new QRService().create(otherPointOfSale);
      const ordering = Object.assign(new ProductOrdering(), {
        posId: pointOfSale.id,
        productId: ctx.products[0].id,
        order: 1,
      });
      const otherOrdering = Object.assign(new ProductOrdering(), {
        posId: otherPointOfSale.id,
        productId: ctx.products[1].id,
        order: 1,
      });
      await ctx.connection.getRepository(ProductOrdering).save([ordering, otherOrdering]);

      try {
        await new PointOfSaleService().deletePointOfSale(pointOfSale.id, ctx.users[0]);

        const updatedSession = await QRAuthenticator.findOne({ where: { sessionId: session.sessionId } });
        expect(updatedSession.status).to.equal(QRAuthenticatorStatus.CANCELLED);
        const updatedOtherSession = await QRAuthenticator.findOne({ where: { sessionId: otherSession.sessionId } });
        expect(updatedOtherSession.status).to.equal(QRAuthenticatorStatus.PENDING);
        expect(await ctx.connection.getRepository(ProductOrdering).find({ where: { posId: pointOfSale.id } })).to.be.empty;
        expect(await ctx.connection.getRepository(ProductOrdering).find({ where: { posId: otherPointOfSale.id } })).to.have.length(1);
      } finally {
        const dbPointOfSale = await PointOfSale.findOne({ where: { id: pointOfSale.id }, withDeleted: true, relations: { user: true } });
        if (dbPointOfSale.deletedAt != null) {
          await dbPointOfSale.recover();
          await User.update(dbPointOfSale.user.id, { deleted: false, active: true });
        }
        await ctx.connection.getRepository(ProductOrdering).delete({ posId: otherPointOfSale.id });
        await QRAuthenticator.delete({ sessionId: session.sessionId });
        await QRAuthenticator.delete({ sessionId: otherSession.sessionId });
      }
    });
    it('should keep the point of sale, session and orderings when the audit write fails', async () => {
      const pointOfSale = ctx.pointsOfSale[0];
      const session = await new QRService().create(pointOfSale);
      const ordering = Object.assign(new ProductOrdering(), {
        posId: pointOfSale.id,
        productId: ctx.products[0].id,
        order: 1,
      });
      await ctx.connection.getRepository(ProductOrdering).save(ordering);
      const logStub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));

      try {
        await expect(new PointOfSaleService().deletePointOfSale(pointOfSale.id, ctx.users[0]))
          .to.eventually.be.rejectedWith('audit failed');

        const dbPointOfSale = await PointOfSale.findOne({ where: { id: pointOfSale.id }, withDeleted: true });
        expect(dbPointOfSale.deletedAt).to.be.null;
        const updatedSession = await QRAuthenticator.findOne({ where: { sessionId: session.sessionId } });
        expect(updatedSession.status).to.equal(QRAuthenticatorStatus.PENDING);
        expect(await ctx.connection.getRepository(ProductOrdering).find({ where: { posId: pointOfSale.id } })).to.have.length(1);
      } finally {
        logStub.restore();
        await ctx.connection.getRepository(ProductOrdering).delete({ posId: pointOfSale.id });
        await QRAuthenticator.delete({ sessionId: session.sessionId });
      }
    });
    it('should increment the token version and revoke lesser tokens for the deleted point of sale', async () => {
      const service = new PointOfSaleService();
      const revision = await service.createPointOfSale({
        ...ctx.validPOSParams, name: 'Delete revoke POS', containers: [], cashierRoleIds: [],
      }, ctx.users[0]);
      const pointOfSale = await service.getSinglePointOfSaleWithUser(revision.pointOfSaleId);
      const otherRevision = await service.createPointOfSale({
        ...ctx.validPOSParams, name: 'Delete kept POS', containers: [], cashierRoleIds: [],
      }, ctx.users[0]);
      const otherPointOfSale = await service.getSinglePointOfSaleWithUser(otherRevision.pointOfSaleId);

      const lesserToken = {
        user: ctx.users[0], roles: [], posId: pointOfSale.id, posTokenVersion: 0,
      } as JsonWebToken;
      const otherLesserToken = {
        user: ctx.users[0], roles: [], posId: otherPointOfSale.id, posTokenVersion: 0,
      } as JsonWebToken;

      try {
        expect(await service.isTokenRevoked(lesserToken)).to.be.false;
        expect(await service.isTokenRevoked(otherLesserToken)).to.be.false;

        await service.deletePointOfSale(pointOfSale.id, ctx.users[0]);

        const stored = await PointOfSale.findOne({
          where: { id: pointOfSale.id },
          select: { id: true, tokenVersion: true },
          withDeleted: true,
        });
        expect(stored.tokenVersion).to.equal(1);
        expect(await service.isTokenRevoked(lesserToken)).to.be.true;
        expect(await service.isTokenRevoked(otherLesserToken)).to.be.false;
      } finally {
        for (const pos of [pointOfSale, otherPointOfSale]) {
          await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
          await PointOfSale.delete({ id: pos.id });
          await User.delete({ id: pos.user.id });
        }
      }
    });
  });
  describe('unpairPointOfSale function', () => {
    async function createTill(name: string) {
      const revision = await new PointOfSaleService().createPointOfSale({
        ...ctx.validPOSParams, name, containers: [], cashierRoleIds: [],
      }, ctx.users[0]);
      const pointOfSale = await new PointOfSaleService().getSinglePointOfSaleWithUser(revision.pointOfSaleId);
      return {
        pointOfSale,
        cleanup: async () => {
          await KeyAuthenticator.delete({ userId: pointOfSale.user.id });
          await ctx.connection.getRepository(ProductOrdering).delete({ posId: pointOfSale.id });
          await PointOfSaleRevision.delete({ pointOfSaleId: pointOfSale.id });
          await PointOfSale.delete({ id: pointOfSale.id });
          await User.delete({ id: pointOfSale.user.id });
        },
      };
    }

    it('should increment the token version, remove the API key, cancel QR sessions and record the unpair', async () => {
      const till = await createTill('Unpair POS');
      const session = await new QRService().create(till.pointOfSale);
      await new AuthenticationService().setUserAuthenticationHash(
        till.pointOfSale.user, 'api key', KeyAuthenticator, ctx.users[0],
      );
      try {
        await new PointOfSaleService().unpairPointOfSale(till.pointOfSale.id, ctx.users[0]);

        const dbPointOfSale = await PointOfSale.findOne({ where: { id: till.pointOfSale.id }, withDeleted: true });
        expect(dbPointOfSale).to.not.be.null;
        expect(dbPointOfSale.deletedAt).to.be.null;
        const versioned = await PointOfSale.findOne({
          where: { id: till.pointOfSale.id }, select: { id: true, tokenVersion: true },
        });
        expect(versioned.tokenVersion).to.equal(1);
        expect(await KeyAuthenticator.exists({ where: { userId: till.pointOfSale.user.id } })).to.be.false;
        const updatedSession = await QRAuthenticator.findOne({ where: { sessionId: session.sessionId } });
        expect(updatedSession.status).to.equal(QRAuthenticatorStatus.CANCELLED);

        const entries = await AuditLogEntry.find({
          where: {
            action: AuditAction.POINT_OF_SALE_UNPAIR,
            entityType: AuditEntityType.POINT_OF_SALE,
            entityId: String(till.pointOfSale.id),
          },
        });
        expect(entries).to.have.length(1);
        expect(entries[0].actor.id).to.equal(ctx.users[0].id);

        // Unpairing again keeps working and increases the version again.
        await new PointOfSaleService().unpairPointOfSale(till.pointOfSale.id, ctx.users[0]);
        const twice = await PointOfSale.findOne({
          where: { id: till.pointOfSale.id }, select: { id: true, tokenVersion: true },
        });
        expect(twice.tokenVersion).to.equal(2);
      } finally {
        await QRAuthenticator.delete({ sessionId: session.sessionId });
        await till.cleanup();
      }
    });

    it('should handle two unpairs at the same time', async () => {
      const till = await createTill('Parallel POS');
      try {
        await Promise.all([1, 2].map(() => new PointOfSaleService().unpairPointOfSale(till.pointOfSale.id, ctx.users[0])));

        const stored = await PointOfSale.findOne({
          where: { id: till.pointOfSale.id }, select: { id: true, tokenVersion: true },
        });
        expect(stored.tokenVersion).to.equal(2);
      } finally {
        await till.cleanup();
      }
    });

    it('should throw NotFoundError for a missing or soft-deleted point of sale', async () => {
      const missingId = (await PointOfSale.count({ withDeleted: true })) + 100;
      const softDeletedId = ctx.deletedPointsOfSale[0].id;

      await expect(new PointOfSaleService().unpairPointOfSale(missingId, ctx.users[0]))
        .to.eventually.be.rejectedWith(NotFoundError);
      await expect(new PointOfSaleService().unpairPointOfSale(softDeletedId, ctx.users[0]))
        .to.eventually.be.rejectedWith(NotFoundError);
    });

    it('should not restore the old token version when a point of sale loaded before the unpair is saved', async () => {
      const till = await createTill('Stale POS');
      try {
        const stale = await PointOfSale.findOne({ where: { id: till.pointOfSale.id } });
        expect(stale.tokenVersion).to.be.undefined;

        await new PointOfSaleService().unpairPointOfSale(till.pointOfSale.id, ctx.users[0]);
        stale.currentRevision = stale.currentRevision + 1;
        await ctx.connection.manager.save(PointOfSale, stale);

        const reloaded = await PointOfSale.findOne({
          where: { id: till.pointOfSale.id }, select: { id: true, tokenVersion: true },
        });
        expect(reloaded.tokenVersion).to.equal(1);
      } finally {
        await till.cleanup();
      }
    });

    it('should revoke only tokens of the unpaired point of sale', async () => {
      const till = await createTill('Revoke POS');
      const otherTill = await createTill('Other POS');
      const service = new PointOfSaleService();
      const token = (user: User, extra: Partial<JsonWebToken> = {}): JsonWebToken => ({
        user, roles: [], ...extra,
      } as JsonWebToken);
      try {
        const tillToken = token(till.pointOfSale.user);
        const lesserToken = token(ctx.users[0], { posId: till.pointOfSale.id });
        const otherTillToken = token(otherTill.pointOfSale.user);
        const otherLesserToken = token(ctx.users[0], { posId: otherTill.pointOfSale.id });
        const ordinaryToken = token(ctx.users[0]);

        expect(await service.isTokenRevoked(tillToken)).to.be.false;
        expect(await service.isTokenRevoked(lesserToken)).to.be.false;
        expect(await service.isTokenRevoked(otherTillToken)).to.be.false;
        expect(await service.isTokenRevoked(otherLesserToken)).to.be.false;
        expect(await service.isTokenRevoked(ordinaryToken)).to.be.false;
        expect(await service.isTokenRevoked(token(ctx.users[0], { posId: 999999 }))).to.be.false;

        await service.unpairPointOfSale(till.pointOfSale.id, ctx.users[0]);

        expect(await service.isTokenRevoked(tillToken)).to.be.true;
        expect(await service.isTokenRevoked(lesserToken)).to.be.true;
        expect(await service.isTokenRevoked(token(till.pointOfSale.user, { posTokenVersion: 1 }))).to.be.false;
        expect(await service.isTokenRevoked(otherTillToken)).to.be.false;
        expect(await service.isTokenRevoked(otherLesserToken)).to.be.false;
        expect(await service.isTokenRevoked(ordinaryToken)).to.be.false;

        // Soft-deleting the point of sale after unpairing must not revive its tokens.
        await ctx.connection.manager.softDelete(PointOfSale, till.pointOfSale.id);
        expect(await service.isTokenRevoked(tillToken)).to.be.true;
        expect(await service.isTokenRevoked(lesserToken)).to.be.true;
      } finally {
        await till.cleanup();
        await otherTill.cleanup();
      }
    });
  });
  describe('getPointOfSaleAssociates function', () => {
    let ownerOrgan: User;
    let otherOrgan: User;
    let deletedOrgan: User;
    let posUser: User;
    let posWithoutRolesUser: User;
    let pos: PointOfSale;
    let posWithoutRoles: PointOfSale;
    let cashierRole: Role;
    let sellerRole: Role;

    let ownerMemberKept: User;
    let ownerMemberInactive: User;
    let ownerMemberDeleted: User;
    let ownerMemberTosMissing: User;
    let ownerMemberTosAccepted: User;
    let ownerCashierBoth: User;

    let cashierAssigned: User;
    let cashierInactive: User;
    let cashierDeleted: User;
    let cashierTosMissing: User;
    let cashierTosAccepted: User;
    let cashierNotRequired: User;
    let typeBoundUser: User;
    let cashierIntegration: User;
    let otherOrganMember: User;
    let deletedOrganMember: User;
    let nonCandidate: User;

    const createUser = (firstName: string, options: Partial<User>): Promise<User> => User.save(Object.assign(new User(), {
      firstName,
      lastName: 'Associates',
      active: true,
      deleted: false,
      tosRequired: false,
      ...options,
    }));

    beforeAll(async () => {
      ownerOrgan = await createUser('Associates owner organ', { type: UserType.ORGAN });
      otherOrgan = await createUser('Associates other organ', { type: UserType.ORGAN });
      deletedOrgan = await createUser('Associates deleted organ', { type: UserType.ORGAN, deleted: true });
      posUser = await createUser('Associates POS user', { type: UserType.POINT_OF_SALE });
      posWithoutRolesUser = await createUser('Associates empty POS user', { type: UserType.POINT_OF_SALE });

      ownerMemberKept = await createUser('Associates owner member kept', { type: UserType.MEMBER });
      ownerMemberInactive = await createUser('Associates owner member inactive', {
        type: UserType.MEMBER, active: false,
      });
      ownerMemberDeleted = await createUser('Associates owner member deleted', {
        type: UserType.MEMBER, deleted: true,
      });
      ownerMemberTosMissing = await createUser('Associates owner member without TOS', {
        type: UserType.MEMBER, tosRequired: true,
      });
      ownerMemberTosAccepted = await createUser('Associates owner member with TOS', {
        type: UserType.MEMBER, tosRequired: true,
      });
      ownerCashierBoth = await createUser('Associates owner member cashier', { type: UserType.MEMBER });

      cashierAssigned = await createUser('Associates assigned cashier', { type: UserType.MEMBER });
      cashierInactive = await createUser('Associates inactive cashier', {
        type: UserType.MEMBER, active: false,
      });
      cashierDeleted = await createUser('Associates deleted cashier', {
        type: UserType.MEMBER, deleted: true,
      });
      cashierTosMissing = await createUser('Associates cashier without TOS', {
        type: UserType.MEMBER, tosRequired: true,
      });
      cashierTosAccepted = await createUser('Associates cashier with TOS', {
        type: UserType.MEMBER, tosRequired: true,
      });
      cashierNotRequired = await createUser('Associates cashier without TOS requirement', {
        type: UserType.MEMBER,
      });
      typeBoundUser = await createUser('Associates typed cashier', { type: UserType.LOCAL_USER });
      cashierIntegration = await createUser('Associates integration', { type: UserType.INTEGRATION });
      otherOrganMember = await createUser('Associates other organ member', { type: UserType.MEMBER });
      deletedOrganMember = await createUser('Associates deleted organ member', { type: UserType.MEMBER });
      nonCandidate = await createUser('Associates unrelated user', { type: UserType.MEMBER });

      cashierRole = await Role.save(Object.assign(new Role(), {
        name: 'Associates cashier role',
        systemDefault: false,
      }));
      sellerRole = await Role.save(Object.assign(new Role(), {
        name: SELLER_ROLE,
        systemDefault: true,
      }));
      await RoleUserType.save({ roleId: cashierRole.id, userType: UserType.LOCAL_USER } as RoleUserType);

      await AssignedRole.save([
        ownerCashierBoth,
        cashierAssigned,
        cashierInactive,
        cashierDeleted,
        cashierTosMissing,
        cashierTosAccepted,
        cashierNotRequired,
        cashierIntegration,
        posUser,
      ].map((user) => Object.assign(new AssignedRole(), { userId: user.id, roleId: cashierRole.id })));

      await OrganMembership.save([
        { userId: ownerMemberInactive.id, organId: ownerOrgan.id, index: 0 },
        { userId: ownerMemberDeleted.id, organId: ownerOrgan.id, index: 1 },
        { userId: ownerMemberTosMissing.id, organId: ownerOrgan.id, index: 2 },
        { userId: ownerMemberTosAccepted.id, organId: ownerOrgan.id, index: 3 },
        { userId: ownerMemberKept.id, organId: ownerOrgan.id, index: 5 },
        { userId: ownerCashierBoth.id, organId: ownerOrgan.id, index: 6 },
        { userId: otherOrganMember.id, organId: otherOrgan.id, index: 0 },
        { userId: ownerCashierBoth.id, organId: otherOrgan.id, index: 1 },
        { userId: deletedOrganMember.id, organId: deletedOrgan.id, index: 0 },
      ].map((membership) => Object.assign(new OrganMembership(), membership)));

      await acceptCurrentTos(ownerMemberTosAccepted, cashierTosAccepted);

      pos = await PointOfSale.save(Object.assign(new PointOfSale(), {
        owner: ownerOrgan,
        user: posUser,
      }));
      pos.cashierRoles = [cashierRole, sellerRole];
      pos = await PointOfSale.save(pos);
      pos = await PointOfSale.findOneOrFail({
        where: { id: pos.id },
        relations: { owner: true, user: true, cashierRoles: true },
      });

      posWithoutRoles = await PointOfSale.save(Object.assign(new PointOfSale(), {
        owner: ownerOrgan,
        user: posWithoutRolesUser,
      }));
    });

    afterAll(async () => {
      const users = [
        ownerOrgan, otherOrgan, deletedOrgan, posUser, posWithoutRolesUser,
        ownerMemberKept, ownerMemberInactive, ownerMemberDeleted, ownerMemberTosMissing,
        ownerMemberTosAccepted, ownerCashierBoth,
        cashierAssigned, cashierInactive, cashierDeleted, cashierTosMissing,
        cashierTosAccepted, cashierNotRequired, cashierIntegration, typeBoundUser, otherOrganMember,
        deletedOrganMember, nonCandidate,
      ];
      await PointOfSale.delete({ id: In([pos.id, posWithoutRoles.id]) });
      await OrganMembership.delete({ userId: In(users.map((user) => user.id)) });
      await AssignedRole.delete({ roleId: In([cashierRole.id]) });
      await RoleUserType.delete({ roleId: cashierRole.id });
      await TermsOfServiceAcceptance.delete({ userId: In(users.map((user) => user.id)) });
      await User.delete({ id: In(users.map((user) => user.id)) });
      await Role.delete({ id: In([cashierRole.id, sellerRole.id]) });
    });

    it('should return eligible owner members by index and eligible cashiers once', async () => {
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(pos.id);
      expect(associates).to.not.be.undefined;
      expect(associates.pointOfSale.id).to.equal(pos.id);
      expect(associates.ownerMembers.map((member) => member.userId)).to.deep.equal([
        ownerMemberTosAccepted.id,
        ownerMemberKept.id,
        ownerCashierBoth.id,
      ]);
      expect(associates.ownerMembers.map((member) => member.index)).to.deep.equal([3, 5, 6]);

      // Other users from the seed can also have the type that is bound to the cashier role.
      const cashierIds = associates.cashiers
        .filter((user) => user.firstName.startsWith('Associates'))
        .map((user) => user.id);
      expect(cashierIds).to.deep.equalInAnyOrder([
        cashierAssigned.id,
        cashierTosAccepted.id,
        cashierNotRequired.id,
        typeBoundUser.id,
        ownerCashierBoth.id,
        ownerMemberKept.id,
        ownerMemberTosAccepted.id,
        otherOrganMember.id,
      ]);
      expect(new Set(cashierIds).size).to.equal(cashierIds.length);
      expect(cashierIds.filter((id) => id === ownerCashierBoth.id)).to.have.length(1);
      expect(associates.ownerMembers.filter((member) => member.userId === ownerCashierBoth.id)).to.have.length(1);
    });

    it('should leave out inactive, deleted, terms-blocked, POINT_OF_SALE and INTEGRATION users', async () => {
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(pos.id);
      const ownerMemberIds = associates.ownerMembers.map((member) => member.userId);
      const cashierIds = associates.cashiers.map((user) => user.id);

      [ownerMemberInactive, ownerMemberDeleted, ownerMemberTosMissing].forEach((user) => {
        expect(ownerMemberIds).to.not.include(user.id);
        expect(cashierIds).to.not.include(user.id);
      });
      [
        cashierInactive, cashierDeleted, cashierTosMissing, cashierIntegration, deletedOrganMember, posUser, nonCandidate,
      ].forEach((user) => {
        expect(cashierIds).to.not.include(user.id);
      });
    });

    it('should keep users who need not accept the terms while leaving out required ones who did not accept', async () => {
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(pos.id);
      const ownerMemberIds = associates.ownerMembers.map((member) => member.userId);
      const cashierIds = associates.cashiers.map((user) => user.id);

      expect(ownerMemberIds).to.include(ownerMemberKept.id);
      expect(cashierIds).to.include(cashierNotRequired.id);
      expect(ownerMemberIds).to.not.include(ownerMemberTosMissing.id);
      expect(cashierIds).to.not.include(cashierTosMissing.id);
    });

    it('should list a bound user type and a non-deleted organ member when Seller is a cashier role', async () => {
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(pos.id);
      const cashierIds = associates.cashiers.map((user) => user.id);

      expect(cashierIds).to.include(typeBoundUser.id);
      expect(cashierIds).to.include(otherOrganMember.id);
      expect(cashierIds).to.not.include(deletedOrganMember.id);
    });

    it('should return no cashiers when the point of sale has no cashier roles', async () => {
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(posWithoutRoles.id);
      expect(associates).to.not.be.undefined;
      expect(associates.cashiers).to.deep.equal([]);
      expect(associates.ownerMembers.map((member) => member.userId)).to.deep.equal([
        ownerMemberTosAccepted.id,
        ownerMemberKept.id,
        ownerCashierBoth.id,
      ]);
    });

    it('should agree with isAuthorizedForPos and the new-sale user checks for every candidate', async () => {
      const associates = await new PointOfSaleService().getPointOfSaleAssociates(pos.id);
      const ownerMemberIds = new Set(associates.ownerMembers.map((member) => member.userId));
      const cashierIds = new Set(associates.cashiers.map((user) => user.id));
      const acceptedRequiredIds = new Set([ownerMemberTosAccepted.id, cashierTosAccepted.id]);
      const candidates = [
        ownerMemberKept, ownerMemberInactive, ownerMemberDeleted, ownerMemberTosMissing,
        ownerMemberTosAccepted, ownerCashierBoth,
        cashierAssigned, cashierInactive, cashierDeleted, cashierTosMissing,
        cashierTosAccepted, cashierNotRequired, typeBoundUser, otherOrganMember,
        deletedOrganMember, nonCandidate,
      ];

      for (const user of candidates) {
        const eligible = user.active && !user.deleted
          && (!user.tosRequired || acceptedRequiredIds.has(user.id));
        const authorized = await new TransactionService().isAuthorizedForPos(user, pos);
        const listed = ownerMemberIds.has(user.id) || cashierIds.has(user.id);
        expect(listed, `${user.firstName} (${user.id})`).to.equal(authorized && eligible);
      }

      expect(await new TransactionService().isAuthorizedForPos(posUser, pos)).to.be.true;
      expect(cashierIds).to.not.include(posUser.id);
    });
  });
  describe('point of sale without containers', () => {
    it('should not attach any containers when updating with an empty container list', async () => {
      const created = await new PointOfSaleService().createPointOfSale(ctx.validPOSParams, ctx.users[0]);
      const update: UpdatePointOfSaleWithRevisionParams = {
        containers: [],
        id: created.pointOfSale.id,
        name: 'Empty POS',
        useAuthentication: true,
        cashierRoleIds: [],
        revision: created.revision,
      };

      const revision = await new PointOfSaleService().updatePointOfSale(update, ctx.users[0]);
      expect(revision).to.not.be.null;
      expect(revision.containers).to.be.empty;
    });
  });
});
