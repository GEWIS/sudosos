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
 * This is the module page of product-controller.
 *
 * @module catalogue/products
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { UploadedFile } from 'express-fileupload';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ProductService from '../service/product-service';
import { parseGetProductFilters } from './request/filters/product-filters';
import CreateProductParams, {
  CreateProductRequest,
  UpdateProductParams,
  UpdateProductRequest,
} from './request/product-request';
import UserService from '../service/user-service';
import FileService from '../service/file-service';
import { PRODUCT_IMAGE_LOCATION } from '../files/storage';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { createProductRequestSpecFactory, updateProductRequestSpecFactory } from './request/validators/product-request-spec';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { asNumber } from '../helpers/validators';
import userTokenInOrgan from '../helpers/token-helper';
import { validateImageUpload } from '../helpers/image-validation';
import { isFail } from '../helpers/specification-validation';
import { getRequestBody } from '../helpers/request-body';
import { InternalServerErrorResponse, ProductErrorResponse, sendError } from './response/error-response';
import { NotFoundError } from '../errors';
import { FileRequest } from './request/file-request';
import { PaginatedProductResponse, ProductResponse } from './response/product-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

/**
 * Controller for managing all routes related to the `product` entity.
 */
export default class ProductController extends BaseController {
  private logger: Logger = log4js.getLogger('ProductController');

  private fileService: FileService;

