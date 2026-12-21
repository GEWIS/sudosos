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
 * This is the module page of the product-service.
 *
 * @module catalogue/products
 */

import {
  And,
  EntityManager,
  Equal,
  FindManyOptions,
  FindOptionsRelations,
  FindOptionsWhere,
  In,
  IsNull,
  LessThanOrEqual,
  MoreThan,
  Raw,
} from 'typeorm';
import { Dinero, DineroObject } from 'dinero.js';
import {
  BaseProductResponse,
  ProductResponse,
} from '../controller/response/product-response';
import Product from '../entity/product/product';
import ProductRevision from '../entity/product/product-revision';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import User from '../entity/user/user';
import CreateProductParams, { UpdateProductParams } from '../controller/request/product-request';
import { PaginationParameters } from '../helpers/pagination';
import { RequestWithToken } from '../middleware/token-middleware';
import { asBoolean, asDinero, asNumber, asString } from '../helpers/validators';
// eslint-disable-next-line import/no-cycle
import ContainerService from './container-service';
import { UpdateContainerParams } from '../controller/request/container-request';
import AuthenticationService from './authentication-service';
import ContainerRevision from '../entity/container/container-revision';
import UserService from './user-service';
import { runInTransaction } from '../database/with-manager';
import { InvalidInputError, NotFoundError } from '../errors';

/**
 * Define product filtering parameters used to filter query results.
 */
export interface ProductFilterParameters {
  /**
   * Filter based on product id.
   */
  productId?: number;
  /**
   * Filter based on product revision.
   */
  productRevision?: number;
  /**
   * Filter based on product owner.
   */
  ownerId?: number;
  /**
   * Filter based on the product category id.
   */
  categoryId?: number;
  /**
   * Filter based on the product category name.
   */
  categoryName?: string;
  /**
   * Filter based on the VAT group id.
   */
  vatGroupId?: number;
  /**
   * Filter based on a partial match of the product name.
   */
  productName?: string;
  /**
   * Filter based on product price.
   */
  priceInclVat?: Dinero;
  /**
   * Filter based on alcohol percentage.
   */
  alcoholPercentage?: number;
  /**
   * Filter by whether the product contains alcohol (alcoholPercentage > 0).
   */
  alcoholic?: boolean;
  /**
   * Filter on featured products
   */
  featured?: boolean;
  /**
   * Filter on preferred products
   */
  preferred?: boolean;
  /**
   * Filter on shown on narrowcasting screens
   */
  priceList?: boolean;

  returnContainers?: boolean;

  /**
   * Whether to allow deleted products
   */
  allowDeleted?: boolean;
}

/**
 * Parse product filter parameters from the query string of an HTTP GET request. Throws when
 * `productRevision` is provided without a `productId`, since filtering by revision requires
 * knowing which product's revision history to look in.
 */
export function parseGetProductFilters(
  req: RequestWithToken,
  options: { includeOwnerId?: boolean } = {},
): ProductFilterParameters {
  const { includeOwnerId = true } = options;

  if (req.query.productRevision !== undefined && req.query.productId === undefined) {
    throw new InvalidInputError('Cannot filter on a revision, when there is no id given');
  }

  const productRevision = asNumber(req.query.productRevision);
  if (productRevision !== undefined && !Number.isSafeInteger(productRevision)) {
    throw new InvalidInputError(`Input '${req.query.productRevision}' is not an integer.`);
  }

  const filters: ProductFilterParameters = {
    productId: asNumber(req.query.productId),
    productRevision,
    ownerId: includeOwnerId ? asNumber(req.query.ownerId) : undefined,
    categoryId: asNumber(req.query.categoryId),
    categoryName: asString(req.query.categoryName),
    vatGroupId: asNumber(req.query.vatGroupId),
    productName: asString(req.query.productName),
    priceInclVat: asDinero(req.query.priceInclVat),
    alcoholPercentage: asNumber(req.query.alcoholPercentage),
    alcoholic: asBoolean(req.query.alcoholic),
    featured: asBoolean(req.query.featured),
    preferred: asBoolean(req.query.preferred),
    priceList: asBoolean(req.query.priceList),
  };

  return filters;
}

/**
 * Service class for the `product` entity.
 */
export default class ProductService {

  public static revisionToBaseResponse(revision: ProductRevision): BaseProductResponse {
    return {
      id: revision.productId,
      name: revision.name,
      revision: revision.revision,
      priceInclVat: revision.priceInclVat.toObject(),
      vat: {
        id: revision.vat.id,
        percentage: revision.vat.percentage,
        hidden: revision.vat.hidden,
      },
    };
  }

