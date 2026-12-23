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

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { UploadedFile } from 'express-fileupload';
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
import { InvalidVatGroupError, NotFoundError } from '../errors';

export default class ProductController extends BaseController {
  private logger: Logger = log4js.getLogger('ProductController');

  private fileService: FileService;

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    this.fileService = new FileService(PRODUCT_IMAGE_LOCATION);
    globalAsyncValidatorRegistry.register(
      'CreateProductRequest',
      createProductRequestSpecFactory,
      (req) => ({
        ...(req.body as CreateProductRequest),
        ownerId: (req.body as CreateProductRequest).ownerId ?? req.token.user.id,
      }),
    );
    globalAsyncValidatorRegistry.register(
      'UpdateProductRequest',
      updateProductRequestSpecFactory,
      (req) => ({
        ...(req.body as UpdateProductRequest),
        id: parseInt(req.params.id, 10),
      }),
    );
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Product', ['*']),
          handler: this.getAllProducts.bind(this),
        },
        POST: {
          body: { modelName: 'CreateProductRequest' },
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
          body: { modelName: 'UpdateProductRequest' },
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

  /**
   * GET /products
   * @summary Returns all existing products
   * @operationId getAllProducts
   * @tags products - Operations of the product controller
   * @security JWT
   * @param {integer} take.query - How many products the endpoint should return
   * @param {integer} skip.query - How many products should be skipped (for pagination)
   * @param {integer} productId.query - Filter by product ID
   * @param {integer} productRevision.query - Filter by product revision (requires productId)
   * @param {integer} ownerId.query - Filter by product owner ID
   * @param {integer} categoryId.query - Filter by product category ID
   * @param {string} categoryName.query - Filter by product category name
   * @param {integer} vatGroupId.query - Filter by VAT group ID
   * @param {string} productName.query - Filter by partial match on product name
   * @param {integer} priceInclVat.query - Filter by exact price including VAT in minor units
   * @param {number} alcoholPercentage.query - Filter by alcohol percentage
   * @param {boolean} alcoholic.query - Filter by whether the product contains alcohol (alcoholPercentage > 0)
   * @param {boolean} featured.query - Filter by featured status
   * @param {boolean} preferred.query - Filter by preferred status
   * @param {boolean} priceList.query - Filter by narrowcasting price list visibility
   * @return {PaginatedProductResponse} 200 - All existing products
   * @return {ProductErrorResponse} 400 - Invalid filter or pagination parameter
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllProducts(req: RequestWithToken, res: Response): Promise<void> {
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

    try {
      const [revisions, count] = await new ProductService().getProducts(filters, { take, skip });
      const records = revisions.map((r) => ProductService.asProductResponse(r));
      res.status(200).json(toResponse(records, count, { take, skip }));
    } catch (error) {
      this.logger.error('product.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /products
   * @summary Create a new product.
   * @operationId createProduct
   * @tags products - Operations of the product controller
   * @param {CreateProductRequest} request.body.required - The product which should be created
   * @security JWT
   * @return {ProductResponse} 201 - The created product entity
   * @return {ValidationResponse|ProductErrorResponse} 400 - Validation error, or the VAT group was just deleted (`INVALID_VAT_GROUP`)
   * @return {ProductErrorResponse} 404 - Product owner not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createProduct(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateProductRequest;
    this.logger.trace('product.create', { request: body });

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
      if (error instanceof InvalidVatGroupError) {
        sendError<ProductErrorResponse>(res, 400, 'INVALID_VAT_GROUP', 'Invalid VAT group.');
        return;
      }
      this.logger.error('product.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /products/{id}
   * @summary Update an existing product.
   * @operationId updateProduct
   * @tags products - Operations of the product controller
   * @param {integer} id.path.required - The id of the product which should be updated
   * @param {UpdateProductRequest} request.body.required - The product which should be updated
   * @security JWT
   * @return {ProductResponse} 200 - The updated product entity
   * @return {ValidationResponse|ProductErrorResponse} 400 - Validation error, or the VAT group was just deleted (`INVALID_VAT_GROUP`)
   * @return {ProductErrorResponse} 404 - Product not found error
   * @return {InternalServerErrorResponse} 500 - Could not update product or internal server error
   */
  public async updateProduct(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as UpdateProductRequest;
    const { id } = req.params;
    const productId = Number.parseInt(id, 10);
    this.logger.trace('product.update', { id, request: body });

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
      if (error instanceof InvalidVatGroupError) {
        sendError<ProductErrorResponse>(res, 400, 'INVALID_VAT_GROUP', 'Invalid VAT group.');
        return;
      }
      this.logger.error('product.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /products/{id}
   * @summary Returns the requested product
   * @operationId getSingleProduct
   * @tags products - Operations of the product controller
   * @param {integer} id.path.required - The id of the product which should be returned
   * @security JWT
   * @return {ProductResponse} 200 - The requested product entity
   * @return {ProductErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleProduct(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('product.get', { id });

    try {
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

  /**
   * POST /products/{id}/image
   * @summary Upload a new image for a product
   * @operationId updateProductImage
   * @tags products - Operations of the product controller
   * @consumes multipart/form-data
   * @param {integer} id.path.required - The id of the product whose image should be updated
   * @param {FileRequest} request.body.required - product image - multipart/form-data
   * @security JWT
   * @return 204 - Success
   * @return {ProductErrorResponse} 400 - Validation error
   * @return {ProductErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateProductImage(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * DELETE /products/{id}/image
   * @summary Delete the image of a product
   * @operationId deleteProductImage
   * @tags products - Operations of the product controller
   * @param {integer} id.path.required - The id of the product whose image should be deleted
   * @security JWT
   * @return 204 - Image deleted
   * @return {ProductErrorResponse} 404 - Product not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteProductImage(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * DELETE /products/{id}
   * @summary (Soft) delete the given product. Cannot be undone.
   * @operationId deleteProduct
   * @tags products - Operations of the product controller
   * @param {integer} id.path.required - The id of the product which should be deleted
   * @security JWT
   * @return 204 - Success
   * @return {ProductErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteProduct(req: RequestWithToken, res: Response): Promise<void> {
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
   * Determines which credentials are needed to post a product.
   *    'all' if user is not connected to the owner
   *    'organ' if the owner is an organ of the user that allows product self-service
   *    'own' if the owner is the user itself
   * The owner defaults to the requesting user, as in {@link createProduct}.
   * @param req - Request with CreateProductRequest as body
   * @returns whether product is connected to user token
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
   * Determines which credentials are needed to get a product.
   *    'all' if user is not connected to product, or the product does not exist
   *    'organ' if user is a member of the organ that owns the product
   *    'own' if user owns the product
   * @param req - Request with product id as param
   * @returns whether product is connected to user token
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
   * Determines which credentials are needed to update or delete a product.
   *    'all' if user is not connected to product
   *    'organ' if user is connected to product via an organ that allows product self-service,
   *            or if the product does not exist (or is soft deleted), so the handler can return 404
   *    'own' if user owns the product
   * @param req - Request with product id as param
   * @returns whether product is connected to user token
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
