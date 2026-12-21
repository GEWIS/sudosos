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

import {
  DataSource, EntityManager, In, IsNull, Not,
} from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { json } from 'body-parser';
import chai, { expect } from 'chai';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import ContainerService from '../../../src/service/container-service';
import { parseGetContainerFilters } from '../../../src/controller/request/filters/container-filters';
import { RequestWithToken } from '../../../src/middleware/token-middleware';
import Container from '../../../src/entity/container/container';
import Product from '../../../src/entity/product/product';
import ProductRevision from '../../../src/entity/product/product-revision';
import { ContainerResponse } from '../../../src/controller/response/container-response';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import ContainerRevision from '../../../src/entity/container/container-revision';
import {
  CreateContainerParams,
  UpdateContainerParams,
} from '../../../src/controller/request/container-request';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import { CreatePointOfSaleParams } from '../../../src/controller/request/point-of-sale-request';
import AuthenticationService from '../../../src/service/authentication-service';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import sinon from 'sinon';

import { ContainerSeeder, PointOfSaleSeeder, UserSeeder } from '../../seed';
import { InvalidInputError } from '../../../src/errors';
import { isFail, validateSpecification } from '../../../src/helpers/specification-validation';
import { updatePointOfSaleRequestSpecFactory } from '../../../src/controller/request/validators/point-of-sale-request-spec';

/**
 * Test if all the container responses are part of the container set array.
 * @param response
 * @param superset
 */
function containerSuperset(response: ContainerResponse[], superset: Container[]): Boolean {
  return response.every((searchContainer: ContainerResponse) => (
    superset.find((supersetContainer: Container) => (
      supersetContainer.id === searchContainer.id
          && supersetContainer.owner.id === searchContainer.owner.id
    )) !== undefined
  ));
}

function entityAsUpdate(update: UpdateContainerParams, container: ContainerRevision) {
  expect(update.id).to.be.eq(container.container.id);
  expect(update.name).to.be.eq(container.name);
  expect(update.products).to.be.deep.equalInAnyOrder(container.products.map((p) => p.product.id));
}

async function entityAsCreation(creation: CreateContainerParams, entity: ContainerRevision) {
  const container = await Container.findOne({ where: { id: entity.container.id }, relations: {
    owner: true,
  } });
  expect(creation.ownerId).to.be.eq(container.owner.id);
  expect(creation.name).to.be.eq(entity.name);
  expect(creation.public).to.be.eq(entity.container.public);
  expect(creation.products).to.be.deep.equalInAnyOrder(entity.products.map((p) => p.product.id));
}

chai.use(deepEqualInAnyOrder);

