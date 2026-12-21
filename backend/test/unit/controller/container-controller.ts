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
  DataSource, In, IsNull, Not,
} from 'typeorm';
import express, { Application } from 'express';
import chai from 'chai';

const { request, expect } = chai;
import { SwaggerSpecification } from 'swagger-model-validator';
import { json } from 'body-parser';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware, { RequestWithToken } from '../../../src/middleware/token-middleware';
import ContainerController from '../../../src/controller/container-controller';
import Container from '../../../src/entity/container/container';
import {
  ContainerResponse,
  ContainerWithProductsResponse,
  PaginatedContainerResponse,
} from '../../../src/controller/response/container-response';
import { ProductResponse } from '../../../src/controller/response/product-response';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { BaseContainerParams, CreateContainerRequest, UpdateContainerRequest } from '../../../src/controller/request/container-request';
import { INVALID_ORGAN_ID, INVALID_PRODUCT_ID } from '../../../src/controller/request/validators/validation-errors';
import ContainerRevision from '../../../src/entity/container/container-revision';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import Product from '../../../src/entity/product/product';
import ProductRevision from '../../../src/entity/product/product-revision';
import { ContainerSeeder, ProductSeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';
import sinon from 'sinon';

chai.use(deepEqualInAnyOrder);

/**
 * Tests if a container response is equal to the request.
 * @param source - The source from which the container was created.
 * @param response - The received container.
 */
function containerEq(source: BaseContainerParams, response: ContainerResponse) {
  expect(source.name).to.equal(response.name);
  expect(source.public).to.equal(response.public);
}

function asRequested(requested: Container, response: ContainerResponse) {
  expect(response.id).to.eq(requested.id);
  expect(response.owner.id).to.eq(requested.owner.id);
  expect(response.public).to.eq(requested.public);
}

function containerProductsEq(source: BaseContainerParams,
  response: ContainerWithProductsResponse) {
  containerEq(source, response);
  expect(response.products.map((p) => p.id)).to.deep.equalInAnyOrder(source.products);
}

describe('ContainerController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: ContainerController,
    adminUser: User,
    localUser: User,
    organ: User,
    selfServiceOrgan: User,
    adminToken: String,
    organMemberToken: String,
    selfServiceOrganMemberToken: String,
    token: String,
    products: Product[],
    deletedProducts: Product[],
    containers: Container[],
    deletedContainers: Container[],
    validContainerReq: CreateContainerRequest,
    validContainerUpdate: UpdateContainerRequest,
  };

  // Initialize context
  beforeAll(async () => {
    // initialize test database
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    // create dummy users
    const adminUser = {
      id: 1,
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    } as User;

    const localUser = {
      id: 2,
      firstName: 'User',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User;

    const organ = {
      id: 3,
      firstName: 'Organ',
      type: UserType.ORGAN,
      active: true,
      tosRequired: false,
    } as User;

    const selfServiceOrgan = {
      id: 4,
      firstName: 'SelfServiceOrgan',
      type: UserType.ORGAN,
      active: true,
      tosRequired: false,
      productSelfService: true,
    } as User;

    await User.save(adminUser);
    await User.save(localUser);
    await User.save(organ);
    await User.save(selfServiceOrgan);

    const { products, productRevisions } = (
      await new ProductSeeder().seed([adminUser, localUser]));
    const { containers } = await new ContainerSeeder().seed([adminUser, localUser], productRevisions);

    // create bearer tokens
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const validContainerUpdate: UpdateContainerRequest = {
      products: products.filter((p) => p.deletedAt == null).slice(0, 2).map((p) => p.id),
      public: true,
      name: 'Valid container',
    };

    const validContainerReq: CreateContainerRequest = {
      ...validContainerUpdate,
      ownerId: organ.id,
    };

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, tokenHandler);
    const organMemberToken = await signTokenFor(localUser, tokenHandler, 'nonce organ', [organ]);
    const selfServiceOrganMemberToken = await signTokenFor(localUser, tokenHandler, 'nonce self-service organ', [selfServiceOrgan]);

    const controller = new ContainerController({ specification, roleManager });
    app.use(json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/containers', controller.getRouter());

    // initialize context
    ctx = {
      organ,
      selfServiceOrgan,
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      adminToken,
      organMemberToken,
      selfServiceOrganMemberToken,
      token,
      products: products.filter((p) => p.deletedAt == null),
      deletedProducts: products.filter((p) => p.deletedAt != null),
      containers: containers.filter((c) => c.deletedAt == null),
      deletedContainers: containers.filter((c) => c.deletedAt != null),
      validContainerReq,
      validContainerUpdate,
    };
  });

  // close database connection
  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /containers', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedContainerResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all existing containers in the database if admin', async () => {
      const res = await request(ctx.app)
        .get('/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const containers = res.body.records as ContainerResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      expect(res.status).to.equal(200);

      // Every container that has a current revision should be returned.
      const activeContainerCount = await Container.count({
        where: { currentRevision: Not(IsNull()) },
      });
      expect(containers.length).to.equal(activeContainerCount);

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(activeContainerCount);
    });
    it('should return an HTTP 403 and no containers if not admin', async () => {
      const res = await request(ctx.app)
        .get('/containers')
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/containers')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      // number of banners returned is number of banners in database
      const containers = res.body.records as ContainerResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      const activeContainerCount = await Container.count({
        where: { currentRevision: Not(IsNull()) },
      });
      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(activeContainerCount);
      expect(containers.length).to.be.at.most(take);
    });
    it('should filter containers by ownerId, partial containerName, and public', async () => {
      const target = await ContainerRevision.findOne({
        where: { containerId: ctx.containers[0].id, revision: ctx.containers[0].currentRevision },
        relations: { container: { owner: true } },
      });
      const needle = target.name.slice(1, Math.min(target.name.length, 6));

      const res = await request(ctx.app)
        .get('/containers')
        .query({
          ownerId: target.container.owner.id,
          containerName: needle,
          public: String(target.container.public),
        })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as ContainerResponse[];
      expect(records.length).to.be.greaterThan(0);
      expect(records.some((c) => c.id === target.containerId)).to.be.true;
      records.forEach((c) => {
        expect(c.owner.id).to.equal(target.container.owner.id);
        expect(c.name.toLowerCase()).to.include(needle.toLowerCase());
        expect(c.public).to.equal(target.container.public);
      });

      const publicRes = await request(ctx.app)
        .get('/containers')
        .query({ public: 'true', take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(publicRes.status).to.equal(200);
      const publicRecords = publicRes.body.records as ContainerResponse[];
      expect(publicRecords.length).to.be.greaterThan(0);
      publicRecords.forEach((c) => expect(c.public).to.be.true);

      const privateRes = await request(ctx.app)
        .get('/containers')
        .query({ public: 'false', take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(privateRes.status).to.equal(200);
      const privateRecords = privateRes.body.records as ContainerResponse[];
      expect(privateRecords.length).to.be.greaterThan(0);
      privateRecords.forEach((c) => expect(c.public).to.be.false);

      const activeContainerCount = await Container.count({
        where: { currentRevision: Not(IsNull()) },
      });
      expect(publicRecords.length + privateRecords.length).to.equal(activeContainerCount);
    });
    it('should return empty results when ownerId is 0', async () => {
      const res = await request(ctx.app)
        .get('/containers')
        .query({ ownerId: 0 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.records).to.deep.equal([]);
    });
    it('should return HTTP 400 INVALID_FILTER for invalid filter or pagination parameters', async () => {
      const badTake = await request(ctx.app)
        .get('/containers')
        .query({ take: -1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badTake.status).to.equal(400);
      expect(badTake.body.code).to.equal('INVALID_FILTER');

      const badSkip = await request(ctx.app)
        .get('/containers')
        .query({ skip: 'abc' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badSkip.status).to.equal(400);
      expect(badSkip.body.code).to.equal('INVALID_FILTER');

      const badOwnerId = await request(ctx.app)
        .get('/containers')
        .query({ ownerId: 'not-a-number' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badOwnerId.status).to.equal(400);
      expect(badOwnerId.body.code).to.equal('INVALID_FILTER');

      const badName = await request(ctx.app)
        .get('/containers')
        .query({ containerName: ['a', 'b'] })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badName.status).to.equal(400);
      expect(badName.body.code).to.equal('INVALID_FILTER');
    });
  });
  describe('GET /containers/:id', () => {
    async function getAndCheck(container: Container, token: String) {
      const res = await request(ctx.app)
        .get(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${token}`);

      // success code
      expect(res.status).to.equal(200);
      expect(res.body).to.not.be.empty;
      asRequested(container, res.body);
      const valid = (ctx.specification.validateModel(
        'ContainerWithProductsResponse',
        res.body,
        false,
        true,
      ));
      expect(valid.valid).to.be.true;
    }
    it('should return an HTTP 200 and the container with the given id if admin', async () => {
      const container = ctx.containers[0];
      expect(container).to.not.be.undefined;
      await getAndCheck(container, ctx.adminToken);
    });
    it('should return an HTTP 403 for own container if regular member (no Container perms)', async () => {
      const container = ctx.containers.find((c) => !c.public && c.owner.id === ctx.localUser.id);
      expect(container).to.not.be.undefined;
      const res = await request(ctx.app)
        .get(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 403 for public container if regular member (no Container perms)', async () => {
      const container = ctx.containers.find((c) => c.public && c.owner.id !== ctx.localUser.id);
      expect(container).to.not.be.undefined;
      const res = await request(ctx.app)
        .get(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 200 and the container if the user is connected via organ', async () => {
      const newContainer = await Container.save({
        owner: ctx.organ,
        public: false,
        currentRevision: 1,
      });
      await ContainerRevision.save({
        container: newContainer,
        name: 'ORGAN Container',
        revision: 1,
        products: [],
      });
      await getAndCheck(newContainer, ctx.organMemberToken);
    });
    it('should return an HTTP 403 if the container exist but is not visible to the user', async () => {
      const { id } = ctx.containers.find((c) => !c.public && c.owner.id !== ctx.localUser.id);
      const test = await request(ctx.app)
        .get(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect((test.body as ContainerResponse).public).to.be.false;
      expect((test.body as ContainerResponse).owner.id).to.not.equal(ctx.localUser.id);
      expect((test.body as ContainerResponse).id).to.equal(id);

      const res = await request(ctx.app)
        .get(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      // success code
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if the container is soft deleted', async () => {
      const id = ctx.deletedContainers[0].id;
      const res = await request(ctx.app)
        .get(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      // check if banner is not returned
      expect(res.body).to.deep.equal({
        code: 'CONTAINER_NOT_FOUND',
        message: 'Container not found.',
      });

      // success code
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 404 if the containerId does not exist', async () => {
      const id = (await Container.count()) + 10;
      const res = await request(ctx.app)
        .get(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      // check if banner is not returned
      expect(res.body).to.deep.equal({
        code: 'CONTAINER_NOT_FOUND',
        message: 'Container not found.',
      });

      // success code
      expect(res.status).to.equal(404);
    });
  });
  describe('GET /containers/:id/products', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/containers/1/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all the products in the container if admin', async () => {
      const res = await request(ctx.app)
        .get('/containers/1/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const body = res.body.records as ProductResponse[];
      expect(body).to.not.be.empty;

      // Never include deleted products
      const deletedProductIds = ctx.deletedProducts.map((p) => p.id);
      body.forEach((product) => expect(deletedProductIds).to.not.include(product.id));

      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;
      expect(pagination.count).to.equal(body.length);
    });
    it('should adhere to pagination and return the full count', async () => {
      const all = await request(ctx.app)
        .get('/containers/1/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(all.status).to.equal(200);
      const records = all.body.records as ProductResponse[];
      expect(records.length).to.be.greaterThan(1);

      const take = 1;
      const skip = 1;
      const res = await request(ctx.app)
        .get('/containers/1/products')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.records).to.deep.equal(records.slice(skip, skip + take));
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;
      expect(pagination).to.deep.equal({ take, skip, count: records.length });
    });
    it('should return an HTTP 400 INVALID_FILTER on invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/containers/1/products')
        .query({ take: -1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
    it('should leave out a soft-deleted product', async () => {
      const template = await ProductRevision.findOne({
        where: { product: { owner: { id: ctx.adminUser.id }, deletedAt: IsNull() } },
        relations: { product: true, category: true, vat: true },
      });
      expect(template).to.not.be.null;

      const activeProduct = await Product.save(Object.assign(new Product(), { owner: ctx.adminUser }));
      const deletedProduct = await Product.save(Object.assign(new Product(), { owner: ctx.adminUser }));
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
      const container = await Container.save(Object.assign(new Container(), {
        owner: ctx.adminUser, public: true,
      }));
      await ContainerRevision.save(Object.assign(new ContainerRevision(), {
        container,
        revision: 1,
        name: 'Product filter container',
        products: [activeRevision, deletedRevision],
      }));
      await Container.update(container.id, { currentRevision: 1 });

      try {
        const res = await request(ctx.app)
          .get(`/containers/${container.id}/products`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect(res.body.records.map((p: ProductResponse) => p.id)).to.deep.equal([activeProduct.id]);
        // eslint-disable-next-line no-underscore-dangle
        expect(res.body._pagination.count).to.equal(1);
      } finally {
        await ContainerRevision.delete({ containerId: container.id });
        await Container.delete({ id: container.id });
        await ProductRevision.delete({ productId: In([activeProduct.id, deletedProduct.id]) });
        await Product.delete({ id: In([activeProduct.id, deletedProduct.id]) });
      }
    });
    it('should return an HTTP 403 if container not public or own and if not admin', async () => {
      const { id } = await Container.findOne({ relations: {
        owner: true,
      }, where: { owner: { id: ctx.adminUser.id }, public: true } });
      const res = await request(ctx.app)
        .get(`/containers/${id}/products`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 200 and all the products in the container if public and if admin', async () => {
      const { id } = await Container.findOne({ relations: {
        owner: true,
      }, where: { owner: { id: ctx.localUser.id }, public: true } });

      const res = await request(ctx.app)
        .get(`/containers/${id}/products`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
    });
  });

  function testValidationOnRoute(type: any, route: string) {
    async function expectError(req: CreateContainerRequest | UpdateContainerRequest, error: string) {
      // @ts-ignore
      const res = await ((request(ctx.app)[type])(route)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req));
      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include(error);
    }

    describe('validate products function', () => {
      it('should verify products exist', async () => {
        const containerRequest = type === 'post' ? ctx.validContainerReq : ctx.validContainerUpdate;
        const productId = ctx.products.length + ctx.deletedProducts.length + 10;
        const req = { ...containerRequest, products: [productId] };
        await expectError(req, `Products: ${INVALID_PRODUCT_ID(productId).value}`);
      });
      it('should verify product is not soft deleted', async () => {
        const containerRequest = type === 'post' ? ctx.validContainerReq : ctx.validContainerUpdate;
        const productId = ctx.deletedProducts[0].id;
        const req = { ...containerRequest, products: [productId] };
        await expectError(req, `Products: ${INVALID_PRODUCT_ID(productId).value}`);
      });
    });
    it('should verify Name', async () => {
      const containerRequest = type === 'post' ? ctx.validContainerReq : ctx.validContainerUpdate;
      const req = { ...containerRequest, name: '' };
      await expectError(req, 'Name: must be a non-zero length string.');
    });
    it('should reject a whitespace-only Name', async () => {
      const containerRequest = type === 'post' ? ctx.validContainerReq : ctx.validContainerUpdate;
      const req = { ...containerRequest, name: '   ' };
      await expectError(req, 'Name: must be a non-zero length string.');
    });
    it('should reject a Name longer than 64 characters', async () => {
      const containerRequest = type === 'post' ? ctx.validContainerReq : ctx.validContainerUpdate;
      const req = { ...containerRequest, name: 'a'.repeat(65) };
      await expectError(req, 'Name: is too long.');
    });
    if (type === 'post') {
      it('should validate that owner is an Organ', async () => {
        const owner = await User.findOne({ where: { deleted: false, type: UserType.MEMBER } });
        const req: CreateContainerRequest = { ...ctx.validContainerReq, ownerId: owner.id };
        await expectError(req, INVALID_ORGAN_ID().value);
      });
    }
  }
  describe('POST /containers', () => {
    describe('verifyContainerRequest Specification', async () => {
      testValidationOnRoute('post', '/containers');
    });
    it('should return an HTTP 403 if regular member tries to create container', async () => {
      const containerCount = await Container.count();
      const res = await request(ctx.app)
        .post('/containers')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validContainerReq);

      expect(res.status).to.equal(403);
      expect(await Container.count()).to.equal(containerCount);
    });
    it('should create the container and record it in the audit log if admin', async () => {
      const res = await request(ctx.app)
        .post('/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validContainerReq);
      expect(res.status).to.equal(201);
      const body = res.body as ContainerWithProductsResponse;
      containerProductsEq(ctx.validContainerReq, body);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.CONTAINER_CREATE, entityId: String(body.id) },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.CONTAINER);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({
        name: ctx.validContainerReq.name,
        public: ctx.validContainerReq.public,
        ownerId: ctx.validContainerReq.ownerId,
        products: [...ctx.validContainerReq.products].sort((a, b) => a - b),
      });

      // Cleanup
      await ContainerRevision.delete({ containerId: body.id });
      await Container.delete({ id: body.id });
    });
    it('should not create the container if the audit entry cannot be written', async () => {
      const containerCount = await Container.count({ withDeleted: true });
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const res = await request(ctx.app)
          .post('/containers')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(ctx.validContainerReq);
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }
      expect(await Container.count({ withDeleted: true })).to.equal(containerCount);
    });
    it('should store a trimmed name', async () => {
      const res = await request(ctx.app)
        .post('/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validContainerReq, name: '  Trimmed container  ' });
      expect(res.status).to.equal(201);
      const container = res.body as ContainerWithProductsResponse;
      expect(container.name).to.equal('Trimmed container');

      // Cleanup
      await ContainerRevision.delete({ containerId: container.id });
      await Container.delete({ id: container.id });
    });
  });
  describe('PATCH /containers/:id', () => {
    describe('verifyContainerRequest Specification', async () => {
      testValidationOnRoute('patch', '/containers/1');
    });
    it('should return an HTTP 403 if regular member tries to update container', async () => {
      const res = await request(ctx.app)
        .patch('/containers/1')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validContainerUpdate);

      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 200 and the container update if admin', async () => {
      const res = await request(ctx.app)
        .patch('/containers/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validContainerUpdate);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'ContainerWithProductsResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const body = res.body as ContainerWithProductsResponse;
      containerProductsEq(ctx.validContainerReq, res.body as ContainerWithProductsResponse);

      const databaseContainer = await Container.findOne({
        where: { id: body.id, currentRevision: body.revision },
      });
      expect(databaseContainer).to.exist;
    });
    it('should return an HTTP 200 and override a previous update if admin', async () => {
      const { id } = ctx.containers[0];

      const products = ctx.products.slice(0, 2);
      const newUpdate: UpdateContainerRequest = {
        public: true,
        name: 'Valid Container Update',
        products: products.map((p) => p.id),
      };

      const res = await request(ctx.app)
        .patch(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validContainerUpdate);

      containerProductsEq(ctx.validContainerReq, res.body as ContainerWithProductsResponse);

      const updateRes = await request(ctx.app)
        .patch(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(newUpdate);

      containerProductsEq(newUpdate, updateRes.body as ContainerWithProductsResponse);
      expect(updateRes.status).to.equal(200);
    });
    it('should record only the changed fields in the audit log', async () => {
      const { id } = ctx.containers[0];
      await request(ctx.app)
        .patch(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validContainerUpdate);
      const { currentRevision } = await Container.findOne({ where: { id } });

      const res = await request(ctx.app)
        .patch(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validContainerUpdate, name: 'Audited container name' });
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.CONTAINER_UPDATE, entityId: String(id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.CONTAINER);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({
        revision: { before: currentRevision, after: currentRevision + 1 },
        name: { before: ctx.validContainerUpdate.name, after: 'Audited container name' },
      });
    });
    it('should not revise the container if the audit entry cannot be written', async () => {
      const { id } = ctx.containers[0];
      const before = await Container.findOne({ where: { id } });
      const revisionCount = await ContainerRevision.count({ where: { containerId: id } });

      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const res = await request(ctx.app)
          .patch(`/containers/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...ctx.validContainerUpdate, name: 'Rolled back container' });
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }

      const after = await Container.findOne({ where: { id } });
      expect(after.currentRevision).to.equal(before.currentRevision);
      expect(await ContainerRevision.count({ where: { containerId: id } })).to.equal(revisionCount);
    });
    it('should store a trimmed name', async () => {
      const res = await request(ctx.app)
        .patch('/containers/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validContainerUpdate, name: '  Trimmed container  ' });
      expect(res.status).to.equal(200);
      expect((res.body as ContainerWithProductsResponse).name).to.equal('Trimmed container');
    });
    it('should return an HTTP 400 if the update is invalid', async () => {
      const inValidContainerUpdate: UpdateContainerRequest = {
        ...ctx.validContainerUpdate,
        name: '',
      };

      const res = await request(ctx.app)
        .patch('/containers/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(inValidContainerUpdate);

      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
    });
    it('should return an HTTP 404 if the container with the given id does not exist', async () => {
      const id = (await Container.count({ withDeleted: true })) + 1;
      const res = await request(ctx.app)
        .patch(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validContainerUpdate);

      // sanity check
      expect(await Container.findOne({ where: { id } })).to.be.null;

      // check if banner is not returned
      expect(res.body).to.deep.equal({
        code: 'CONTAINER_NOT_FOUND',
        message: 'Container not found.',
      });

      // success code
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if not admin nor owner and not public', async () => {
      const { id } = await Container.findOne({ relations: {
        owner: true,
      }, where: { owner: { id: ctx.adminUser.id }, public: false } });

      const res = await request(ctx.app)
        .patch(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validContainerUpdate);

      // success code
      expect(res.status).to.equal(403);
    });
  });
  describe('GET /containers/public', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/containers/public')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedContainerResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and only public containers', async () => {
      const activePublicCount = await Container.count({
        where: { currentRevision: Not(IsNull()), public: true },
      });
      const activePrivateCount = await Container.count({
        where: { currentRevision: Not(IsNull()), public: false },
      });
      expect(activePublicCount).to.be.greaterThan(0);
      expect(activePrivateCount).to.be.greaterThan(0);

      const res = await request(ctx.app)
        .get('/containers/public')
        .query({ take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const body = res.body as PaginatedContainerResponse;
      expect(body.records).to.be.an('array').with.length(activePublicCount);
      // eslint-disable-next-line no-underscore-dangle
      expect(body._pagination.count).to.equal(activePublicCount);
      body.records.forEach((c) => expect(c.public).to.be.true);
    });
    it('should ignore public=false query param and still return only public containers', async () => {
      const activePublicCount = await Container.count({
        where: { currentRevision: Not(IsNull()), public: true },
      });
      const res = await request(ctx.app)
        .get('/containers/public')
        .query({ public: 'false', take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as ContainerResponse[];
      expect(records).to.have.length(activePublicCount);
      records.forEach((c) => expect(c.public).to.be.true);
    });
    it('should filter public containers by ownerId and partial containerName', async () => {
      const publicContainer = await Container.findOne({
        where: { currentRevision: Not(IsNull()), public: true },
        relations: { owner: true },
      });
      const target = await ContainerRevision.findOne({
        where: { containerId: publicContainer.id, revision: publicContainer.currentRevision },
        relations: { container: { owner: true } },
      });
      const needle = target.name.slice(1, Math.min(target.name.length, 6));

      const res = await request(ctx.app)
        .get('/containers/public')
        .query({
          ownerId: target.container.owner.id,
          containerName: needle,
        })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as ContainerResponse[];
      expect(records.length).to.be.greaterThan(0);
      expect(records.some((c) => c.id === target.containerId)).to.be.true;
      records.forEach((c) => {
        expect(c.public).to.be.true;
        expect(c.owner.id).to.equal(target.container.owner.id);
        expect(c.name.toLowerCase()).to.include(needle.toLowerCase());
      });
    });
    it('should return HTTP 400 INVALID_FILTER for invalid filter or pagination parameters', async () => {
      const badTake = await request(ctx.app)
        .get('/containers/public')
        .query({ take: 'invalid' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badTake.status).to.equal(400);
      expect(badTake.body.code).to.equal('INVALID_FILTER');

      const badSkip = await request(ctx.app)
        .get('/containers/public')
        .query({ skip: -2 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badSkip.status).to.equal(400);
      expect(badSkip.body.code).to.equal('INVALID_FILTER');

      const badOwnerId = await request(ctx.app)
        .get('/containers/public')
        .query({ ownerId: 'not-a-number' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badOwnerId.status).to.equal(400);
      expect(badOwnerId.body.code).to.equal('INVALID_FILTER');
    });
  });
  describe('DELETE /containers/:id', () => {
    it('should return 403 if organ member (Seller has no Container.delete)', async () => {
      const container = ctx.containers.find((p) => p.owner.id === ctx.localUser.id && !p.public && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send();

      expect(res.status).to.equal(403);
    });
    it('should return 204 for any container if admin', async () => {
      const container = ctx.containers.find((p) => p.owner.id !== ctx.adminUser.id && !p.public && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbContainer = await Container.findOne({ where: { id: container.id }, withDeleted: true });
      expect(dbContainer).to.not.be.null;
      expect(dbContainer.deletedAt).to.not.be.null;

      // Cleanup
      await dbContainer.recover();
    });
    it('should record the deletion in the audit log', async () => {
      const container = ctx.containers.find((p) => p.owner.id !== ctx.adminUser.id && !p.public && p.deletedAt == null);
      const { currentRevision } = await Container.findOne({ where: { id: container.id } });
      const res = await request(ctx.app)
        .delete(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.CONTAINER_DELETE, entityId: String(container.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.CONTAINER);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({ revision: currentRevision });

      // Cleanup
      const dbContainer = await Container.findOne({ where: { id: container.id }, withDeleted: true });
      await dbContainer.recover();
    });
    it('should not delete the container if the audit entry cannot be written', async () => {
      const container = ctx.containers.find((p) => p.owner.id !== ctx.adminUser.id && !p.public && p.deletedAt == null);
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const res = await request(ctx.app)
          .delete(`/containers/${container.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send();
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }

      const dbContainer = await Container.findOne({ where: { id: container.id }, withDeleted: true });
      expect(dbContainer.deletedAt).to.be.null;
    });
    it('should return 403 if not owner', async () => {
      const container = ctx.containers.find((p) => p.owner.id === ctx.adminUser.id && !p.public && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send();

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return 404 if container does not exist', async () => {
      const containerId = ctx.containers.length + ctx.deletedContainers.length + 2;

      const res = await request(ctx.app)
        .delete(`/containers/${containerId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'CONTAINER_NOT_FOUND',
        message: 'Container not found.',
      });
    });
    it('should return 404 if container is soft deleted', async () => {
      const containerId = ctx.deletedContainers[0].id;

      const res = await request(ctx.app)
        .delete(`/containers/${containerId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'CONTAINER_NOT_FOUND',
        message: 'Container not found.',
      });
    });
  });

  describe('self-service organ', () => {
    it('postRelation should not return organ when the self-service organ is deleted', async () => {
      const req = {
        body: { ownerId: ctx.selfServiceOrgan.id },
        token: { user: ctx.localUser, organs: [ctx.selfServiceOrgan] },
      } as unknown as RequestWithToken;
      expect(await ContainerController.postRelation(req)).to.equal('organ');

      await User.update(ctx.selfServiceOrgan.id, { deleted: true });
      try {
        expect(await ContainerController.postRelation(req)).to.equal('all');
      } finally {
        await User.update(ctx.selfServiceOrgan.id, { deleted: false });
      }
    });
    it('should allow an organ member to create, update and delete a container when productSelfService is enabled', async () => {
      const containerCount = await Container.count();
      const createRes = await request(ctx.app)
        .post('/containers')
        .set('Authorization', `Bearer ${ctx.selfServiceOrganMemberToken}`)
        .send({
          ...ctx.validContainerReq,
          ownerId: ctx.selfServiceOrgan.id,
        } as CreateContainerRequest);

      expect(createRes.status).to.equal(201);
      expect(await Container.count()).to.equal(containerCount + 1);
      const container = createRes.body as ContainerResponse;

      const patchRes = await request(ctx.app)
        .patch(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.selfServiceOrganMemberToken}`)
        .send(ctx.validContainerUpdate);
      expect(patchRes.status).to.equal(200);

      const deleteRes = await request(ctx.app)
        .delete(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.selfServiceOrganMemberToken}`)
        .send();
      expect(deleteRes.status).to.equal(204);

      // Cleanup
      await ContainerRevision.delete({ containerId: container.id });
      await Container.delete({ id: container.id });
    });
    it('should return an HTTP 403 if the organ does not have productSelfService enabled', async () => {
      const containerCount = await Container.count();
      const res = await request(ctx.app)
        .post('/containers')
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send(ctx.validContainerReq);

      expect(res.status).to.equal(403);
      expect(await Container.count()).to.equal(containerCount);
    });
  });
  describe('relations', () => {
    function fakeRequest(id: number, organs: User[]) {
      return {
        params: { id: String(id) },
        token: { user: ctx.localUser, organs },
      } as unknown as RequestWithToken;
    }

    it('getRelation should return organ for a member of the owning organ without productSelfService', async () => {
      const container = await Container.save(Object.assign(new Container(), { owner: ctx.organ, public: false }));
      try {
        expect(await ContainerController.getRelation(fakeRequest(container.id, [ctx.organ]))).to.equal('organ');
        expect(await ContainerController.mutateRelation(fakeRequest(container.id, [ctx.organ]))).to.equal('all');
      } finally {
        await Container.delete(container.id);
      }
    });
    it('mutateRelation should not return public for a public container', async () => {
      const container = await Container.save(Object.assign(new Container(), { owner: ctx.organ, public: true }));
      try {
        expect(await ContainerController.getRelation(fakeRequest(container.id, []))).to.equal('public');
        expect(await ContainerController.mutateRelation(fakeRequest(container.id, []))).to.equal('all');
      } finally {
        await Container.delete(container.id);
      }
    });
    it('mutateRelation should return organ for a member of a self-service organ', async () => {
      const container = await Container.save(Object.assign(new Container(), { owner: ctx.selfServiceOrgan, public: false }));
      try {
        expect(await ContainerController.mutateRelation(fakeRequest(container.id, [ctx.selfServiceOrgan]))).to.equal('organ');
      } finally {
        await Container.delete(container.id);
      }
    });
    it('should return 404 instead of 403 to a seller updating a container that does not exist', async () => {
      const id = (await Container.count({ withDeleted: true })) + 100;
      const res = await request(ctx.app)
        .patch(`/containers/${id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send(ctx.validContainerUpdate);
      expect(res.status).to.equal(404);
    });
    it('should return 404 instead of 403 to a seller deleting a soft-deleted container', async () => {
      const res = await request(ctx.app)
        .delete(`/containers/${ctx.deletedContainers[0].id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);
      expect(res.status).to.equal(404);
    });
  });
});
