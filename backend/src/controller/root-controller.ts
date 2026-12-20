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
 * THis is the module page of the root-controller.
 *
 * @module internal/controllers
 */

import { Request, Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import BannerService from '../service/banner-service';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { ReadinessResponse, ServerStatusResponse } from './response/server-status-response';
import { InternalServerErrorResponse, RootErrorResponse, sendError } from './response/error-response';
import TermsOfServiceService from '../service/terms-of-service-service';
import HealthService from '../service/health-service';
import Redis from 'ioredis';

export default class RootController extends BaseController {
  /**
   * Reference to the logger instance.
   */
  private logger: Logger = log4js.getLogger('RootController');

  private readonly redisConnection: Redis | undefined;

  /**
   * Creates a new root controller instance.
   * @param options - The options passed to the base controller.
   * @param redisConnection - The shared Redis connection, if the server runs with Redis.
   */
  public constructor(options: BaseControllerOptions, redisConnection?: Redis) {
    super(options);
    this.configureLogger(this.logger);
    this.redisConnection = redisConnection;
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/ping': {
        GET: {
          policy: async () => Promise.resolve(true),
          handler: this.ping.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
      '/ready': {
        GET: {
          policy: async () => Promise.resolve(true),
          handler: this.ready.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
      '/open/banners': {
        GET: {
          policy: async () => true,
          handler: this.returnAllBanners.bind(this),
        },
      },
      '/terms-of-service/latest': {
        GET: {
          policy: async () => Promise.resolve(true),
          handler: this.getLatestTOS.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
    };
  }

  /**
   * GET /open/banners
   * @summary Returns all existing banners
   * @operationId getAllOpenBanners
   * @tags banners - Operations of banner controller
   * @param {integer} take.query - How many banners the endpoint should return
   * @param {integer} skip.query - How many banners should be skipped (for pagination)
   * @return {PaginatedBannerResponse} 200 - All existing banners
   * @return {RootErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllBanners(req: Request, res: Response): Promise<void> {
    this.logger.trace('banner.list_public', { ip: req.ip });

    let take;
    let skip;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<RootErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    // handle request
    try {
      const [banners, count] = await BannerService.getBanners({}, { take, skip });
      res.json(toResponse(
        banners.map(BannerService.asBannerResponse),
        count,
        { take, skip },
      ));
    } catch (error) {
      this.logger.error('banner.list_public.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  // Answers from memory so a database outage does not fail the liveness probe.
  // `maintenanceMode` can lag behind a change made through another instance.
  /**
   * GET /ping
   * @summary Get the current status of the backend
   * @operationId ping
   * @tags root - Operations of the root controller
   * @return {ServerStatusResponse} 200 - Success
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async ping(req: Request, res: Response): Promise<void> {
    this.logger.trace('root.ping', { ip: req.ip });

    try {
      const maintenanceMode = ServerSettingsStore.getInstance().getSetting('maintenanceMode') as boolean;
      res.status(200).json({
        maintenanceMode,
      } as ServerStatusResponse);
    } catch (e) {
      this.logger.error('root.ping.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /ready
   * @summary Check whether the backend can handle requests
   * @operationId ready
   * @tags root - Operations of the root controller
   * @return {ReadinessResponse} 200 - The database and Redis are reachable
   * @return {ReadinessResponse} 503 - The database or Redis is unreachable
   */
  public async ready(req: Request, res: Response): Promise<void> {
    this.logger.trace('root.ready', { ip: req.ip });

    const readiness = await HealthService.getReadiness(this.redisConnection);
    if (!readiness.ready) {
      this.logger.warn('root.ready.not_ready', { database: readiness.database, redis: readiness.redis });
    }
    res.status(readiness.ready ? 200 : 503).json(readiness as ReadinessResponse);
  }

  /**
   * GET /terms-of-service/latest
   * @summary Get the latest terms of service version
   * @operationId getLatestTermsOfService
   * @tags terms-of-service - Operations of terms of service controller
   * @return {TermsOfServiceResponse} 200 - The requested terms of service version
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getLatestTOS(req: Request, res: Response): Promise<void> {
    try {
      const tos = await TermsOfServiceService.getLatestTermsOfService();
      res.json(TermsOfServiceService.asTermsOfServiceResponse(tos));
    } catch (error) {
      this.logger.error('terms_of_service.get_latest.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
