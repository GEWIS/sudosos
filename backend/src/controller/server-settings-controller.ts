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
 * This is the module page of the server-settings-controller.
 *
 * @module internal/server-settings
 */

import BaseController, { BaseControllerOptions } from './base-controller';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ServerSettingsStore from '../server-settings/server-settings-store';
import WebSocketService from '../service/websocket-service';
import {
  InternalServerErrorResponse,
  sendError,
  PolicyErrorResponse,
  RestrictionErrorResponse,
  TokenErrorResponse,
} from './response/error-response';
import { asBoolean } from '../helpers/validators';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

const UpdateMaintenanceModeRequest = z.object({
  enabled: z.boolean().meta({ description: 'Whether maintenance mode should be enabled or disabled' }),
}).meta({ id: 'UpdateMaintenanceModeRequest' });
type UpdateMaintenanceModeRequest = z.infer<typeof UpdateMaintenanceModeRequest>;

const UpdateWrappedEnabledRequest = z.object({
  enabled: z.boolean().meta({ description: 'Whether wrapped is intended to be enabled' }),
}).meta({ id: 'UpdateWrappedEnabledRequest' });
type UpdateWrappedEnabledRequest = z.infer<typeof UpdateWrappedEnabledRequest>;

const WrappedEnabledResponse = z.object({
  enabled: z.boolean().meta({ description: 'Whether wrapped is intended to be enabled' }),
}).meta({ id: 'WrappedEnabledResponse' });
type WrappedEnabledResponse = z.infer<typeof WrappedEnabledResponse>;

export default class ServerSettingsController extends BaseController {
  private logger: Logger = log4js.getLogger('ServerSettingsController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  public getPolicy(): Policy {
    return {
      '/maintenance-mode': {
        PUT: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'Maintenance', ['*']),
          handler: this.setMaintenanceMode.bind(this),
          body: { schema: UpdateMaintenanceModeRequest },
          restrictions: { availableDuringMaintenance: true, acceptedTOS: false },
        },
      },
      '/wrapped-enabled': {
        GET: {
          policy: async () => true,
          handler: this.getWrappedEnabled.bind(this),
        },
        PUT: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'ServerSettings', ['wrappedEnabled']),
          handler: this.setWrappedEnabled.bind(this),
          body: { schema: UpdateWrappedEnabledRequest },
        },
      },
    };
  }

  @Operation({
    method: 'put',
    path: '/server-settings/maintenance-mode',
    operationId: 'setMaintenanceMode',
    summary: 'Enable/disable maintenance mode',
    tag: 'serverSettings',
    body: { schema: UpdateMaintenanceModeRequest },
    responses: {
      204: 'Success.',
      400: [ValidationResponse, 'Validation error.'],
      401: [TokenErrorResponse, 'Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`).'],
      403: [PolicyErrorResponse, 'Insufficient permissions (`INSUFFICIENT_PERMISSIONS`).'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
    },
  })
  public async setMaintenanceMode(req: RequestWithToken, res: Response<never>): Promise<void> {
    this.logger.trace('server_settings.update_maintenance_mode');

    try {
      const body = req.body as UpdateMaintenanceModeRequest;

      const store = ServerSettingsStore.getInstance();
      await store.setSetting('maintenanceMode', body.enabled);

      // Send websocket message to POS. The setting is already persisted, so a
      // broadcasting failure must not report the successful write as failed.
      try {
        WebSocketService.emitMaintenanceMode(body.enabled);
      } catch (error) {
        this.logger.error('server_settings.update_maintenance_mode.emit_failed', error);
      }

      res.status(204).send();
    } catch (error) {
      this.logger.error('server_settings.update_maintenance_mode.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/server-settings/wrapped-enabled',
    operationId: 'getWrappedEnabled',
    summary: 'Get the wrapped-enabled server setting',
    tag: 'serverSettings',
    responses: {
      200: [WrappedEnabledResponse, 'Success.'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
    },
  })
  public async getWrappedEnabled(req: RequestWithToken, res: Response<WrappedEnabledResponse>): Promise<void> {
    this.logger.trace('server_settings.get_wrapped_enabled');

    try {
      const store = ServerSettingsStore.getInstance();
      const enabled = await store.getSettingFromDatabase('wrappedEnabled');

      res.status(200).json({
        enabled,
      } as WrappedEnabledResponse);
    } catch (error) {
      this.logger.error('server_settings.get_wrapped_enabled.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'put',
    path: '/server-settings/wrapped-enabled',
    operationId: 'setWrappedEnabled',
    summary: 'Set the wrapped-enabled server setting',
    tag: 'serverSettings',
    body: { schema: UpdateWrappedEnabledRequest },
    responses: {
      204: 'Success.',
      400: [ValidationResponse, 'Validation error.'],
      401: [TokenErrorResponse, 'Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`).'],
      403: [PolicyErrorResponse, 'Insufficient permissions (`INSUFFICIENT_PERMISSIONS`).'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
      503: [RestrictionErrorResponse, 'Maintenance mode (`MAINTENANCE_MODE`).'],
    },
  })
  public async setWrappedEnabled(req: RequestWithToken, res: Response<never>): Promise<void> {
    this.logger.trace('server_settings.update_wrapped_enabled');

    try {
      const body = req.body as UpdateWrappedEnabledRequest;
      const enabled = asBoolean(body.enabled);

      const store = ServerSettingsStore.getInstance();
      await store.setSetting('wrappedEnabled', enabled);

      res.status(204).send();
    } catch (error) {
      this.logger.error('server_settings.update_wrapped_enabled.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
