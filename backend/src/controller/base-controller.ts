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
 * This is the module page of base-controller.
 *
 * @module internal/controllers
 */

import express, { Router, RequestHandler } from 'express';
import { Logger } from 'log4js';
import { SwaggerSpecification } from 'swagger-model-validator';
import Policy, { MethodPolicy } from './policy';
import PolicyMiddleware from '../middleware/policy-middleware';
import RequestValidatorMiddleware from '../middleware/request-validator-middleware';
import AsyncValidatorMiddleware from '../middleware/async-validator-middleware';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import RoleManager from '../rbac/role-manager';
import RestrictionMiddleware from '../middleware/restriction-middleware';
import { MethodNotAllowedErrorResponse, sendError } from './response/error-response';
import { applyConfiguredLogLevel } from '../helpers/logging';

/**
 * Compiles a policy route into a route Express 5 accepts.
 *
 * Policy routes may constrain a parameter to digits with the `:name(\d+)`
 * notation, e.g. `'/:id(\d+)'`. Express 5's path-to-regexp no longer accepts
 * inline regular expressions, so a route containing such a constraint is
 * turned into an anchored, case-insensitive RegExp with named groups. Plain
 * parameters match a single path segment like `[^/]+`. Routes without a
 * constraint are returned unchanged and parsed by Express itself.
 * @param route - The policy route.
 * @param prefix - Whether the route is used as a `router.use` prefix, which
 * may end at a segment boundary instead of at the end of the path.
 */
function compileRoute(route: string, prefix: boolean): string | RegExp {
  if (!route.includes('(\\d+)')) return route;

  const pattern = route.split('/').map((segment, index) => {
    if (index === 0) return segment;
    const constrained = /^:(\w+)\(\\d\+\)$/.exec(segment);
    if (constrained) return `(?<${constrained[1]}>\\d+)`;
    const parameter = /^:(\w+)$/.exec(segment);
    if (parameter) return `(?<${parameter[1]}>[^/]+)`;
    return segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }).join('/');

  const suffix = prefix ? '(?=/|$)' : '$';
  return new RegExp(`^${pattern}${suffix}`, 'i');
}

/**
 * This interface is a wrapper around all the parameters of the BaseController,
 * such that changes are easily reflected in all other controllers.
 */
export interface BaseControllerOptions {
  specification: SwaggerSpecification,
  roleManager: RoleManager,
}

/**
 * The BaseController class is responsible for:
 * - Storing route definitions.
 * - Generating router objects based on the policy.
 */
export default abstract class BaseController {
  /**
   * The express router used by this controller.
   */
  private router: Router;

  /**
   * A reference to the swagger specification passed in the base controller options.
   */
  public specification: SwaggerSpecification;

  /**
   * A reference to the role manager passed in the base controller options.
   */
  protected roleManager: RoleManager;

  /**
   * Defines a new route on the router. Private helper function to reduce code duplication.
   * @param spec - The API specification that request bodies are validated against.
   * @param route - The route string, or its compiled RegExp.
   * @param methodPolicy - The policy which should be added to the router.
   * @param callback - The addition function of the appropiate method of the router.
   */
  private static defineRoute(
    spec: SwaggerSpecification,
    route: string | RegExp,
    methodPolicy: MethodPolicy,
    callback: (route: string | RegExp, ...handler: RequestHandler[]) => void,
  ) {
    const handlers: RequestHandler[] = [];
    // Restrictions only read the token and path params, so they run first: callers that are
    // restricted (or hit maintenance mode) get a 403/503 instead of a body validation error.
    handlers.push(new RestrictionMiddleware(() => methodPolicy.restrictions || {}).getMiddleware());
    // Policies may read the body, so they run after the structural body validation.
    if (methodPolicy.body) {
      const validator = new RequestValidatorMiddleware(spec, methodPolicy.body);
      handlers.push(validator.getMiddleware());
    }
    handlers.push(new PolicyMiddleware(methodPolicy.policy).getMiddleware());
    if (methodPolicy.body) {
      handlers.push(new AsyncValidatorMiddleware(globalAsyncValidatorRegistry, methodPolicy.body).getMiddleware());
    }
    handlers.push(methodPolicy.handler);
    callback(
      route,
      ...handlers,
    );
  }

  /**
   * Creates a new controller instance, and generates the router based on its defined policy.
   * @param options - The options from which to extract parameters.
   */
  public constructor(options: BaseControllerOptions) {
    this.router = express.Router({ strict: true });
    this.specification = options.specification;
    this.roleManager = options.roleManager;

    const spec = options.specification;

    // Generate routes based on the policy
    const policy = this.getPolicy();
    Object.keys(policy).forEach((route: string) => {
      const routePolicy = policy[route];
      const compiled = compileRoute(route, false);
      const bind = (f: Function) => f.bind(this.router);
      if (routePolicy.GET) {
        BaseController.defineRoute(spec, compiled, routePolicy.GET, bind(this.router.get));
      }
      if (routePolicy.POST) {
        BaseController.defineRoute(spec, compiled, routePolicy.POST, bind(this.router.post));
      }
      if (routePolicy.PATCH) {
        BaseController.defineRoute(spec, compiled, routePolicy.PATCH, bind(this.router.patch));
      }
      if (routePolicy.DELETE) {
        BaseController.defineRoute(spec, compiled, routePolicy.DELETE, bind(this.router.delete));
      }
      if (routePolicy.PUT) {
        BaseController.defineRoute(spec, compiled, routePolicy.PUT, bind(this.router.put));
      }
    });

    // If the request is not handled by the above handlers, the method is not supported.
    Object.keys(policy).forEach((route: string) => {
      this.router.use(compileRoute(route, true), (_req, res) => sendError<MethodNotAllowedErrorResponse>(res, 405, 'METHOD_NOT_ALLOWED', 'Method not allowed.'));
    });
  }

  /**
   * Gets the policy defined by child classes. This policy includes all routes that the controller
   * accepts, the authorization middleware, and the final handler function for every route.
   * @returns The policy of this controller.
   */
  public abstract getPolicy(): Policy;

  /**
   * @returns the router used by this controller.
   */
  public getRouter(): Router {
    return this.router;
  }

  protected configureLogger(logger: Logger): void {
    applyConfiguredLogLevel(logger);
  }
}
