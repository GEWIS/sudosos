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
 * This is the module page of the product-category-service.
 *
 * @module catalogue/product-categories
 */

import { FindManyOptions, IsNull, Raw } from 'typeorm';
import ProductCategory from '../entity/product/product-category';
import ProductRevision from '../entity/product/product-revision';
import {
  ProductCategoryResponse,
} from '../controller/response/product-category-response';
import ProductCategoryRequest from '../controller/request/product-category-request';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import { PaginationParameters } from '../helpers/pagination';
import WithManager, { runInTransaction } from '../database/with-manager';
import User from '../entity/user/user';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';

/**
 * Define productCategory filtering parameters used to filter query results.
 */
export interface ProductCategoryFilterParameters {
  /**
   * Filter based on product id.
   */
  id?: number;
  /**
   * Filter based on product owner.
   */
  name?: string;
  /**
   * Whether to only return root categories (so categories without parents)
   */
  onlyRoot?: boolean;
  /**
   * Whether to only return leaf categories (so categories without children)
   */
  onlyLeaf?: boolean;
}

export const PRODUCT_CATEGORY_DELETE_ERROR_CODES = [
  'PRODUCT_CATEGORY_NOT_FOUND',
  'PRODUCT_CATEGORY_HAS_CHILDREN',
  'PRODUCT_CATEGORY_IN_USE',
] as const;

export type ProductCategoryDeleteErrorCode = typeof PRODUCT_CATEGORY_DELETE_ERROR_CODES[number];

export class ProductCategoryDeleteError extends Error {
  public constructor(
    public readonly code: ProductCategoryDeleteErrorCode,
    message: string,
    public readonly status: 404 | 409,
  ) {
    super(message);
    this.name = 'ProductCategoryDeleteError';
  }
}

/**
 * Service class for the `product category` entity.
 */
export default class ProductCategoryService extends WithManager {
  /**
   * Creates a productCategoryResponse from a productCategory
   * @param {ProductCategory.model} productCategory - productCategory
   * @returns {ProductCategoryResponse.model} - a productCategoryResponse
   * created with the productCategory
   */
  public static asProductCategoryResponse(productCategory: ProductCategory)
    : ProductCategoryResponse {
    return {
      id: productCategory.id,
      name: productCategory.name,
      createdAt: productCategory.createdAt.toISOString(),
      updatedAt: productCategory.updatedAt.toISOString(),
      parent: productCategory.parent ? ProductCategoryService.asProductCategoryResponse(productCategory.parent) : undefined,
      deletedAt: productCategory.deletedAt ? productCategory.deletedAt.toISOString() : undefined,
    };
  }

  /**
   * Build FindManyOptions for ProductCategory queries based on the given filter parameters.
   * @param params - The filtering parameters.
   */
  public static getOptions(params: ProductCategoryFilterParameters = {}): FindManyOptions<ProductCategory> {
    const filterMapping: FilterMapping = {
      id: 'id',
      name: 'name',
    };

    return {
      where: {
        id: params.onlyLeaf ? Raw((columnAlias) => `${columnAlias} NOT IN (SELECT DISTINCT parentId FROM product_category WHERE parentId IS NOT NULL AND deletedAt IS NULL)`) : undefined,
        parent: params.onlyRoot ? IsNull() : undefined,
        ...QueryFilter.createFilterWhereClause(filterMapping, params),
      },
      relations: { parent: true },
      order: { id: 'ASC' },
    };
  }

  /**
   * Query for getting the productCategories.
   */
  public async getProductCategories(
    filters: ProductCategoryFilterParameters = {}, pagination: PaginationParameters = {},
  ): Promise<[ProductCategory[], number]> {
    const { take, skip } = pagination;

    const options = ProductCategoryService.getOptions(filters);
    return this.manager.findAndCount(ProductCategory, { ...options, take, skip });
  }

  /**
   * Returns a single product category.
   * @param id - The category to return.
   */
  public async getSingleProductCategory(id: number): Promise<ProductCategory | undefined> {
    return this.manager.findOne(ProductCategory, ProductCategoryService.getOptions({ id }));
  }

  /**
   * The fields of a product category recorded in the audit log.
   * @param category - The product category, with its parent loaded.
   */
  private static auditedFields(category: ProductCategory): Record<string, unknown> {
    return {
      name: category.name,
      parentId: category.parent?.id ?? null,
    };
  }