  /**
   * Creates a new product controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    this.fileService = new FileService(PRODUCT_IMAGE_LOCATION);
    globalAsyncValidatorRegistry.register(
      CreateProductRequest,
      createProductRequestSpecFactory,
      (req) => ({
        ...(req.body as CreateProductRequest),
        ownerId: (req.body as CreateProductRequest).ownerId ?? req.token.user.id,
      }),
    );
    globalAsyncValidatorRegistry.register(
      UpdateProductRequest,
      updateProductRequestSpecFactory,
      (req) => ({
        ...(req.body as UpdateProductRequest),
        id: parseInt(req.params.id, 10),
      }),
    );
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Product', ['*']),
          handler: this.getAllProducts.bind(this),
        },
        POST: {
          body: { schema: CreateProductRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', await ProductController.postRelation(req), 'Product', ['*']),
          handler: this.createProduct.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', await ProductController.getRelation(req), 'Product', ['*']),
          handler: this.getSingleProduct.bind(this),
        },
        PATCH: {
          body: { schema: UpdateProductRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await ProductController.mutateRelation(req), 'Product', ['*']),
          handler: this.updateProduct.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', await ProductController.mutateRelation(req), 'Product', ['*']),
          handler: this.deleteProduct.bind(this),
        },
      },
      '/:id(\\d+)/image': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await ProductController.mutateRelation(req), 'Product', ['*']),
          handler: this.updateProductImage.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', await ProductController.mutateRelation(req), 'Product', ['*']),
          handler: this.deleteProductImage.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/products',
    operationId: 'getAllProducts',
    summary: 'Returns all existing products',
    tag: 'products',
    query: {
      take: z.int().optional().meta({ description: 'How many products the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many products should be skipped (for pagination)' }),
      productId: z.int().optional().meta({ description: 'Filter by product ID' }),
      productRevision: z.int().optional().meta({ description: 'Filter by product revision (requires productId)' }),
      ownerId: z.int().optional().meta({ description: 'Filter by product owner ID' }),
      categoryId: z.int().optional().meta({ description: 'Filter by product category ID' }),
      categoryName: z.string().optional().meta({ description: 'Filter by product category name' }),
      vatGroupId: z.int().optional().meta({ description: 'Filter by VAT group ID' }),
      productName: z.string().optional().meta({ description: 'Filter by partial match on product name' }),
      priceInclVat: z.int().optional().meta({ description: 'Filter by exact price including VAT in minor units' }),
      alcoholPercentage: z.number().optional().meta({ description: 'Filter by alcohol percentage' }),
      alcoholic: z.boolean().optional().meta({ description: 'Filter by whether the product contains alcohol (alcoholPercentage > 0)' }),
      featured: z.boolean().optional().meta({ description: 'Filter by featured status' }),
      preferred: z.boolean().optional().meta({ description: 'Filter by preferred status' }),
      priceList: z.boolean().optional().meta({ description: 'Filter by narrowcasting price list visibility' }),
    },
    responses: {
      200: [PaginatedProductResponse, 'All existing products'],
      400: [ProductErrorResponse, 'Invalid filter or pagination parameter'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getAllProducts(req: RequestWithToken, res: Response<PaginatedProductResponse>): Promise<void> {
    let filters;
    let take;
    let skip;
    try {
      filters = parseGetProductFilters(req);
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<ProductErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    this.logger.trace('product.list', { filters });

    // Handle request
    try {
      const [revisions, count] = await new ProductService().getProducts(filters, { take, skip });
      const records = revisions.map((r) => ProductService.asProductResponse(r));
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('product.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/products',
    operationId: 'createProduct',
    summary: 'Create a new product.',
    tag: 'products',
    body: { schema: CreateProductRequest, description: 'The product which should be created' },
    responses: {
      201: [ProductResponse, 'The created product entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [ProductErrorResponse, 'Product owner not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createProduct(req: RequestWithToken, res: Response<ProductResponse>): Promise<void> {
    const body = req.body as CreateProductRequest;
    this.logger.trace('product.create', { request: body });

    // handle request
    try {
      const request: CreateProductParams = {
        ...body,
        name: body.name.trim(),
        ownerId: body.ownerId ?? req.token.user.id,
      };

      const revision = await new ProductService().createProduct(request, req.token.user);
      if (!revision) {
        sendError<ProductErrorResponse>(res, 404, 'OWNER_NOT_FOUND', 'Product owner not found.');
        return;
      }

      res.status(201).json(ProductService.asProductResponse(revision));
    } catch (error) {
      this.logger.error('product.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'patch',
    path: '/products/{id}',
    operationId: 'updateProduct',
    summary: 'Update an existing product.',
    tag: 'products',
    params: {
      id: z.int().meta({ description: 'The id of the product which should be updated' }),
    },
    body: { schema: UpdateProductRequest, description: 'The product which should be updated' },
    responses: {
      200: [ProductResponse, 'The created product entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [ProductErrorResponse, 'Product not found error'],
      500: [InternalServerErrorResponse, 'Could not update product or internal server error'],
    },
  })
  public async updateProduct(req: RequestWithToken, res: Response<ProductResponse>): Promise<void> {
    const body = req.body as UpdateProductRequest;
    const { id } = req.params;
    const productId = Number.parseInt(id, 10);
    this.logger.trace('product.update', { id, request: body });

    // handle request
    try {
      const params: UpdateProductParams = {
        ...body,
        name: body.name.trim(),
        id: productId,
      };

      const revision = await new ProductService().updateProduct(params, req.token.user);
      if (!revision) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }

      res.json(ProductService.asProductResponse(revision));
    } catch (error) {
      this.logger.error('product.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/products/{id}',
    operationId: 'getSingleProduct',
    summary: 'Returns the requested product',
    tag: 'products',
    params: {
      id: z.int().meta({ description: 'The id of the product which should be returned' }),
    },
    responses: {
      200: [ProductResponse, 'The requested product entity'],
      404: [ProductErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleProduct(req: RequestWithToken, res: Response<ProductResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('product.get', { id });

    // handle request
    try {
      // check if product in database
      const [revisions] = await new ProductService()
        .getProducts({ productId: parseInt(id, 10) });
      if (revisions.length > 0) {
        res.json(ProductService.asProductResponse(revisions[0]));
      } else {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
      }
    } catch (error) {
      this.logger.error('product.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/products/{id}/image',
    operationId: 'updateProductImage',
    summary: 'Upload a new image for a product',
    tag: 'products',
    params: {
      id: z.int().meta({ description: 'The id of the product which should be returned' }),
    },
    body: { schema: FileRequest, description: 'product image', contentType: 'multipart/form-data' },
    responses: {
      204: 'Success',
      400: [ProductErrorResponse, 'Validation error'],
      404: [ProductErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateProductImage(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    const { files } = req;
    this.logger.trace('product.update_image', { id });

    if (!req.files || Object.keys(files).length !== 1) {
      sendError<ProductErrorResponse>(res, 400, 'INVALID_UPLOAD', 'No file or too many files were uploaded.');
      return;
    }
    if (files.file === undefined) {
      sendError<ProductErrorResponse>(res, 400, 'INVALID_UPLOAD', "No file is uploaded in the 'file' field.");
      return;
    }
    const file = files.file as UploadedFile;
    if (file.data === undefined) {
      sendError<ProductErrorResponse>(res, 400, 'INVALID_UPLOAD', 'File body data is missing from request.');
      return;
    }
    if (file.name === undefined) {
      sendError<ProductErrorResponse>(res, 400, 'INVALID_UPLOAD', 'File name is missing from request.');
      return;
    }
    if (file.truncated) {
      sendError<ProductErrorResponse>(res, 400, 'INVALID_UPLOAD', 'Uploaded file exceeds maximum allowed size.');
      return;
    }

    const productId = parseInt(id, 10);

    // handle request
    try {
      if (!(await new ProductService().getProductWithOwner(productId))) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }
      const validation = await validateImageUpload(file, 'product');
      if (isFail(validation)) {
        sendError<ProductErrorResponse>(res, 400, 'INVALID_UPLOAD', validation.fail.value);
        return;
      }
      if (!(await new ProductService().setProductImage(productId, validation.pass, req.token.user, this.fileService))) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }
      res.status(204).send();
    } catch (error) {
      this.logger.error('product.update_image.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/products/{id}/image',
    operationId: 'deleteProductImage',
    summary: 'Delete the image of a product',
    tag: 'products',
    params: {
      id: z.int().meta({ description: 'The id of the product whose image should be deleted' }),
    },
    responses: {
      204: 'Image deleted',
      404: [ProductErrorResponse, 'Product not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteProductImage(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    const productId = parseInt(id, 10);
    this.logger.trace('product.delete_image', { id });

    try {
      if (!(await new ProductService().deleteProductImage(productId, req.token.user, this.fileService))) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }

      res.status(204).send();
    } catch (error) {
      this.logger.error('product.delete_image.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/products/{id}',
    operationId: 'deleteProduct',
    summary: '(Soft) delete the given product. Cannot be undone.',
    tag: 'products',
    params: {
      id: z.int().meta({ description: 'The id of the product which should be deleted' }),
    },
    responses: {
      204: 'Success',
      404: [ProductErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteProduct(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('product.delete', { id });

    try {
      const productId = parseInt(id, 10);

      await new ProductService().deleteProduct(productId, req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }
      this.logger.error('product.delete.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Function to determine which credentials are needed to post product
   *    'all' if user is not connected to the owner
   *    'organ' if the owner is an organ of the user that allows product self-service
   *    'own' if the owner is the user itself
   * The owner defaults to the requesting user, as in {@link createProduct}.
   * @param req - Request with CreateProductRequest as body
   * @return whether product is connected to user token
   */
  static async postRelation(req: RequestWithToken): Promise<string> {
    const request = getRequestBody<CreateProductRequest>(req);
    const ownerId = request.ownerId ?? req.token.user.id;
    if (ownerId === req.token.user.id) return 'own';
    if (userTokenInOrgan(req, ownerId)) {
      const owner = await new UserService().getSingleUser(ownerId);
      if (owner?.productSelfService) return 'organ';
    }
    return 'all';
  }