  public static revisionToResponse(revision: ProductRevision): ProductResponse {
    const priceInclVat = revision.priceInclVat.toObject();
    const priceExclVat: DineroObject = {
      ...revision.priceInclVat.toObject(),
      amount: Math.round(priceInclVat.amount / (1 + (revision.vat.percentage / 100))),
    };

    const image = revision.product?.image ? revision.product.image.downloadName : null;

    return {
      id: revision.product.id,
      revision: revision.revision,
      alcoholPercentage: parseFloat(String(revision.alcoholPercentage)),
      featured: revision.featured,
      preferred: revision.preferred,
      priceList: revision.priceList,
      category: {
        id: revision.category.id,
        name: revision.category.name,
      },
      createdAt: revision.product.createdAt.toISOString(),
      updatedAt: revision.product.updatedAt.toISOString(),
      owner: {
        id: revision.product.owner.id,
        firstName: revision.product.owner.firstName,
        lastName: revision.product.owner.lastName,
      },
      image,
      name: revision.name,
      priceInclVat,
      priceExclVat,
      vat: {
        id: revision.vat.id,
        percentage: revision.vat.percentage,
        hidden: revision.vat.hidden,
      },
    };
  }

  private static revisionSubQuery(): string {
    return Product
      .getRepository()
      .createQueryBuilder('product')
      .select('product.currentRevision')
      .where('product.id = ProductRevision.productId').getSql();
  }

  public static async getProducts(filters: ProductFilterParameters = {},
    pagination: PaginationParameters = {}, user?: User): Promise<[ProductRevision[], number]> {
    const { take, skip } = pagination;

    const options = await this.getOptions(filters, user);

    return ProductRevision.findAndCount({ ...options, take, skip });
  }

  /**
   * Creates a new product.
   *
   * Runs in a database transaction, joining the caller's when `manager` belongs to one.
   * @param product - The product to be created.
   * @param manager - The manager of the caller's transaction, if any.
   * @returns The first revision of the product, or undefined if the owner does not exist.
   */
  public static async createProduct(product: CreateProductParams, manager?: EntityManager)
    : Promise<ProductRevision | undefined> {
    return runInTransaction(manager, async (m) => {
      const owner = await m.findOne(User, UserService.getOptions({ id: product.ownerId }));

      if (!owner) return undefined;

      const base = Object.assign(new Product(), {
        owner,
      });

      // Save the product.
      await m.save(base);

      const update: UpdateProductParams = {
        priceInclVat: product.priceInclVat,
        category: product.category,
        vat: product.vat,
        alcoholPercentage: product.alcoholPercentage,
        name: product.name,
        id: base.id,
        featured: product.featured,
        preferred: product.preferred,
        priceList: product.priceList,
      };

      return this.updateProduct(update, m);
    });
  }

  /**
   * Updates a product by creating a new revision, and propagates the new revision
   * to the containers (and through them the points of sale) that hold the product.
   *
   * Runs in a database transaction, joining the caller's when `manager` belongs to one.
   * @param update - The product update
   * @param manager - The manager of the caller's transaction, if any.
   */
  public static async updateProduct(update: UpdateProductParams, manager?: EntityManager): Promise<ProductRevision | undefined> {
    return runInTransaction(manager, async (m) => {
      const base = await m.findOne(Product, { where: { id: update.id } });
      if (!base) return undefined;
      const product = { ...base };

      // The display flags are optional in the request: an omitted flag keeps its current value.
      const previous = base.currentRevision
        ? await m.findOne(ProductRevision, { where: { productId: base.id, revision: base.currentRevision } })
        : null;

      // Set base product, then the oldest settings and then the newest.
      const productRevision: ProductRevision = Object.assign(new ProductRevision(), {
        product,
        // Apply the update.
        ...update,
        featured: update.featured ?? previous?.featured ?? false,
        preferred: update.preferred ?? previous?.preferred ?? false,
        priceList: update.priceList ?? previous?.priceList ?? false,
        // Increment revision.
        revision: base.currentRevision ? base.currentRevision + 1 : 1,
        // Fix dinero
        priceInclVat: DineroTransformer.Instance.from(update.priceInclVat.amount),
      });

      // First save the revision.
      await m.save(productRevision);

      // Increment current revision.
      base.currentRevision = base.currentRevision ? base.currentRevision + 1 : 1;
      await m.save(base);
      await this.propagateProductUpdate(base.id, m);

      const options = await this.getOptions({ productId: base.id });
      return m.findOne(ProductRevision, { ...options });
    });
  }

  /**
   * Given a set of containers, update those containers
   * (for example when one of their products are updated/deleted)
   * @param containers - The containers to revise
   * @param manager - The manager of the caller's transaction.
   * @private
   */
  private static async executePropagation(containers: ContainerRevision[], manager: EntityManager) {
    // Deleted containers might still be given, so we filter these manually to prevent unnecessary updates
    const cont = containers.filter((c) => c.container && c.container.deletedAt == null);
    for (const c of cont) {
      const update: UpdateContainerParams = {
        products: c.products.map((p) => p.productId),
        public: c.container.public,
        name: c.name,
        id: c.containerId,
      };
      await ContainerService.updateContainer(update, manager);
    }
  }

