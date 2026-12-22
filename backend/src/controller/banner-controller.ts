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
 * @module banners
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import { UploadedFile } from 'express-fileupload';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import BannerRequest from './request/banner-request';
import { RequestWithToken } from '../middleware/token-middleware';
import BannerService, { BannerFilterParameters } from '../service/banner-service';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import bannerRequestSpec from './request/validators/banner-request-spec';
import FileService from '../service/file-service';
import { BANNER_IMAGE_LOCATION } from '../files/storage';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { asBoolean } from '../helpers/validators';
import { asOrderingDirection } from '../helpers/ordering';
import { isFail } from '../helpers/specification-validation';
import { BannerErrorResponse, InternalServerErrorResponse, sendError } from './response/error-response';
import { validateImageUpload } from '../helpers/image-validation';
import { FileRequest } from './request/file-request';
import { BannerResponse, PaginatedBannerResponse } from './response/banner-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

/**
 * Controller for managing all routes related to the `banner` entity.
 */
export default class BannerController extends BaseController {
  private logger: Logger = log4js.getLogger('BannerController');

  private fileService: FileService;

  /**
   * Creates a new banner controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    this.fileService = new FileService(BANNER_IMAGE_LOCATION);
    globalAsyncValidatorRegistry.register(BannerRequest, bannerRequestSpec);
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Banner', ['*']),
          handler: this.returnAllBanners.bind(this),
        },
        POST: {
          body: { schema: BannerRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Banner', ['*']),
          handler: this.createBanner.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Banner', ['*']),
          handler: this.returnSingleBanner.bind(this),
        },
        PATCH: {
          body: { schema: BannerRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Banner', ['*']),
          handler: this.updateBanner.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'Banner', ['*']),
          handler: this.removeBanner.bind(this),
        },
      },
      '/:id(\\d+)/image': {
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'Banner', ['*']),
          handler: this.uploadBannerImage.bind(this),
        },
      },
      '/active': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'Banner', ['*']),
          handler: this.returnActiveBanners.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/banners',
    operationId: 'getAllBanners',
    summary: 'Returns all existing banners',
    tag: 'banners',
    query: {
      take: z.int().optional().meta({ description: 'How many banners the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many banners should be skipped (for pagination)' }),
      active: z.boolean().optional().meta({ description: 'Filter by active status' }),
      expired: z.boolean().optional().meta({ description: 'Filter by expired status (endDate <= now)' }),
      orderDirection: z.enum(['ASC', 'DESC']).optional().meta({ description: 'Sort direction by start date, defaults to DESC' }),
    },
    responses: {
      200: [PaginatedBannerResponse, 'All existing banners'],
      400: [BannerErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllBanners(req: RequestWithToken, res: Response<PaginatedBannerResponse>): Promise<void> {
    this.logger.trace('banner.list');

    let take;
    let skip;
    const filters: BannerFilterParameters = {};
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;

      if (req.query.active !== undefined) {
        filters.active = asBoolean(req.query.active);
      }

      if (req.query.expired !== undefined) {
        filters.expired = asBoolean(req.query.expired);
      }

      filters.order = asOrderingDirection(req.query.orderDirection);
    } catch (e) {
      sendError<BannerErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // handle request
    try {
      const [banners, count] = await new BannerService().getBanners(filters, { take, skip });
      res.json(toResponse(banners.map(BannerService.asBannerResponse), count, { take, skip }));
    } catch (error) {
      this.logger.error('banner.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/banners',
    operationId: 'create',
    summary: 'Saves a banner to the database',
    tag: 'banners',
    body: { schema: BannerRequest, description: 'The banner which should be created' },
    responses: {
      201: [BannerResponse, 'The created banner entity'],
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async createBanner(req: RequestWithToken, res: Response<BannerResponse>): Promise<void> {
    const body = req.body as BannerRequest;
    this.logger.trace('banner.create', { request: body });

    // handle request
    try {
      const banner = await new BannerService().createBanner(body);
      res.status(201).json(BannerService.asBannerResponse(banner));
    } catch (error) {
      this.logger.error('banner.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/banners/{id}/image',
    operationId: 'updateImage',
    summary: 'Uploads a banner image to the given banner',
    tag: 'banners',
    params: {
      id: z.int().meta({ description: 'The id of the banner' }),
    },
    body: { schema: FileRequest, description: 'banner image', contentType: 'multipart/form-data' },
    responses: {
      204: 'Success',
      400: [BannerErrorResponse, 'Validation error'],
      404: [BannerErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async uploadBannerImage(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    const { files } = req;
    this.logger.trace('banner.update_image', { id });

    if (!req.files || Object.keys(files).length !== 1) {
      sendError<BannerErrorResponse>(res, 400, 'INVALID_UPLOAD', 'No file or too many files were uploaded.');
      return;
    }
    if (files.file === undefined) {
      sendError<BannerErrorResponse>(res, 400, 'INVALID_UPLOAD', "No file is uploaded in the 'file' field.");
      return;
    }
    const file = files.file as UploadedFile;
    if (file.data === undefined) {
      sendError<BannerErrorResponse>(res, 400, 'INVALID_UPLOAD', 'File body data is missing from request.');
      return;
    }
    if (file.name === undefined) {
      sendError<BannerErrorResponse>(res, 400, 'INVALID_UPLOAD', 'File name is missing from request.');
      return;
    }
    if (file.truncated) {
      sendError<BannerErrorResponse>(res, 400, 'INVALID_UPLOAD', 'Uploaded file exceeds maximum allowed size.');
      return;
    }

    const bannerId = parseInt(id, 10);

    try {
      const banner = await new BannerService().getSingleBanner(bannerId);
      if (banner) {
        const validation = await validateImageUpload(file, 'banner');
        if (isFail(validation)) {
          sendError<BannerErrorResponse>(res, 400, 'INVALID_UPLOAD', validation.fail.value);
          return;
        }
        await this.fileService.uploadEntityImage(
          banner, validation.pass, req.token.user,
        );
        res.status(204).send();
        return;
      }
      sendError<BannerErrorResponse>(res, 404, 'BANNER_NOT_FOUND', 'Banner not found.');
      return;
    } catch (error) {
      this.logger.error('banner.update_image.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/banners/{id}',
    operationId: 'getBanner',
    summary: 'Returns the requested banner',
    tag: 'banners',
    params: {
      id: z.int().meta({ description: 'The id of the banner which should be returned' }),
    },
    responses: {
      200: [BannerResponse, 'The requested banner entity'],
      404: [BannerErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnSingleBanner(req: RequestWithToken, res: Response<BannerResponse>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('banner.get', { id });

    // handle request
    try {
      // check if banner in database
      const banner = await new BannerService().getSingleBanner(Number.parseInt(id, 10));
      if (banner) {
        res.json(BannerService.asBannerResponse(banner));
      } else {
        sendError<BannerErrorResponse>(res, 404, 'BANNER_NOT_FOUND', 'Banner not found.');
      }
    } catch (error) {
      this.logger.error('banner.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'patch',
    path: '/banners/{id}',
    operationId: 'update',
    summary: 'Updates the requested banner',
    tag: 'banners',
    params: {
      id: z.int().meta({ description: 'The id of the banner which should be updated' }),
    },
    body: { schema: BannerRequest, description: 'The updated banner' },
    responses: {
      200: [BannerResponse, 'The requested banner entity'],
      400: [ValidationResponse, 'Validation error'],
      404: [BannerErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async updateBanner(req: RequestWithToken, res: Response<BannerResponse>): Promise<void> {
    const body = req.body as BannerRequest;
    const { id } = req.params;
    this.logger.trace('banner.update', { id });

    // handle request
    try {
      const banner = await new BannerService().updateBanner(Number.parseInt(id, 10), body);
      if (banner) {
        res.json(BannerService.asBannerResponse(banner));
      } else {
        sendError<BannerErrorResponse>(res, 404, 'BANNER_NOT_FOUND', 'Banner not found.');
      }
    } catch (error) {
      this.logger.error('banner.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/banners/{id}',
    operationId: 'delete',
    summary: 'Deletes the requested banner',
    tag: 'banners',
    params: {
      id: z.int().meta({ description: 'The id of the banner which should be deleted' }),
    },
    responses: {
      204: 'Update success',
      404: [BannerErrorResponse, 'Not found error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async removeBanner(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('banner.delete', { id });

    // handle request
    try {
      // check if banner in database
      const banner = await new BannerService().deleteBanner(Number.parseInt(id, 10), this.fileService);
      if (banner) {
        res.status(204).send();
      } else {
        sendError<BannerErrorResponse>(res, 404, 'BANNER_NOT_FOUND', 'Banner not found.');
      }
    } catch (error) {
      this.logger.error('banner.delete.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/banners/active',
    operationId: 'getActive',
    summary: 'Returns all active banners',
    tag: 'banners',
    query: {
      take: z.int().optional().meta({ description: 'How many banners the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many banners should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedBannerResponse, 'All active banners'],
      400: [BannerErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnActiveBanners(req: RequestWithToken, res: Response<PaginatedBannerResponse>): Promise<void> {
    const { body } = req;
    this.logger.trace('banner.list_active', { filters: body });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<BannerErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // handle request
    try {
      const [banners, count] = await new BannerService().getBanners({ active: true }, { take, skip });
      res.json(toResponse(banners.map(BannerService.asBannerResponse), count, { take, skip }));
    } catch (error) {
      this.logger.error('banner.list_active.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
