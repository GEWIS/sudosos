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
import express from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import dinero from 'dinero.js';
import ProductCategory from '../../../src/entity/product/product-category';
import ProductCategoryService, { ProductCategoryDeleteError } from '../../../src/service/product-category-service';
import sinon from 'sinon';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';
import Product from '../../../src/entity/product/product';
import ProductRevision from '../../../src/entity/product/product-revision';
import User, { UserType } from '../../../src/entity/user/user';
import VatGroup from '../../../src/entity/vat-group';
import ProductCategoryRequest from '../../../src/controller/request/product-category-request';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { ProductCategorySeeder } from '../../seed';

/**
 * Test if the set of productCategories is equal to the full set of productCategories.
 * @param result
 * @param equalset
 */
function productCategoryEqualset(
  result: ProductCategory[],
  equalset: ProductCategory[],
): Boolean {
  const resultIsSuperSet = result.every((pc1: ProductCategory) => (
    equalset.some((pc2: ProductCategory) => (
      pc2.id === pc1.id && pc2.name === pc1.name
    ))
  ));
  const equalsetIsSuperSet = equalset.every((pc1: ProductCategory) => (
    result.some((pc2: ProductCategory) => (
      pc2.id === pc1.id && pc2.name === pc1.name
    ))
  ));
  return (resultIsSuperSet && equalsetIsSuperSet);
}