  /**
   * Propagates the product update to all parent containers
   *
   * All containers that contain the previous version of this product
   * will be revised to include the new revision.
   *
   * Runs in a database transaction, joining the caller's when `manager` belongs to one.
   * @param productId - The product to propagate
   * @param manager - The manager of the caller's transaction, if any.
   */
  public static async propagateProductUpdate(productId: number, manager?: EntityManager): Promise<void> {
    return runInTransaction(manager, async (m) => {
      const product = await m.findOne(Product, { where: { id: productId } });
      if (!product) return;

      // Retrieve all outdated containers with this product where any of those product revisions are lower than
      // the current product revision
      const outdated = await m.createQueryBuilder(ContainerRevision, 'containerRevision')
        .innerJoin('containerRevision.container', 'container',
          'container.currentRevision = containerRevision.revision AND container.deletedAt IS NULL')
        .innerJoin('containerRevision.products', 'productRevision',
          'productRevision.productId = :productId AND productRevision.revision < :revision',
          { productId, revision: product.currentRevision })
        .getMany();
      if (outdated.length === 0) return;

      const containers = await m.find(ContainerRevision, {
        where: outdated.map((c) => ({ containerId: c.containerId, revision: c.revision })),
        relations: { products: true },
        withDeleted: true,
      });

      await this.executePropagation(containers, m);
    });
  }

  /**
   * (Soft) delete a product, and remove it from the containers that hold it.
   *
   * Runs in a database transaction, joining the caller's when `manager` belongs to one.
   * @param productId - The product to delete
   * @param manager - The manager of the caller's transaction, if any.
   */
  public static async deleteProduct(productId: number, manager?: EntityManager): Promise<void> {
    return runInTransaction(manager, async (m) => {
      const options = await this.getOptions({ productId, returnContainers: true });
      const productRevision = await m.findOne(ProductRevision, options);
      if (productRevision == null) {
        throw new NotFoundError('Product not found!');
      }

      const { containers } = productRevision;
      containers.forEach((c => c.products = c.products.filter((p) => p.productId !== productId)));
      // Make sure to filter out deleted and non-current containers
      const current = containers
        .filter((c) => c.container.deletedAt == null && c.revision === c.container.currentRevision)
        .filter((c, index, self) => (
          index === self.findIndex((c2) => c.container.id === c2.container.id)));
      await this.executePropagation(current, m);

      await m.softRemove(productRevision.product);
    });
  }

  /**
   * Returns a FindManyOptions based on the given parameters
   * @param params - The parameters to filter on
   * @param user - The user to filter on
   */
  public static async getOptions(params: ProductFilterParameters, user?: User): Promise<FindManyOptions<ProductRevision>> {
    const filterMapping: FilterMapping = {
      productId: 'productId',
      categoryId: 'category.id',
      categoryName: 'category.name',
      vatGroupId: 'vat.id',
      productName: '%name%',
      priceInclVat: 'priceInclVat',
      alcoholPercentage: 'alcoholPercentage',
      featured: 'featured',
      preferred: 'preferred',
      priceList: 'priceList',
    };

    const relations: FindOptionsRelations<ProductRevision> = {
      product: {
        owner: true,
        image: true,
      },
      vat: true,
      category: true,
    };

    if (params.returnContainers) relations.containers = {
      container: true,
      products: true,
    };

    let owner: FindOptionsWhere<User> = {};
    if (user) {
      const organIds = (await new AuthenticationService().getMemberAuthenticators(user)).map((u) => u.id);
      owner = { id: In(organIds) };
    } else if (params.ownerId !== undefined) {
      owner = { id: params.ownerId };
    }

    let revisionFilter: FindOptionsWhere<ProductRevision> = {};
    if (params.productRevision !== undefined) {
      revisionFilter.revision = params.productRevision;
    } else {
      revisionFilter.revision = Raw(alias => `${alias} = (${this.revisionSubQuery()})`);
    }

    let productDeleted: any = { deletedAt: IsNull() };
    if (params.allowDeleted === true) productDeleted = {};

    const where: FindOptionsWhere<ProductRevision> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      ...revisionFilter,
      product: {
        ...productDeleted,
        owner,
      },
    };

    if (params.alcoholic !== undefined) {
      const alcoholCondition = params.alcoholic ? MoreThan(0) : LessThanOrEqual(0);
      where.alcoholPercentage = where.alcoholPercentage !== undefined
        ? And(Equal(where.alcoholPercentage as number), alcoholCondition)
        : alcoholCondition;
    }

    const options: FindManyOptions<ProductRevision> = {
      where,
      order: { name: 'ASC' },
      withDeleted: true,
    };

    return { ...options, relations };
  }
}
