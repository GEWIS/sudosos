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
 * @module internal/controller
 */

import { RequestHandler } from 'express';
import { RequestWithToken } from '../middleware/token-middleware';
import { TokenRestrictions } from '../middleware/restriction-middleware';

export type Method = 'POST' | 'GET' | 'PATCH' | 'DELETE' | 'PUT';

/**
 * Swagger model validation performed on the HTTP request body.
 */
export interface BodyValidator {
  modelName: string,
  /**
   * Whether or not an empty body should pass the validation.
   */
  allowBlankTarget?: boolean,
  /**
   * Whether or not properties not defined in the original model are allowed in the body.
   */
  allowExtraProperties?: boolean,
}

/**
 * Determines if the given request is allowed to execute the handler; returns `false` when it is
 * not. This policy is wrappable in a PolicyMiddleware.
 */
export interface PolicyImplementation {
  (req: RequestWithToken): Promise<boolean>;
}

export interface MethodPolicy {
  body?: BodyValidator,
  policy: PolicyImplementation,
  /**
   * Runs only when the policy passes.
   */
  handler: RequestHandler,
  /**
   * Extra restrictions for this endpoint put upon the token. Note that lesser
   * tokens (with a posId) are rejected unless the endpoint opts in via
   * `restrictions: { lesser: true }`; `own: true` additionally restricts
   * lesser tokens to the user in the `id` path parameter.
   */
  restrictions?: Partial<TokenRestrictions>,
}

export type RoutePolicy = {
  [method in Method]?: MethodPolicy;
};

export default interface Policy {
  [route: string]: RoutePolicy;
}
