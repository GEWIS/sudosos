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

import { DataSource, IsNull, Not } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { json } from 'body-parser';
import chai, { expect } from 'chai';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';
import sinon from 'sinon';
import User, { UserType } from '../../../src/entity/user/user';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import Container from '../../../src/entity/container/container';
import { NotFoundError } from '../../../src/errors';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import {
  PointOfSaleResponse,
  PointOfSaleWithContainersResponse,
} from '../../../src/controller/response/point-of-sale-response';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import { CreatePointOfSaleParams, UpdatePointOfSaleParams } from '../../../src/controller/request/point-of-sale-request';
import AuthenticationService from '../../../src/service/authentication-service';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import Product from '../../../src/entity/product/product';
import ProductOrdering from '../../../src/entity/point-of-sale/product-ordering';
import QRAuthenticator, { QRAuthenticatorStatus } from '../../../src/entity/authenticator/qr-authenticator';
import QRService from '../../../src/service/qr-service';
import AuditService from '../../../src/service/audit-service';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import RbacSeeder, { SeededRole } from '../../seed/rbac-seeder';
import { ContainerSeeder, PointOfSaleSeeder, ProductSeeder, UserSeeder } from '../../seed';

chai.use(deepEqualInAnyOrder);

/**
 * Test if all the point of sale responses are part of the point of sale set array.
 * @param response
 * @param superset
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
 * Checks if response adheres to creation.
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
    app.use(json());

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

      await new AuthenticationService().setMemberAuthenticator([owner], organ);

      const ownerIds = [owner, organ].map((o) => o.id);
      [revisions] = await new PointOfSaleService().getPointsOfSale({}, {}, owner);
      expect(revisions.length).to.be.greaterThan(originalLength);
      revisions.forEach((rev) => {
        expect(ownerIds).to.include(rev.pointOfSale.owner.id);
      });

      // Cleanup
      await OrganMembership.delete({ user: { id: owner.id } });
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
    it('should revise the point of sale without creating a UpdatedPointOfSale', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: {} });
      const update: UpdatePointOfSaleParams = {
        containers: [3],
        id: pointOfSale.id,
        name: 'Pos Updated Name',
        useAuthentication: true,
        cashierRoleIds: [ctx.roles[1].role.id],
      };

      const revision = await new PointOfSaleService().updatePointOfSale(update, ctx.users[0]);
      const response = PointOfSaleService.asPointOfSaleResponse(revision) as PointOfSaleWithContainersResponse;
      updateResponseEqual(update, response);
    });
    it('should throw NotFoundError if the point of sale does not exist', async () => {
      const update: UpdatePointOfSaleParams = {
        containers: [],
        id: (await PointOfSale.count({ withDeleted: true })) + 1000,
        name: 'Missing POS',
        useAuthentication: false,
      };
      await expect(new PointOfSaleService().updatePointOfSale(update, ctx.users[0])).to.be.rejectedWith(NotFoundError);
    });
    it('should throw NotFoundError and create no revision for a missing container', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: {} });
      const missingId = (await Container.count({ withDeleted: true })) + 1000;
      const update: UpdatePointOfSaleParams = {
        containers: [3, missingId],
        id: pointOfSale.id,
        name: 'Pos With Missing Container',
        useAuthentication: false,
      };

      await expect(new PointOfSaleService().updatePointOfSale(update, ctx.users[0])).to.be.rejectedWith(NotFoundError, String(missingId));
      const reloaded = await PointOfSale.findOne({ where: { id: pointOfSale.id } });
      expect(reloaded.currentRevision).to.equal(pointOfSale.currentRevision);
    });
    it('should throw NotFoundError for a soft-deleted container', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: {} });
      const deleted = await Container.findOne({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deleted).to.not.be.null;
      const update: UpdatePointOfSaleParams = {
        containers: [deleted.id],
        id: pointOfSale.id,
        name: 'Pos With Deleted Container',
        useAuthentication: false,
      };

      await expect(new PointOfSaleService().updatePointOfSale(update, ctx.users[0])).to.be.rejectedWith(NotFoundError);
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

      // Revert state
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

      // Revert state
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
  });
  describe('point of sale without containers', () => {
    it('should not attach any containers when updating with an empty container list', async () => {
      const created = await new PointOfSaleService().createPointOfSale(ctx.validPOSParams, ctx.users[0]);
      const update: UpdatePointOfSaleParams = {
        containers: [],
        id: created.pointOfSale.id,
        name: 'Empty POS',
        useAuthentication: true,
        cashierRoleIds: [],
      };

      const revision = await new PointOfSaleService().updatePointOfSale(update, ctx.users[0]);
      expect(revision).to.not.be.null;
      expect(revision.containers).to.be.empty;
    });
  });
});
