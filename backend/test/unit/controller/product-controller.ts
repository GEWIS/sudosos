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
  DataSource, EntityManager, IsNull, Not,
} from 'typeorm';
import express, { Application } from 'express';
import chai from 'chai';

import { SwaggerSpecification } from 'swagger-model-validator';
import { json } from 'body-parser';
import fileUpload from 'express-fileupload';
import * as fs from 'fs';
import path from 'path';
import sinon from 'sinon';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware, { RequestWithToken } from '../../../src/middleware/token-middleware';
import {
  CreateProductRequest,
  UpdateProductRequest,
} from '../../../src/controller/request/product-request';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { ProductResponse } from '../../../src/controller/response/product-response';
import Product from '../../../src/entity/product/product';
import ProductCategory from '../../../src/entity/product/product-category';
import ProductController from '../../../src/controller/product-controller';
import ProductService from '../../../src/service/product-service';
import { DineroObjectRequest } from '../../../src/controller/request/dinero-request';
import { DiskStorage, MAX_UPLOAD_FILE_SIZE } from '../../../src/files/storage';
import VatGroup from '../../../src/entity/vat-group';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import ProductRevision from '../../../src/entity/product/product-revision';
import ProductImage from '../../../src/entity/file/product-image';
import BaseFile from '../../../src/entity/file/base-file';
import { ProductSeeder, RbacSeeder, VatGroupSeeder } from '../../seed';
import sharp from 'sharp';
import { IMAGE_REQUIREMENTS, ALLOWED_IMAGE_FORMATS } from '../../../src/helpers/image-validation';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';

const { expect, request } = chai;

/**
 * Tests if a product response is equal to the request.
 * @param source - The source from which the product was created.
 * @param response - The received product.
 * @return true if the source and response describe the same product.
 */
function productEq(source: CreateProductRequest | UpdateProductRequest, response: ProductResponse) {
  expect(source.name).to.eq(response.name);
  expect(source.category).to.eq(response.category.id);
  expect(source.alcoholPercentage).to.eq(response.alcoholPercentage);
  expect(source.priceInclVat.amount).to.eq(response.priceInclVat.amount);
  if ('ownerId' in source) {
    expect(source.ownerId).to.eq(response.owner.id);
  }
  expect(source.featured).to.eq(response.featured);
  expect(source.preferred).to.eq(response.preferred);
  expect(source.priceList).to.eq(response.priceList);
}

