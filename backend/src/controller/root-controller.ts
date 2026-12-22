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
import { z } from 'zod';
import { PaginatedBannerResponse } from './response/banner-response';
import { TermsOfServiceResponse } from './response/terms-of-service-response';
import { Operation } from '../openapi/operation';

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
      '/public/banners': {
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

  @Operation({
    method: 'get',
    path: '/public/banners',
    operationId: 'getAllOpenBanners',
    summary: 'Returns all existing banners',
    tag: 'banners',
    public: true,
    query: {
      take: z.int().optional().meta({ description: 'How many banners the endpoint should return' }),
      skip: z.int().optional().meta({ description: 'How many banners should be skipped (for pagination)' }),
    },
    responses: {
      200: [PaginatedBannerResponse, 'All existing banners'],
      400: [RootErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllBanners(req: Request, res: Response<PaginatedBannerResponse>): Promise<void> {
    this.logger.trace('banner.list_public');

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
      const [banners, count] = await new BannerService().getBanners({}, { take, skip });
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
  @Operation({
    method: 'get',
    path: '/ping',
    operationId: 'ping',
    summary: 'Get the current status of the backend',
    tag: 'root',
    public: true,
    responses: {
      200: [ServerStatusResponse, 'Success'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async ping(req: Request, res: Response<ServerStatusResponse>): Promise<void> {
    this.logger.trace('root.ping');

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

  @Operation({
    method: 'get',
    path: '/ready',
    operationId: 'ready',
    summary: 'Check whether the backend can handle requests',
    tag: 'root',
    public: true,
    responses: {
      200: [ReadinessResponse, 'The database and Redis are reachable'],
      503: [ReadinessResponse, 'The database or Redis is unreachable'],
    },
  })
  public async ready(req: Request, res: Response<ReadinessResponse>): Promise<void> {
    this.logger.trace('root.ready', { ip: req.ip });

    const readiness = await HealthService.getReadiness(this.redisConnection);
    if (!readiness.ready) {
      this.logger.warn('root.ready.not_ready', { database: readiness.database, redis: readiness.redis });
    }
    res.status(readiness.ready ? 200 : 503).json(readiness as ReadinessResponse);
  }

  @Operation({
    method: 'get',
    path: '/terms-of-service/latest',
    operationId: 'getLatestTermsOfService',
    summary: 'Get the latest terms of service version',
    tag: 'termsOfService',
    public: true,
    responses: {
      200: [TermsOfServiceResponse, 'The requested terms of service version'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getLatestTOS(req: Request, res: Response<TermsOfServiceResponse>): Promise<void> {
    try {
      const tos = await TermsOfServiceService.getLatestTermsOfService();
      res.json(TermsOfServiceService.asTermsOfServiceResponse(tos));
    } catch (error) {
      this.logger.error('terms_of_service.get_latest.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
