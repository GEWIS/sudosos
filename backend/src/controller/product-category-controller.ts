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
 * This is the module page of product-category-controller.
 *
 * @module catalogue/product-categories
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ProductCategoryService, { ProductCategoryDeleteError } from '../service/product-category-service';
import ProductCategoryRequest from './request/product-category-request';
import { InternalServerErrorResponse, ProductCategoryErrorResponse, sendError } from './response/error-response';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { PaginatedProductCategoryResponse, ProductCategoryResponse } from './response/product-category-response';
import { Operation } from '../openapi/operation';

/**
 * Controller for managing all routes related to the `product category` entity.
 */
export default class ProductCategoryController extends BaseController {
  private logger: Logger = log4js.getLogger('ProductCategoryController');

  /**
     * Creates a new productcategory controller instance.
     * @param options - The options passed to the base controller.
     */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'ProductCategory', ['*']),
          handler: this.returnAllProductCategories.bind(this),
        },
        POST: {
          body: { schema: ProductCategoryRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'ProductCategory', ['*']),
          handler: this.postProductCategory.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'ProductCategory', ['*']),
          handler: this.returnSingleProductCategory.bind(this),
        },
        PATCH: {
          body: { schema: ProductCategoryRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'ProductCategory', ['*']),
          handler: this.updateProductCategory.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'ProductCategory', ['*']),
          handler: this.deleteProductCategory.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/product-categories',
    operationId: 'getAllProductCategories',
    summary: 'Returns all existing productcategories',
    tag: 'productCategories',
    query: {
      onlyRoot: z.boolean().optional().meta({ description: 'Whether to return only root categories' }),
      onlyLeaf: z.boolean().optional().meta({ description: 'Whether to return only leaf categories' }),
      take: z.int().optional().meta({ description: 'How many product categories the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many product categories should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedProductCategoryResponse, 'All existing productcategories'],
      400: [ProductCategoryErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllProductCategories(req: RequestWithToken, res: Response<PaginatedProductCategoryResponse>): Promise<void> {
    const { body } = req;
    this.logger.trace('product_category.list', { filters: body });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<ProductCategoryErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // Handle request
    try {
      const [categories, count] = await new ProductCategoryService()
        .getProductCategories({
          onlyRoot: req.query.onlyRoot === 'true',
          onlyLeaf: req.query.onlyLeaf === 'true',
        }, { take, skip });
      res.json(toResponse(
        categories.map(ProductCategoryService.asProductCategoryResponse),
        count,
        { take, skip },
      ));
    } catch (error) {
      this.logger.error('product_category.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/product-categories',
    operationId: 'createProductCategory',
    summary: 'Post a new productCategory.',
    tag: 'productCategories',
    body: { schema: ProductCategoryRequest, description: 'The productCategory which should be created' },
    responses: {
      201: [ProductCategoryResponse, 'The created productcategory entity'],
      400: [ProductCategoryErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async postProductCategory(req: RequestWithToken, res: Response<ProductCategoryResponse>): Promise<void> {
    const body = req.body as ProductCategoryRequest;
    this.logger.trace('product_category.create', { request: body });
    try {
      if (await new ProductCategoryService().verifyProductCategory(body)) {
        const category = await new ProductCategoryService().postProductCategory(body, req.token.user);
        res.status(201).json(ProductCategoryService.asProductCategoryResponse(category));
      } else {
        sendError<ProductCategoryErrorResponse>(res, 400, 'INVALID_PRODUCT_CATEGORY', 'Invalid productcategory.');
      }
    } catch (error) {
      this.logger.error('product_category.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/product-categories/{id}',
    operationId: 'getSingleProductCategory',
    summary: 'Returns the requested productcategory',
    tag: 'productCategories',
    params: {
      id: z.int().meta({ description: 'The id of the productcategory which should be returned' }),
    },
    responses: {
      200: [ProductCategoryResponse, 'The requested productcategory entity'],
      404: [ProductCategoryErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSingleProductCategory(req: RequestWithToken, res: Response<ProductCategoryResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('product_category.get', { id });

    // handle request
    try {
      // check if product in database
      const parsedId = parseInt(id, 10);
      const [categories] = await new ProductCategoryService().getProductCategories({ id: parsedId });
      if (categories.length > 0) {
        res.json(ProductCategoryService.asProductCategoryResponse(categories[0]));
      } else {
        sendError<ProductCategoryErrorResponse>(res, 404, 'PRODUCT_CATEGORY_NOT_FOUND', 'Productcategory not found.');
      }
    } catch (error) {
      this.logger.error('product_category.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'patch',
    path: '/product-categories/{id}',
    operationId: 'updateProductCategory',
    summary: 'Update an existing productcategory.',
    tag: 'productCategories',
    params: {
      id: z.int().meta({ description: 'The id of the productcategory which should be updated' }),
    },
    body: { schema: ProductCategoryRequest, description: 'The updated productcategory values' },
    responses: {
      200: [ProductCategoryResponse, 'The patched productcategory entity'],
      400: [ProductCategoryErrorResponse, 'Validation error'],
      404: [ProductCategoryErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateProductCategory(req: RequestWithToken, res: Response<ProductCategoryResponse>): Promise<void> {
    const body = req.body as ProductCategoryRequest;
    const { id } = req.params;
    this.logger.trace('product_category.update', { id, request: body });

    // handle request
    try {
      const parsedId = Number.parseInt(id, 10);
      const [existing] = await new ProductCategoryService().getProductCategories({ id: parsedId });
      if (existing.length === 0) {
        sendError<ProductCategoryErrorResponse>(res, 404, 'PRODUCT_CATEGORY_NOT_FOUND', 'Productcategory not found.');
        return;
      }

      if (await new ProductCategoryService().verifyProductCategory(body, parsedId)) {
        const category = await new ProductCategoryService().patchProductCategory(parsedId, body, req.token.user);
        if (category) {
          res.json(ProductCategoryService.asProductCategoryResponse(category));
        } else {
          sendError<ProductCategoryErrorResponse>(res, 404, 'PRODUCT_CATEGORY_NOT_FOUND', 'Productcategory not found.');
        }
      } else {
        sendError<ProductCategoryErrorResponse>(res, 400, 'INVALID_PRODUCT_CATEGORY', 'Invalid productcategory.');
      }
    } catch (error) {
      this.logger.error('product_category.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/product-categories/{id}',
    operationId: 'deleteProductCategory',
    summary: '(Soft) delete the given productcategory. Cannot be undone.',
    description: 'A category can only be deleted when it has no child categories and no product uses it in its current revision. Old product revisions and reports keep the category.',
    tag: 'productCategories',
    params: {
      id: z.int().meta({ description: 'The id of the productcategory which should be deleted' }),
    },
    responses: {
      204: 'Success',
      404: [ProductCategoryErrorResponse, 'Not found error'],
      409: [ProductCategoryErrorResponse, 'The category still has child categories or is used by products'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteProductCategory(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('product_category.delete', { id });

    try {
      await new ProductCategoryService().deleteProductCategory(Number.parseInt(id, 10), req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof ProductCategoryDeleteError) {
        sendError<ProductCategoryErrorResponse>(res, error.status, error.code, error.message);
        return;
      }
      this.logger.error('product_category.delete.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
