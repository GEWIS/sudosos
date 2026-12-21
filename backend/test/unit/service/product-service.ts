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

import { DataSource, EntityManager, In, IsNull, Not } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import bodyParser from 'body-parser';
import chai, { expect } from 'chai';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import ProductService, { ProductFilterParameters } from '../../../src/service/product-service';
import { parseGetProductFilters } from '../../../src/controller/request/filters/product-filters';
import { RequestWithToken } from '../../../src/middleware/token-middleware';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import Product from '../../../src/entity/product/product';
import {
  ProductResponse,
} from '../../../src/controller/response/product-response';
import ProductRevision from '../../../src/entity/product/product-revision';
import Container from '../../../src/entity/container/container';
import ContainerRevision from '../../../src/entity/container/container-revision';
import CreateProductParams, { UpdateProductParams } from '../../../src/controller/request/product-request';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import ProductImage from '../../../src/entity/file/product-image';
import User, { UserType } from '../../../src/entity/user/user';
import { CreateContainerParams } from '../../../src/controller/request/container-request';
import ContainerService from '../../../src/service/container-service';
import { CreatePointOfSaleParams } from '../../../src/controller/request/point-of-sale-request';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import AuthenticationService from '../../../src/service/authentication-service';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import sinon from 'sinon';
import { ContainerSeeder, PointOfSaleSeeder, ProductSeeder, UserSeeder } from '../../seed';
import { InvalidInputError } from '../../../src/errors';

chai.use(deepEqualInAnyOrder);

/**
 * Test if the price excluding VAT in the response is correct
 * @param response
 */
function correctPriceExclVat(response: ProductResponse) {
  const priceInclVat = Math.round(
    response.priceExclVat.amount * (1 + (response.vat.percentage / 100)),
  );
  // Rounding issues are a thing, e.g. with price including 21% VAT of 78
  const diff = Math.abs(priceInclVat - response.priceInclVat.amount);
  expect(diff).to.be.at.most(1);
}

/**
 * Test if all the product responses are part of the product set array.
 * @param response
 * @param superset
 */
function returnsAll(response: ProductResponse[], superset: Product[]) {
  expect(response).to.not.be.empty;
  expect(response.length).to.equal(superset.length);
  const temp = superset.map((prod) => ({
    id: prod.id, ownerid: prod.owner.id, image: prod.image != null ? prod.image.downloadName : null,
  }));
  expect(response.map((prod) => ({ id: prod.id, ownerid: prod.owner.id, image: prod.image })))
    .to.deep.equalInAnyOrder(temp);
}

interface ProductWithRevision {
  product: Product,
  revision: number
}

/**
 * Test if all the product responses are part of the product set array.
 * @param response
 * @param superset
 */
function returnsAllRevisions(response: ProductResponse[], superset: ProductWithRevision[]) {
  expect(response).to.not.be.empty;
  expect(response.map((prod) => ({ id: prod.id, revision: prod.revision, ownerid: prod.owner.id })))
    .to.deep.equalInAnyOrder(superset.map((prod) => (
      ({ id: prod.product.id, revision: prod.revision, ownerid: prod.product.owner.id }))));
}

function productRevisionToProductWithRevision(product: ProductRevision): ProductWithRevision {
  return {
    product: product.product,
    revision: product.revision,
  };
}

function validateProductProperties(response: ProductResponse, productParams: CreateProductParams | UpdateProductParams) {
  Object.keys(productParams).forEach((key: keyof CreateProductParams) => {
    if (key === 'priceInclVat') {
      expect((productParams[key] as any).amount).to.be.equal((response.priceInclVat.amount));
    } else if (key === 'category') {
      expect((productParams[key] as any)).to.be.equal((response.category.id));
    } else if (key === 'vat') {
      expect((productParams[key] as any)).to.be.equal((response.vat.id));
    } else if (key === 'ownerId') {
      if ((productParams as any).ownerId !== undefined) {
        expect((productParams as any).ownerId).to.be.equal((response.owner.id));
      }
    } else {
      expect((productParams[key] as any)).to.be.equal((response[key]));
    }
  });
}