  /**
   * Function to determine which credentials are needed to get product
   *    'all' if user is not connected to product, or the product does not exist
   *    'organ' if user is a member of the organ that owns the product
   *    'own' if user owns the product
   * @param req - Request with product id as param
   * @return whether product is connected to user token
   */
  static async getRelation(req: RequestWithToken): Promise<string> {
    const productId = asNumber(req.params.id);
    const product = productId === undefined ? null : await new ProductService().getProductWithOwner(productId);
    if (!product) return 'all';
    if (product.owner.id === req.token.user.id) return 'own';
    if (userTokenInOrgan(req, product.owner.id)) return 'organ';
    return 'all';
  }

  /**
   * Function to determine which credentials are needed to update or delete product
   *    'all' if user is not connected to product
   *    'organ' if user is connected to product via an organ that allows product self-service,
   *            or if the product does not exist (or is soft deleted), so the handler can return 404
   *    'own' if user owns the product
   * @param req - Request with product id as param
   * @return whether product is connected to user token
   */
  static async mutateRelation(req: RequestWithToken): Promise<string> {
    const productId = asNumber(req.params.id);
    const product = productId === undefined ? null : await new ProductService().getProductWithOwner(productId);
    // Nothing to protect: let anyone with organ-level rights through, so they get a 404 instead of a 403.
    if (!product) return 'organ';
    if (product.owner.id === req.token.user.id) return 'own';
    if (userTokenInOrgan(req, product.owner.id) && product.owner.productSelfService) return 'organ';
    return 'all';
  }
}
