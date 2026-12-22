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
import { RequestWithToken } from './token-middleware';
import { BodyValidator } from '../controller/policy';
import { sendValidationError } from '../controller/response/validation-response';
import { validationErrors } from '../openapi/validation';

/**
 * This class is responsible for:
 * - validating request bodies as middleware.
 */
export default class RequestValidatorMiddleware {
  private readonly validator: BodyValidator;

  /**
   * Creates a new request body validator middleware instance.
   * @param validator - the schema and options to validate request bodies with.
   */
  public constructor(validator: BodyValidator) {
    this.validator = validator;
  }

  /**
   * Middleware handler for validating request bodies.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param next - the express next function to continue processing of the request.
   */
  public handle(req: RequestWithToken, res: Response, next: NextFunction): void {
    const errors = validationErrors(this.validator.schema, req.body, this.validator);
    if (errors.length > 0) {
      sendValidationError(res, errors);
      return;
    }
    next();
  }

  /**
   * @returns a middleware handler to be used by express.
   */
  public getMiddleware(): RequestHandler {
    return this.handle.bind(this);
  }
}
