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
 * @module service-messages
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ServiceMessageRequest from './request/service-message-request';
import ServiceMessageService from '../service/service-message-service';
import { InvalidInputError } from '../errors';
import {
  InternalServerErrorResponse,
  ServiceMessageErrorResponse,
  sendError,
} from './response/error-response';

export default class ServiceMessageController extends BaseController {
  private logger: Logger = log4js.getLogger('ServiceMessageController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'ServiceMessage', ['*']),
          handler: this.getAllServiceMessages.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'ServiceMessage', ['*']),
          handler: this.createServiceMessage.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
      '/:id(\\d+)': {
        PUT: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'ServiceMessage', ['*']),
          handler: this.updateServiceMessage.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'ServiceMessage', ['*']),
          handler: this.deleteServiceMessage.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
    };
  }

  /**
   * GET /service-messages
   * @summary Returns all service messages, newest first
   * @operationId getAllServiceMessages
   * @tags serviceMessages - Operations of the service message controller
   * @security JWT
   * @return {Array<ServiceMessageResponse>} 200 - All service messages, including expired ones, newest first
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllServiceMessages(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('service_message.list');

    try {
      const serviceMessages = await new ServiceMessageService().getServiceMessages();
      res.json(serviceMessages.map(ServiceMessageService.asServiceMessageResponse));
    } catch (error) {
      this.logger.error('service_message.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /service-messages
   * @summary Create a service message
   * @operationId createServiceMessage
   * @tags serviceMessages - Operations of the service message controller
   * @security JWT
   * @param {ServiceMessageRequest} request.body.required - The service message to create
   * @return {ServiceMessageResponse} 201 - The created service message
   * @return {ServiceMessageErrorResponse} 400 - Validation error (`INVALID_SERVICE_MESSAGE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createServiceMessage(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as ServiceMessageRequest;
    this.logger.trace('service_message.create');

    try {
      const serviceMessage = await new ServiceMessageService().createServiceMessage(body, req.token.user);
      res.status(201).json(ServiceMessageService.asServiceMessageResponse(serviceMessage));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendError<ServiceMessageErrorResponse>(res, 400, 'INVALID_SERVICE_MESSAGE', error.message);
        return;
      }
      this.logger.error('service_message.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /service-messages/{id}
   * @summary Replace all editable fields of a service message
   * @operationId updateServiceMessage
   * @tags serviceMessages - Operations of the service message controller
   * @security JWT
   * @param {integer} id.path.required - The id of the service message
   * @param {ServiceMessageRequest} request.body.required - The replacement fields
   * @return {ServiceMessageResponse} 200 - The updated service message
   * @return {ServiceMessageErrorResponse} 400 - Validation error (`INVALID_SERVICE_MESSAGE`)
   * @return {ServiceMessageErrorResponse} 404 - Service message not found (`SERVICE_MESSAGE_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateServiceMessage(req: RequestWithToken, res: Response): Promise<void> {
    const id = Number.parseInt(req.params.id, 10);
    const body = req.body as ServiceMessageRequest;
    this.logger.trace('service_message.update', { id });

    try {
      const serviceMessage = await new ServiceMessageService().updateServiceMessage(id, body, req.token.user);
      if (!serviceMessage) {
        sendError<ServiceMessageErrorResponse>(res, 404, 'SERVICE_MESSAGE_NOT_FOUND', 'Service message not found.');
        return;
      }
      res.status(200).json(ServiceMessageService.asServiceMessageResponse(serviceMessage));
    } catch (error) {
      if (error instanceof InvalidInputError) {
        sendError<ServiceMessageErrorResponse>(res, 400, 'INVALID_SERVICE_MESSAGE', error.message);
        return;
      }
      this.logger.error('service_message.update.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * DELETE /service-messages/{id}
   * @summary Delete a service message
   * @operationId deleteServiceMessage
   * @tags serviceMessages - Operations of the service message controller
   * @security JWT
   * @param {integer} id.path.required - The id of the service message
   * @return 204 - Success
   * @return {ServiceMessageErrorResponse} 404 - Service message not found (`SERVICE_MESSAGE_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteServiceMessage(req: RequestWithToken, res: Response): Promise<void> {
    const id = Number.parseInt(req.params.id, 10);
    this.logger.trace('service_message.delete', { id });

    try {
      const deleted = await new ServiceMessageService().deleteServiceMessage(id, req.token.user);
      if (!deleted) {
        sendError<ServiceMessageErrorResponse>(res, 404, 'SERVICE_MESSAGE_NOT_FOUND', 'Service message not found.');
        return;
      }
      res.status(204).send();
    } catch (error) {
      this.logger.error('service_message.delete.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
