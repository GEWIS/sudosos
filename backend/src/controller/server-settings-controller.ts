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
 * @module internal/server-settings
 */

import BaseController, { BaseControllerOptions } from './base-controller';
import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ServerSettingsStore from '../server-settings/server-settings-store';
import WebSocketService from '../service/websocket-service';
import { InternalServerErrorResponse, ServerSettingsErrorResponse, sendError } from './response/error-response';
import { asBoolean } from '../helpers/validators';
import ProductCategoryService from '../service/product-category-service';
import { OpeningCategoriesResponse } from './response/server-settings-response';

const SERVICE_MESSAGE_MAX_LENGTH = 500;

/**
 * @typedef {object} UpdateMaintenanceModeRequest
 * @property {boolean} enabled.required - Whether maintenance mode should be enabled or disabled
 */
interface UpdateMaintenanceModeRequest {
  enabled: boolean;
}

/**
 * @typedef {object} UpdateWrappedEnabledRequest
 * @property {boolean} enabled.required - Whether wrapped is intended to be enabled
 */
interface UpdateWrappedEnabledRequest {
  enabled: boolean;
}

/**
 * @typedef {object} WrappedEnabledResponse
 * @property {boolean} enabled.required - Whether wrapped is intended to be enabled
 */
interface WrappedEnabledResponse {
  enabled: boolean;
}

/**
 * @typedef {object} UpdateServiceMessageRequest
 * @property {string} message.required - Warning to show to all users, at most 500 characters. Surrounding whitespace is removed; an empty message removes the warning
 */
interface UpdateServiceMessageRequest {
  message: string;
}

/**
 * @typedef {object} UpdateOpeningCategoriesRequest
 * @property {integer} beforeAlcoholTimeId.required - ID of the category to open on before alcohol time, or null to open on all products - json:{"nullable":true}
 * @property {integer} fromAlcoholTimeId.required - ID of the category to open on from alcohol time, or null to open on all products - json:{"nullable":true}
 */