describe('ContainerService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    users: User[],
    containers: Container[],
    deletedContainers: Container[],
    containerRevisions: ContainerRevision[],
    pointsOfSale: PointOfSale[],
    deletedPointsOfSale: PointOfSale[],
    pointOfSaleRevisions: PointOfSaleRevision[],
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { containers, containerRevisions } = await new ContainerSeeder().seed(users);
    const { pointsOfSale, pointOfSaleRevisions } = await new PointOfSaleSeeder().seed(users, containerRevisions);

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(json());

    // initialize context
    ctx = {
      connection,
      app,
      specification,
      users,
      containers: containers.filter((c) => c.deletedAt == null),
      deletedContainers: containers.filter((c) => c.deletedAt != null),
      containerRevisions,
      pointsOfSale: pointsOfSale.filter((p) => p.deletedAt == null),
      deletedPointsOfSale: pointsOfSale.filter((p) => p.deletedAt != null),
      pointOfSaleRevisions,
    };
  });

  // close database connection
  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getContainers function', () => {
    it('should return all containers with no input specification', async () => {
      const [revisions, count] = await new ContainerService().getContainers();

      const withRevisions = ctx.containers.filter((c) => c.currentRevision > 0);
      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      expect(records).to.be.length(withRevisions.length);
      expect(containerSuperset(records, ctx.containers)).to.be.true;
      records.forEach((c) => {
        const validator = ctx.specification.validateModel('ContainerResponse', c, false, true);
        expect(validator.valid).to.be.true;
      });

      expect(count).to.equal(withRevisions.length);
    });
    it('should return containers with the ownerId specified', async () => {
      const [revisions] = await new ContainerService().getContainers({
        ownerId: ctx.containers[0].owner.id,
      });

      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      expect(containerSuperset(records, ctx.containers)).to.be.true;

      const belongsToOwner = records.every((container: ContainerResponse) => (
        container.owner.id === ctx.containers[0].owner.id));

      expect(belongsToOwner).to.be.true;
    });
    it('should return containers of the point of sale specified', async () => {
      const pos = ctx.pointsOfSale[0];
      const posRevision = ctx.pointOfSaleRevisions.find((r) => r.pointOfSaleId === pos.id && r.revision === pos.currentRevision);
      const [revisions] = await new ContainerService().getContainers({
        posId: pos.id,
        posRevision: posRevision.revision,
      });

      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      expect(containerSuperset(records, ctx.containers)).to.be.true;

      const belongsToPos = records.every(
        (c1: ContainerResponse) => posRevision.containers.some(
          (c2: ContainerRevision) => c2.container.id === c1.id && c2.revision === c1.revision,
        ),
      );
      expect(belongsToPos).to.be.true;
      expect(posRevision.containers.filter((c) => c.container.deletedAt == null)).to.be.length(records.length);
    });
    it('should scope containers to the current revision when only a POS id is specified', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.currentRevision > 1);
      expect(pos).to.not.be.undefined;
      const posRevision = ctx.pointOfSaleRevisions.find((r) => r.pointOfSaleId === pos.id
        && r.revision === pos.currentRevision);
      expect(posRevision).to.not.be.undefined;

      const [revisions, count] = await new ContainerService().getContainers({ posId: pos.id });

      expect(count).to.equal(posRevision.containers
        .filter((c) => c.container.deletedAt == null).length);
      expect(revisions.map((r) => `${r.containerId}-${r.revision}`))
        .to.deep.equalInAnyOrder(posRevision.containers
          .filter((c) => c.container.deletedAt == null)
          .map((c) => `${c.containerId}-${c.revision}`));
    });
    it('should exclude containers only on an older revision when only a POS id is specified', async () => {
      const owner = ctx.users[0];
      const service = new ContainerService();
      const kept = await service.createContainer({
        products: [1], public: true, name: 'Kept container', ownerId: owner.id,
      }, owner);
      const dropped = await service.createContainer({
        products: [1], public: true, name: 'Dropped container', ownerId: owner.id,
      }, owner);
      const pos = await new PointOfSaleService().createPointOfSale({
        containers: [kept.containerId, dropped.containerId],
        name: 'Scoped POS',
        useAuthentication: true,
        ownerId: owner.id,
      }, owner);

      await new PointOfSaleService().revisePointOfSale({
        id: pos.pointOfSaleId,
        containers: [kept.containerId],
        name: 'Scoped POS',
        useAuthentication: true,
      });

      const [revisions, count] = await service.getContainers({ posId: pos.pointOfSaleId });
      expect(revisions.map((r) => r.containerId)).to.deep.equal([kept.containerId]);
      expect(count).to.equal(1);

      // Cleanup
      await PointOfSaleRevision.delete({ pointOfSaleId: pos.pointOfSaleId });
      await PointOfSale.delete({ id: pos.pointOfSaleId });
      await ContainerRevision.delete({ containerId: In([kept.containerId, dropped.containerId]) });
      await Container.delete({ id: In([kept.containerId, dropped.containerId]) });
    });
    it('should return no containers for a POS that does not exist or is deleted', async () => {
      const missing = await new ContainerService().getContainers({
        posId: ctx.pointsOfSale.length + ctx.deletedPointsOfSale.length + 1,
      });
      expect(missing[0]).to.be.empty;
      expect(missing[1]).to.equal(0);

      const deleted = await new ContainerService().getContainers({
        posId: ctx.deletedPointsOfSale[0].id,
      });
      expect(deleted[0]).to.be.empty;
      expect(deleted[1]).to.equal(0);

      const deletedPosRevision = ctx.pointOfSaleRevisions.find(
        (r) => r.pointOfSaleId === ctx.deletedPointsOfSale[0].id && r.containers.length > 0,
      );
      expect(deletedPosRevision).to.not.be.undefined;
      const deletedWithContainer = await new ContainerService().getContainers({
        posId: ctx.deletedPointsOfSale[0].id,
        containerId: deletedPosRevision.containers[0].containerId,
      });
      expect(deletedWithContainer[0]).to.be.empty;
      expect(deletedWithContainer[1]).to.equal(0);
    });
    it('should return a single container if containerId is specified', async () => {
      const [revisions] = await new ContainerService().getContainers({
        containerId: ctx.containers[0].id,
      });

      expect(revisions).to.be.length(1);
      expect(revisions[0].containerId).to.be.equal(ctx.containers[0].id);
    });
    it('should return no containers if the userId and containerId dont match', async () => {
      const [revisions] = await new ContainerService().getContainers({
        ownerId: ctx.containers[10].owner.id,
        containerId: ctx.containers[0].id,
      });

      expect(revisions).to.be.length(0);
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const [revisions, count] = await new ContainerService().getContainers({}, {
        take, skip,
      });

      const withRevisions = ctx.containers.filter((c) => c.currentRevision > 0);
      expect(count).to.equal(withRevisions.length);
      expect(revisions.length).to.equal(take);
    });
    it('should return products if specified', async () => {
      const createContainerParams: CreateContainerParams = {
        name: 'Empty Container',
        ownerId: (await User.findOne({ where: { deleted: false, type: UserType.ORGAN } })).id,
        products: [],
        public: true,
      };
      await new ContainerService().createContainer(createContainerParams, ctx.users[0]);
      const [revisions] = await new ContainerService().getContainers(
        { returnProducts: true }, {},
      );
      const records = revisions.map((r) => ContainerService.asContainerResponse(r));
      expect(ctx.specification.validateModel('Array.<ContainerWithProductsResponse.model>', records, false, true).valid).to.be.true;
      const withRevisions = await Container.find({ where: { currentRevision: Not(IsNull()) } });
      expect(records.map((containerResponse) => containerResponse.id))
        .to.deep.equalInAnyOrder(withRevisions.map((c) => c.id));
    });
    it('should return all points of sale involving a single user and its memberAuthenticator users', async () => {
      const usersOwningACont = [...new Set(ctx.containers.map((cont) => cont.owner))];
      const owner1 = usersOwningACont[0];
      const owner2 = usersOwningACont.find((u) => u.type === UserType.ORGAN && u.id !== owner1.id);

      // Sanity check
      const memberAuthenticators = await OrganMembership.find({
        where: { user: { id: owner1.id } },
      });
      expect(memberAuthenticators.length).to.equal(0);

      let [revisions] = await new ContainerService().getContainers({}, {}, owner1);
      const containersOwnedBy1 = revisions.length;
      revisions.forEach((cont) => {
        expect(cont.container.owner.id).to.equal(owner1.id);
      });
      [revisions] = await new ContainerService().getContainers({}, {}, owner2);
      const containersOwnedBy2 = revisions.length;
      revisions.forEach((cont) => {
        expect(cont.container.owner.id).to.equal(owner2.id);
      });

      await new AuthenticationService().setMemberAuthenticator([owner1], owner2);

      const ownerIds = [owner1, owner2].map((o) => o.id);
      [revisions] = await new ContainerService().getContainers({}, {}, owner1);
      expect(revisions.length).to.equal(containersOwnedBy1 + containersOwnedBy2);
      revisions.forEach((cont) => {
        expect(ownerIds).to.include(cont.container.owner.id);
      });

      // Cleanup
      await OrganMembership.delete({ user: { id: owner1.id } });
    });
    it('should filter containers by public visibility', async () => {
      const [allRevs] = await new ContainerService().getContainers();
      const [publicRevs] = await new ContainerService().getContainers({ public: true });
      const [privateRevs] = await new ContainerService().getContainers({ public: false });

      expect(publicRevs).to.not.be.empty;
      expect(privateRevs).to.not.be.empty;
      publicRevs.forEach((r) => expect(r.container.public).to.be.true);
      privateRevs.forEach((r) => expect(r.container.public).to.be.false);
      expect(publicRevs.length + privateRevs.length).to.equal(allRevs.length);
    });
    it('should filter containers by partial containerName', async () => {
      const [allRevs] = await new ContainerService().getContainers();
      const targetRev = allRevs.find((r) => r.name.length >= 4);
      const needle = targetRev.name.slice(1, Math.min(targetRev.name.length, 5));

      const [revisions] = await new ContainerService().getContainers({ containerName: needle });
      const expected = allRevs.filter((r) => r.name.toLowerCase().includes(needle.toLowerCase()));

      expect(revisions.map((r) => r.containerId))
        .to.deep.equalInAnyOrder(expected.map((r) => r.containerId));
    });
    it('should return empty results when ownerId is 0', async () => {
      const [revisions] = await new ContainerService().getContainers({ ownerId: 0 });
      expect(revisions).to.be.empty;
    });
    it('should parse container query filters correctly in parseGetContainerFilters', () => {
      const emptyReq = { query: {} } as unknown as RequestWithToken;
      const emptyFilters = parseGetContainerFilters(emptyReq);
      expect(emptyFilters.ownerId).to.be.undefined;
      expect(emptyFilters.containerName).to.be.undefined;
      expect(emptyFilters.public).to.be.undefined;

      const req = {
        query: {
          ownerId: '3',
          containerName: 'Drinks',
          public: 'true',
        },
      } as unknown as RequestWithToken;
      const parsed = parseGetContainerFilters(req);
      expect(parsed.ownerId).to.equal(3);
      expect(parsed.containerName).to.equal('Drinks');
      expect(parsed.public).to.be.true;

      const withoutOwner = parseGetContainerFilters({
        query: { ownerId: 'not-a-number', containerName: 'Drinks', public: 'false' },
      } as unknown as RequestWithToken, { includeOwnerId: false });
      expect(withoutOwner.ownerId).to.be.undefined;
      expect(withoutOwner.containerName).to.equal('Drinks');
      expect(withoutOwner.public).to.be.false;

      const withoutPublic = parseGetContainerFilters({
        query: { ownerId: '3', containerName: 'Drinks', public: 'false' },
      } as unknown as RequestWithToken, { includePublic: false });
      expect(withoutPublic.ownerId).to.equal(3);
      expect(withoutPublic.containerName).to.equal('Drinks');
      expect(withoutPublic.public).to.be.undefined;

      expect(() => parseGetContainerFilters({
        query: { ownerId: 'invalid' },
      } as unknown as RequestWithToken)).to.throw(InvalidInputError);

      expect(() => parseGetContainerFilters({
        query: { containerName: ['a', 'b'] },
      } as unknown as RequestWithToken)).to.throw(InvalidInputError);
    });
  });

  describe('getContainerProducts function', () => {
    it('should return the products of the current revision with a full count', async () => {
      const container = await Container.findOne({ where: { id: 1 } });
      const [all, total] = await new ContainerService().getContainerProducts(container.id);

      expect(all).to.not.be.empty;
      expect(total).to.equal(all.length);
      all.forEach((revision) => {
        expect(revision.product.deletedAt).to.be.null;
        expect(revision.product.owner).to.not.be.undefined;
        expect(revision.vat).to.not.be.undefined;
        expect(revision.category).to.not.be.undefined;
      });
      const pairs = all.map((r) => ({ name: r.name, productId: r.productId }));
      expect(pairs).to.deep.equal([...pairs]
        .sort((a, b) => a.name.localeCompare(b.name) || a.productId - b.productId));
    });
    it('should adhere to pagination and return the full count', async () => {
      const container = await Container.findOne({ where: { id: 1 } });
      const [all, total] = await new ContainerService().getContainerProducts(container.id);
      expect(all.length).to.be.greaterThan(1);

      const [page, count] = await new ContainerService().getContainerProducts(container.id, { take: 1, skip: 1 });
      expect(count).to.equal(total);
      expect(page.map((r) => `${r.productId}-${r.revision}`))
        .to.deep.equal([all[1]].map((r) => `${r.productId}-${r.revision}`));
    });
    it('should return undefined for a missing, deleted or unrevisioned container', async () => {
      const missingId = (await Container.count({ withDeleted: true })) + 1000;
      expect(await new ContainerService().getContainerProducts(missingId)).to.be.undefined;
      expect(await new ContainerService().getContainerProducts(ctx.deletedContainers[0].id)).to.be.undefined;

      const container = ctx.containers[0];
      const { currentRevision } = await Container.findOne({ where: { id: container.id } });
      await Container.update(container.id, { currentRevision: null });
      try {
        expect(await new ContainerService().getContainerProducts(container.id)).to.be.undefined;
      } finally {
        await Container.update(container.id, { currentRevision });
      }
    });
    it('should leave out a soft-deleted product', async () => {
      const template = await ProductRevision.findOne({
        where: { product: { deletedAt: IsNull() } },
        relations: { product: { owner: true }, category: true, vat: true },
      });
      const owner = template.product.owner;
      const activeProduct = await Product.save(Object.assign(new Product(), { owner }));
      const deletedProduct = await Product.save(Object.assign(new Product(), { owner }));
      await Product.getRepository().softDelete(deletedProduct.id);
      const activeRevision = await ProductRevision.save(Object.assign(new ProductRevision(), {
        product: activeProduct,
        revision: 1,
        name: 'Active product',
        category: template.category,
        vat: template.vat,
        priceInclVat: template.priceInclVat,
        alcoholPercentage: 0,
        featured: false,
        preferred: false,
        priceList: false,
      }));
      const deletedRevision = await ProductRevision.save(Object.assign(new ProductRevision(), {
        product: deletedProduct,
        revision: 1,
        name: 'Deleted product',
        category: template.category,
        vat: template.vat,
        priceInclVat: template.priceInclVat,
        alcoholPercentage: 0,
        featured: false,
        preferred: false,
        priceList: false,
      }));
      const container = await Container.save(Object.assign(new Container(), { owner, public: true }));
      await ContainerRevision.save(Object.assign(new ContainerRevision(), {
        container,
        revision: 1,
        name: 'Product filter container',
        products: [activeRevision, deletedRevision],
      }));
      await Container.update(container.id, { currentRevision: 1 });

      try {
        const [revisions, count] = await new ContainerService().getContainerProducts(container.id);
        expect(count).to.equal(1);
        expect(revisions.map((r) => r.productId)).to.deep.equal([activeProduct.id]);
      } finally {
        await ContainerRevision.delete({ containerId: container.id });
        await Container.delete({ id: container.id });
        await ProductRevision.delete({ productId: In([activeProduct.id, deletedProduct.id]) });
        await Product.delete({ id: In([activeProduct.id, deletedProduct.id]) });
      }
    });
  });
  describe('canViewContainer function', () => {
    it('should return true if the container is public', async () => {
      // Sanity check
      expect(ctx.containers[0].public).to.be.true;
      const user = ctx.containers[0].owner.id + 1;

      expect((await ContainerService.canViewContainer(user, ctx.containers[0]))
        .public).to.be.true;
    });
    it('should return true if the user is the owner of private container', async () => {
      const container = await Container.findOne({ where: { public: false }, relations: {
        owner: true,
      } });
      expect((await ContainerService.canViewContainer(
        container.owner.id, container,
      )).own).to.be.true;
    });
    it('should return false if the user is not the owner and container is private', async () => {
      const container = await Container.findOne({ where: { public: false }, relations: {
        owner: true,
      } });
      expect(container.public).to.be.false;
      const visibility = await ContainerService.canViewContainer(
        container.owner.id + 1, container,
      );
      expect(visibility.own).to.be.false;
      expect(visibility.public).to.be.false;
    });
  });

  describe('updateContainer function', () => {
    it('should revise the container without creating a UpdatedContainer', async () => {
      const container = await Container.findOne({ where: {} });
      const update: UpdateContainerParams = {
        id: container.id,
        name: 'Container Update Name',
        products: [1, 2, 3],
        public: true,
      };
      const revision = await new ContainerService().updateContainer(update, ctx.users[0]);
      entityAsUpdate(update, revision);
    });
    it('should propagate to points of sale that are more than one container revision behind', async () => {
      const posRevisions = await PointOfSaleRevision.find({
        relations: { containers: true },
        withDeleted: true,
      });
      const isCurrentContainer = (c: ContainerRevision) => c.container.deletedAt == null
        && c.revision === c.container.currentRevision;
      const posRevision = posRevisions.find((p) => p.pointOfSale.deletedAt == null
        && p.revision === p.pointOfSale.currentRevision
        && p.containers.some(isCurrentContainer));
      expect(posRevision).to.not.be.undefined;
      const container = posRevision.containers.find(isCurrentContainer);
      const oldPosRevisionNumber = posRevision.revision;

      // Skip the propagation of the first update, so the points of sale end up two container revisions behind.
      const stub = sinon.stub(ContainerService.prototype, 'propagateContainerUpdate');
      stub.callThrough();
      stub.onFirstCall().resolves();

      try {
        await new ContainerService().updateContainer({
          id: container.containerId, name: container.name, public: true, products: [2, 1],
        }, ctx.users[0]);
        await new ContainerService().updateContainer({
          id: container.containerId, name: container.name, public: true, products: [3, 2, 1],
        }, ctx.users[0]);
      } finally {
        stub.restore();
      }

      const base = await Container.findOne({ where: { id: container.containerId } });
      const posBase = await PointOfSale.findOne({ where: { id: posRevision.pointOfSaleId } });
      const currentPos = await PointOfSaleRevision.findOne({
        where: { pointOfSaleId: posRevision.pointOfSaleId, revision: posBase.currentRevision },
        relations: { containers: { products: true } },
      });
      const containerInPos = currentPos.containers.find((c) => c.containerId === container.containerId);
      expect(containerInPos.revision).to.eq(base.currentRevision);
      expect(containerInPos.products.map((p) => p.productId)).to.deep.equalInAnyOrder([1, 2, 3]);
      // Only the second update propagated, so the point of sale got one new revision
      expect(currentPos.revision).to.eq(oldPosRevisionNumber + 1);
      expect(currentPos.containers.map((c) => c.containerId))
        .to.deep.equalInAnyOrder(posRevision.containers
          .filter((c) => c.container.deletedAt == null)
          .map((c) => c.containerId));

    });
  });

  describe('updateContainer filters', () => {
    it('should not add deleted products to the container', async () => {
      const deletedProduct = await Product.findOne({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      const activeProduct = await Product.findOne({ where: { deletedAt: IsNull() } });
      expect(deletedProduct).to.not.be.null;
      expect(activeProduct).to.not.be.null;

      const container = ctx.containers[0];
      const revision = await new ContainerService().updateContainer({
        id: container.id,
        name: 'Container without deleted products',
        products: [deletedProduct.id, activeProduct.id],
        public: container.public,
      }, ctx.users[0]);

      // Read the revision itself, as the response already hides deleted products.
      const stored = await ContainerRevision.findOne({
        where: { containerId: container.id, revision: revision.revision },
        relations: { products: true },
      });
      expect(stored.products.map((p) => p.productId)).to.deep.equal([activeProduct.id]);
    });
  });

  describe('transactions', () => {
    it('should roll back the container revision when the point of sale propagation fails', async () => {
      const posRevision = (await PointOfSaleRevision.find({
        relations: { pointOfSale: true, containers: { container: true } },
        withDeleted: true,
      })).find((p) => p.pointOfSale.deletedAt == null
        && p.revision === p.pointOfSale.currentRevision
        && p.containers.some((c) => c.container.deletedAt == null && c.revision === c.container.currentRevision));
      const { container } = posRevision.containers
        .find((c) => c.container.deletedAt == null && c.revision === c.container.currentRevision);
      const revisionCount = await ContainerRevision.count({ where: { containerId: container.id } });

      const stub = sinon.stub(PointOfSaleService.prototype, 'revisePointOfSale').rejects(new Error('propagation failed'));
      try {
        await expect(new ContainerService().updateContainer({
          id: container.id, name: 'Rolled back container', products: [], public: container.public,
        }, ctx.users[0])).to.eventually.be.rejectedWith('propagation failed');
      } finally {
        stub.restore();
      }

      const after = await Container.findOne({ where: { id: container.id } });
      expect(after.currentRevision).to.equal(container.currentRevision);
      expect(await ContainerRevision.count({ where: { containerId: container.id } })).to.equal(revisionCount);
    });
    it('should not delete the container or revise any point of sale when a later propagation fails', async () => {
      const ownerId = ctx.users[0].id;
      const container = await new ContainerService().createContainer({
        name: 'Rollback container', ownerId, products: [], public: true,
      }, ctx.users[0]);
      const posA = await new PointOfSaleService().createPointOfSale({
        containers: [container.containerId], name: 'Rollback POS A', useAuthentication: true, ownerId,
      }, ctx.users[0]);
      const posB = await new PointOfSaleService().createPointOfSale({
        containers: [container.containerId], name: 'Rollback POS B', useAuthentication: true, ownerId,
      }, ctx.users[0]);

      // The first point of sale is revised, the second fails.
      const stub = sinon.stub(PointOfSaleService.prototype, 'revisePointOfSale');
      stub.callThrough();
      stub.onSecondCall().rejects(new Error('propagation failed'));
      try {
        await expect(new ContainerService().deleteContainer(container.containerId, ctx.users[0]))
          .to.eventually.be.rejectedWith('propagation failed');
      } finally {
        stub.restore();
      }
      expect(stub.callCount).to.equal(2);

      const dbContainer = await Container.findOne({ where: { id: container.containerId }, withDeleted: true });
      expect(dbContainer.deletedAt).to.be.null;
      for (const pos of [posA, posB]) {
        const base = await PointOfSale.findOne({ where: { id: pos.pointOfSaleId } });
        expect(base.currentRevision).to.equal(pos.revision);
      }

      // Cleanup
      await PointOfSaleRevision.delete({ pointOfSaleId: In([posA.pointOfSaleId, posB.pointOfSaleId]) });
      await PointOfSale.delete({ id: In([posA.pointOfSaleId, posB.pointOfSaleId]) });
      await ContainerRevision.delete({ containerId: container.containerId });
      await Container.delete({ id: container.containerId });
    });
  });

  describe('asContainerResponse', () => {
    it('should return the timestamps of the container, not of the revision', async () => {
      const container = ctx.containers[0];
      await new ContainerService().updateContainer({
        id: container.id, name: 'Timestamp container', products: [], public: container.public,
      }, ctx.users[0]);
      // Move the container timestamps back in time so both createdAt and updatedAt differ from the revision's.
      await ctx.connection.query(
        'UPDATE container SET createdAt = ?, updatedAt = ? WHERE id = ?',
        ['2020-01-01 00:00:00', '2021-01-01 00:00:00', container.id],
      );
      const revision = await new ContainerService().getSingleContainer({ containerId: container.id, returnProducts: true });
      const base = await Container.findOne({ where: { id: container.id } });
      expect(base.createdAt.getTime()).to.not.equal(revision.createdAt.getTime());
      expect(base.updatedAt.getTime()).to.not.equal(revision.updatedAt.getTime());

      const response = ContainerService.asContainerResponse(revision);
      expect(response.createdAt).to.equal(base.createdAt.toISOString());
      expect(response.updatedAt).to.equal(base.updatedAt.toISOString());
    });
  });

  describe('createContainer function', () => {
    it('should create the container without update if approve is true', async () => {
      const creation: CreateContainerParams = {
        ownerId: (await User.findOne({ where: { deleted: false } })).id,
        name: 'Container Update Name',
        products: [1, 2, 3],
        public: true,
      };

      const container = await new ContainerService().createContainer(creation, ctx.users[0]);
      await entityAsCreation(creation, container);

      // Cleanup
      await ContainerRevision.delete({ containerId: container.containerId });
      await Container.delete({ id: container.containerId });
    });
    it('should return undefined and create nothing if the owner does not exist', async () => {
      const count = await Container.count();
      const container = await new ContainerService().createContainer({
        ownerId: (await User.count()) + 1000,
        name: 'Ownerless Container',
        products: [1],
        public: true,
      }, ctx.users[0]);

      expect(container).to.be.undefined;
      expect(await Container.count()).to.equal(count);
    });
    it('should return undefined and create nothing if the owner is deleted', async () => {
      const owner = await User.save(Object.assign(new User(), {
        firstName: 'Deleted organ',
        type: UserType.ORGAN,
        active: false,
        deleted: true,
      }));
      const count = await Container.count();
      try {
        const container = await new ContainerService().createContainer({
          ownerId: owner.id,
          name: 'Container Of Deleted Organ',
          products: [1],
          public: true,
        }, ctx.users[0]);

        expect(container).to.be.undefined;
        expect(await Container.count()).to.equal(count);
      } finally {
        await User.delete(owner.id);
      }
    });
  });

  describe('propagateContainerUpdate function', () => {
    it('should update all POS that include given container', async () => {
      const ownerId = (await User.findOne({ where: { deleted: false } })).id;
      let createContainerParams: CreateContainerParams = {
        products: [1],
        public: true,
        name: 'New Container',
        ownerId,
      };
      const container = await new ContainerService().createContainer(createContainerParams, ctx.users[0]);

      createContainerParams = {
        products: [1],
        public: true,
        name: 'New Container #2',
        ownerId,
      };
      const container2 = await new ContainerService().createContainer(createContainerParams, ctx.users[0]);

      const createPointOfSaleParams: CreatePointOfSaleParams = {
        containers: [container.containerId, container2.containerId],
        name: 'New POS',
        useAuthentication: true,
        ownerId,
      };
      const pos = await new PointOfSaleService().createPointOfSale(createPointOfSaleParams, ctx.users[0]);

      const update: UpdateContainerParams = {
        products: [1, 2],
        public: true,
        name: 'New name',
        id: container.containerId,
      };

      await new ContainerService().updateContainer(update, ctx.users[0]);

      const updatedPos = await PointOfSaleRevision
        .findOne({ where: { revision: 2, pointOfSale: { id: pos.pointOfSaleId } }, relations: {
          containers: {
            products: true,
          },
        } });
      expect(updatedPos).to.not.be.null;
      expect(updatedPos.containers).length(2);

      const newContainer = updatedPos.containers.find((c) => c.container.id === container.containerId);
      expect(newContainer.name).to.eq(update.name);

      // Cleanup
      await PointOfSaleRevision.delete({ pointOfSaleId: pos.pointOfSaleId });
      await PointOfSale.delete({ id: pos.pointOfSaleId });
      await ContainerRevision.delete({ containerId: container2.containerId });
      await ContainerRevision.delete({ containerId: container.containerId });
      await Container.delete({ id: container2.containerId });
      await Container.delete({ id: container.containerId });
    });
    it('should remove a container that becomes private from the POS of other owners only', async () => {
      const [owner, otherOwner] = ctx.users;
      const service = new ContainerService();
      const flipped = await service.createContainer({
        products: [1], public: true, name: 'Flipped container', ownerId: owner.id,
      }, owner);
      const kept = await service.createContainer({
        products: [1], public: true, name: 'Kept container', ownerId: owner.id,
      }, owner);
      const containers = [flipped.containerId, kept.containerId];
      const ownPos = await new PointOfSaleService().createPointOfSale({
        containers, name: 'Own POS', useAuthentication: true, ownerId: owner.id,
      }, ctx.users[0]);
      const otherPos = await new PointOfSaleService().createPointOfSale({
        containers, name: 'Other POS', useAuthentication: false, ownerId: otherOwner.id,
      }, ctx.users[0]);

      const update = { id: flipped.containerId, name: 'Flipped container', products: [1] };
      await service.updateContainer({ ...update, public: false }, owner);

      const containersOf = async (pointOfSaleId: number, revision: number) => {
        const posRevision = await PointOfSaleRevision.findOne({
          where: { pointOfSaleId, revision }, relations: { containers: true },
        });
        return posRevision.containers.map((c) => ({ id: c.containerId, revision: c.revision }));
      };
      const currentRevision = async (id: number) => (await PointOfSale.findOne({ where: { id } })).currentRevision;

      expect(await currentRevision(ownPos.pointOfSaleId)).to.equal(2);
      expect(await containersOf(ownPos.pointOfSaleId, 2)).to.deep.equalInAnyOrder([
        { id: flipped.containerId, revision: 2 }, { id: kept.containerId, revision: 1 },
      ]);

      expect(await currentRevision(otherPos.pointOfSaleId)).to.equal(2);
      expect(await containersOf(otherPos.pointOfSaleId, 2)).to.deep.equal([{ id: kept.containerId, revision: 1 }]);
      const otherRevision = await PointOfSaleRevision.findOne({ where: { pointOfSaleId: otherPos.pointOfSaleId, revision: 2 } });
      expect(otherRevision.name).to.equal('Other POS');
      expect(otherRevision.useAuthentication).to.be.false;
      // The other POS can still be edited with the containers it holds.
      const validation = await validateSpecification({
        id: otherPos.pointOfSaleId,
        name: 'Other POS',
        useAuthentication: false,
        containers: (await containersOf(otherPos.pointOfSaleId, 2)).map((c) => c.id),
        cashierRoleIds: [],
      }, updatePointOfSaleRequestSpecFactory());
      expect(isFail(validation)).to.be.false;
      // The old revision still says what the POS sold before.
      expect(await containersOf(otherPos.pointOfSaleId, 1)).to.deep.equalInAnyOrder([
        { id: flipped.containerId, revision: 1 }, { id: kept.containerId, revision: 1 },
      ]);

      // Making the container public again does not attach it to the other POS.
      await service.updateContainer({ ...update, public: true }, owner);
      expect(await currentRevision(ownPos.pointOfSaleId)).to.equal(3);
      expect(await currentRevision(otherPos.pointOfSaleId)).to.equal(2);

      // Cleanup
      await PointOfSaleRevision.delete({ pointOfSaleId: In([ownPos.pointOfSaleId, otherPos.pointOfSaleId]) });
      await PointOfSale.delete({ id: In([ownPos.pointOfSaleId, otherPos.pointOfSaleId]) });
      await ContainerRevision.delete({ containerId: In(containers) });
      await Container.delete({ id: In(containers) });
    });
  });
  describe('deleteContainer function', () => {
    it('should soft delete container and propagate update after deletion', async () => {
      const stub = sinon.stub(PointOfSaleService.prototype, 'revisePointOfSale').callsFake(async (params): Promise<PointOfSaleRevision> => {
        const [revisions] = await new PointOfSaleService().getPointsOfSale({ pointOfSaleId: params.id, returnContainers: true, returnProducts: true });
        return revisions[0];
      });

      const start = Math.floor(new Date().getTime() / 1000) * 1000;
      const container = ctx.containers[0];
      let dbContainer = await Container.findOne({ where: { id: container.id }, withDeleted: true });
      // Sanity check
      expect(dbContainer).to.not.be.null;
      expect(dbContainer.deletedAt).to.be.null;

      await new ContainerService().deleteContainer(container.id, ctx.users[0]);

      dbContainer = await Container.findOne({ where: { id: container.id }, withDeleted: true });
      expect(dbContainer).to.not.be.null;
      expect(dbContainer.deletedAt).to.not.be.null;
      expect(dbContainer.deletedAt.getTime()).to.be.greaterThanOrEqual(start);

      const deletedContainers = await Container.find({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deletedContainers.length).to.equal(ctx.deletedContainers.length + 1);

      // Propagated update
      // Read from the database, as earlier tests may have updated this container after seeding
      const pointOfSaleRevisions = (await PointOfSaleRevision.find({ relations: { containers: true }, withDeleted: true }))
        .filter((p) => p.containers.some((c) => c.containerId === container.id && c.revision === dbContainer.currentRevision))
        .filter((p) => p.pointOfSale.deletedAt == null)
        .filter((p) => p.revision === p.pointOfSale.currentRevision);
      expect(stub.callCount).to.be.greaterThan(0);
      expect(stub.callCount).to.equal(pointOfSaleRevisions.length);
      for (let i = 0; i < stub.callCount; i += 1) {
        const call = stub.getCall(i);
        const pos = pointOfSaleRevisions[i];
        // The service runs on the manager of the delete's transaction.
        expect((call.thisValue as unknown as { manager: EntityManager }).manager).to.be.instanceOf(EntityManager);
        expect(call.args[0]).to.deep.equalInAnyOrder({
          // Include all previous containers except the just deleted container
          containers: pos.containers.filter((c) => c.container.deletedAt == null)
            .map((p) => p.containerId)
            .filter((c) => c !== container.id),
          useAuthentication: pos.useAuthentication,
          name: pos.name,
          id: pos.pointOfSaleId,
        });
      }

      // Revert state
      await dbContainer.recover();
      stub.restore();
    });
    it('should throw error for non existent container', async () => {
      const containerId = ctx.containers.length + ctx.deletedContainers.length + 2;
      let dbContainer = await Container.findOne({ where: { id: containerId }, withDeleted: true });
      // Sanity check
      expect(dbContainer).to.be.null;

      await expect(new ContainerService().deleteContainer(containerId, ctx.users[0])).to.eventually.be.rejectedWith('Container not found');

      const deletedContainers = await Container.find({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deletedContainers.length).to.equal(ctx.deletedContainers.length);
    });
    it('should throw error when soft deleting container twice', async () => {
      const container = ctx.containers[0];
      let dbContainer = await Container.findOne({ where: { id: container.id }, withDeleted: true });
      // Sanity check
      expect(dbContainer).to.not.be.null;
      expect(dbContainer.deletedAt).to.be.null;

      await new ContainerService().deleteContainer(container.id, ctx.users[0]);

      dbContainer = await Container.findOne({ where: { id: container.id }, withDeleted: true });
      expect(dbContainer).to.not.be.null;
      expect(dbContainer.deletedAt).to.not.be.null;

      await expect(new ContainerService().deleteContainer(container.id, ctx.users[0])).to.eventually.be.rejectedWith('Container not found');

      // Revert state
      await dbContainer.recover();
    });
  });
});
