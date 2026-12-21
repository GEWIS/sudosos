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
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ProductService, { parseGetProductFilters } from '../service/product-service';
import CreateProductParams, {
  CreateProductRequest,
  UpdateProductParams,
  UpdateProductRequest,
} from './request/product-request';
import Product from '../entity/product/product';
import ProductRevision from '../entity/product/product-revision';
import User from '../entity/user/user';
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
import AuditService from '../service/audit-service';
import { AppDataSource } from '../database/app-data-source';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { InvariantViolationError } from '../errors';

/**
 * The fields of a product revision recorded in the audit log when a product is updated.
 * @param revision - the revision, with its vat group and category loaded.
 */
function auditedProductFields(revision: ProductRevision | null): Record<string, unknown> {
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
   * @tags products - Operations of product controller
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

    // Handle request
    try {
      const [revisions, count] = await new ProductService().getProducts(filters, { take, skip });
      const records = revisions.map((r) => ProductService.revisionToResponse(r));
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
   * @tags products - Operations of product controller
   * @param {CreateProductRequest} request.body.required - The product which should be created
   * @security JWT
   * @return {ProductResponse} 201 - The created product entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {ProductErrorResponse} 404 - Product owner not found
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createProduct(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as CreateProductRequest;
    this.logger.trace('product.create', { request: body });

    // handle request
    try {
      const request: CreateProductParams = {
        ...body,
        name: body.name.trim(),
        ownerId: body.ownerId ?? req.token.user.id,
      };

      const revision = await AppDataSource.manager.transaction(async (manager) => {
        const created = await new ProductService(manager).createProduct(request);
        if (!created) return undefined;
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PRODUCT_CREATE,
          entityType: AuditEntityType.PRODUCT,
          entityId: created.productId,
          changes: { name: request.name, priceInclVat: request.priceInclVat, ownerId: request.ownerId },
        });
        return created;
      });
      if (!revision) {
        sendError<ProductErrorResponse>(res, 404, 'OWNER_NOT_FOUND', 'Product owner not found.');
        return;
      }

      res.status(201).json(ProductService.revisionToResponse(revision));
    } catch (error) {
      this.logger.error('product.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /products/{id}
   * @summary Update an existing product.
   * @operationId updateProduct
   * @tags products - Operations of product controller
   * @param {integer} id.path.required - The id of the product which should be updated
   * @param {UpdateProductRequest} request.body.required - The product which should be updated
   * @security JWT
   * @return {ProductResponse} 200 - The created product entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {ProductErrorResponse} 404 - Product not found error
   * @return {InternalServerErrorResponse} 500 - Could not update product or internal server error
   */
  public async updateProduct(req: RequestWithToken, res: Response): Promise<void> {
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

      const revision = await AppDataSource.manager.transaction(async (manager) => {
        const product = await manager.findOne(Product, { where: { id: productId } });
        if (!product) return undefined;

        const previous = await manager.findOne(ProductRevision, {
          where: { productId, revision: product.currentRevision },
          relations: { vat: true, category: true },
          withDeleted: true,
        });
        const updated = await new ProductService(manager).updateProduct(params);
        if (!updated) throw new InvariantViolationError('Could not update product.');
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PRODUCT_UPDATE,
          entityType: AuditEntityType.PRODUCT,
          entityId: productId,
          changes: AuditService.diff(auditedProductFields(previous), auditedProductFields(updated)),
        });
        return updated;
      });
      if (!revision) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }

      res.json(ProductService.revisionToResponse(revision));
    } catch (error) {
      this.logger.error('product.update.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /products/{id}
   * @summary Returns the requested product
   * @operationId getSingleProduct
   * @tags products - Operations of products controller
   * @param {integer} id.path.required - The id of the product which should be returned
   * @security JWT
   * @return {ProductResponse} 200 - The requested product entity
   * @return {ProductErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleProduct(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('product.get', { id });

    // handle request
    try {
      // check if product in database
      const [revisions] = await new ProductService()
        .getProducts({ productId: parseInt(id, 10) });
      if (revisions.length > 0) {
        res.json(ProductService.revisionToResponse(revisions[0]));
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
   * @tags products - Operations of products controller
   * @consumes multipart/form-data
   * @param {integer} id.path.required - The id of the product which should be returned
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

    // handle request
    try {
      const product = await Product.findOne({ where: { id: productId }, relations: {
        image: true,
      } });
      if (product) {
        const validation = await validateImageUpload(file, 'product');
        if (isFail(validation)) {
          sendError<ProductErrorResponse>(res, 400, 'INVALID_UPLOAD', validation.fail.value);
          return;
        }
        const previousImage = product.image?.downloadName ?? null;
        await AppDataSource.transaction(async (manager) => {
          const uploaded = await this.fileService.uploadEntityImage(
            product, validation.pass, req.token.user, manager,
          );
          await new AuditService(manager).log(req.token.user, {
            action: AuditAction.PRODUCT_UPDATE,
            entityType: AuditEntityType.PRODUCT,
            entityId: productId,
            changes: AuditService.diff({ image: previousImage }, { image: uploaded.downloadName }),
          });
        });
        res.status(204).send();
      } else {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }
    } catch (error) {
      this.logger.error('product.update_image.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /products/{id}/image
   * @summary Delete the image of a product
   * @operationId deleteProductImage
   * @tags products - Operations of product controller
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
      const product = await Product.findOne({
        where: { id: productId },
        relations: { image: true },
      });
      if (!product) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }

      if (product.image) {
        const oldImage = product.image;
        await AppDataSource.transaction(async (manager) => {
          // Clear the foreign key first because Product.image uses onDelete: RESTRICT.
          product.image = null;
          await manager.save(product);
          await this.fileService.deleteEntityFile(oldImage, manager);
          await new AuditService(manager).log(req.token.user, {
            action: AuditAction.PRODUCT_UPDATE,
            entityType: AuditEntityType.PRODUCT,
            entityId: productId,
            changes: AuditService.diff({ image: oldImage.downloadName }, { image: null }),
          });
        });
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
   * @tags products - Operations of products controller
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

      const deleted = await AppDataSource.manager.transaction(async (manager) => {
        const product = await manager.findOne(Product, { where: { id: productId } });
        if (product == null) return false;

        await new ProductService(manager).deleteProduct(productId);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.PRODUCT_DELETE,
          entityType: AuditEntityType.PRODUCT,
          entityId: productId,
          // A product is soft deleted, so its last revision still says what it was.
          changes: { revision: product.currentRevision },
        });
        return true;
      });
      if (!deleted) {
        sendError<ProductErrorResponse>(res, 404, 'PRODUCT_NOT_FOUND', 'Product not found.');
        return;
      }

      res.status(204).send();
      return;
    } catch (error) {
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
      const owner = await User.findOne(UserService.getOptions({ id: ownerId }));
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
    const product = await Product.findOne({ where: { id: productId }, relations: {
      owner: true,
    } });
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
    const product = await Product.findOne({ where: { id: productId }, relations: {
      owner: true,
    } });
    // Nothing to protect: let anyone with organ-level rights through, so they get a 404 instead of a 403.
    if (!product) return 'organ';
    if (product.owner.id === req.token.user.id) return 'own';
    if (userTokenInOrgan(req, product.owner.id) && product.owner.productSelfService) return 'organ';
    return 'all';
  }
}
