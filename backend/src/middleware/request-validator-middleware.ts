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
 * This is the module page of the request-validator-middleware.
 *
 * @module internal/middleware
 */

import { NextFunction, RequestHandler, Response } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { RequestWithToken } from './token-middleware';
import { BodyValidator } from '../controller/policy';
import { sendValidationError } from '../controller/response/validation-response';
import { ConfigurationError } from '../errors';

/**
 * This class is responsible for:
 * - validating request models as middleware.
 */
export default class RequestValidatorMiddleware {
  /**
   * A reference to the Swagger specification that needs to be validated against.
   */
  private readonly specification: SwaggerSpecification;

  /**
   * The name of the Swagger model that needs to be validated against.
   */
  private readonly validator: BodyValidator;

  /**
   * Creates a new request model validator middleware instance.
   * @param specification - the swagger specification.
   * @param validator - the validator properties.
   */
  public constructor(specification: SwaggerSpecification, validator: BodyValidator) {
    this.specification = specification;
    this.validator = validator;

    // Edge case if there are no models.
    if (!specification.components?.schemas) throw new ConfigurationError(`Model '${validator.modelName}' not defined.`);

    if (!specification.components.schemas[validator.modelName]) {
      throw new ConfigurationError(`Model '${validator.modelName}' not defined.`);
    }
  }

  /**
   * Middleware handler for validating request models.
   * Synchronous on purpose: Express 4 does not catch rejected promises, so any
   * unexpected error is passed to `next` instead.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param next - the express next function to continue processing of the request.
   */
  public handle(req: RequestWithToken, res: Response, next: NextFunction): void {
    let result: ReturnType<SwaggerSpecification['validateModel']>;
    try {
      result = this.specification.validateModel(
        this.validator.modelName,
        req.body,
        this.validator.allowBlankTarget,
        !this.validator.allowExtraProperties,
      );
    } catch (error) {
      next(error);
      return;
    }

    if (result.valid) {
      next();
      return;
    }

    sendValidationError(res, result.GetErrorMessages());
  }

  /**
   * @returns a middleware handler to be used by express.
   */
  public getMiddleware(): RequestHandler {
    return this.handle.bind(this);
  }
}
