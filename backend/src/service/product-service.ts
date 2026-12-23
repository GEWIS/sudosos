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
 * @module catalogue/products
 */

import {
  And,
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
import ContainerService from './container-service';
import { UpdateContainerParams } from '../controller/request/container-request';
import AuthenticationService from './authentication-service';
import ContainerRevision from '../entity/container/container-revision';
import UserService from './user-service';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import { InvalidVatGroupError, NotFoundError } from '../errors';
import VatGroup from '../entity/vat-group';
import Config from '../config';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import FileService from './file-service';
import type { FileUpload } from '../files/storage';
import { currentRevisionSubQuery, nextRevision, reviseParents } from '../helpers/revisions';
import { splitVat } from '../helpers/vat';

export interface ProductFilterParameters {
  productId?: number;
  productRevision?: number;
  ownerId?: number | number[];
  categoryId?: number;
  categoryName?: string;
  vatGroupId?: number;
  /**
   * Filter based on a partial match of the product name.
   */
  productName?: string;
  priceInclVat?: Dinero;
  alcoholPercentage?: number;
  /**
   * Filter by whether the product contains alcohol (alcoholPercentage > 0).
   */
  alcoholic?: boolean;
  featured?: boolean;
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

export default class ProductService extends WithManager {

  public static asBaseProductResponse(revision: ProductRevision): BaseProductResponse {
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

  public static asProductResponse(revision: ProductRevision): ProductResponse {
    const priceInclVat = revision.priceInclVat.toObject();
    const priceExclVat: DineroObject = {
      ...revision.priceInclVat.toObject(),
      amount: splitVat(priceInclVat.amount, revision.vat.percentage).exclVat,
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

  public static revisionSubQuery(revision?: number): string {
    return currentRevisionSubQuery(Product, 'ProductRevision.productId', revision);
  }

  public async getProducts(filters: ProductFilterParameters = {},
    pagination: PaginationParameters = {}, user?: User): Promise<[ProductRevision[], number]> {
    const { take, skip } = pagination;

    const ownerId = user
      ? (await new AuthenticationService(this.manager).getMemberAuthenticators(user)).map((u) => u.id)
      : filters.ownerId;
    const options = ProductService.getOptions({ ...filters, ownerId });

    return this.manager.findAndCount(ProductRevision, { ...options, take, skip });
  }

  /**
   * The fields of a product revision recorded in the audit log when a product is updated.
   * @param revision - the revision, with its vat group and category loaded.
   */
  private static auditedFields(revision: ProductRevision | null): Record<string, unknown> {
    if (!revision) return {};
    return {
      revision: revision.revision,
      name: revision.name,
      priceInclVat: revision.priceInclVat.toObject(),
      vatId: revision.vat?.id,
      categoryId: revision.category?.id,
      // A decimal column, which MariaDB hands back as a string.
      alcoholPercentage: Number(revision.alcoholPercentage),
      featured: revision.featured,
      preferred: revision.preferred,
      priceList: revision.priceList,
    };
  }

  /**
   * Keep the VAT group from being deleted for the rest of the open transaction. The request
   * validation checks it too, but the group can be deleted between that check and the save.
   *
   * The lock is shared, so products can take the same group at the same time. Call this before
   * any other read in the transaction. On SQLite, which has no row locks, start the transaction
   * with {@link runInSerialTransaction}.
   * @throws InvalidVatGroupError when the VAT group does not exist or is deleted.
   */
  private async lockVatGroupForUse(id: number): Promise<void> {
    const query = this.manager.createQueryBuilder(VatGroup, 'vatGroup')
      .where('vatGroup.id = :id', { id });
    if (!Config.get().database.isSqlite) query.setLock('pessimistic_read');
    const vatGroup = await query.getOne();
    if (!vatGroup || vatGroup.deleted) throw new InvalidVatGroupError(id);
  }

  /**
   * Creates a new product, together with the audit entry for it.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param product - The product to be created.
   * @param actor - The user creating the product, recorded in the audit log.
   * @returns The first revision of the product, or undefined if the owner does not exist.
   * @throws InvalidVatGroupError when the VAT group does not exist or is deleted.
   */
  public async createProduct(product: CreateProductParams, actor: User): Promise<ProductRevision | undefined> {
    return runInSerialTransaction(this.manager, async (m) => {
      await new ProductService(m).lockVatGroupForUse(product.vat);
      const owner = await m.findOne(User, UserService.getOptions({ id: product.ownerId }));

      if (!owner) return undefined;

      const base = Object.assign(new Product(), {
        owner,
      });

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

      const created = await new ProductService(m).reviseProduct(update);
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_CREATE,
        entityType: AuditEntityType.PRODUCT,
        entityId: created.productId,
        changes: { name: product.name, priceInclVat: product.priceInclVat, ownerId: product.ownerId },
      });
      return created;
    });
  }

  /**
   * Updates a product by creating a new revision, and propagates the new revision
   * to the containers (and through them the points of sale) that hold the product.
   * The audit entry is written in the same transaction.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param update - The new product fields. Omitted display flags keep their current value.
   * @param actor - The user updating the product, recorded in the audit log.
   * @returns The new revision, or undefined if the product does not exist.
   * @throws InvalidVatGroupError when the VAT group does not exist or is deleted.
   */
  public async updateProduct(update: UpdateProductParams, actor: User): Promise<ProductRevision | undefined> {
    return runInSerialTransaction(this.manager, async (m) => {
      await new ProductService(m).lockVatGroupForUse(update.vat);
      const product = await m.findOne(Product, { where: { id: update.id } });
      if (!product) return undefined;

      const previous = await m.findOne(ProductRevision, {
        where: { productId: product.id, revision: product.currentRevision },
        relations: { vat: true, category: true },
        withDeleted: true,
      });
      const updated = await new ProductService(m).reviseProduct(update);
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_UPDATE,
        entityType: AuditEntityType.PRODUCT,
        entityId: product.id,
        changes: AuditService.diff(ProductService.auditedFields(previous), ProductService.auditedFields(updated)),
      });
      return updated;
    });
  }

  private async reviseProduct(update: UpdateProductParams): Promise<ProductRevision | undefined> {
    return runInTransaction(this.manager, async (m) => {
      const base = await m.findOne(Product, { where: { id: update.id } });
      if (!base) return undefined;
      const product = { ...base };
      const revision = nextRevision(base);

      // The display flags are optional in the request: an omitted flag keeps its current value.
      const previous = base.currentRevision
        ? await m.findOne(ProductRevision, { where: { productId: base.id, revision: base.currentRevision } })
        : null;

      // The update overrides the previous revision, which overrides the defaults.
      const productRevision: ProductRevision = Object.assign(new ProductRevision(), {
        product,
        ...update,
        featured: update.featured ?? previous?.featured ?? false,
        preferred: update.preferred ?? previous?.preferred ?? false,
        priceList: update.priceList ?? previous?.priceList ?? false,
        revision,
        // The request carries a plain Dinero object; convert it back to a Dinero instance.
        priceInclVat: DineroTransformer.Instance.from(update.priceInclVat.amount),
      });

      await m.save(productRevision);

      base.currentRevision = revision;
      await m.save(base);
      await new ProductService(m).propagateProductUpdate(base.id);

      const options = ProductService.getOptions({ productId: base.id });
      return m.findOne(ProductRevision, { ...options });
    });
  }

  /**
   * Given a set of containers, update those containers
   * (for example when one of their products are updated/deleted)
   * @param containers - The containers to revise
   * @private
   */
  private async executePropagation(containers: ContainerRevision[]) {
    await reviseParents(containers, (c) => c.container, async (c) => {
      const update: UpdateContainerParams = {
        products: c.products.map((p) => p.productId),
        public: c.container.public,
        name: c.name,
        id: c.containerId,
      };
      await new ContainerService(this.manager).reviseContainer(update);
    });
  }

  /**
   * Propagates the product update to all parent containers
   *
   * All containers that contain the previous version of this product
   * will be revised to include the new revision.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param productId - The product to propagate
   */
  public async propagateProductUpdate(productId: number): Promise<void> {
    return runInTransaction(this.manager, async (m) => {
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

      await new ProductService(m).executePropagation(containers);
    });
  }

  /**
   * (Soft) delete a product, and remove it from the containers that hold it.
   * The audit entry is written in the same transaction.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param productId - The product to delete
   * @param actor - The user deleting the product, recorded in the audit log.
   * @throws NotFoundError when the product does not exist.
   */
  public async deleteProduct(productId: number, actor: User): Promise<void> {
    return runInTransaction(this.manager, async (m) => {
      const options = ProductService.getOptions({ productId, returnContainers: true });
      const productRevision = await m.findOne(ProductRevision, options);
      if (productRevision == null) {
        throw new NotFoundError('Product not found!');
      }

      const { containers } = productRevision;
      containers.forEach((c => c.products = c.products.filter((p) => p.productId !== productId)));
      await new ProductService(m).executePropagation(containers);

      await m.softRemove(productRevision.product);
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_DELETE,
        entityType: AuditEntityType.PRODUCT,
        entityId: productId,
        // A product is soft deleted, so its last revision still says what it was.
        changes: { revision: productRevision.product.currentRevision },
      });
    });
  }

  /**
   * Replace the image of a product, together with the audit entry for it.
   * @param productId - The product whose image to replace.
   * @param file - The validated image.
   * @param actor - The user uploading the image, recorded on the file and in the audit log.
   * @param fileService - The file service that stores product images.
   * @returns whether the product exists.
   */
  public async setProductImage(
    productId: number, file: FileUpload, actor: User, fileService: FileService,
  ): Promise<boolean> {
    return runInTransaction(this.manager, async (m) => {
      const product = await m.findOne(Product, { where: { id: productId }, relations: { image: true } });
      if (!product) return false;
      const previousImage = product.image?.downloadName ?? null;
      const uploaded = await fileService.uploadEntityImage(product, file, actor, m);
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_UPDATE,
        entityType: AuditEntityType.PRODUCT,
        entityId: productId,
        changes: AuditService.diff({ image: previousImage }, { image: uploaded.downloadName }),
      });
      return true;
    });
  }

  /**
   * Remove the image of a product, if it has one, together with the audit entry for it.
   * @param productId - The product whose image to remove.
   * @param actor - The user removing the image, recorded in the audit log.
   * @param fileService - The file service that stores product images.
   * @returns whether the product exists.
   */
  public async deleteProductImage(productId: number, actor: User, fileService: FileService): Promise<boolean> {
    return runInTransaction(this.manager, async (m) => {
      const product = await m.findOne(Product, { where: { id: productId }, relations: { image: true } });
      if (!product) return false;
      if (!product.image) return true;

      const oldImage = product.image;
      // Clear the foreign key first because Product.image uses onDelete: RESTRICT.
      product.image = null;
      await m.save(product);
      await fileService.deleteEntityFile(oldImage, m);
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_UPDATE,
        entityType: AuditEntityType.PRODUCT,
        entityId: productId,
        changes: AuditService.diff({ image: oldImage.downloadName }, { image: null }),
      });
      return true;
    });
  }

  /**
   * @returns the product with its owner, or null when it does not exist or is deleted.
   */
  public async getProductWithOwner(productId: number): Promise<Product | null> {
    return this.manager.findOne(Product, { where: { id: productId }, relations: { owner: true } });
  }

  public static getOptions(params: ProductFilterParameters): FindManyOptions<ProductRevision> {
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
    if (params.ownerId !== undefined) {
      owner = { id: Array.isArray(params.ownerId) ? In(params.ownerId) : params.ownerId };
    }

    let revisionFilter: FindOptionsWhere<ProductRevision> = {};
    revisionFilter.revision = Raw(alias => `${alias} = (${this.revisionSubQuery(params.productRevision)})`);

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
