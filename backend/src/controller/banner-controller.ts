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
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import BannerRequest from './request/banner-request';
import { RequestWithToken } from '../middleware/token-middleware';
import BannerService, { BannerFilterParameters } from '../service/banner-service';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import bannerRequestSpec from './request/validators/banner-request-spec';
import Banner from '../entity/banner';
import FileService from '../service/file-service';
import { BANNER_IMAGE_LOCATION } from '../files/storage';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { asBoolean } from '../helpers/validators';
import { isFail } from '../helpers/specification-validation';
import { BannerErrorResponse, InternalServerErrorResponse, sendError } from './response/error-response';
import { validateImageUpload } from '../helpers/image-validation';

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
    globalAsyncValidatorRegistry.register('BannerRequest', bannerRequestSpec);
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
          body: { modelName: 'BannerRequest' },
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
          body: { modelName: 'BannerRequest' },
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

  /**
   * GET /banners
   * @summary Returns all existing banners
   * @operationId getAllBanners
   * @tags banners - Operations of banner controller
   * @security JWT
   * @param {integer} take.query - How many banners the endpoint should return
   * @param {integer} skip.query - How many banners should be skipped (for pagination)
   * @param {boolean} active.query - Filter by active status
   * @param {boolean} expired.query - Filter by expired status (endDate <= now)
   * @param {string} order.query - Sort order by startDate (ASC or DESC, default: DESC)
   * @return {PaginatedBannerResponse} 200 - All existing banners
   * @return {BannerErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllBanners(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('banner.list');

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

    // Parse filter parameters
    const filters: BannerFilterParameters = {};

    if (req.query.active !== undefined) {
      filters.active = asBoolean(req.query.active);
    }

    if (req.query.expired !== undefined) {
      filters.expired = asBoolean(req.query.expired);
    }

    if (req.query.order !== undefined) {
      const order = String(req.query.order).toUpperCase();
      if (order === 'ASC' || order === 'DESC') {
        filters.order = order;
      } else {
        sendError<BannerErrorResponse>(res, 400, 'INVALID_ORDER', 'Invalid order parameter. Must be ASC or DESC.');
        return;
      }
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

  /**
   * POST /banners
   * @summary Saves a banner to the database
   * @operationId create
   * @tags banners - Operations of banner controller
   * @param {BannerRequest} request.body.required - The banner which should be created
   * @security JWT
   * @return {BannerResponse} 200 - The created banner entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createBanner(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as BannerRequest;
    this.logger.trace('banner.create', { request: body });

    // handle request
    try {
      const banner = await new BannerService().createBanner(body);
      res.json(BannerService.asBannerResponse(banner));
    } catch (error) {
      this.logger.error('banner.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /banners/{id}/image
   * @summary Uploads a banner image to the given banner
   * @operationId updateImage
   * @tags banners - Operations of banner controller
   * @param {integer} id.path.required - The id of the banner
   * @param {FileRequest} request.body.required - banner image - multipart/form-data
   * @security JWT
   * @return 204 - Success
   * @return {BannerErrorResponse} 400 - Validation error
   * @return {BannerErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async uploadBannerImage(req: RequestWithToken, res: Response): Promise<void> {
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
      const banner = await Banner.findOne({ where: { id: bannerId }, relations: {
        image: true,
      } });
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

  /**
   * GET /banners/{id}
   * @summary Returns the requested banner
   * @operationId getBanner
   * @tags banners - Operations of banner controller
   * @param {integer} id.path.required - The id of the banner which should be returned
   * @security JWT
   * @return {BannerResponse} 200 - The requested banner entity
   * @return {BannerErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnSingleBanner(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('banner.get', { id });

    // handle request
    try {
      // check if banner in database
      const [banners] = await new BannerService().getBanners({ bannerId: Number.parseInt(id, 10) });
      if (banners.length > 0) {
        res.json(BannerService.asBannerResponse(banners[0]));
      } else {
        sendError<BannerErrorResponse>(res, 404, 'BANNER_NOT_FOUND', 'Banner not found.');
      }
    } catch (error) {
      this.logger.error('banner.get.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PATCH /banners/{id}
   * @summary Updates the requested banner
   * @operationId update
   * @tags banners - Operations of banner controller
   * @param {integer} id.path.required - The id of the banner which should be updated
   * @param {BannerRequest} request.body.required - The updated banner
   * @security JWT
   * @return {BannerResponse} 200 - The requested banner entity
   * @return {ValidationResponse} 400 - Validation error
   * @return {BannerErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateBanner(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * DELETE /banners/{id}
   * @summary Deletes the requested banner
   * @operationId delete
   * @tags banners - Operations of banner controller
   * @param {integer} id.path.required - The id of the banner which should be deleted
   * @security JWT
   * @return 204 - Update success
   * @return {BannerErrorResponse} 404 - Not found error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async removeBanner(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * GET /banners/active
   * @summary Returns all active banners
   * @operationId getActive
   * @tags banners - Operations of banner controller
   * @security JWT
   * @param {integer} take.query - How many banners the endpoint should return
   * @param {integer} skip.query - How many banners should be skipped (for pagination)
   * @return {PaginatedBannerResponse} 200 - All active banners
   * @return {BannerErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnActiveBanners(req: RequestWithToken, res: Response): Promise<void> {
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