describe('ProductController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: ProductController,
    adminUser: User,
    localUser: User,
    organ: User,
    selfServiceOrgan: User,
    adminToken: String,
    organMemberToken: String,
    selfServiceOrganMemberToken: String,
    productUpdateOnlyToken: String,
    productCreateOnlyToken: String,
    token: String,
    vatGroups: VatGroup[],
    tokenNoRoles: String,
    products: Product[],
    deletedProducts: Product[],
    validProductReq: UpdateProductRequest,
    invalidProductReq: UpdateProductRequest,
    validCreateProductReq: CreateProductRequest,
  };

  const stubs: sinon.SinonStub[] = [];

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
    const users = [organ, adminUser, localUser];

    const vatGroups = await new VatGroupSeeder().seed();
    const { products } = await new ProductSeeder().seed(users, undefined, vatGroups);

    const validProductReq: UpdateProductRequest = {
      name: 'Valid product',
      priceInclVat: {
        amount: 72,
        currency: 'EUR',
        precision: 2,
      } as DineroObjectRequest,
      alcoholPercentage: 0,
      category: 2,
      vat: 2,
      featured: true,
      preferred: true,
      priceList: true,
    };

    const invalidProductReq: UpdateProductRequest = {
      ...validProductReq,
      name: '',
    };

    const validCreateProductReq: CreateProductRequest = {
      ...validProductReq,
      ownerId: organ.id,
    };

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    await new RbacSeeder().seed([
      {
        name: 'Product Update Only',
        assignmentCheck: async () => false,
        permissions: {
          Product: {
            update: { all: new Set(['*']) },
          },
        },
      },
      {
        name: 'Product Create Only',
        assignmentCheck: async () => false,
        permissions: {
          Product: {
            create: { all: new Set(['*']) },
          },
        },
      },
    ]);

    // create bearer tokens
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, tokenHandler);
    const organMemberToken = await signTokenFor(localUser, tokenHandler, 'nonce', [organ]);
    const selfServiceOrganMemberToken = await signTokenFor(localUser, tokenHandler, 'nonce', [selfServiceOrgan]);
    const productUpdateOnlyToken = await tokenHandler.signToken({
      user: localUser, roles: ['Product Update Only'], organs: [],
    }, 'nonce');
    const productCreateOnlyToken = await tokenHandler.signToken({
      user: localUser, roles: ['Product Create Only'], organs: [],
    }, 'nonce');
    const tokenNoRoles = await tokenHandler.signToken({ user: localUser, roles: [], organs: [] }, 'nonce');
    const roleManager = await new RoleManager().initialize();

    const controller = new ProductController({ specification, roleManager });
    app.use(json());
    app.use(fileUpload({
      limits: {
        fileSize: MAX_UPLOAD_FILE_SIZE,
      },
    }));
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/products', controller.getRouter());

    // initialize context
    ctx = {
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      organ,
      selfServiceOrgan,
      organMemberToken,
      selfServiceOrganMemberToken,
      productUpdateOnlyToken,
      productCreateOnlyToken,
      adminToken,
      token,
      vatGroups,
      tokenNoRoles,
      products: products.filter((p) => p.deletedAt == null),
      deletedProducts: products.filter((p) => p.deletedAt != null),
      validProductReq,
      invalidProductReq,
      validCreateProductReq,
    };
  });

  // close database connection
  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  // Unit test cases
  describe('GET /products', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all existing products in the database if admin', async () => {
      const res = await request(ctx.app)
        .get('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const products = res.body.records as ProductResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      // Every product that has a current revision should be returned.
      const activeProductCount = await Product.count({ where: { currentRevision: Not(IsNull()) } });
      expect(products.length).to.equal(Math.min(activeProductCount, defaultPagination()));

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(activeProductCount);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/products')
        .set('Authorization', `Bearer ${ctx.tokenNoRoles}`);
      // forbidden code
      expect(res.status).to.equal(403);

      // check structured error response
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

    });
    it('should adhere to pagination', async () => {
      const take = 2;
      const skip = 3;

      const res = await request(ctx.app)
        .get('/products')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const products = res.body.records as ProductResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      // Every product that has a current revision should be returned.
      const activeProductCount = await Product.count({ where: { currentRevision: Not(IsNull()) } });

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(activeProductCount);
      expect(products.length).to.be.at.most(take);
    });
    it('should filter products by query parameters', async () => {
      const target = await ProductRevision.findOne({
        where: { productId: ctx.products[0].id, revision: ctx.products[0].currentRevision },
        relations: { product: { owner: true }, vat: true, category: true },
      });
      const needle = target.name.slice(0, Math.min(target.name.length, 3));

      const res = await request(ctx.app)
        .get('/products')
        .query({
          productName: needle,
          ownerId: target.product.owner.id,
          vatGroupId: target.vat.id,
          priceInclVat: target.priceInclVat.getAmount(),
          featured: String(target.featured),
        })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as ProductResponse[];
      expect(records.length).to.be.greaterThan(0);
      expect(records.some((p) => p.id === target.productId)).to.be.true;
      records.forEach((p) => {
        expect(p.name.toLowerCase()).to.include(needle.toLowerCase());
        expect(p.owner.id).to.equal(target.product.owner.id);
        expect(p.vat.id).to.equal(target.vat.id);
        expect(p.priceInclVat.amount).to.equal(target.priceInclVat.getAmount());
        expect(p.featured).to.equal(target.featured);
      });
    });
    it('should return empty results when ownerId is 0', async () => {
      const res = await request(ctx.app)
        .get('/products')
        .query({ ownerId: 0 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.records).to.deep.equal([]);
    });
    it('should return HTTP 400 for invalid product filter parameters', async () => {
      const revisionWithoutId = await request(ctx.app)
        .get('/products')
        .query({ productRevision: 1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(revisionWithoutId.status).to.equal(400);
      expect(revisionWithoutId.body.code).to.equal('INVALID_FILTER');

      const badPrice = await request(ctx.app)
        .get('/products')
        .query({ priceInclVat: 'not-a-number' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badPrice.status).to.equal(400);
      expect(badPrice.body.code).to.equal('INVALID_FILTER');

      const floatPrice = await request(ctx.app)
        .get('/products')
        .query({ priceInclVat: '12.5' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(floatPrice.status).to.equal(400);
      expect(floatPrice.body.code).to.equal('INVALID_FILTER');

      const arrayName = await request(ctx.app)
        .get('/products')
        .query({ productName: ['a', 'b'] })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(arrayName.status).to.equal(400);
      expect(arrayName.body.code).to.equal('INVALID_FILTER');

      const infinityRevision = await request(ctx.app)
        .get('/products')
        .query({ productId: ctx.products[0].id, productRevision: 'Infinity' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(infinityRevision.status).to.equal(400);
      expect(infinityRevision.body.code).to.equal('INVALID_FILTER');

      const badTake = await request(ctx.app)
        .get('/products')
        .query({ take: -1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badTake.status).to.equal(400);
      expect(badTake.body.code).to.equal('INVALID_FILTER');

      const badSkip = await request(ctx.app)
        .get('/products')
        .query({ skip: 'abc' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badSkip.status).to.equal(400);
      expect(badSkip.body.code).to.equal('INVALID_FILTER');
    });
    it('should filter products by alcoholic boolean query parameter', async () => {
      const createRes = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.validCreateProductReq,
          name: 'Zero Alcohol Soda',
          alcoholPercentage: 0,
        });
      expect(createRes.status).to.equal(201);
      const nonAlcoholicProduct = createRes.body as ProductResponse;

      try {
        const alcoholicRes = await request(ctx.app)
          .get('/products')
          .query({ alcoholic: 'true', take: 500 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(alcoholicRes.status).to.equal(200);
        const alcoholicRecords = alcoholicRes.body.records as ProductResponse[];
        expect(alcoholicRecords.length).to.be.greaterThan(0);
        alcoholicRecords.forEach((p) => expect(p.alcoholPercentage).to.be.greaterThan(0));
        expect(alcoholicRecords.some((p) => p.id === nonAlcoholicProduct.id)).to.be.false;

        const nonAlcoholicRes = await request(ctx.app)
          .get('/products')
          .query({ alcoholic: 'false', take: 500 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(nonAlcoholicRes.status).to.equal(200);
        const nonAlcoholicRecords = nonAlcoholicRes.body.records as ProductResponse[];
        expect(nonAlcoholicRecords.length).to.be.greaterThan(0);
        nonAlcoholicRecords.forEach((p) => expect(p.alcoholPercentage).to.equal(0));
        expect(nonAlcoholicRecords.some((p) => p.id === nonAlcoholicProduct.id)).to.be.true;
      } finally {
        await ProductRevision.delete({ productId: nonAlcoholicProduct.id });
        await Product.delete({ id: nonAlcoholicProduct.id });
      }
    });
  });

  function testValidationOnRoute(type: any, route: string) {
    function buildReq(overrides: Partial<CreateProductRequest>): CreateProductRequest {
      const base: CreateProductRequest = { ...ctx.validCreateProductReq, ...overrides };
      if (type === 'patch') {
        const { ownerId: _o, ...rest } = base; // eslint-disable-line @typescript-eslint/naming-convention
        return rest as CreateProductRequest;
      }
      return base;
    }
    async function expectError(req: CreateProductRequest, error: string) {
      // @ts-ignore
      let res;
      if (type === 'post') {
        res = await request(ctx.app).post(route)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(req);
      } else if (type === 'patch') {
        res = await request(ctx.app).patch(route)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(req);
      }
      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      if (error !== '') {
        expect(res.body.errors[0]).to.include(error);
      }
    }
    it('should verify Alcohol', async () => {
      await expectError(buildReq({ alcoholPercentage: -1 }), 'Alcohol percentage must be non-negative');
    });
    it('should reject an alcohol percentage above 100', async () => {
      await expectError(buildReq({ alcoholPercentage: 100.01 }), 'Alcohol percentage must be at most 100');
    });
    it('should verify Category', async () => {
      await expectError(buildReq({ category: -1 }), '-1 is an invalid product category.');
    });
    it('should reject a deleted Category', async () => {
      const deleted = await ProductCategory.save(Object.assign(new ProductCategory(), {
        name: `Deleted category ${type}`,
      }));
      await ProductCategory.softRemove(deleted);
      await expectError(buildReq({ category: deleted.id }), `${deleted.id} is an invalid product category.`);
    });
    it('should verify Price', async () => {
      await expectError(buildReq({
        priceInclVat: { amount: -72, currency: 'EUR', precision: 2 },
      }), 'Price must be non-negative');
    });
    it('should verify Name', async () => {
      await expectError(buildReq({ name: '' }), 'must be a non-zero length string.');
    });
    it('should reject a whitespace-only Name', async () => {
      await expectError(buildReq({ name: '   ' }), 'Name: must be a non-zero length string.');
    });
    it('should reject a Name longer than 64 characters', async () => {
      await expectError(buildReq({ name: 'a'.repeat(65) }), 'Name: is too long.');
    });
    it('should verify Vat group', async () => {
      await expectError(buildReq({ vat: 9999999 }), '');
    });
    it.skipIf(type === 'patch')('should verify Owner', async () => {
      await expectError(buildReq({ ownerId: ctx.localUser.id }), '');
    });
  }
  describe('POST /products', () => {
    describe('verifyProductRequest Specification', () => {
      testValidationOnRoute('post', '/products');
    });

    it('should store the given product in the database and return an HTTP 201 and the product if admin', async () => {
      const productCount = await Product.count();
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validCreateProductReq);

      expect(await Product.count()).to.equal(productCount + 1);
      productEq(ctx.validCreateProductReq, res.body as ProductResponse);
      const databaseProduct = await Product.findOne({
        where: { id: (res.body as ProductResponse).id },
      });
      expect(databaseProduct).to.exist;

      expect(res.status).to.equal(201);
      expect(ctx.specification.validateModel(
        'ProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const product = res.body as ProductResponse;

      // Cleanup
      await ProductRevision.delete({ productId: product.id, revision: product.revision });
      await Product.delete({ id: product.id });
    });
    it('should store a trimmed name', async () => {
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validCreateProductReq, name: '  Trimmed product  ' });
      expect(res.status).to.equal(201);
      const product = res.body as ProductResponse;
      expect(product.name).to.equal('Trimmed product');

      // Cleanup
      await ProductRevision.delete({ productId: product.id, revision: product.revision });
      await Product.delete({ id: product.id });
    });
    it('should record the creation in the audit log', async () => {
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validCreateProductReq);
      expect(res.status).to.equal(201);
      const product = res.body as ProductResponse;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PRODUCT_CREATE, entityId: String(product.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PRODUCT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({
        name: ctx.validCreateProductReq.name,
        priceInclVat: ctx.validCreateProductReq.priceInclVat,
        ownerId: ctx.validCreateProductReq.ownerId,
      });

      // Cleanup
      await ProductRevision.delete({ productId: product.id, revision: product.revision });
      await Product.delete({ id: product.id });
    });
    it('should not create the product if the audit entry cannot be written', async () => {
      const productCount = await Product.count({ withDeleted: true });
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const res = await request(ctx.app)
          .post('/products')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(ctx.validCreateProductReq);
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }
      expect(await Product.count({ withDeleted: true })).to.equal(productCount);
    });
    it('should return an HTTP 403 if organ member and the organ does not have productSelfService enabled', async () => {
      const productCount = await Product.count();
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send(ctx.validCreateProductReq);

      expect(res.status).to.equal(403);
      expect(await Product.count()).to.equal(productCount);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const productCount = await Product.count();
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.tokenNoRoles}`)
        .send(ctx.validCreateProductReq);
      expect(res.status).to.equal(403);

      expect(await Product.count()).to.equal(productCount);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return HTTP 400 if VAT group is deleted', async () => {
      const vatGroup = ctx.vatGroups.find((v) => v.deleted === true);
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.validCreateProductReq,
          vat: vatGroup.id,
        } as CreateProductRequest);

      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include('vat: 5 is an invalid VAT group.');
    });
    it('should return an HTTP 400 if owner is not of type organ', async () => {
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.validProductReq,
          ownerId: ctx.localUser.id,
        } as CreateProductRequest);

      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include('ownerId: Owner must be of type ORGAN.');
    });
  });
  describe('GET /products/:id', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'ProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and the product with given id if admin', async () => {
      const res = await request(ctx.app)
        .get('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect((res.body as ProductResponse).id).to.equal(1);

      // success code
      expect(res.status).to.equal(200);
    });
    it('should return an HTTP 200 and the product with the given id if connected via organ', async () => {
      const product = await Product.findOne({ relations: {
        owner: true,
      }, where: { owner: { id: ctx.organ.id } } });
      const res = await request(ctx.app)
        .get(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);
      expect(ctx.specification.validateModel(
        'ProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      expect((res.body as ProductResponse).id).to.equal(product.id);
      expect(res.status).to.equal(200);

      const res2 = await request(ctx.app)
        .get(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.organ}`);
      expect(res2.status).to.eq(403);
    });
    it('should return an HTTP 404 if the product with the given id does not exist', async () => {
      const id = (await Product.count({ withDeleted: true })) + 1;
      const res = await request(ctx.app)
        .get(`/products/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(await Product.findOne({ where: { id } })).to.be.null;

      // check if product is not returned
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });

      // success code
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/products/1')
        .set('Authorization', `Bearer ${ctx.tokenNoRoles}`);

      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      expect(res.status).to.equal(403);
    });
  });
  describe('PATCH /products/:id', () => {
    describe('verifyProductRequest Specification', () => {
      testValidationOnRoute('patch', '/products/1');
    });

    it('should return an HTTP 200 and the product update if user', async () => {
      const res = await request(ctx.app)
        .patch('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validProductReq);
      expect(res.status).to.equal(200);

      const body = res.body as ProductResponse;
      productEq(ctx.validProductReq, res.body as ProductResponse);
      const databaseProduct = await Product.findOne({
        where: { id: body.id, currentRevision: body.revision },
      });
      expect(databaseProduct).to.exist;

      expect(ctx.specification.validateModel(
        'ProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should store a trimmed name', async () => {
      const res = await request(ctx.app)
        .patch('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validProductReq, name: `  ${'a'.repeat(64)}  ` });
      expect(res.status).to.equal(200);
      expect((res.body as ProductResponse).name).to.equal('a'.repeat(64));
    });
    it('should keep featured, preferred and priceList when they are omitted', async () => {
      const setRes = await request(ctx.app)
        .patch('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validProductReq, featured: true, preferred: true, priceList: true });
      expect(setRes.status).to.equal(200);

      const { featured: _f, preferred: _p, priceList: _l, ...withoutFlags } = ctx.validProductReq; // eslint-disable-line @typescript-eslint/naming-convention
      const res = await request(ctx.app)
        .patch('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...withoutFlags, name: 'Flags kept' });
      expect(res.status).to.equal(200);
      const body = res.body as ProductResponse;
      expect(body.name).to.equal('Flags kept');
      expect(body.featured).to.be.true;
      expect(body.preferred).to.be.true;
      expect(body.priceList).to.be.true;

      const clearRes = await request(ctx.app)
        .patch('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...withoutFlags, featured: false });
      expect(clearRes.status).to.equal(200);
      expect((clearRes.body as ProductResponse).featured).to.be.false;
      expect((clearRes.body as ProductResponse).preferred).to.be.true;
    });
    it('should record only the changed fields in the audit log', async () => {
      const product = ctx.products[1];
      const current = await ProductRevision.findOne({
        where: { productId: product.id, revision: (await Product.findOne({ where: { id: product.id } })).currentRevision },
        relations: { vat: true, category: true },
      });
      const updateReq: UpdateProductRequest = {
        name: `${current.name} renamed`,
        priceInclVat: current.priceInclVat.toObject(),
        alcoholPercentage: Number(current.alcoholPercentage),
        category: current.category.id,
        vat: current.vat.id,
        featured: current.featured,
        preferred: current.preferred,
        priceList: current.priceList,
      };

      const res = await request(ctx.app)
        .patch(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updateReq);
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PRODUCT_UPDATE, entityId: String(product.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PRODUCT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({
        revision: { before: current.revision, after: current.revision + 1 },
        name: { before: current.name, after: updateReq.name },
      });
    });
    it('should not revise the product if the audit entry cannot be written', async () => {
      const product = ctx.products[0];
      const before = await Product.findOne({ where: { id: product.id } });
      const revisionCount = await ProductRevision.count({ where: { productId: product.id } });

      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const res = await request(ctx.app)
          .patch(`/products/${product.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...ctx.validProductReq, name: 'Rolled back product' });
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }

      const after = await Product.findOne({ where: { id: product.id } });
      expect(after.currentRevision).to.equal(before.currentRevision);
      expect(await ProductRevision.count({ where: { productId: product.id } })).to.equal(revisionCount);
    });
    it('should roll back and return 500 if updateProduct returns no revision', async () => {
      const product = ctx.products[0];
      const before = await Product.findOne({ where: { id: product.id } });
      const auditCount = await AuditLogEntry.count({
        where: { action: AuditAction.PRODUCT_UPDATE, entityId: String(product.id) },
      });

      const stub = sinon.stub(ProductService.prototype, 'updateProduct').callsFake(async function fake(this: ProductService) {
        await (this as unknown as { manager: EntityManager }).manager.update(Product, { id: product.id }, { currentRevision: before.currentRevision + 99 });
        return undefined;
      });
      try {
        const res = await request(ctx.app)
          .patch(`/products/${product.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...ctx.validProductReq, name: 'Missing revision product' });
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }

      const after = await Product.findOne({ where: { id: product.id } });
      expect(after.currentRevision).to.equal(before.currentRevision);
      expect(await AuditLogEntry.count({
        where: { action: AuditAction.PRODUCT_UPDATE, entityId: String(product.id) },
      })).to.equal(auditCount);
    });
    it('should return an HTTP 404 if the product is soft deleted', async () => {
      const id = ctx.deletedProducts[0].id;
      const res = await request(ctx.app)
        .get(`/products/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      // check if banner is not returned
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });

      // success code
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 404 if the product with the given id does not exist', async () => {
      const id = (await Product.count({ withDeleted: true })) + 1;
      const res = await request(ctx.app)
        .patch(`/products/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validProductReq);

      // sanity check
      expect(await Product.findOne({ where: { id } })).to.be.null;

      // check if banner is not returned
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });

      // success code
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .patch('/products/1')
        .set('Authorization', `Bearer ${ctx.tokenNoRoles}`)
        .send(ctx.validProductReq);

      // check if banner is not returned
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      // success code
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 400 if VAT group is deleted', async () => {
      const vatGroup = ctx.vatGroups.find((v) => v.deleted === true);
      const res = await request(ctx.app)
        .patch('/products/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.validProductReq,
          vat: vatGroup.id,
        } as CreateProductRequest);

      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include('vat: 5 is an invalid VAT group.');
    });
  });

  describe('POST /products/:id/image', () => {
    let saveFileStub: sinon.SinonStub;

    beforeEach(() => {
      saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('fileLocation');
      stubs.push(saveFileStub);
    });

    it('should upload the product image if admin', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[0];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
      expect((await Product.findOne({ where: { id }, relations: {
        image: true,
      } })).image).to.be.not.undefined;
    });
    it('should update the product image if admin', async () => {
      const stub = sinon.stub(DiskStorage.prototype, 'validateFileLocation');
      stubs.push(stub);

      const { id } = ctx.products.filter((product) => product.image !== undefined)[0];
      const { image } = await Product.findOne({ where: { id } });

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
      expect((await Product.findOne({ where: { id }, relations: {
        image: true,
      } })).image.id).to.not.equal(image);
    });
    it('should store the product image with the extension of its detected format', async () => {
      const stub = sinon.stub(DiskStorage.prototype, 'validateFileLocation');
      stubs.push(stub);

      const { id } = ctx.products.filter((product) => product.image === undefined)[0];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.html');

      expect(res.status).to.equal(204);
      expect(saveFileStub).to.have.been.calledOnceWith('product.png');
    });
    it('should store a replacement product image with the extension of its detected format', async () => {
      const stub = sinon.stub(DiskStorage.prototype, 'validateFileLocation');
      stubs.push(stub);

      const { id } = ctx.products.filter((product) => product.image !== undefined)[0];
      const jpeg = await sharp({
        create: { width: 128, height: 128, channels: 3, background: '#ffffff' },
      }).jpeg().toBuffer();

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', jpeg, 'product-image.png');

      expect(res.status).to.equal(204);
      expect(saveFileStub).to.have.been.calledOnceWith('product.jpg');
    });
    it('should return 403 if not admin', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[1];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');

      expect(res.status).to.equal(403);
    });
    it('should return 400 if no file is given', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[1];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
    });
    it('should return 400 if file is given in wrong field', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[1];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('wrongField', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');
      expect(res.status).to.equal(400);
    });
    it('should return 400 if two files are given', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[1];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png')
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image-duplicate.png');

      expect(res.status).to.equal(400);
    });

    it('should return 400 if product image has invalid resolution', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[0];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/image.png')), 'product-image.png');

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_UPLOAD',
        message: `Image file is not valid: Image resolution must be at least ${IMAGE_REQUIREMENTS.product.minWidth}x${IMAGE_REQUIREMENTS.product.minHeight}px (received 32x32px).`,
      });
    });
    it('should return 400 if product image has invalid aspect ratio', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[0];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/banner.png')), 'banner-image.png');

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_UPLOAD',
        message: `Image file is not valid: Image aspect ratio must be ${IMAGE_REQUIREMENTS.product.aspectRatioLabel} (+/- ${Math.round(IMAGE_REQUIREMENTS.product.aspectRatioTolerance * 100)}%).`,
      });
    });
    it('should return 400 if product image is not a valid image file', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[0];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/not-image.txt')), 'not-image.txt');

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_UPLOAD',
        message: 'Image file is not valid: File is not a valid or supported image.',
      });
    });
    it('should return 400 if product image is not in a valid format', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[0];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.avif')), 'product-image.avif');

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_UPLOAD',
        message: `Image file is not valid: Unsupported image format (heif). Allowed formats: ${ALLOWED_IMAGE_FORMATS.join(', ')}.`,
      });
    });

    it('should return 400 if no file data is given', async () => {
      const { id } = ctx.products.filter((product) => product.image === undefined)[1];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', null, 'product-image.png');

      expect(res.status).to.equal(400);
    });
    it('should return 404 if product does not exist', async () => {
      const id = ctx.products[ctx.products.length - 1].id + 100;

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');

      expect(res.status).to.equal(404);
    });
    it('should reject oversized truncated uploads with 400 INVALID_UPLOAD', async () => {
      const { id } = ctx.products[0];
      const oversized = Buffer.alloc(MAX_UPLOAD_FILE_SIZE + 1);

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .attach('file', oversized, 'too-large.png');

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_UPLOAD',
        message: 'Uploaded file exceeds maximum allowed size.',
      });
      expect(saveFileStub).to.not.have.been.called;
    });
    it('should succeed for a role with only Product:update permission', async () => {
      const product = await Product.save(Object.assign(new Product(), { owner: ctx.organ }));
      try {
        const baseFilesBefore = await BaseFile.count();

        const res = await request(ctx.app)
          .post(`/products/${product.id}/image`)
          .set('Authorization', `Bearer ${ctx.productUpdateOnlyToken}`)
          .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');

        expect(res.status).to.equal(204);
        expect(await BaseFile.count()).to.equal(baseFilesBefore);
        const updated = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        expect(updated.image).to.not.be.null;

        const entry = await AuditLogEntry.findOne({
          where: { action: AuditAction.PRODUCT_UPDATE, entityId: String(product.id) },
          order: { id: 'DESC' },
        });
        expect(entry).to.not.be.null;
        expect(entry.entityType).to.equal(AuditEntityType.PRODUCT);
        expect(entry.actor.id).to.equal(ctx.localUser.id);
        expect(entry.changes).to.deep.equal({
          image: { before: null, after: 'fileLocation' },
        });
      } finally {
        const loaded = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        if (loaded?.image) {
          const oldImage = loaded.image;
          loaded.image = null;
          await loaded.save();
          await ProductImage.delete(oldImage.id);
        }
        await Product.delete(product.id);
      }
    });
    it('should return 403 for a role with only Product:create permission', async () => {
      const { id } = ctx.products[0];

      const res = await request(ctx.app)
        .post(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.productCreateOnlyToken}`)
        .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
      expect(saveFileStub).to.not.have.been.called;
    });
  });

  describe('DELETE /products/:id/image', () => {
    it('should clear product.image, delete the ProductImage row and disk file, log audit entry, and return 204', async () => {
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('/data/products/delete-me.png');
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);
      stubs.push(saveFileStub, deleteFileStub);

      const product = await Product.save(Object.assign(new Product(), { owner: ctx.organ }));
      try {
        const uploadRes = await request(ctx.app)
          .post(`/products/${product.id}/image`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');
        expect(uploadRes.status).to.equal(204);

        const withImage = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        expect(withImage.image).to.not.be.null;
        const oldImageId = withImage.image.id;
        const oldDownloadName = withImage.image.downloadName;

        const res = await request(ctx.app)
          .delete(`/products/${product.id}/image`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(204);
        expect(res.body).to.be.empty;

        const afterDelete = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        expect(afterDelete.image).to.be.null;
        expect(await ProductImage.findOne({ where: { id: oldImageId } })).to.be.null;
        expect(deleteFileStub).to.have.been.calledOnce;
        expect(deleteFileStub.firstCall.args[0].location).to.equal('/data/products/delete-me.png');

        const entry = await AuditLogEntry.findOne({
          where: { action: AuditAction.PRODUCT_UPDATE, entityId: String(product.id) },
          order: { id: 'DESC' },
        });
        expect(entry).to.not.be.null;
        expect(entry.entityType).to.equal(AuditEntityType.PRODUCT);
        expect(entry.actor.id).to.equal(ctx.adminUser.id);
        expect(entry.changes).to.deep.equal({
          image: { before: oldDownloadName, after: null },
        });
      } finally {
        const loaded = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        if (loaded?.image) {
          const oldImage = loaded.image;
          loaded.image = null;
          await loaded.save();
          await ProductImage.delete(oldImage.id);
        }
        await Product.delete(product.id);
      }
    });

    it('should keep the image row and file when the audit entry cannot be written', async () => {
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('/data/products/keep-me.png');
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);
      stubs.push(saveFileStub, deleteFileStub);

      const product = await Product.save(Object.assign(new Product(), { owner: ctx.organ }));
      try {
        const uploadRes = await request(ctx.app)
          .post(`/products/${product.id}/image`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .attach('file', fs.readFileSync(path.join(__dirname, '../../static/product.png')), 'product-image.png');
        expect(uploadRes.status).to.equal(204);
        const imageId = (await Product.findOne({ where: { id: product.id }, relations: { image: true } })).image.id;

        const auditStub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
        stubs.push(auditStub);
        const res = await request(ctx.app)
          .delete(`/products/${product.id}/image`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(500);
        const after = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        expect(after.image?.id).to.equal(imageId);
        expect(deleteFileStub).to.not.have.been.called;
      } finally {
        const loaded = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        if (loaded?.image) {
          const oldImage = loaded.image;
          loaded.image = null;
          await loaded.save();
          await ProductImage.delete(oldImage.id);
        }
        await Product.delete(product.id);
      }
    });

    it('should be idempotent and return 204 when the product has no image', async () => {
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);
      stubs.push(deleteFileStub);

      const product = await Product.save(Object.assign(new Product(), { owner: ctx.organ }));
      try {
        const res = await request(ctx.app)
          .delete(`/products/${product.id}/image`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(204);
        expect(res.body).to.be.empty;
        expect(deleteFileStub).to.not.have.been.called;
      } finally {
        await Product.delete(product.id);
      }
    });

    it('should return 404 PRODUCT_NOT_FOUND when the product does not exist', async () => {
      const res = await request(ctx.app)
        .delete('/products/999999/image')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });
    });

    it('should return 404 PRODUCT_NOT_FOUND when the product is soft deleted', async () => {
      const productId = ctx.deletedProducts[0].id;

      const res = await request(ctx.app)
        .delete(`/products/${productId}/image`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });
    });

    it('should succeed for a role with only Product:update permission', async () => {
      const product = await Product.save(Object.assign(new Product(), { owner: ctx.organ }));
      try {
        const res = await request(ctx.app)
          .delete(`/products/${product.id}/image`)
          .set('Authorization', `Bearer ${ctx.productUpdateOnlyToken}`);

        expect(res.status).to.equal(204);
      } finally {
        await Product.delete(product.id);
      }
    });

    it('should return 403 for a role with only Product:create permission', async () => {
      const { id } = ctx.products[0];

      const res = await request(ctx.app)
        .delete(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.productCreateOnlyToken}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });

    it('should return 403 for a regular user without Product:update permission', async () => {
      const { id } = ctx.products[0];

      const res = await request(ctx.app)
        .delete(`/products/${id}/image`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });

    it('should allow a self-service organ member and reject a non-self-service organ member', async () => {
      const selfServiceProduct = await Product.save(
        Object.assign(new Product(), { owner: ctx.selfServiceOrgan }),
      );
      const regularOrganProduct = await Product.save(
        Object.assign(new Product(), { owner: ctx.organ }),
      );
      try {
        const allowed = await request(ctx.app)
          .delete(`/products/${selfServiceProduct.id}/image`)
          .set('Authorization', `Bearer ${ctx.selfServiceOrganMemberToken}`);
        expect(allowed.status).to.equal(204);

        const forbidden = await request(ctx.app)
          .delete(`/products/${regularOrganProduct.id}/image`)
          .set('Authorization', `Bearer ${ctx.organMemberToken}`);
        expect(forbidden.status).to.equal(403);
      } finally {
        await Product.delete(selfServiceProduct.id);
        await Product.delete(regularOrganProduct.id);
      }
    });
  });
  describe('DELETE /products/:id', () => {
    it('should return 403 if organ member and the organ does not have productSelfService enabled', async () => {
      const product = ctx.products.find((p) => p.owner.id === ctx.organ.id && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send();

      expect(res.status).to.equal(403);
    });
    it('should return 204 for any product if admin', async () => {
      const product = ctx.products.find((p) => p.owner.id !== ctx.adminUser.id && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbProduct = await Product.findOne({ where: { id: product.id }, withDeleted: true });
      expect(dbProduct).to.not.be.null;
      expect(dbProduct.deletedAt).to.not.be.null;

      // Cleanup
      await dbProduct.recover();
    });
    it('should record the deletion in the audit log', async () => {
      const product = ctx.products.find((p) => p.owner.id !== ctx.adminUser.id && p.deletedAt == null);
      const { currentRevision } = await Product.findOne({ where: { id: product.id } });
      const res = await request(ctx.app)
        .delete(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PRODUCT_DELETE, entityId: String(product.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PRODUCT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({ revision: currentRevision });

      // Cleanup
      const dbProduct = await Product.findOne({ where: { id: product.id }, withDeleted: true });
      await dbProduct.recover();
    });
    it('should not delete the product if the audit entry cannot be written', async () => {
      const product = ctx.products.find((p) => p.owner.id !== ctx.adminUser.id && p.deletedAt == null);
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const res = await request(ctx.app)
          .delete(`/products/${product.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send();
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }

      const dbProduct = await Product.findOne({ where: { id: product.id }, withDeleted: true });
      expect(dbProduct.deletedAt).to.be.null;
    });
    it('should return 403 if not owner', async () => {
      const product = ctx.products.find((p) => p.owner.id !== ctx.organ.id && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send();

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return 404 if product does not exist', async () => {
      const productId = ctx.products.length + ctx.deletedProducts.length + 2;

      const res = await request(ctx.app)
        .delete(`/products/${productId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });
    });
    it('should return 404 if product is soft deleted', async () => {
      const productId = ctx.deletedProducts[0].id;

      const res = await request(ctx.app)
        .delete(`/products/${productId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_NOT_FOUND',
        message: 'Product not found.',
      });
    });
  });

  describe('self-service organ', () => {
    it('should allow an organ member to create, update and delete a product when productSelfService is enabled', async () => {
      const productCount = await Product.count();
      const createRes = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.selfServiceOrganMemberToken}`)
        .send({
          ...ctx.validProductReq,
          ownerId: ctx.selfServiceOrgan.id,
        } as CreateProductRequest);

      expect(createRes.status).to.equal(201);
      expect(await Product.count()).to.equal(productCount + 1);
      const product = createRes.body as ProductResponse;

      const patchRes = await request(ctx.app)
        .patch(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.selfServiceOrganMemberToken}`)
        .send(ctx.validProductReq);
      expect(patchRes.status).to.equal(200);

      const deleteRes = await request(ctx.app)
        .delete(`/products/${product.id}`)
        .set('Authorization', `Bearer ${ctx.selfServiceOrganMemberToken}`)
        .send();
      expect(deleteRes.status).to.equal(204);

      // Cleanup
      await ProductRevision.delete({ productId: product.id });
      await Product.delete({ id: product.id });
    });
    it('should return an HTTP 403 if the organ does not have productSelfService enabled', async () => {
      const productCount = await Product.count();
      const res = await request(ctx.app)
        .post('/products')
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send(ctx.validCreateProductReq);

      expect(res.status).to.equal(403);
      expect(await Product.count()).to.equal(productCount);
    });
  });
  describe('relations', () => {
    function fakeRequest(id: number | undefined, organs: User[], body: object = {}) {
      return {
        params: { id: id === undefined ? undefined : String(id) },
        body,
        token: { user: ctx.localUser, organs },
      } as unknown as RequestWithToken;
    }

    it('getRelation should return organ for a member of the owning organ without productSelfService', async () => {
      const product = await Product.save(Object.assign(new Product(), { owner: ctx.organ }));
      try {
        expect(await ProductController.getRelation(fakeRequest(product.id, [ctx.organ]))).to.equal('organ');
        expect(await ProductController.mutateRelation(fakeRequest(product.id, [ctx.organ]))).to.equal('all');
      } finally {
        await Product.delete(product.id);
      }
    });
    it('mutateRelation should return organ for a member of a self-service organ', async () => {
      const product = await Product.save(Object.assign(new Product(), { owner: ctx.selfServiceOrgan }));
      try {
        expect(await ProductController.mutateRelation(fakeRequest(product.id, [ctx.selfServiceOrgan]))).to.equal('organ');
      } finally {
        await Product.delete(product.id);
      }
    });
    it('postRelation should use the requesting user as the default owner', async () => {
      expect(await ProductController.postRelation(fakeRequest(undefined, [], {}))).to.equal('own');
    });
    it('postRelation should not return organ when the self-service organ is deleted', async () => {
      const req = fakeRequest(undefined, [ctx.selfServiceOrgan], { ownerId: ctx.selfServiceOrgan.id });
      expect(await ProductController.postRelation(req)).to.equal('organ');

      await User.update(ctx.selfServiceOrgan.id, { deleted: true });
      try {
        expect(await ProductController.postRelation(req)).to.equal('all');
      } finally {
        await User.update(ctx.selfServiceOrgan.id, { deleted: false });
      }
    });
    it('should return 404 instead of 403 to a seller updating a product that does not exist', async () => {
      const id = (await Product.count({ withDeleted: true })) + 100;
      const res = await request(ctx.app)
        .patch(`/products/${id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send(ctx.validProductReq);
      expect(res.status).to.equal(404);
    });
    it('should return 404 instead of 403 to a seller deleting a soft-deleted product', async () => {
      const res = await request(ctx.app)
        .delete(`/products/${ctx.deletedProducts[0].id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);
      expect(res.status).to.equal(404);
    });
  });
});
