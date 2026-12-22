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
 * This is the module page of sync-controller.
 *
 * @module internal/controllers
 */

import log4js from 'log4js';
import { Response } from 'express';
import { RequestWithToken } from '../middleware/token-middleware';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import User from '../entity/user/user';
import UserSyncServiceFactory, { UserSyncServiceType } from '../service/sync/user/user-sync-service-factory';
import UserSyncManager from '../service/sync/user/user-sync-manager';
import { InternalServerErrorResponse, SyncErrorResponse, SyncUnavailableErrorResponse, sendError } from './response/error-response';
import { UserSyncResponse, UserSyncResultUser } from './response/sync-response';
import { SyncResults } from '../service/sync/sync-manager';

/**
 * Sync controller for handling user synchronization operations.
 * Provides endpoints for dry-run sync operations to preview changes without applying them.
 */
export default class SyncController extends BaseController {
  /**
   * Reference to the logger instance.
   */
  private logger: log4js.Logger = log4js.getLogger('SyncController');

  /**
   * Creates a new sync controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/users': {
        GET: {
          policy: async (req) => this.roleManager.can(
            req.token.roles, 'update', 'all', 'User', ['*'],
          ),
          handler: this.getUserSyncResults.bind(this),
        },
      },
    };
  }

  /**
   * GET /sync/users
   * @summary Get dry-run sync results for users
   * @description Performs a dry-run synchronization of users using the specified services.
   * This endpoint always performs a dry-run and does not apply any actual database changes.
   * @operationId getUserSyncResults
   * @tags sync - Operations of the sync controller
   * @security JWT
   * @param {Array<string>} service.query - enum:LDAP,GEWISDB - Array of sync services to use. Values are matched case-insensitively. If not provided, all available services will be used.
   * @return {UserSyncResponse} 200 - Dry-run sync results
   * @return {SyncErrorResponse} 400 - Bad request (invalid service parameters)
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`)
   * @return {SyncForbiddenErrorResponse} 403 - Access denied (`TOS_NOT_ACCEPTED`, `LESSER_TOKEN_FORBIDDEN`, `INSUFFICIENT_PERMISSIONS`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {SyncUnavailableErrorResponse} 503 - Maintenance mode (`MAINTENANCE_MODE`) or sync source unavailable (`SYNC_SOURCE_UNAVAILABLE`)
   */
  public async getUserSyncResults(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('sync.dry_run');

    try {
      // Parse and validate service filter from query parameters
      const serviceFilter: UserSyncServiceType[] = [];
      if (req.query.service !== undefined) {
        const services = Array.isArray(req.query.service) ? req.query.service : [req.query.service];
        for (const rawService of services) {
          if (typeof rawService !== 'string' || rawService.trim() === '') {
            sendError<SyncErrorResponse>(res, 400, 'INVALID_SERVICE', 'Invalid service: ' + String(rawService) + '.');
            return;
          }

          const service = rawService.toLowerCase();
          let serviceType: UserSyncServiceType;
          if (service === 'ldap') {
            serviceType = UserSyncServiceType.LDAP;
          } else if (service === 'gewisdb') {
            serviceType = UserSyncServiceType.GEWISDB;
          } else {
            sendError<SyncErrorResponse>(res, 400, 'INVALID_SERVICE', 'Invalid service: ' + rawService + '.');
            return;
          }

          if (!serviceFilter.includes(serviceType)) {
            serviceFilter.push(serviceType);
          }
        }
      }

      const syncServiceFactory = new UserSyncServiceFactory();
      const syncServices = syncServiceFactory.createSyncServices({
        roleManager: this.roleManager,
        serviceFilter: serviceFilter.length > 0 ? serviceFilter : undefined,
      });

      if (syncServices.length === 0) {
        sendError<SyncErrorResponse>(res, 400, 'NO_SYNC_SERVICES', 'No sync services are available. Check environment configuration.');
        return;
      }

      // Create sync manager and run dry-run
      const syncManager = new UserSyncManager(syncServices);
      let results: SyncResults<User>;
      try {
        results = await syncManager.runDry();
      } catch (error) {
        this.logger.error('sync.dry_run.source_unavailable', error);
        const message = error instanceof Error && error.message
          ? error.message
          : 'A sync source is unavailable.';
        sendError<SyncUnavailableErrorResponse>(res, 503, 'SYNC_SOURCE_UNAVAILABLE', message);
        return;
      }

      const toView = (user: User): UserSyncResultUser => ({
        id: user.id,
        firstName: user.firstName,
        lastName: user.lastName,
        type: user.type,
      });

      const response: UserSyncResponse = {
        users: {
          passed: results.passed.map(toView),
          failed: results.failed.map(toView),
          skipped: results.skipped.map(toView),
        },
      };

      this.logger.info('sync.dry_run.finished', { passed: results.passed.length, failed: results.failed.length, skipped: results.skipped.length });
      res.status(200).json(response);

    } catch (error) {
      this.logger.error('sync.dry_run.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error during sync operation.');
    }
  }
}
