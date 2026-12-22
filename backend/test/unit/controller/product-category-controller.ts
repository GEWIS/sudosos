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

import { DataSource } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import { request } from '../../helpers/request';
import dinero from 'dinero.js';

import ProductCategoryRequest from '../../../src/controller/request/product-category-request';
import ProductCategoryController from '../../../src/controller/product-category-controller';
import { ProductCategoryResponse } from '../../../src/controller/response/product-category-response';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import ProductCategory from '../../../src/entity/product/product-category';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import Product from '../../../src/entity/product/product';
import ProductRevision from '../../../src/entity/product/product-revision';
import VatGroup from '../../../src/entity/vat-group';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { ProductCategorySeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';

/**
 * Tests if a productCategory response is equal to the request.
 * @param source - The source from which the productCategory was created.
 * @param response - The received productCategory.
 * @return true if the source and response describe the same product.
 */

describe('ProductCategoryController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: ProductCategoryController,
    adminUser: User,
    localUser: User,
    organ: User,
    adminToken: String,
    token: String,
    sellerToken: String,
    validRequest: ProductCategoryRequest,
    validRequest2: ProductCategoryRequest,
    invalidRequest: ProductCategoryRequest,
    categories: ProductCategory[],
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
      type: UserType.LOCAL_USER,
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

    await User.save(adminUser);
    await User.save(localUser);
    await User.save(organ);

    const categories = await new ProductCategorySeeder().seed();

    const validRequest: ProductCategoryRequest = {
      name: 'Valid productcategory',
    };

    const validRequest2: ProductCategoryRequest = {
      name: 'Valid productcategory 2',
    };

    const invalidRequest: ProductCategoryRequest = {
      name: '',
    };

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    // create bearer tokens
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, tokenHandler);
    const sellerToken = await signTokenFor(localUser, tokenHandler, 'nonce seller', [organ]);

    const controller = new ProductCategoryController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/product-categories', controller.getRouter());

    // initialize context
    ctx = {
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      organ,
      adminToken,
      token,
      sellerToken,
      validRequest,
      validRequest2,
      invalidRequest,
      categories,
    };
  });

  // close database connection
  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  // Unit test cases
  describe('GET /product-categories', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/product-categories/')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedProductCategoryResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all existing productcategories in the database if admin', async () => {
      const res = await request(ctx.app)
        .get('/product-categories/')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const categories = res.body.records as ProductCategoryResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      // Every productcategory should be returned.
      expect(categories.length).to.equal(Math.min(ctx.categories.length, defaultPagination()));
      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(ctx.categories.length);
    });
    it('should return an HTTP 200 and only root categories', async () => {
      const res = await request(ctx.app)
        .get('/product-categories?onlyRoot=true')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const actualCategories = ctx.categories.filter((c) => c.parent == null);
      const categories = res.body.records as ProductCategoryResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      // Every productcategory should be returned.
      expect(categories.length).to.equal(Math.min(actualCategories.length, defaultPagination()));
      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(actualCategories.length);

      categories.forEach((c) => {
        expect(c.parent).to.be.undefined;
      });
    });
    it('should return an HTTP 200 and only leaf categories', async () => {
      const res = await request(ctx.app)
        .get('/product-categories?onlyLeaf=true')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      // Find all categories that are not a parent, i.e. have no children
      const actualCategories = ctx.categories.filter((c) => !ctx.categories
        .some((c2) => c2.parent?.id === c.id));
      const categories = res.body.records as ProductCategoryResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      // Every productcategory should be returned.
      expect(categories.length).to.equal(Math.min(actualCategories.length, defaultPagination()));
      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(actualCategories.length);

      categories.forEach((c) => {
        const children = ctx.categories.filter((c2) => c2.parent?.id === c.id);
        expect(children).to.be.lengthOf(0);
      });
    });
    it('should return an HTTP 200 if seller', async () => {
      const res = await request(ctx.app)
        .get('/product-categories/')
        .set('Authorization', `Bearer ${ctx.sellerToken}`);
      expect(res.status).to.equal(200);
      expect((res.body.records as ProductCategoryResponse[]).length)
        .to.equal(Math.min(ctx.categories.length, defaultPagination()));
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/product-categories')
        .set('Authorization', `Bearer ${ctx.token}`);

      // check structured error response
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      // forbidden code
      expect(res.status).to.equal(403);
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/product-categories/')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const categories = res.body.records as ProductCategoryResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      // Every productcategory should be returned.
      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(ctx.categories.length);
      expect(categories.length).to.be.at.most(take);
    });
  });
  describe('GET /product-categories/:id', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/product-categories/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'ProductCategoryResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and the productcategory with given id if admin', async () => {
      const res = await request(ctx.app)
        .get('/product-categories/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect((res.body as ProductCategoryResponse).id).to.equal(1);

      // success code
      expect(res.status).to.equal(200);
    });
    it('should return an HTTP 200 and the productcategory with given id if seller', async () => {
      const res = await request(ctx.app)
        .get('/product-categories/1')
        .set('Authorization', `Bearer ${ctx.sellerToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as ProductCategoryResponse).id).to.equal(1);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/product-categories/1')
        .set('Authorization', `Bearer ${ctx.token}`);

      // check structured error response
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      // forbidden code
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if the productcategory with the given id does not exist', async () => {
      const productCategoryCount = await ProductCategory.count();
      const res = await request(ctx.app)
        .get(`/product-categories/${productCategoryCount + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(await ProductCategory.findOne({
        where: { id: productCategoryCount + 1 },
      })).to.be.null;

      // check if productcategory is not returned
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_CATEGORY_NOT_FOUND',
        message: 'Productcategory not found.',
      });

      // expected code
      expect(res.status).to.equal(404);
    });
  });
  describe('POST /product-categories', () => {
    it('should store the given productcategory in the database and return an HTTP 201 and the product if admin', async () => {
      const productCategoryCount = await ProductCategory.count();
      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validRequest);

      expect(res.status).to.equal(201);
      expect(ctx.specification.validateModel(
        'ProductCategoryResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const response = res.body as ProductCategoryResponse;

      expect(await ProductCategory.count()).to.equal(productCategoryCount + 1);
      expect(response.name).to.equal(ctx.validRequest.name);
      expect(response.parent).to.be.undefined;
      const databaseEntry = await ProductCategory.findOne({
        where: { id: (res.body as ProductCategoryResponse).id },
      });
      expect(databaseEntry).to.exist;

      // Cleanup
      await ProductCategory.remove(databaseEntry);
    });
    it('should record the calling user as actor in the audit log', async () => {
      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'Audit logged category' });
      expect(res.status).to.equal(201);
      const category = res.body as ProductCategoryResponse;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.PRODUCT_CATEGORY_CREATE, entityId: String(category.id) },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.PRODUCT_CATEGORY);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);

      // Cleanup
      await ProductCategory.delete(category.id);
      await AuditLogEntry.delete({ id: entry.id });
    });
    it('should return an HTTP 201 if product category has a parent', async () => {
      const productCategoryCount = await ProductCategory.count();
      const parent = ctx.categories[0];

      // Sanity check
      const dbParent = await ProductCategory.findOne({ where: { id: parent.id } });
      expect(dbParent).to.not.be.null;

      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.validRequest,
          parentCategoryId: parent.id,
        } as ProductCategoryRequest);

      expect(res.status).to.equal(201);
      const validation =
        ctx.specification.validateModel(
          'ProductCategoryResponse',
          res.body,
          false,
          true,
        );
      expect(validation.valid).to.be.true;

      const response = res.body as ProductCategoryResponse;

      expect(await ProductCategory.count()).to.equal(productCategoryCount + 1);
      expect(response.name).to.equal(ctx.validRequest.name);
      expect(response.parent).to.not.be.undefined;
      expect(response.parent.id).to.equal(parent.id);
      const databaseEntry = await ProductCategory.findOne({
        where: { id: (res.body as ProductCategoryResponse).id },
      });
      expect(databaseEntry).to.exist;

      // Cleanup
      await ProductCategory.remove(databaseEntry);
    });
    it('should create a 3-level nested category hierarchy and trim names', async () => {
      const alcoholRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: '  Alcohol  ' });
      expect(alcoholRes.status).to.equal(201);
      expect(alcoholRes.body.name).to.equal('Alcohol');
      expect(alcoholRes.body.parent).to.be.undefined;

      const beerRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: '  Beer  ', parentCategoryId: alcoholRes.body.id });
      expect(beerRes.status).to.equal(201);
      expect(beerRes.body.name).to.equal('Beer');
      expect(beerRes.body.parent?.id).to.equal(alcoholRes.body.id);

      const darkBeersRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: '  Dark beers  ', parentCategoryId: beerRes.body.id });
      expect(darkBeersRes.status).to.equal(201);
      expect(darkBeersRes.body.name).to.equal('Dark beers');
      expect(darkBeersRes.body.parent?.id).to.equal(beerRes.body.id);

      // Cleanup leaf-to-root
      await ProductCategory.delete(darkBeersRes.body.id);
      await ProductCategory.delete(beerRes.body.id);
      await ProductCategory.delete(alcoholRes.body.id);
    });
    it('should return an HTTP 400 if the given productcategory name is empty', async () => {
      const productCategoryCount = await ProductCategory.count();
      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.invalidRequest);

      expect(await ProductCategory.count()).to.equal(productCategoryCount);
      expect(res.body).to.deep.equal({
        code: 'INVALID_PRODUCT_CATEGORY',
        message: 'Invalid productcategory.',
      });

      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 400 if the given productcategory name is empty', async () => {
      const productCategoryCount = await ProductCategory.count();
      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.invalidRequest,
          name: '',
        });

      expect(res.status).to.equal(400);

      expect(await ProductCategory.count()).to.equal(productCategoryCount);
      expect(res.body).to.deep.equal({
        code: 'INVALID_PRODUCT_CATEGORY',
        message: 'Invalid productcategory.',
      });
    });
    it('should return an HTTP 400 if the given parentCategory does not exist', async () => {
      const productCategoryCount = await ProductCategory.count();
      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          ...ctx.invalidRequest,
          parentCategoryId: productCategoryCount + 1,
        } as ProductCategoryRequest);
      expect(res.status).to.equal(400);

      expect(await ProductCategory.count()).to.equal(productCategoryCount);
      expect(res.body).to.deep.equal({
        code: 'INVALID_PRODUCT_CATEGORY',
        message: 'Invalid productcategory.',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const productCategoryCount = await ProductCategory.count();
      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validRequest);

      expect(await ProductCategory.count()).to.equal(productCategoryCount);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      expect(res.status).to.equal(403);
    });
  });
  describe('PATCH /product-categories/:id', () => {
    it('should return an HTTP 200 and the productcategory update if admin', async () => {
      const res = await request(ctx.app)
        .patch('/product-categories/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validRequest2);
      // validRequest2 because validRequest is already in the database
      // and name column must have unique entries.

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'ProductCategoryResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      expect(ctx.validRequest2.name).to.equal(res.body.name);
      const databaseEntry = await ProductCategory.findOne({
        where: { id: (res.body as ProductCategoryResponse).id },
      });
      expect(databaseEntry).to.exist;
    });
    it('should return an HTTP 400 if the update is invalid', async () => {
      const res = await request(ctx.app)
        .patch('/product-categories/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.invalidRequest);

      expect(res.body).to.deep.equal({
        code: 'INVALID_PRODUCT_CATEGORY',
        message: 'Invalid productcategory.',
      });
      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 404 if the productcategory with the given id does not exist', async () => {
      const productCategoryCount = await ProductCategory.count();
      const body = { ...ctx.validRequest };
      body.name = 'TestCaseShouldThrow404';

      const res = await request(ctx.app)
        .patch(`/product-categories/${productCategoryCount + 10}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body);

      // error code
      expect(res.status).to.equal(404);

      // sanity check
      expect(await ProductCategory.findOne({
        where: { id: productCategoryCount + 1 },
      })).to.be.null;

      // check if productcategory is not returned
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_CATEGORY_NOT_FOUND',
        message: 'Productcategory not found.',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .patch('/product-categories/1')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validRequest);

      // check if productcategory is not returned
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      // success code
      expect(res.status).to.equal(403);
    });
    it('should rename, keep name while reparenting, and promote to root while returning parent', async () => {
      const alcoholRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'CtrlAlcohol' });
      const snacksRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'CtrlSnacks' });
      const beerRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'CtrlBeer', parentCategoryId: alcoholRes.body.id });

      try {
        // Rename category while keeping existing parent
        const renameRes = await request(ctx.app)
          .patch(`/product-categories/${beerRes.body.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: '  CtrlCraftBeer  ' });
        expect(renameRes.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'ProductCategoryResponse',
          renameRes.body,
          false,
          true,
        ).valid).to.be.true;
        expect(renameRes.body.name).to.equal('CtrlCraftBeer');
        expect(renameRes.body.parent?.id).to.equal(alcoholRes.body.id);

        // Keep same name while reparenting to another category
        const reparentRes = await request(ctx.app)
          .patch(`/product-categories/${beerRes.body.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: 'CtrlCraftBeer', parentCategoryId: snacksRes.body.id });
        expect(reparentRes.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'ProductCategoryResponse',
          reparentRes.body,
          false,
          true,
        ).valid).to.be.true;
        expect(reparentRes.body.name).to.equal('CtrlCraftBeer');
        expect(reparentRes.body.parent?.id).to.equal(snacksRes.body.id);

        // Promote to root with parentCategoryId: null
        const rootRes = await request(ctx.app)
          .patch(`/product-categories/${beerRes.body.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: 'CtrlCraftBeer', parentCategoryId: null });
        expect(rootRes.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'ProductCategoryResponse',
          rootRes.body,
          false,
          true,
        ).valid).to.be.true;
        expect(rootRes.body.name).to.equal('CtrlCraftBeer');
        expect(rootRes.body.parent).to.be.undefined;

        const dbRow = await ProductCategory.findOne({
          where: { id: beerRes.body.id },
          relations: { parent: true },
        });
        expect(dbRow.parent).to.be.null;
      } finally {
        await ProductCategory.delete(beerRes.body.id);
        await ProductCategory.delete(snacksRes.body.id);
        await ProductCategory.delete(alcoholRes.body.id);
      }
    });
    it('should return 400 for duplicate name, whitespace-only name, self-parent, and indirect cycles', async () => {
      const alcoholRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'HierarchyAlcohol' });
      const beerRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'HierarchyBeer', parentCategoryId: alcoholRes.body.id });
      const darkBeersRes = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'HierarchyDarkBeers', parentCategoryId: beerRes.body.id });

      try {
        // Duplicate name of another category
        const dupRes = await request(ctx.app)
          .patch(`/product-categories/${beerRes.body.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: 'HierarchyAlcohol' });
        expect(dupRes.status).to.equal(400);
        expect(dupRes.body.code).to.equal('INVALID_PRODUCT_CATEGORY');

        // Whitespace-only name
        const wsRes = await request(ctx.app)
          .patch(`/product-categories/${beerRes.body.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: '   ' });
        expect(wsRes.status).to.equal(400);
        expect(wsRes.body.code).to.equal('INVALID_PRODUCT_CATEGORY');

        // Self-parent
        const selfRes = await request(ctx.app)
          .patch(`/product-categories/${alcoholRes.body.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: 'HierarchyAlcohol', parentCategoryId: alcoholRes.body.id });
        expect(selfRes.status).to.equal(400);
        expect(selfRes.body.code).to.equal('INVALID_PRODUCT_CATEGORY');

        // Indirect cycle (Alcohol under Dark beers)
        const cycleRes = await request(ctx.app)
          .patch(`/product-categories/${alcoholRes.body.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: 'HierarchyAlcohol', parentCategoryId: darkBeersRes.body.id });
        expect(cycleRes.status).to.equal(400);
        expect(cycleRes.body.code).to.equal('INVALID_PRODUCT_CATEGORY');
      } finally {
        await ProductCategory.delete(darkBeersRes.body.id);
        await ProductCategory.delete(beerRes.body.id);
        await ProductCategory.delete(alcoholRes.body.id);
      }
    });
    it('should return 404 before 400 for a nonexistent category id even with an invalid body', async () => {
      const res = await request(ctx.app)
        .patch('/product-categories/999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: '   ' });

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'PRODUCT_CATEGORY_NOT_FOUND',
        message: 'Productcategory not found.',
      });
    });
  });

  describe('DELETE /product-categories/:id', () => {
    let counter = 0;
    const createCategory = async (parent: ProductCategory | null = null) => {
      counter += 1;
      return ProductCategory.save(Object.assign(new ProductCategory(), { name: `Controller deletable ${counter}`, parent }));
    };

    it('should soft delete a category as admin and hide it afterwards', async () => {
      const category = await createCategory();

      const res = await request(ctx.app)
        .delete(`/product-categories/${category.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const stored = await ProductCategory.findOne({ where: { id: category.id }, withDeleted: true });
      expect(stored.deletedAt).to.be.instanceOf(Date);

      const getRes = await request(ctx.app)
        .get(`/product-categories/${category.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(getRes.status).to.equal(404);

      const patchRes = await request(ctx.app)
        .patch(`/product-categories/${category.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'Renamed deleted category' });
      expect(patchRes.status).to.equal(404);
    });
    it('should return 404 for a nonexistent or already deleted category', async () => {
      const missing = await request(ctx.app)
        .delete('/product-categories/999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missing.status).to.equal(404);
      expect(missing.body.code).to.equal('PRODUCT_CATEGORY_NOT_FOUND');

      const category = await createCategory();
      await ProductCategory.softRemove(category);
      const deleted = await request(ctx.app)
        .delete(`/product-categories/${category.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleted.status).to.equal(404);
    });
    it('should return 409 when the category still has children', async () => {
      const parent = await createCategory();
      await createCategory(parent);

      const res = await request(ctx.app)
        .delete(`/product-categories/${parent.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('PRODUCT_CATEGORY_HAS_CHILDREN');
      expect(ctx.specification.validateModel('ProductCategoryErrorResponse', res.body, false, true).valid).to.be.true;
    });
    it('should return 409 when the category is still used by a product', async () => {
      const category = await createCategory();
      const vat = await VatGroup.save(Object.assign(new VatGroup(), {
        name: `Controller VAT ${counter}`, percentage: 21, deleted: false, hidden: false,
      }));
      const product = await Product.save(Object.assign(new Product(), { owner: ctx.organ, currentRevision: 1 }));
      await ProductRevision.save(Object.assign(new ProductRevision(), {
        product,
        revision: 1,
        name: `Controller product ${counter}`,
        category,
        vat,
        priceInclVat: dinero({ amount: 100 }),
        alcoholPercentage: 0,
        featured: false,
        preferred: false,
        priceList: false,
      }));

      const res = await request(ctx.app)
        .delete(`/product-categories/${category.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('PRODUCT_CATEGORY_IN_USE');
      expect(ctx.specification.validateModel('ProductCategoryErrorResponse', res.body, false, true).valid).to.be.true;
    });
    it('should return 403 without permission to delete categories', async () => {
      const category = await createCategory();

      const res = await request(ctx.app)
        .delete(`/product-categories/${category.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(res.status).to.equal(403);
      expect(await ProductCategory.findOne({ where: { id: category.id } })).to.not.be.null;
    });
    it('should not create a category under a deleted parent', async () => {
      const parent = await createCategory();
      await ProductCategory.softRemove(parent);

      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: 'Child of deleted parent', parentCategoryId: parent.id });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_PRODUCT_CATEGORY');
    });
    it('should allow creating a category with the name of a deleted one', async () => {
      const category = await createCategory();
      await ProductCategory.softRemove(category);

      const res = await request(ctx.app)
        .post('/product-categories')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: category.name });
      expect(res.status).to.equal(201);
      expect(res.body.id).to.not.equal(category.id);
    });
  });
});