describe('ProductService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    users: User[],
    products: Product[],
    deletedProducts: Product[],
    productImages: ProductImage[],
    productRevisions: ProductRevision[],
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

    const {
      products,
      productImages,
      productRevisions,
    } = await new ProductSeeder().seed(users);
    const {
      containers,
      containerRevisions,
    } = await new ContainerSeeder().seed(users, productRevisions);
    const {
      pointsOfSale,
      pointOfSaleRevisions,
    } = await new PointOfSaleSeeder().seed(users, containerRevisions);

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(bodyParser.json());

    // initialize context
    ctx = {
      connection,
      app,
      specification,
      users,
      products: products.filter((p) => p.deletedAt == null),
      deletedProducts: products.filter((p) => p.deletedAt != null),
      productImages,
      productRevisions,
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

  describe('getProducts function', () => {
    it('should return all products with no input specification', async () => {
      const [revisions, count] = await new ProductService().getProducts({ returnContainers: true });
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const products = ctx.products.filter((prod) => prod.currentRevision !== null);

      returnsAll(records, products);
      for (let i = 0; i < records.length; i += 1) {
        const p = records[i];
        if (p.vat !== undefined || p.priceExclVat !== undefined) {
          correctPriceExclVat(p);
        } else {
          // eslint-disable-next-line no-await-in-loop
          const productRevision = await ProductRevision.findOne({
            where: { product: { id: p.id }, revision: p.revision },
            relations: {
              vat: true,
            },
          });
          const vatGroup = productRevision!.vat;
          expect(vatGroup.hidden).to.be.true;
        }
      }

      expect(count).to.equal(products.length);
    });
    it('should return product with the ownerId specified', async () => {
      const owner = ctx.products[0].owner.id;
      const params: ProductFilterParameters = { ownerId: ctx.products[0].owner.id };
      const [revisions] = await new ProductService().getProducts(params);
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const products = ctx.products.filter((prod) => (
        prod.currentRevision !== null && prod.owner.id === owner));

      returnsAll(records, products);
    });
    it('should return product with the revision specified', async () => {
      const productId = ctx.products[0].id;
      const productRevision = ctx.products[0].currentRevision - 1;
      expect(productRevision).to.be.greaterThan(0);

      const params: ProductFilterParameters = { productId, productRevision };
      const [revisions] = await new ProductService().getProducts(params);
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const product: ProductWithRevision[] = [productRevisionToProductWithRevision(
        ctx.productRevisions.find((prod) => (
          (prod.revision === productRevision && prod.product.id === productId))),
      )];

      returnsAllRevisions(records, product);
    });
    it('should return a single product if productId is specified', async () => {
      const params: ProductFilterParameters = { productId: ctx.products[0].id };
      const [revisions] = await new ProductService().getProducts(params);
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      returnsAll(records, [ctx.products[0]]);
    });
    it('should return no products if the userId and productId dont match', async () => {
      const params: ProductFilterParameters = {
        ownerId: ctx.products[0].owner.id + 1,
        productId: ctx.products[0].id,
      };
      const [revisions] = await new ProductService().getProducts(params);

      expect(revisions).to.be.empty;
    });
    it('should return the products belonging to a VAT group', async () => {
      const params: ProductFilterParameters = {
        vatGroupId: 1,
      };
      const [revisions] = await new ProductService().getProducts(params);
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const products = ctx.productRevisions
        .filter((rev) => rev.vat.id === params.vatGroupId)
        .filter((rev) => rev.revision === rev.product.currentRevision);

      returnsAllRevisions(records, products);
    });
    it('should filter products by fuzzy productName', async () => {
      const targetRev = ctx.productRevisions.find(
        (rev) => rev.product.deletedAt == null && rev.revision === rev.product.currentRevision && rev.name.length >= 3,
      );
      const needle = targetRev.name.slice(1, Math.min(targetRev.name.length, 4));

      const [revisions] = await new ProductService().getProducts({ productName: needle });
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const expected = ctx.productRevisions
        .filter((rev) => rev.product.deletedAt == null && rev.revision === rev.product.currentRevision)
        .filter((rev) => rev.name.toLowerCase().includes(needle.toLowerCase()));

      returnsAllRevisions(records, expected);
    });
    it('should filter products by exact categoryName and combined categoryId', async () => {
      const targetRev = ctx.productRevisions.find(
        (rev) => rev.product.deletedAt == null && rev.revision === rev.product.currentRevision && rev.category.name.length >= 2,
      );

      const [revisions] = await new ProductService().getProducts({ categoryName: targetRev.category.name });
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const expected = ctx.productRevisions
        .filter((rev) => rev.product.deletedAt == null && rev.revision === rev.product.currentRevision)
        .filter((rev) => rev.category.name === targetRev.category.name);

      returnsAllRevisions(records, expected);

      const partialName = targetRev.category.name.slice(0, -1);
      const [partialMatches] = await new ProductService().getProducts({ categoryName: partialName });
      expect(partialMatches.some((r) => r.category.name === targetRev.category.name)).to.be.false;

      const [combined] = await new ProductService().getProducts({
        categoryId: targetRev.category.id,
        categoryName: 'definitely-non-matching-category-name',
      });
      expect(combined).to.be.empty;
    });
    it('should filter products by priceInclVat and alcoholPercentage', async () => {
      const targetRev = ctx.productRevisions.find(
        (rev) => rev.product.deletedAt == null && rev.revision === rev.product.currentRevision,
      );

      const [byPrice] = await new ProductService().getProducts({
        priceInclVat: DineroTransformer.Instance.from(targetRev.priceInclVat.getAmount()),
      });
      expect(byPrice).to.not.be.empty;
      byPrice.forEach((r) => expect(r.priceInclVat.getAmount()).to.equal(targetRev.priceInclVat.getAmount()));

      // alcoholPercentage is DECIMAL(5,2): MariaDB rounds the seeded value on save, SQLite does not.
      // Read back what the database actually stored instead of using the in-memory seed value.
      const { alcoholPercentage } = await ProductRevision.findOne({
        where: { product: { id: targetRev.product.id }, revision: targetRev.revision },
      });
      const storedAlcohol = Number(alcoholPercentage);
      const [byAlcohol] = await new ProductService().getProducts({
        alcoholPercentage: storedAlcohol,
      });
      expect(byAlcohol).to.not.be.empty;
      byAlcohol.forEach((r) => expect(Number(r.alcoholPercentage)).to.equal(storedAlcohol));
    });
    it('should filter products by boolean flags only when explicitly specified', async () => {
      const [allRevs] = await new ProductService().getProducts({});
      const [featuredTrue] = await new ProductService().getProducts({ featured: true });
      const [featuredFalse] = await new ProductService().getProducts({ featured: false });

      featuredTrue.forEach((r) => expect(r.featured).to.be.true);
      featuredFalse.forEach((r) => expect(r.featured).to.be.false);
      expect(featuredTrue.length + featuredFalse.length).to.equal(allRevs.length);
    });
    it('should filter products by alcoholic boolean parameter', async () => {
      const created = await new ProductService().createProduct({
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        name: 'Non-Alcoholic Test Drink',
        featured: false,
        preferred: false,
        priceList: true,
        ownerId: ctx.users[0].id,
        priceInclVat: {
          amount: 100,
          currency: 'EUR',
          precision: 2,
        },
      }, ctx.users[0]);

      try {
        const [allRevs] = await new ProductService().getProducts({});
        const [alcoholicTrue] = await new ProductService().getProducts({ alcoholic: true });
        const [alcoholicFalse] = await new ProductService().getProducts({ alcoholic: false });

        expect(alcoholicTrue).to.not.be.empty;
        expect(alcoholicFalse).to.not.be.empty;
        alcoholicTrue.forEach((r) => expect(Number(r.alcoholPercentage)).to.be.greaterThan(0));
        alcoholicFalse.forEach((r) => expect(Number(r.alcoholPercentage)).to.equal(0));
        expect(alcoholicFalse.some((r) => r.productId === created.productId)).to.be.true;
        expect(alcoholicTrue.some((r) => r.productId === created.productId)).to.be.false;
        expect(alcoholicTrue.length + alcoholicFalse.length).to.equal(allRevs.length);

        const [contradictory] = await new ProductService().getProducts({
          alcoholPercentage: 0,
          alcoholic: true,
        });
        expect(contradictory).to.be.empty;
      } finally {
        await ProductRevision.delete({ productId: created.productId });
        await Product.delete({ id: created.productId });
      }
    });
    it('should parse product query filters correctly in parseGetProductFilters', () => {
      const emptyReq = { query: {} } as unknown as RequestWithToken;
      const emptyFilters = parseGetProductFilters(emptyReq);
      expect(emptyFilters.alcoholic).to.be.undefined;
      expect(emptyFilters.featured).to.be.undefined;
      expect(emptyFilters.preferred).to.be.undefined;
      expect(emptyFilters.priceList).to.be.undefined;
      expect(emptyFilters.productName).to.be.undefined;

      const req = {
        query: {
          productId: '5',
          productRevision: '2',
          ownerId: '3',
          categoryId: '4',
          categoryName: 'Drink',
          vatGroupId: '1',
          productName: 'Pils',
          priceInclVat: '150',
          alcoholPercentage: '5.2',
          alcoholic: 'true',
          featured: 'true',
          preferred: 'false',
          priceList: '1',
        },
      } as unknown as RequestWithToken;
      const parsed = parseGetProductFilters(req);
      expect(parsed.productId).to.equal(5);
      expect(parsed.productRevision).to.equal(2);
      expect(parsed.ownerId).to.equal(3);
      expect(parsed.categoryId).to.equal(4);
      expect(parsed.categoryName).to.equal('Drink');
      expect(parsed.vatGroupId).to.equal(1);
      expect(parsed.productName).to.equal('Pils');
      expect(parsed.priceInclVat.getAmount()).to.equal(150);
      expect(parsed.alcoholPercentage).to.equal(5.2);
      expect(parsed.alcoholic).to.be.true;
      expect(parsed.featured).to.be.true;
      expect(parsed.preferred).to.be.false;
      expect(parsed.priceList).to.be.true;

      expect(() => parseGetProductFilters({
        query: { productRevision: '2' },
      } as unknown as RequestWithToken)).to.throw('Cannot filter on a revision, when there is no id given');

      expect(() => parseGetProductFilters({
        query: { productName: ['a', 'b'] },
      } as unknown as RequestWithToken)).to.throw(InvalidInputError);

      expect(() => parseGetProductFilters({
        query: { productId: '1', productRevision: 'Infinity' },
      } as unknown as RequestWithToken)).to.throw(InvalidInputError);

      expect(() => parseGetProductFilters({
        query: { productId: '1', productRevision: '1.5' },
      } as unknown as RequestWithToken)).to.throw(InvalidInputError);

      const withoutOwner = parseGetProductFilters({
        query: { ownerId: 'not-a-number', productName: 'Pils' },
      } as unknown as RequestWithToken, { includeOwnerId: false });
      expect(withoutOwner.ownerId).to.be.undefined;
      expect(withoutOwner.productName).to.equal('Pils');
    });
    it('should not fall back to currentRevision when productRevision is 0', async () => {
      const [revisions] = await new ProductService().getProducts({
        productId: ctx.products[0].id,
        productRevision: 0,
      });
      expect(revisions).to.be.empty;
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;

      const [revisions, count] = await new ProductService()
        .getProducts({  }, { take, skip });

      expect(count).to.equal(ctx.products.length);
      expect(revisions.length).to.be.at.most(take);
    });
    it('should return all products involving a single user and its memberAuthenticator users', async () => {
      const usersOwningAProd = [...new Set(ctx.products.map((prod) => prod.owner))];
      const owner = usersOwningAProd[0];
      const organ = usersOwningAProd.find((u) => u.type === UserType.ORGAN && u.id !== owner.id);

      // Sanity check
      const memberAuthenticators = await OrganMembership.find({
        where: { user: { id: owner.id } },
      });
      expect(memberAuthenticators.length).to.equal(0);

      let [revisions] = await new ProductService().getProducts({}, {}, owner);
      let records = revisions.map((r) => ProductService.revisionToResponse(r));
      const originalLength = records.length;
      records.forEach((prod) => {
        expect(prod.owner.id).to.equal(owner.id);
      });

      await new AuthenticationService().setMemberAuthenticator([owner], organ);

      const ownerIds = [owner, organ].map((o) => o.id);
      [revisions] = await new ProductService().getProducts({}, {}, owner);
      records = revisions.map((r) => ProductService.revisionToResponse(r));
      expect(records.length).to.be.greaterThan(originalLength);
      records.forEach((prod) => {
        expect(ownerIds).to.include(prod.owner.id);
      });

      // Cleanup
      await OrganMembership.delete({ user: { id: owner.id } });
    });
    it('should return products which are featured', async () => {
      const params: ProductFilterParameters = {
        featured: true,
      };
      const [revisions] = await new ProductService().getProducts(params);
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const products = ctx.productRevisions
        .filter((rev) => {
          const product = ctx.products.filter((prod) => prod.id === rev.productId)[0];
          return rev.product.deletedAt == null && rev.featured && product.currentRevision === rev.revision && product.id === rev.productId;
        });

      returnsAllRevisions(records, products);
    });
    it('should return products which are preferred', async () => {
      const params: ProductFilterParameters = {
        preferred: true,
      };
      const [revisions] = await new ProductService().getProducts(params);
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const products = ctx.productRevisions
        .filter((rev) => {
          const product = ctx.products.filter((prod) => prod.id === rev.productId)[0];
          return rev.product.deletedAt == null && rev.preferred && product.currentRevision === rev.revision && product.id === rev.productId;
        });

      returnsAllRevisions(records, products);
    });
    it('should return products which are shown on the price list', async () => {
      const params: ProductFilterParameters = {
        priceList: true,
      };
      const [revisions] = await new ProductService().getProducts(params);
      const records = revisions.map((r) => ProductService.revisionToResponse(r));

      const products = ctx.productRevisions
        .filter((rev) => {
          const product = ctx.products.filter((prod) => prod.id === rev.productId)[0];
          return rev.product.deletedAt == null && rev.priceList && product.currentRevision === rev.revision && product.id === rev.productId;
        });

      returnsAllRevisions(records, products);
    });
  });

  describe('createProduct function', () => {
    it('should create the product', async () => {
      const creation: CreateProductParams = {
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        name: 'New Product Name',
        featured: true,
        preferred: false,
        priceList: true,
        ownerId: (await User.findOne({ where: { deleted: false } })).id,
        priceInclVat: {
          amount: 50,
          currency: 'EUR',
          precision: 2,
        },
      };

      const revision = await new ProductService().createProduct(creation, ctx.users[0]);
      const response = ProductService.revisionToResponse(revision);
      validateProductProperties(response, creation);
      const entity = await Product.findOne({ where: { id: response.id } });
      expect(entity.currentRevision).to.eq(1);

      // Cleanup
      await ProductRevision.delete({ productId: response.id });
      await Product.delete({ id: response.id });
    });
  });

  describe('updateProduct', () => {
    it('should return undefined if the product does not exist', async () => {
      const revision = await new ProductService().updateProduct({
        id: (await Product.count({ withDeleted: true })) + 1000,
        name: 'Missing product',
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        priceInclVat: { amount: 100, precision: 2, currency: 'EUR' },
      }, ctx.users[0]);
      expect(revision).to.be.undefined;
    });
    it('should update a product', async () => {
      const owner = ctx.users[0];
      const product = await Product.save({
        owner,
      });
      expect(product.currentRevision).to.be.null;

      const update: UpdateProductParams = {
        alcoholPercentage: 10,
        category: 1,
        vat: 1,
        id: product.id,
        name: 'A product update',
        featured: true,
        preferred: false,
        priceList: true,
        priceInclVat: {
          amount: 51,
          precision: 2,
          currency: 'EUR',
        },
      };
      let revision = await new ProductService().updateProduct(update, ctx.users[0]);
      let response = ProductService.revisionToResponse(revision);
      validateProductProperties(response, update);

      const update2: UpdateProductParams = {
        ...update,
        alcoholPercentage: 20,
      };
      revision = await new ProductService().updateProduct(update2, ctx.users[0]);
      response = ProductService.revisionToResponse(revision);
      validateProductProperties(response, update2);

      // Cleanup
      await ProductRevision.delete({ productId: product.id });
      await Product.delete({ id: product.id });
    });
    it('should propagate to containers that are more than one product revision behind', async () => {
      const containerRevisions = await ContainerRevision.find({
        relations: { products: true },
        withDeleted: true,
      });
      const isCurrentProduct = (p: ProductRevision) => p.product.deletedAt == null
        && p.revision === p.product.currentRevision;
      const containerRevision = containerRevisions.find((c) => c.container.deletedAt == null
        && c.revision === c.container.currentRevision
        && c.products.some(isCurrentProduct));
      expect(containerRevision).to.not.be.undefined;
      const product = containerRevision.products.find(isCurrentProduct);
      const oldContainerRevisionNumber = containerRevision.revision;

      const productWithRelations = await ProductRevision.findOne({
        where: { productId: product.productId, revision: product.revision },
        relations: { vat: true, category: true },
      });
      const update = (name: string): UpdateProductParams => ({
        id: product.productId,
        name,
        alcoholPercentage: Number(productWithRelations.alcoholPercentage),
        category: productWithRelations.category.id,
        vat: productWithRelations.vat.id,
        featured: productWithRelations.featured,
        preferred: productWithRelations.preferred,
        priceList: productWithRelations.priceList,
        priceInclVat: {
          amount: productWithRelations.priceInclVat.getAmount(),
          currency: 'EUR',
          precision: 2,
        },
      });

      // Skip the propagation of the first update, so the containers end up two product revisions behind.
      const stub = sinon.stub(ProductService.prototype, 'propagateProductUpdate');
      stub.callThrough();
      stub.onFirstCall().resolves();

      try {
        await new ProductService().updateProduct(update('Interleaved Product A'), ctx.users[0]);
        await new ProductService().updateProduct(update('Interleaved Product B'), ctx.users[0]);
      } finally {
        stub.restore();
      }

      const base = await Product.findOne({ where: { id: product.productId } });
      const containerBase = await Container.findOne({ where: { id: containerRevision.containerId } });
      const currentContainer = await ContainerRevision.findOne({
        where: { containerId: containerRevision.containerId, revision: containerBase.currentRevision },
        relations: { products: true },
      });
      const productInContainer = currentContainer.products.find((p) => p.productId === product.productId);
      expect(productInContainer.revision).to.eq(base.currentRevision);
      expect(productInContainer.name).to.eq('Interleaved Product B');
      // Only the second update propagated, so the container got one new revision
      expect(currentContainer.revision).to.eq(oldContainerRevisionNumber + 1);
      expect(currentContainer.products.map((p) => p.productId))
        .to.deep.equalInAnyOrder(containerRevision.products
          .filter((p) => p.product.deletedAt == null)
          .map((p) => p.productId));
    });
  });

  describe('propagateProductUpdate function', () => {
    it('should propagate the update to all containers', async () => {
      const ownerId = (await User.findOne({ where: { deleted: false } })).id;
      const createProduct: CreateProductParams = {
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        name: 'New Product Name',
        ownerId,
        featured: true,
        preferred: false,
        priceList: true,
        priceInclVat: {
          amount: 50,
          currency: 'EUR',
          precision: 2,
        },
      };

      const productRevision = await new ProductService().createProduct(createProduct, ctx.users[0]);
      const product = ProductService.revisionToResponse(productRevision);

      const createContainer: CreateContainerParams = {
        name: 'Container Name',
        ownerId,
        products: [product.id],
        public: true,
      };

      const containerRev = await new ContainerService().createContainer(createContainer, ctx.users[0]);

      const update: UpdateProductParams = {
        id: product.id,
        alcoholPercentage: 1,
        category: 2,
        vat: 1,
        name: 'New Product Name 2',
        featured: true,
        preferred: false,
        priceList: true,
        priceInclVat: {
          amount: 55,
          currency: 'EUR',
          precision: 2,
        },
      };

      const updatedRevision = await new ProductService().updateProduct(update, ctx.users[0]);
      const updatedProduct = ProductService.revisionToResponse(updatedRevision);
      validateProductProperties(updatedProduct, update);

      const containerEntity = await Container.findOne({ where: { id: containerRev.containerId } });
      expect(containerEntity.currentRevision).to.be.eq(2);

      const productInContainer = (await ContainerRevision.findOne({ where: { revision: 2, container: { id: containerRev.containerId } }, relations: {
        container: true,

        products: {
          category: true,
        },
      } })).products[0];
      expect(productInContainer.name).to.eq(update.name);
      expect(typeof productInContainer.alcoholPercentage === 'string'
        ? parseInt(productInContainer.alcoholPercentage, 10)
        : productInContainer.alcoholPercentage).to.eq(update.alcoholPercentage);
      expect(productInContainer.priceInclVat.getAmount()).to.eq(update.priceInclVat.amount);
      expect(productInContainer.category.id).to.eq(update.category);

      // Cleanup
      await ContainerRevision.delete({ containerId: containerRev.containerId });
      await Container.delete({ id: containerRev.containerId });
      await ProductRevision.delete({ productId: product.id });
      await Product.delete({ id: product.id });
    });
    it('should propagate the update to all POS', async () => {
      const ownerId = (await User.findOne({ where: { deleted: false } })).id;
      const createProduct: CreateProductParams = {
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        name: 'New Product Name',
        ownerId,
        featured: true,
        preferred: false,
        priceList: true,
        priceInclVat: {
          amount: 50,
          currency: 'EUR',
          precision: 2,
        },
      };

      const productRevision = await new ProductService().createProduct(createProduct, ctx.users[0]);
      const product = ProductService.revisionToResponse(productRevision);

      const createContainer: CreateContainerParams = {
        name: 'Container Name',
        ownerId,
        products: [product.id],
        public: true,
      };

      const containerRev = await new ContainerService().createContainer(createContainer, ctx.users[0]);

      const createPOS: CreatePointOfSaleParams = {
        containers: [containerRev.containerId],
        name: 'POS Name',
        useAuthentication: true,
        ownerId,
      };

      const pos = await new PointOfSaleService().createPointOfSale(createPOS, ctx.users[0]);

      const productUpdate: UpdateProductParams = {
        alcoholPercentage: 1,
        category: 2,
        vat: 1,
        id: product.id,
        name: 'New Product Name 2',
        featured: true,
        preferred: false,
        priceList: true,
        priceInclVat: {
          amount: 55,
          currency: 'EUR',
          precision: 2,
        },
      };

      await new ProductService().updateProduct(productUpdate, ctx.users[0]);
      const productFromPos = (await PointOfSaleRevision.findOne({ where: { revision: 2, pointOfSale: { id: pos.pointOfSaleId } }, relations: {
        pointOfSale: true,

        containers: {
          products: {
            category: true,
          },
        },
      } })).containers[0].products[0];

      expect(productFromPos.name).to.eq(productUpdate.name);
      expect(productFromPos.category.id).to.eq(productUpdate.category);
      expect(productFromPos.name).to.eq(productUpdate.name);
      expect(productFromPos.priceInclVat.getAmount()).to.eq(productUpdate.priceInclVat.amount);

      // Cleanup
      await PointOfSaleRevision.delete({ pointOfSaleId: pos.pointOfSaleId });
      await PointOfSale.delete({ id: pos.pointOfSaleId });
      await ContainerRevision.delete({ containerId: containerRev.containerId });
      await Container.delete({ id: containerRev.containerId });
      await ProductRevision.delete({ productId: product.id });
      await Product.delete({ id: product.id });
    });
  });

  describe('transactions', () => {
    it('should roll back the product and container revisions when the point of sale propagation fails', async () => {
      const ownerId = (await User.findOne({ where: { deleted: false } })).id;
      const productRevision = await new ProductService().createProduct({
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        name: 'Rollback product',
        ownerId,
        featured: false,
        preferred: false,
        priceList: false,
        priceInclVat: { amount: 50, currency: 'EUR', precision: 2 },
      }, ctx.users[0]);
      const containerRev = await new ContainerService().createContainer({
        name: 'Rollback container', ownerId, products: [productRevision.productId], public: true,
      }, ctx.users[0]);
      const pos = await new PointOfSaleService().createPointOfSale({
        containers: [containerRev.containerId], name: 'Rollback POS', useAuthentication: true, ownerId,
      }, ctx.users[0]);

      const productBefore = await Product.findOne({ where: { id: productRevision.productId } });
      const containerBefore = await Container.findOne({ where: { id: containerRev.containerId } });
      const posBefore = await PointOfSale.findOne({ where: { id: pos.pointOfSaleId } });

      // The second hop of the propagation fails.
      const stub = sinon.stub(PointOfSaleService.prototype, 'revisePointOfSale').rejects(new Error('propagation failed'));
      try {
        await expect(new ProductService().updateProduct({
          id: productRevision.productId,
          alcoholPercentage: 0,
          category: 1,
          vat: 1,
          name: 'Rollback product update',
          featured: false,
          preferred: false,
          priceList: false,
          priceInclVat: { amount: 60, currency: 'EUR', precision: 2 },
        }, ctx.users[0])).to.eventually.be.rejectedWith('propagation failed');
      } finally {
        stub.restore();
      }

      const productAfter = await Product.findOne({ where: { id: productRevision.productId } });
      const containerAfter = await Container.findOne({ where: { id: containerRev.containerId } });
      const posAfter = await PointOfSale.findOne({ where: { id: pos.pointOfSaleId } });
      expect(productAfter.currentRevision).to.equal(productBefore.currentRevision);
      expect(containerAfter.currentRevision).to.equal(containerBefore.currentRevision);
      expect(posAfter.currentRevision).to.equal(posBefore.currentRevision);
      expect(await ProductRevision.count({ where: { productId: productRevision.productId } }))
        .to.equal(productBefore.currentRevision);
      expect(await ContainerRevision.count({ where: { containerId: containerRev.containerId } }))
        .to.equal(containerBefore.currentRevision);

      // Cleanup
      await PointOfSaleRevision.delete({ pointOfSaleId: pos.pointOfSaleId });
      await PointOfSale.delete({ id: pos.pointOfSaleId });
      await ContainerRevision.delete({ containerId: containerRev.containerId });
      await Container.delete({ id: containerRev.containerId });
      await ProductRevision.delete({ productId: productRevision.productId });
      await Product.delete({ id: productRevision.productId });
    });
    it('should not delete the product or revise any container when a later propagation fails', async () => {
      const ownerId = (await User.findOne({ where: { deleted: false } })).id;
      const productRevision = await new ProductService().createProduct({
        alcoholPercentage: 0,
        category: 1,
        vat: 1,
        name: 'Rollback delete product',
        ownerId,
        featured: false,
        preferred: false,
        priceList: false,
        priceInclVat: { amount: 50, currency: 'EUR', precision: 2 },
      }, ctx.users[0]);
      const containerA = await new ContainerService().createContainer({
        name: 'Rollback container A', ownerId, products: [productRevision.productId], public: true,
      }, ctx.users[0]);
      const containerB = await new ContainerService().createContainer({
        name: 'Rollback container B', ownerId, products: [productRevision.productId], public: true,
      }, ctx.users[0]);

      // The first container is revised, the second fails.
      const stub = sinon.stub(ContainerService.prototype, 'reviseContainer');
      stub.callThrough();
      stub.onSecondCall().rejects(new Error('propagation failed'));
      try {
        await expect(new ProductService().deleteProduct(productRevision.productId, ctx.users[0]))
          .to.eventually.be.rejectedWith('propagation failed');
      } finally {
        stub.restore();
      }
      expect(stub.callCount).to.equal(2);

      const dbProduct = await Product.findOne({ where: { id: productRevision.productId }, withDeleted: true });
      expect(dbProduct.deletedAt).to.be.null;
      for (const container of [containerA, containerB]) {
        const base = await Container.findOne({ where: { id: container.containerId } });
        expect(base.currentRevision).to.equal(container.revision);
      }

      // Cleanup
      await ContainerRevision.delete({ containerId: In([containerA.containerId, containerB.containerId]) });
      await Container.delete({ id: In([containerA.containerId, containerB.containerId]) });
      await ProductRevision.delete({ productId: productRevision.productId });
      await Product.delete({ id: productRevision.productId });
    });
  });

  describe('deleteProduct function', () => {
    it('should soft delete product and propagate to containers', async () => {
      const stub = sinon.stub(ContainerService.prototype, 'reviseContainer').callsFake(async (params): Promise<ContainerRevision> => {
        const [revisions] = await new ContainerService().getContainers({ containerId: params.id, returnProducts: true });
        return revisions[0];
      });

      const start = Math.floor(new Date().getTime() / 1000) * 1000;
      const product = ctx.products[0];
      let dbProduct = await Product.findOne({ where: { id: product.id }, withDeleted: true });
      // Sanity check
      expect(dbProduct).to.not.be.null;
      expect(dbProduct.deletedAt).to.be.null;

      await new ProductService().deleteProduct(product.id, ctx.users[0]);

      dbProduct = await Product.findOne({ where: { id: product.id }, withDeleted: true });
      expect(dbProduct).to.not.be.null;
      expect(dbProduct.deletedAt).to.not.be.null;
      expect(dbProduct.deletedAt.getTime()).to.be.greaterThanOrEqual(start);

      const deletedProducts = await Product.find({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deletedProducts.length).to.equal(ctx.deletedProducts.length + 1);

      // Propagated update
      // Read from the database, as earlier tests may have updated this product after seeding
      const containerRevisions = (await ContainerRevision.find({ relations: { products: true }, withDeleted: true }))
        .filter((c) => c.products.some((p) => p.productId === product.id && p.revision === dbProduct.currentRevision))
        .filter((c) => c.container.deletedAt == null)
        .filter((c) => c.revision === c.container.currentRevision);
      expect(stub.callCount).to.be.greaterThan(0);
      expect(stub.callCount).to.equal(containerRevisions.length);
      for (let i = 0; i < stub.callCount; i += 1) {
        const call = stub.getCall(i);
        const container = containerRevisions[i];
        // The service runs on the manager of the delete's transaction.
        expect((call.thisValue as unknown as { manager: EntityManager }).manager).to.be.instanceOf(EntityManager);
        expect(call.args[0]).to.deep.equalInAnyOrder({
          id: container.containerId,
          name: container.name,
          public: container.container.public,
          products: container.products
            .filter((p) => p.productId !== product.id)
            .map((p) => p.productId),
        });
      }
      // Revert state
      await dbProduct.recover();
      stub.restore();
    });
    it('should throw error for non existent product', async () => {
      const productId = ctx.products.length + ctx.deletedProducts.length + 2;
      let dbProduct = await Product.findOne({ where: { id: productId }, withDeleted: true });
      // Sanity check
      expect(dbProduct).to.be.null;

      await expect(new ProductService().deleteProduct(productId, ctx.users[0])).to.eventually.be.rejectedWith('Product not found!');

      const deletedProducts = await Product.find({ where: { deletedAt: Not(IsNull()) }, withDeleted: true });
      expect(deletedProducts.length).to.equal(ctx.deletedProducts.length);
    });
    it('should throw error when soft deleting product twice', async () => {
      const product = ctx.products[0];
      let dbProduct = await Product.findOne({ where: { id: product.id }, withDeleted: true });
      // Sanity check
      expect(dbProduct).to.not.be.null;
      expect(dbProduct.deletedAt).to.be.null;

      await new ProductService().deleteProduct(product.id, ctx.users[0]);

      dbProduct = await Product.findOne({ where: { id: product.id }, withDeleted: true });
      expect(dbProduct).to.not.be.null;
      expect(dbProduct.deletedAt).to.not.be.null;

      await expect(new ProductService().deleteProduct(product.id, ctx.users[0])).to.eventually.be.rejectedWith('Product not found!');

      // Revert state
      await dbProduct.recover();
    });
  });
});