  /**
   * Saves a ProductCategory to the database, together with the audit entry for it.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param request - The ProductCategoryRequest with values.
   * @param actor - The user creating the category, recorded in the audit log.
   */
  public async postProductCategory(
    request: ProductCategoryRequest, actor: User,
  ): Promise<ProductCategory> {
    return runInTransaction(this.manager, async (m) => {
      const parentCategory = request.parentCategoryId != null
        ? await m.findOne(ProductCategory, { where: { id: request.parentCategoryId } })
        : null;

      const category = new ProductCategory();
      category.name = request.name != null ? request.name.trim() : request.name;
      category.parent = parentCategory ?? null;
      await m.save(ProductCategory, category);
      const created = await m.findOne(ProductCategory, ProductCategoryService.getOptions({ id: category.id }));
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_CATEGORY_CREATE,
        entityType: AuditEntityType.PRODUCT_CATEGORY,
        entityId: category.id,
        changes: ProductCategoryService.auditedFields(created),
      });
      return created;
    });
  }

  /**
   * Updates a ProductCategory in the database, together with the audit entry for it.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param id - The id of the productCategory that needs to be updated.
   * @param request - The ProductCategoryRequest with updated values.
   * @param actor - The user updating the category, recorded in the audit log.
   */
  public async patchProductCategory(
    id: number, request: ProductCategoryRequest, actor: User,
  ): Promise<ProductCategory | undefined> {
    return runInTransaction(this.manager, async (m) => {
      const category = await m.findOne(ProductCategory, ProductCategoryService.getOptions({ id }));
      if (!category) return undefined;

      const previous = ProductCategoryService.auditedFields(category);
      category.name = request.name != null ? request.name.trim() : request.name;

      if ('parentCategoryId' in request && request.parentCategoryId !== undefined) {
        if (request.parentCategoryId === null) {
          category.parent = null;
        } else {
          const parentCategory = await m.findOne(ProductCategory, {
            where: { id: request.parentCategoryId },
          });
          category.parent = parentCategory ?? null;
        }
      }

      await m.save(ProductCategory, category);
      const updated = await m.findOne(ProductCategory, ProductCategoryService.getOptions({ id: category.id }));
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_CATEGORY_UPDATE,
        entityType: AuditEntityType.PRODUCT_CATEGORY,
        entityId: category.id,
        changes: AuditService.diff(previous, ProductCategoryService.auditedFields(updated)),
      });
      return updated;
    });
  }

  /**
   * Soft-deletes a ProductCategory. The row stays, so product revisions, reports and wrapped
   * statistics that reference it keep working.
   *
   * Refuses when the category is the parent of a category that is not deleted, or when a
   * product that is not deleted uses it in its current revision. Old revisions and deleted
   * products do not block deletion.
   *
   * Runs in a database transaction, joining the transaction of the service's manager if there is one.
   * @param id - The id of the productCategory that needs to be deleted.
   * @param actor - The user deleting the category, recorded in the audit log.
   * @throws {ProductCategoryDeleteError} when the category does not exist or is still in use.
   */
  public async deleteProductCategory(id: number, actor: User): Promise<ProductCategory> {
    return runInTransaction(this.manager, async (m) => {
      const productCategory = await m.findOne(ProductCategory, ProductCategoryService.getOptions({ id }));
      if (!productCategory) {
        throw new ProductCategoryDeleteError('PRODUCT_CATEGORY_NOT_FOUND', 'Productcategory not found.', 404);
      }

      const children = await m.count(ProductCategory, { where: { parent: { id } } });
      if (children > 0) {
        throw new ProductCategoryDeleteError(
          'PRODUCT_CATEGORY_HAS_CHILDREN', 'Productcategory still has child categories.', 409,
        );
      }

      const products = await m.createQueryBuilder(ProductRevision, 'revision')
        .innerJoin('revision.product', 'product',
          'product.currentRevision = revision.revision AND product.deletedAt IS NULL')
        .where('revision.category = :id', { id })
        .getCount();
      if (products > 0) {
        throw new ProductCategoryDeleteError(
          'PRODUCT_CATEGORY_IN_USE', 'Productcategory is still used by products.', 409,
        );
      }

      const removed = await m.softRemove(productCategory);
      await new AuditService(m).log(actor, {
        action: AuditAction.PRODUCT_CATEGORY_DELETE,
        entityType: AuditEntityType.PRODUCT_CATEGORY,
        entityId: id,
        changes: ProductCategoryService.auditedFields(productCategory),
      });
      return removed;
    });
  }

  /**
   * Verifies whether the productCategory request translates to a valid productCategory.
   * @param {ProductCategoryRequest.model} request
   * - the productCategory request to verify
   * @param {number} excludeId
   * - optional category id being updated (excluded from uniqueness and checked for cycles)
   * @returns {boolean} - whether productCategory is ok or not
   */
  public async verifyProductCategory(
    request: ProductCategoryRequest,
    excludeId?: number,
  ): Promise<boolean> {
    const trimmedName = typeof request.name === 'string' ? request.name.trim() : '';
    if (trimmedName.length === 0 || trimmedName.length > 64) {
      return false;
    }

    const existing = await this.manager.findOne(ProductCategory, { where: { name: trimmedName } });
    if (existing && existing.id !== excludeId) {
      return false;
    }

    if (request.parentCategoryId !== undefined && request.parentCategoryId !== null) {
      if (excludeId !== undefined && request.parentCategoryId === excludeId) {
        return false;
      }

      const parent = await this.manager.findOne(ProductCategory, {
        where: { id: request.parentCategoryId },
        relations: { parent: true },
      });
      if (!parent) {
        return false;
      }

      if (excludeId !== undefined) {
        const visited = new Set<number>([parent.id]);
        let ancestor = parent.parent;
        while (ancestor) {
          if (ancestor.id === excludeId) {
            return false;
          }
          if (visited.has(ancestor.id)) {
            break;
          }
          visited.add(ancestor.id);
          // eslint-disable-next-line no-await-in-loop
          const loaded = await this.manager.findOne(ProductCategory, {
            where: { id: ancestor.id },
            relations: { parent: true },
          });
          ancestor = loaded?.parent ?? null;
        }
      }
    }

    return true;
  }
}
