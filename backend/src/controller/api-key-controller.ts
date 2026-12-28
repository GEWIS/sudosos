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
 * @module api-keys
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import ApiKeyService, { ApiKeyActor, ApiKeyWithSecret } from '../service/api-key-service';
import { CreateApiKeyRequest, RollApiKeyRequest, UpdateApiKeyRequest } from './request/api-key-request';
import { ApiKeyWithSecretResponse } from './response/api-key-response';
import {
  ApiKeyErrorResponse, apiKeyErrorStatus, InternalServerErrorResponse, sendError,
} from './response/error-response';
import { ApiKeyError } from '../errors';

/**
 * Manages {@link api-keys!ApiKey | API keys}. Requests made with an API key never reach this
 * controller, see `RefuseApiKeyMiddleware`.
 */
export default class ApiKeyController extends BaseController {
  private logger: Logger = log4js.getLogger('ApiKeyController');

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
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'ApiKey', ['*']),
          handler: this.getAllApiKeys.bind(this),
        },
        POST: {
          body: { modelName: 'CreateApiKeyRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'ApiKey', ['*']),
          handler: this.createApiKey.bind(this),
        },
      },
      '/scopes': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'ApiKey', ['*']),
          handler: this.getApiKeyScopes.bind(this),
        },
      },
      '/:id(\\d+)': {
        PATCH: {
          body: { modelName: 'UpdateApiKeyRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'ApiKey', ['*']),
          handler: this.updateApiKey.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'ApiKey', ['*']),
          handler: this.revokeApiKey.bind(this),
        },
      },
      '/:id(\\d+)/roll': {
        POST: {
          body: { modelName: 'RollApiKeyRequest' },
          policy: async (req) => this.roleManager.can(req.token.roles, 'update', 'all', 'ApiKey', ['*']),
          handler: this.rollApiKey.bind(this),
        },
      },
    };
  }

  private asActor(req: RequestWithToken): ApiKeyActor {
    return { user: req.token.user, roles: req.token.roles, roleManager: this.roleManager };
  }

  private static asApiKeyWithSecretResponse({ apiKey, secret }: ApiKeyWithSecret): ApiKeyWithSecretResponse {
    return { ...ApiKeyService.asApiKeyResponse(apiKey), secret };
  }

  private handleError(res: Response, error: unknown, logMessage: string, logContext: object = {}): void {
    if (error instanceof ApiKeyError) {
      sendError<ApiKeyErrorResponse>(res, apiKeyErrorStatus(error.code), error.code, error.message);
      return;
    }
    this.logger.error(logMessage, logContext, error);
    sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
  }

  /**
   * GET /api-keys
   * @summary Get every API key that is not revoked, including expired ones
   * @operationId getAllApiKeys
   * @tags apiKeys - Operations of the API key controller
   * @security JWT
   * @return {Array<ApiKeyResponse>} 200 - The API keys, sorted by name
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getAllApiKeys(_req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('api_key.list');

    try {
      const apiKeys = await new ApiKeyService().getApiKeys();
      res.json(apiKeys.map((apiKey) => ApiKeyService.asApiKeyResponse(apiKey)));
    } catch (error) {
      this.handleError(res, error, 'api_key.list.failed');
    }
  }

  /**
   * GET /api-keys/scopes
   * @summary Get every scope an API key may have. Creating a key also needs the scope yourself
   * @operationId getApiKeyScopes
   * @tags apiKeys - Operations of the API key controller
   * @security JWT
   * @return {Array<ApiKeyScopeOptionResponse>} 200 - The scopes, sorted by entity and action
   */
  public async getApiKeyScopes(_req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('api_key.list_scopes');
    res.json(ApiKeyService.asApiKeyScopeOptionResponses());
  }

  /**
   * POST /api-keys
   * @summary Create an API key. The response is the only one that holds its secret
   * @operationId createApiKey
   * @tags apiKeys - Operations of the API key controller
   * @security JWT
   * @param {CreateApiKeyRequest} request.body.required - The API key to create
   * @return {ApiKeyWithSecretResponse} 201 - The created API key with its secret
   * @return {ApiKeyErrorResponse} 400 - Validation error (`INVALID_API_KEY_NAME`, `INVALID_EXPIRY`, `SCOPE_NOT_ALLOWED`)
   * @return {ApiKeyErrorResponse} 403 - The requester does not have one of the scopes (`SCOPE_ESCALATION`)
   * @return {ApiKeyErrorResponse} 409 - Another API key has this name (`DUPLICATE_API_KEY_NAME`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async createApiKey(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('api_key.create');

    try {
      const created = await new ApiKeyService().createApiKey(req.body as CreateApiKeyRequest, this.asActor(req));
      res.status(201).json(ApiKeyController.asApiKeyWithSecretResponse(created));
    } catch (error) {
      this.handleError(res, error, 'api_key.create.failed');
    }
  }

  /**
   * PATCH /api-keys/{id}
   * @summary Change the name, expiry date or scopes of an API key. Applies to its next request
   * @operationId updateApiKey
   * @tags apiKeys - Operations of the API key controller
   * @security JWT
   * @param {integer} id.path.required - The id of the API key
   * @param {UpdateApiKeyRequest} request.body.required - The fields to change
   * @return {ApiKeyResponse} 200 - The changed API key
   * @return {ApiKeyErrorResponse} 400 - Validation error (`INVALID_API_KEY_NAME`, `INVALID_EXPIRY`, `SCOPE_NOT_ALLOWED`)
   * @return {ApiKeyErrorResponse} 403 - The requester does not have a scope that is added (`SCOPE_ESCALATION`)
   * @return {ApiKeyErrorResponse} 404 - The API key does not exist or is revoked (`API_KEY_NOT_FOUND`)
   * @return {ApiKeyErrorResponse} 409 - The name is taken, or the API key changed or expired (`DUPLICATE_API_KEY_NAME`, `API_KEY_CHANGED`, `API_KEY_EXPIRED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async updateApiKey(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('api_key.update', { id });

    try {
      const apiKey = await new ApiKeyService()
        .updateApiKey(Number(id), req.body as UpdateApiKeyRequest, this.asActor(req));
      res.json(ApiKeyService.asApiKeyResponse(apiKey));
    } catch (error) {
      this.handleError(res, error, 'api_key.update.failed', { id });
    }
  }

  /**
   * POST /api-keys/{id}/roll
   * @summary Replace the secret of an API key, also when it expired. The old secret stops working at once
   * @operationId rollApiKey
   * @tags apiKeys - Operations of the API key controller
   * @security JWT
   * @param {integer} id.path.required - The id of the API key
   * @param {RollApiKeyRequest} request.body.required - The new expiry date
   * @return {ApiKeyWithSecretResponse} 200 - The API key with its new secret
   * @return {ApiKeyErrorResponse} 400 - Validation error (`INVALID_EXPIRY`)
   * @return {ApiKeyErrorResponse} 403 - The requester does not have every scope of the API key (`SCOPE_ESCALATION`)
   * @return {ApiKeyErrorResponse} 404 - The API key does not exist or is revoked (`API_KEY_NOT_FOUND`)
   * @return {ApiKeyErrorResponse} 409 - The API key changed (`API_KEY_CHANGED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async rollApiKey(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('api_key.roll', { id });

    try {
      const rolled = await new ApiKeyService()
        .rollApiKey(Number(id), req.body as RollApiKeyRequest, this.asActor(req));
      res.json(ApiKeyController.asApiKeyWithSecretResponse(rolled));
    } catch (error) {
      this.handleError(res, error, 'api_key.roll.failed', { id });
    }
  }

  /**
   * DELETE /api-keys/{id}
   * @summary Revoke an API key. It stops working at once
   * @operationId revokeApiKey
   * @tags apiKeys - Operations of the API key controller
   * @security JWT
   * @param {integer} id.path.required - The id of the API key
   * @return 204 - Success
   * @return {ApiKeyErrorResponse} 404 - The API key does not exist or is already revoked (`API_KEY_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async revokeApiKey(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('api_key.revoke', { id });

    try {
      await new ApiKeyService().revokeApiKey(Number(id), req.token.user);
      res.status(204).send();
    } catch (error) {
      this.handleError(res, error, 'api_key.revoke.failed', { id });
    }
  }
}