describe('ProductCategoryService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    specification: SwaggerSpecification,
    categories: ProductCategory[],
    actor: User,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const categories = await new ProductCategorySeeder().seed();
    const actor = await User.save({
      firstName: 'Audit', lastName: 'Actor', type: UserType.LOCAL_USER, active: true, tosRequired: false,
    } as User);

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);

    // initialize context
    ctx = {
      connection,
      specification,
      categories,
      actor,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getProductCategories function', async (): Promise<void> => {
    it('should return all productCategories', async () => {
      const [categories, count] = await new ProductCategoryService().getProductCategories();

      expect(productCategoryEqualset(categories, ctx.categories)).to.be.true;

      const responses = categories.map(ProductCategoryService.asProductCategoryResponse);
      expect(responses.every(
        (c) => ctx.specification.validateModel(
          'ProductCategoryResponse',
          c,
          false,
          true,
        ).valid,
      )).to.be.true;

      expect(count).to.equal(ctx.categories.length);
    });
    it('should return a single productCategory if id is specified', async () => {
      const [categories] = await new ProductCategoryService()
        .getProductCategories({ id: ctx.categories[0].id });

      expect(categories.length).to.equal(1);
      expect(categories[0].id).to.equal(ctx.categories[0].id);
      expect(categories[0].name).to.equal(ctx.categories[0].name);
    });
    it('should return nothing if a wrong id is specified', async () => {
      const [categories] = await new ProductCategoryService()
        .getProductCategories({ id: ctx.categories.length + 1 });

      expect(categories).to.be.empty;
    });
    it('should return a single productCategory if name is specified', async () => {
      const [categories] = await new ProductCategoryService()
        .getProductCategories({ name: ctx.categories[0].name });

      expect(categories.length).to.equal(1);
      expect(categories[0].id).to.equal(ctx.categories[0].id);
      expect(categories[0].name).to.equal(ctx.categories[0].name);
    });
    it('should return nothing if a wrong name is specified', async () => {
      const [categories] = await new ProductCategoryService()
        .getProductCategories({ name: 'non-existing' });

      expect(categories).to.be.empty;
    });
    it('should return only root categories', async () => {
      const rootCategories = ctx.categories.filter((c) => c.parent == null);
      const [categories] = await new ProductCategoryService()
        .getProductCategories({ onlyRoot: true });

      expect(categories.length).to.equal(rootCategories.length);
      expect(categories.map((r) => r.id)).to.deep.equalInAnyOrder(rootCategories.map((c) => c.id));
      categories.forEach((c) => {
        expect(c.parent).to.satisfy((p: any) => p == null);
      });
    });
    it('should return only leaf categories', async () => {
      // Find all categories that are not a parent, i.e. have no children
      const leafCategories = ctx.categories.filter((c) => !ctx.categories
        .some((c2) => c2.parent?.id === c.id));
      const [categories] = await new ProductCategoryService()
        .getProductCategories({ onlyLeaf: true });

      expect(categories.length).to.equal(leafCategories.length);
      expect(categories.map((r) => r.id)).to.deep.equalInAnyOrder(leafCategories.map((c) => c.id));
      categories.forEach((c) => {
        const children = ctx.categories.filter((c2) => c2.parent?.id === c.id);
        expect(children).to.be.lengthOf(0);
      });
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const [categories, count] = await new ProductCategoryService()
        .getProductCategories({}, { take, skip });

      expect(count).to.equal(ctx.categories.length);
      expect(categories.length).to.be.at.most(take);
    });
  });
  describe('postProductCategory function', () => {
    it('should be able to create a new productCategory', async () => {
      const c1: ProductCategoryRequest = { name: 'test' };
      const c2 = await new ProductCategoryService().postProductCategory(c1, ctx.actor);
      expect(c2).to.not.be.null;
      expect(c2.name).to.equal(c1.name);

      const [categories] = await new ProductCategoryService()
        .getProductCategories({ id: c2.id });

      expect(categories.length).to.equal(1);
      expect(categories[0].name).to.equal(c1.name);

      // Cleanup
      await ctx.connection.manager.getRepository(ProductCategory).delete(c2.id);
    });
    it('should be able to create a new productCategory with parent', async () => {
      const parent = ctx.categories[0];
      const c1: ProductCategoryRequest = { name: 'test', parentCategoryId: parent.id };
      const c2 = await new ProductCategoryService().postProductCategory(c1, ctx.actor);
      expect(c2).to.not.be.null;
      expect(c2.name).to.equal(c1.name);
      expect(c2.parent).to.not.be.undefined;
      expect(c2.parent.id).to.equal(parent.id);
      expect(c2.parent.name).to.equal(parent.name);

      const [categories] = await new ProductCategoryService()
        .getProductCategories({ id: c2.id });

      expect(categories.length).to.equal(1);
      expect(categories[0].name).to.equal(c1.name);
      expect(categories[0].parent).to.not.be.undefined;
      expect(categories[0].parent.id).to.equal(parent.id);

      // Cleanup
      await ctx.connection.manager.getRepository(ProductCategory).delete(c2.id);
    });
    it('should trim whitespace and create a 3-level nested hierarchy', async () => {
      const alcohol = await new ProductCategoryService().postProductCategory({ name: '  Alcohol  ' }, ctx.actor);
      const beer = await new ProductCategoryService().postProductCategory({
        name: '  Beer  ',
        parentCategoryId: alcohol.id,
      }, ctx.actor);
      const darkBeers = await new ProductCategoryService().postProductCategory({
        name: '  Dark beers  ',
        parentCategoryId: beer.id,
      }, ctx.actor);

      try {
        expect(alcohol.name).to.equal('Alcohol');
        expect(alcohol.parent).to.be.null;
        expect(beer.name).to.equal('Beer');
        expect(beer.parent?.id).to.equal(alcohol.id);
        expect(darkBeers.name).to.equal('Dark beers');
        expect(darkBeers.parent?.id).to.equal(beer.id);
      } finally {
        await ctx.connection.manager.getRepository(ProductCategory).delete(darkBeers.id);
        await ctx.connection.manager.getRepository(ProductCategory).delete(beer.id);
        await ctx.connection.manager.getRepository(ProductCategory).delete(alcohol.id);
      }
    });
    it('should not be able to create an invalid productCategory', async () => {
      const c1: ProductCategoryRequest = { name: null };
      const promise = new ProductCategoryService().postProductCategory(c1, ctx.actor);
      await expect(promise).to.eventually.be.rejected;

      const [categories] = await new ProductCategoryService()
        .getProductCategories();
      expect(categories).to.be.lengthOf(ctx.categories.length);
    });
  });
  describe('patchProductCategory function', async (): Promise<void> => {
    it('should be able to patch a productCategory', async () => {
      const category = ctx.categories[0];
      const c1: ProductCategoryRequest = { name: 'test' };
      const c2: ProductCategory = await new ProductCategoryService()
        .patchProductCategory(category.id, c1, ctx.actor);
      expect(c2).to.not.be.null;
      expect(c2.name).to.equal(c1.name);

      const [categories] = await new ProductCategoryService()
        .getProductCategories({ id: category.id });

      expect(categories).to.not.be.null;
      expect(categories[0].name).to.equal(c1.name);

      // Cleanup
      await ctx.connection.manager.save(ProductCategory, category);
    });
    it('should not be able to patch an invalid productCategory id', async () => {
      const c1: ProductCategoryRequest = { name: 'test' };
      const c2: ProductCategory = await new ProductCategoryService()
        .patchProductCategory(ctx.categories.length + 1, c1, ctx.actor);
      expect(c2).to.be.undefined;
    });
    it('should rename, reparent, and promote a category to root while returning parent', async () => {
      const alcohol = await new ProductCategoryService().postProductCategory({ name: 'SvcAlcohol' }, ctx.actor);
      const drinks = await new ProductCategoryService().postProductCategory({ name: 'SvcDrinks' }, ctx.actor);
      const beer = await new ProductCategoryService().postProductCategory({
        name: 'SvcBeer',
        parentCategoryId: alcohol.id,
      }, ctx.actor);

      try {
        // Rename without parentCategoryId preserves existing parent
        const renamed = await new ProductCategoryService().patchProductCategory(beer.id, {
          name: '  SvcCraftBeer  ',
        }, ctx.actor);
        expect(renamed.name).to.equal('SvcCraftBeer');
        expect(renamed.parent?.id).to.equal(alcohol.id);

        // Keep same name while reparenting
        const reparented = await new ProductCategoryService().patchProductCategory(beer.id, {
          name: 'SvcCraftBeer',
          parentCategoryId: drinks.id,
        }, ctx.actor);
        expect(reparented.name).to.equal('SvcCraftBeer');
        expect(reparented.parent?.id).to.equal(drinks.id);

        // Promote to root with parentCategoryId: null
        const promoted = await new ProductCategoryService().patchProductCategory(beer.id, {
          name: 'SvcCraftBeer',
          parentCategoryId: null,
        }, ctx.actor);
        expect(promoted.name).to.equal('SvcCraftBeer');
        expect(promoted.parent).to.be.null;
      } finally {
        await ctx.connection.manager.getRepository(ProductCategory).delete(beer.id);
        await ctx.connection.manager.getRepository(ProductCategory).delete(drinks.id);
        await ctx.connection.manager.getRepository(ProductCategory).delete(alcohol.id);
      }
    });
  });
  describe('verifyProductCategory function', async (): Promise<void> => {
    it('should reject empty, whitespace-only, or too-long names', async () => {
      expect(await new ProductCategoryService().verifyProductCategory({ name: '' })).to.be.false;
      expect(await new ProductCategoryService().verifyProductCategory({ name: '   \t\n ' })).to.be.false;
      expect(await new ProductCategoryService().verifyProductCategory({ name: 'a'.repeat(65) })).to.be.false;
      expect(await new ProductCategoryService().verifyProductCategory({ name: `  ${'a'.repeat(64)}  ` })).to.be.true;
    });
    it('should allow keeping own name on update and reject duplicates of another category', async () => {
      const catA = ctx.categories[0];
      const catB = ctx.categories[1];

      expect(await new ProductCategoryService().verifyProductCategory({ name: catA.name }, catA.id)).to.be.true;
      expect(await new ProductCategoryService().verifyProductCategory({ name: `  ${catA.name}  ` }, catA.id)).to.be.true;
      expect(await new ProductCategoryService().verifyProductCategory({ name: catB.name }, catA.id)).to.be.false;
      expect(await new ProductCategoryService().verifyProductCategory({ name: catA.name })).to.be.false;
    });
    it('should reject self-parenting and indirect ancestor cycles', async () => {
      const alcohol = await new ProductCategoryService().postProductCategory({ name: 'CycleAlcohol' }, ctx.actor);
      const beer = await new ProductCategoryService().postProductCategory({
        name: 'CycleBeer',
        parentCategoryId: alcohol.id,
      }, ctx.actor);
      const darkBeers = await new ProductCategoryService().postProductCategory({
        name: 'CycleDarkBeers',
        parentCategoryId: beer.id,
      }, ctx.actor);

      try {
        expect(await new ProductCategoryService().verifyProductCategory(
          { name: alcohol.name, parentCategoryId: alcohol.id },
          alcohol.id,
        )).to.be.false;

        expect(await new ProductCategoryService().verifyProductCategory(
          { name: alcohol.name, parentCategoryId: beer.id },
          alcohol.id,
        )).to.be.false;

        expect(await new ProductCategoryService().verifyProductCategory(
          { name: alcohol.name, parentCategoryId: darkBeers.id },
          alcohol.id,
        )).to.be.false;

        expect(await new ProductCategoryService().verifyProductCategory(
          { name: darkBeers.name, parentCategoryId: null },
          darkBeers.id,
        )).to.be.true;
      } finally {
        await ctx.connection.manager.getRepository(ProductCategory).delete(darkBeers.id);
        await ctx.connection.manager.getRepository(ProductCategory).delete(beer.id);
        await ctx.connection.manager.getRepository(ProductCategory).delete(alcohol.id);
      }
    });
  });
  describe('deleteProductCategory function', async (): Promise<void> => {
    let owner: User;
    let vat: VatGroup;

    beforeAll(async () => {
      owner = await User.save({
        firstName: 'Category owner', type: UserType.ORGAN, active: true, tosRequired: false,
      } as User);
      vat = await VatGroup.save(Object.assign(new VatGroup(), {
        name: 'Category VAT', percentage: 21, deleted: false, hidden: false,
      }));
    });

    let counter = 0;
    const createCategory = async (parent: ProductCategory | null = null) => {
      counter += 1;
      return ProductCategory.save(Object.assign(new ProductCategory(), { name: `Deletable ${counter}`, parent }));
    };

    const createProduct = async (categories: ProductCategory[]) => {
      const product = await Product.save(Object.assign(new Product(), { owner, currentRevision: categories.length }));
      await ProductRevision.save(categories.map((category, index) => Object.assign(new ProductRevision(), {
        product,
        revision: index + 1,
        name: `Product ${product.id}-${index + 1}`,
        category,
        vat,
        priceInclVat: dinero({ amount: 100 }),
        alcoholPercentage: 0,
        featured: false,
        preferred: false,
        priceList: false,
      })));
      return product;
    };

    const expectDeleteError = async (id: number, code: string) => {
      const error = await new ProductCategoryService().deleteProductCategory(id, ctx.actor).catch((e) => e);
      expect(error).to.be.instanceOf(ProductCategoryDeleteError);
      expect(error.code).to.equal(code);
    };

    it('should soft delete a productCategory and keep its row', async () => {
      const category = await createCategory();

      const res = await new ProductCategoryService().deleteProductCategory(category.id, ctx.actor);
      expect(res.id).to.equal(category.id);

      expect(await ProductCategory.findOne({ where: { id: category.id } })).to.be.null;
      const stored = await ProductCategory.findOne({ where: { id: category.id }, withDeleted: true });
      expect(stored.name).to.equal(category.name);
      expect(stored.deletedAt).to.be.instanceOf(Date);

      const response = ProductCategoryService.asProductCategoryResponse(stored);
      expect(response.deletedAt).to.equal(stored.deletedAt.toISOString());
      expect(ctx.specification.validateModel('ProductCategoryResponse', response, false, true).valid).to.be.true;
    });
    it('should exclude deleted productCategories from getProductCategories', async () => {
      const category = await createCategory();
      await new ProductCategoryService().deleteProductCategory(category.id, ctx.actor);

      const [byId] = await new ProductCategoryService().getProductCategories({ id: category.id });
      expect(byId).to.be.empty;
      const [all, count] = await new ProductCategoryService().getProductCategories();
      expect(all.map((c) => c.id)).to.not.include(category.id);
      expect(count).to.equal(all.length);
    });
    it('should not be able to delete a productCategory with children', async () => {
      const parent = await createCategory();
      await createCategory(parent);

      await expectDeleteError(parent.id, 'PRODUCT_CATEGORY_HAS_CHILDREN');
    });
    it('should treat a parent of only deleted children as a deletable leaf', async () => {
      const parent = await createCategory();
      const child = await createCategory(parent);
      await new ProductCategoryService().deleteProductCategory(child.id, ctx.actor);
      const [leafs] = await new ProductCategoryService().getProductCategories({ onlyLeaf: true });
      expect(leafs.map((c) => c.id)).to.include(parent.id);

      await new ProductCategoryService().deleteProductCategory(parent.id, ctx.actor);
      expect(await ProductCategory.findOne({ where: { id: parent.id } })).to.be.null;
    });
    it('should not be able to delete a productCategory used by the current revision of a product', async () => {
      const category = await createCategory();
      await createProduct([await createCategory(), category]);

      await expectDeleteError(category.id, 'PRODUCT_CATEGORY_IN_USE');
    });
    it('should delete a productCategory used only by old product revisions', async () => {
      const category = await createCategory();
      const product = await createProduct([category, await createCategory()]);

      await new ProductCategoryService().deleteProductCategory(category.id, ctx.actor);

      const oldRevision = await ProductRevision.findOne({
        where: { productId: product.id, revision: 1 },
        relations: { category: true },
        withDeleted: true,
      });
      expect(oldRevision.category.id).to.equal(category.id);
      expect(oldRevision.category.deletedAt).to.be.instanceOf(Date);
    });
    it('should delete a productCategory used only by deleted products', async () => {
      const category = await createCategory();
      const product = await createProduct([category]);
      await Product.softRemove(product);

      await new ProductCategoryService().deleteProductCategory(category.id, ctx.actor);
      expect(await ProductCategory.findOne({ where: { id: category.id } })).to.be.null;
    });
    it('should not be able to delete an invalid or already deleted productCategory id', async () => {
      await expectDeleteError(999999, 'PRODUCT_CATEGORY_NOT_FOUND');

      const category = await createCategory();
      await new ProductCategoryService().deleteProductCategory(category.id, ctx.actor);
      await expectDeleteError(category.id, 'PRODUCT_CATEGORY_NOT_FOUND');
    });
    it('should allow reusing the name of a deleted productCategory', async () => {
      const category = await createCategory();
      await new ProductCategoryService().deleteProductCategory(category.id, ctx.actor);

      expect(await new ProductCategoryService().verifyProductCategory({ name: category.name })).to.be.true;
      const recreated = await new ProductCategoryService().postProductCategory({ name: category.name }, ctx.actor);
      expect(recreated.id).to.not.equal(category.id);
      expect(recreated.name).to.equal(category.name);
    });
    it('should not accept a deleted productCategory as parent', async () => {
      const parent = await createCategory();
      await new ProductCategoryService().deleteProductCategory(parent.id, ctx.actor);

      expect(await new ProductCategoryService().verifyProductCategory({
        name: 'Child of deleted', parentCategoryId: parent.id,
      })).to.be.false;
    });
  });
  describe('audit log', () => {
    const entriesFor = (id: number) => AuditLogEntry.find({
      where: { entityType: AuditEntityType.PRODUCT_CATEGORY, entityId: String(id) },
    });

    const cleanUp = async (ids: number[]) => {
      for (const id of ids) {
        // eslint-disable-next-line no-await-in-loop
        await ctx.connection.manager.getRepository(AuditLogEntry).delete({
          entityType: AuditEntityType.PRODUCT_CATEGORY, entityId: String(id),
        });
        // eslint-disable-next-line no-await-in-loop
        await ctx.connection.manager.getRepository(ProductCategory).delete(id);
      }
    };

    it('should record the creation of a category', async () => {
      const category = await new ProductCategoryService()
        .postProductCategory({ name: 'AuditCreate' }, ctx.actor);
      try {
        const entries = await entriesFor(category.id);
        expect(entries).to.have.lengthOf(1);
        expect(entries[0].action).to.equal(AuditAction.PRODUCT_CATEGORY_CREATE);
        expect(entries[0].actor.id).to.equal(ctx.actor.id);
        expect(entries[0].entityType).to.equal(AuditEntityType.PRODUCT_CATEGORY);
        expect(entries[0].entityId).to.equal(String(category.id));
        expect(entries[0].changes).to.deep.equal({
          name: 'AuditCreate',
          parentId: null,
        });
      } finally {
        await cleanUp([category.id]);
      }
    });

    it('should record a rename and reparent as one update', async () => {
      const parentA = await new ProductCategoryService()
        .postProductCategory({ name: 'AuditParentA' }, ctx.actor);
      const parentB = await new ProductCategoryService()
        .postProductCategory({ name: 'AuditParentB' }, ctx.actor);
      const category = await new ProductCategoryService().postProductCategory({
        name: 'AuditRename', parentCategoryId: parentA.id,
      }, ctx.actor);
      try {
        const updated = await new ProductCategoryService().patchProductCategory(category.id, {
          name: 'AuditRenamed', parentCategoryId: parentB.id,
        }, ctx.actor);
        expect(updated.parent?.id).to.equal(parentB.id);

        const entries = await AuditLogEntry.find({
          where: { action: AuditAction.PRODUCT_CATEGORY_UPDATE, entityId: String(category.id) },
        });
        expect(entries).to.have.lengthOf(1);
        expect(entries[0].actor.id).to.equal(ctx.actor.id);
        expect(entries[0].entityType).to.equal(AuditEntityType.PRODUCT_CATEGORY);
        expect(entries[0].changes).to.deep.equal({
          name: { before: 'AuditRename', after: 'AuditRenamed' },
          parentId: { before: parentA.id, after: parentB.id },
        });
      } finally {
        await cleanUp([category.id, parentA.id, parentB.id]);
      }
    });

    it('should record the deletion of a category with its parent', async () => {
      const parent = await new ProductCategoryService()
        .postProductCategory({ name: 'AuditDeleteParent' }, ctx.actor);
      const category = await new ProductCategoryService().postProductCategory({
        name: 'AuditDeleteChild', parentCategoryId: parent.id,
      }, ctx.actor);
      try {
        await new ProductCategoryService().deleteProductCategory(category.id, ctx.actor);

        const entries = await AuditLogEntry.find({
          where: { action: AuditAction.PRODUCT_CATEGORY_DELETE, entityId: String(category.id) },
        });
        expect(entries).to.have.lengthOf(1);
        expect(entries[0].actor.id).to.equal(ctx.actor.id);
        expect(entries[0].entityType).to.equal(AuditEntityType.PRODUCT_CATEGORY);
        expect(entries[0].changes).to.deep.equal({
          name: 'AuditDeleteChild',
          parentId: parent.id,
        });
      } finally {
        await cleanUp([category.id, parent.id]);
      }
    });

    it('should not record a refused deletion', async () => {
      const parent = await new ProductCategoryService()
        .postProductCategory({ name: 'AuditRefusedParent' }, ctx.actor);
      const child = await new ProductCategoryService().postProductCategory({
        name: 'AuditRefusedChild', parentCategoryId: parent.id,
      }, ctx.actor);
      try {
        const error = await new ProductCategoryService()
          .deleteProductCategory(parent.id, ctx.actor).catch((e) => e);
        expect(error).to.be.instanceOf(ProductCategoryDeleteError);
        expect(await AuditLogEntry.count({
          where: { action: AuditAction.PRODUCT_CATEGORY_DELETE, entityId: String(parent.id) },
        })).to.equal(0);
      } finally {
        await cleanUp([child.id, parent.id]);
      }
    });

    it('should roll back the change when the audit entry cannot be written', async () => {
      const existing = await new ProductCategoryService()
        .postProductCategory({ name: 'AuditFailExisting' }, ctx.actor);
      const toDelete = await new ProductCategoryService()
        .postProductCategory({ name: 'AuditFailDelete' }, ctx.actor);
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const postPromise = new ProductCategoryService()
          .postProductCategory({ name: 'AuditFailPost' }, ctx.actor);
        await expect(postPromise).to.eventually.be.rejectedWith('audit failed');
        expect(await ProductCategory.findOne({
          where: { name: 'AuditFailPost' }, withDeleted: true,
        })).to.be.null;

        const patchPromise = new ProductCategoryService()
          .patchProductCategory(existing.id, { name: 'AuditFailPatched' }, ctx.actor);
        await expect(patchPromise).to.eventually.be.rejectedWith('audit failed');
        expect((await ProductCategory.findOne({ where: { id: existing.id } })).name)
          .to.equal('AuditFailExisting');

        const deletePromise = new ProductCategoryService()
          .deleteProductCategory(toDelete.id, ctx.actor);
        await expect(deletePromise).to.eventually.be.rejectedWith('audit failed');
        const stored = await ProductCategory.findOne({ where: { id: toDelete.id } });
        expect(stored).to.not.be.null;
        expect(stored.deletedAt).to.be.null;
      } finally {
        stub.restore();
        await cleanUp([existing.id, toDelete.id]);
      }
    });
  });
});