interface UpdateOpeningCategoriesRequest {
  beforeAlcoholTimeId: number | null;
  fromAlcoholTimeId: number | null;
}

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
          body: { modelName: 'UpdateMaintenanceModeRequest' },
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
          body: { modelName: 'UpdateWrappedEnabledRequest' },
        },
      },
      '/service-message': {
        PUT: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'ServerSettings', ['serviceMessage']),
          handler: this.setServiceMessage.bind(this),
          body: { modelName: 'UpdateServiceMessageRequest' },
        },
      },
      '/opening-categories': {
        GET: {
          policy: async () => true,
          handler: this.getOpeningCategories.bind(this),
        },
        PUT: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'ServerSettings', ['openingCategories']),
          handler: this.setOpeningCategories.bind(this),
          body: { modelName: 'UpdateOpeningCategoriesRequest' },
        },
      },
    };
  }

  /**
   * PUT /server-settings/maintenance-mode
   * @summary Enable/disable maintenance mode
   * @operationId setMaintenanceMode
   * @tags serverSettings - Operations of the server settings controller
   * @security JWT
   * @param {UpdateMaintenanceModeRequest} request.body.required
   * @return 204 - Success.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`).
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async setMaintenanceMode(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('server_settings.update_maintenance_mode');

    try {
      const body = req.body as UpdateMaintenanceModeRequest;

      const store = ServerSettingsStore.getInstance();
      await store.updateSetting('maintenanceMode', body.enabled, req.token.user);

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

  /**
   * GET /server-settings/wrapped-enabled
   * @summary Get the wrapped-enabled server setting
   * @operationId getWrappedEnabled
   * @tags serverSettings - Operations of the server settings controller
   * @security JWT
   * @return {WrappedEnabledResponse} 200 - Success.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async getWrappedEnabled(req: RequestWithToken, res: Response): Promise<void> {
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

  /**
   * PUT /server-settings/wrapped-enabled
   * @summary Set the wrapped-enabled server setting
   * @operationId setWrappedEnabled
   * @tags serverSettings - Operations of the server settings controller
   * @security JWT
   * @param {UpdateWrappedEnabledRequest} request.body.required
   * @return 204 - Success.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`).
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   * @return {RestrictionErrorResponse} 503 - Maintenance mode (`MAINTENANCE_MODE`).
   */
  public async setWrappedEnabled(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('server_settings.update_wrapped_enabled');

    try {
      const body = req.body as UpdateWrappedEnabledRequest;
      const enabled = asBoolean(body.enabled);

      const store = ServerSettingsStore.getInstance();
      await store.updateSetting('wrappedEnabled', enabled, req.token.user);

      res.status(204).send();
    } catch (error) {
      this.logger.error('server_settings.update_wrapped_enabled.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /server-settings/service-message
   * @summary Set or clear the service message
   * @operationId setServiceMessage
   * @tags serverSettings - Operations of the server settings controller
   * @security JWT
   * @param {UpdateServiceMessageRequest} request.body.required
   * @return 204 - Success.
   * @return {ValidationResponse|ServerSettingsErrorResponse} 400 - Validation error (`INVALID_SERVICE_MESSAGE`).
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`).
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   * @return {RestrictionErrorResponse} 503 - Maintenance mode (`MAINTENANCE_MODE`).
   */
  public async setServiceMessage(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('server_settings.update_service_message');

    const message = (req.body as UpdateServiceMessageRequest).message.trim();
    if (message.length > SERVICE_MESSAGE_MAX_LENGTH) {
      sendError<ServerSettingsErrorResponse>(
        res, 400, 'INVALID_SERVICE_MESSAGE', `The service message can be at most ${SERVICE_MESSAGE_MAX_LENGTH} characters.`,
      );
      return;
    }

    try {
      await ServerSettingsStore.getInstance().updateSetting('serviceMessage', message, req.token.user);

      res.status(204).send();
    } catch (error) {
      this.logger.error('server_settings.update_service_message.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /server-settings/opening-categories
   * @summary Get the product categories every point of sale opens on
   * @operationId getOpeningCategories
   * @tags serverSettings - Operations of the server settings controller
   * @security JWT
   * @return {OpeningCategoriesResponse} 200 - Success.
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async getOpeningCategories(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('server_settings.get_opening_categories');

    try {
      const categories = await ServerSettingsStore.getInstance().getSettingFromDatabase('openingCategories');
      res.status(200).json(categories as OpeningCategoriesResponse);
    } catch (error) {
      this.logger.error('server_settings.get_opening_categories.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /server-settings/opening-categories
   * @summary Set the product categories every point of sale opens on
   * @operationId setOpeningCategories
   * @tags serverSettings - Operations of the server settings controller
   * @security JWT
   * @param {UpdateOpeningCategoriesRequest} request.body.required
   * @return 204 - Success.
   * @return {ValidationResponse|ServerSettingsErrorResponse} 400 - Validation error (`PRODUCT_CATEGORY_NOT_FOUND`).
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`).
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   * @return {RestrictionErrorResponse} 503 - Maintenance mode (`MAINTENANCE_MODE`).
   */
  public async setOpeningCategories(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('server_settings.update_opening_categories');

    try {
      const { beforeAlcoholTimeId, fromAlcoholTimeId } = req.body as UpdateOpeningCategoriesRequest;

      const service = new ProductCategoryService();
      for (const id of [beforeAlcoholTimeId, fromAlcoholTimeId]) {
        if (id !== null && !await service.getSingleProductCategory(id)) {
          sendError<ServerSettingsErrorResponse>(
            res, 400, 'PRODUCT_CATEGORY_NOT_FOUND', `Product category ${id} does not exist.`,
          );
          return;
        }
      }

      await ServerSettingsStore.getInstance()
        .updateSetting('openingCategories', { beforeAlcoholTimeId, fromAlcoholTimeId }, req.token.user);

      res.status(204).send();
    } catch (error) {
      this.logger.error('server_settings.update_opening_categories.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
