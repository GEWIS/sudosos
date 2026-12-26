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
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import ServiceMessageRequest from './request/service-message-request';
import serviceMessageRequestSpec from './request/validators/service-message-request-spec';
import ServiceMessageService from '../service/service-message-service';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { InvalidInputError, NotFoundError } from '../errors';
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
    globalAsyncValidatorRegistry.register('ServiceMessageRequest', serviceMessageRequestSpec);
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
          body: { modelName: 'ServiceMessageRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'ServiceMessage', ['*']),
          handler: this.createServiceMessage.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
      '/:id(\\d+)': {
        PUT: {
          body: { modelName: 'ServiceMessageRequest' },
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
   * @summary Returns service messages, newest first
   * @operationId getAllServiceMessages
   * @tags serviceMessages - Operations of the service message controller
   * @security JWT
   * @param {integer} take.query - How many service messages the endpoint should return
   * @param {integer} skip.query - How many service messages should be skipped (for pagination)
   * @return {PaginatedServiceMessageResponse} 200 - Service messages, including expired ones, newest first
   * @return {ServiceMessageErrorResponse} 400 - Invalid pagination parameter (`INVALID_FILTER`)
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`)
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllServiceMessages(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('service_message.list');

    let take: number;
    let skip: number;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<ServiceMessageErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [serviceMessages, count] = await new ServiceMessageService().getServiceMessages({ take, skip });
      res.json(toResponse(
        serviceMessages.map(ServiceMessageService.asServiceMessageResponse),
        count,
        { take, skip },
      ));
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
   * @return {ValidationResponse|ServiceMessageErrorResponse} 400 - Validation error (`VALIDATION_ERROR`, `INVALID_SERVICE_MESSAGE`)
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`)
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)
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
   * @return {ValidationResponse|ServiceMessageErrorResponse} 400 - Validation error (`VALIDATION_ERROR`, `INVALID_SERVICE_MESSAGE`)
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`)
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)
   * @return {ServiceMessageErrorResponse} 404 - Service message not found (`SERVICE_MESSAGE_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateServiceMessage(req: RequestWithToken, res: Response): Promise<void> {
    const id = Number.parseInt(req.params.id, 10);
    const body = req.body as ServiceMessageRequest;
    this.logger.trace('service_message.update', { id });

    try {
      const serviceMessage = await new ServiceMessageService().updateServiceMessage(id, body, req.token.user);
      res.status(200).json(ServiceMessageService.asServiceMessageResponse(serviceMessage));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<ServiceMessageErrorResponse>(res, 404, 'SERVICE_MESSAGE_NOT_FOUND', error.message);
        return;
      }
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
   * @return {TokenErrorResponse} 401 - Authentication required (`MISSING_TOKEN`, `INVALID_TOKEN`)
   * @return {PolicyErrorResponse} 403 - Insufficient permissions (`INSUFFICIENT_PERMISSIONS`)
   * @return {ServiceMessageErrorResponse} 404 - Service message not found (`SERVICE_MESSAGE_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async deleteServiceMessage(req: RequestWithToken, res: Response): Promise<void> {
    const id = Number.parseInt(req.params.id, 10);
    this.logger.trace('service_message.delete', { id });

    try {
      await new ServiceMessageService().deleteServiceMessage(id, req.token.user);
      res.status(204).send();
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<ServiceMessageErrorResponse>(res, 404, 'SERVICE_MESSAGE_NOT_FOUND', error.message);
        return;
      }
      this.logger.error('service_message.delete.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
