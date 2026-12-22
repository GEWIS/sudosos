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
 * This is the module page of policy.
 *
 * @module internal/controller
 */

import { RequestHandler } from 'express';
import type { z } from 'zod';
import type { ValidationOptions } from '../openapi/validation';
import { RequestWithToken } from '../middleware/token-middleware';
import { TokenRestrictions } from '../middleware/restriction-middleware';

/**
 * A custom type defining all supported HTTP methods.
 */
export type Method = 'POST' | 'GET' | 'PATCH' | 'DELETE' | 'PUT';

/**
 * The BodyValidator interface represents the validation that is performed on the HTTP request body.
 */
export interface BodyValidator extends ValidationOptions {
  /**
   * The schema against which the body is validated.
   */
  schema: z.ZodType,
}

/**
 * The PolicyImplementation interface represents a function that determines if the given request
 * is allowed to execute the handler. If this is not allowed, the function must return false.
 * This policy is wrappable in a PolicyMiddleware.
 */
export interface PolicyImplementation {
  (req: RequestWithToken): Promise<boolean>;
}

/**
 * The MethodPolicy interface represents a single HTTP method of a route
 */
export interface MethodPolicy {
  /**
   * The body validator for this method.
   */
  body?: BodyValidator,
  /**
   * The policy which represents authorization for this method.
   */
  policy: PolicyImplementation,
  /**
   * The request handler to be executed if the policy passes.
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

/**
 * The RoutePolicy interface represents all route definitions of a router. These definitions include
 * the authorization middleware and handler function definitions.
 */
export type RoutePolicy = {
  /**
   * A mapping in the form: (method) => MethodPolicy
   */
  [method in Method]?: MethodPolicy;
};

/**
 * The Policy interface represents all route definitions of a router. These definitions include
 * the authorization middleware and handler function definitions.
 */
export default interface Policy {
  /**
   * A mapping in the form: (route) => RoutePolicy
   */
  [route: string]: RoutePolicy;
}
