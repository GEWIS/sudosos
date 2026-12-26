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
 * This is the module page of the token-middleware.
 *
 * @module internal/middleware
 */

import { randomUUID } from 'node:crypto';
import log4js from 'log4js';
import { NextFunction, RequestHandler, Response } from 'express';
import TokenHandler from '../authentication/token-handler';
import JsonWebToken from '../authentication/json-web-token';
import { RequestWithRawBody } from '../helpers/raw-body';
import { setRequestActor } from '../helpers/request-context';
import User, { UserType } from '../entity/user/user';
import Role from '../entity/rbac/role';
import { In } from 'typeorm';
import { applyConfiguredLogLevel } from '../helpers/logging';
import {
  InternalServerErrorResponse,
  sendError,
  TokenErrorResponse,
} from '../controller/response/error-response';

/**
 * The configuration options for the token middleware.
 */
export interface MiddlewareOptions {
  /**
   * The token handler instance internally used by the middleware.
   */
  tokenHandler: TokenHandler;
  /**
   * The factor of the configured expiry of the token handler at which the token will be refreshed.
   * Set to `0.0` for refreshing on every request. Setting to `1.0` or higher will prevent
   * refeshing, as tokens will expire before a possible refresh.
   */
  refreshFactor: number;
  /**
   * Checks whether the user with the given id has been soft-deleted. Tokens of deleted users
   * are rejected, so deleting a user also revokes their existing tokens.
   * Defaults to a database lookup.
   */
  isUserDeleted?: (userId: number) => Promise<boolean>;
  /**
   * Re-derives JWT claims from the database when issuing a sliding refresh token.
   * Returning `null` rejects the request instead of issuing a refreshed token.
   */
  resolveRefreshPayload?: (token: JsonWebToken) => Promise<JsonWebToken | null>;
  /**
   * Returns the current names of the roles with the given ids, leaving out roles
   * that no longer exist. Used to resolve the roles of tokens that carry
   * {@link JsonWebToken.roleIds}. Defaults to a database lookup.
   */
  resolveRoleNames?: (roleIds: number[]) => Promise<string[]>;
}

/**
 * Extend the Express request interface with a token property, which will be filled by this
 * middleware.
 */
export interface RequestWithToken extends RequestWithRawBody {
  /**
   * The parsed JWT in the request header.
   */
  token: JsonWebToken;
}

/**
 * This class is responsible for:
 * - parsing JWT tokens in the request Authorization header.
 * - validating parsed JWT tokens.
 * - rejecting tokens of deleted users.
 * - refreshing the JWT tokens in the request header allowing sliding expiration.
 */
export default class TokenMiddleware {
  /**
   * A reference to the options to be used by this middleware instance.
   */
  private readonly options: MiddlewareOptions;

  private readonly logger = log4js.getLogger('TokenMiddleware');

  /**
   * Creates a new token middleware instance.
   * @param options - the options to be used by this middleware.
   */
  public constructor(options: MiddlewareOptions) {
    this.options = {
      ...options,
      isUserDeleted: options.isUserDeleted ?? ((userId) => User.exists({
        where: [
          { id: userId, deleted: true },
          { id: userId, active: false, type: UserType.LOCAL_ADMIN },
        ],
      })),
      resolveRoleNames: options.resolveRoleNames ?? (async (roleIds) => {
        if (roleIds.length === 0) return [];
        const roles = await Role.find({ where: { id: In(roleIds) }, select: { id: true, name: true } });
        return roles.map((r) => r.name);
      }),
    };
    applyConfiguredLogLevel(this.logger);
  }

  /**
   * Middleware handler for parsing and validating JWT tokens.
   * Express 4 does not catch rejected promises from async middleware, so any
   * unexpected error is passed to `next` instead of leaving the request hanging.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param next - the express next function to continue processing of the request.
   */
  public async handle(req: RequestWithToken, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.authenticate(req, res, next);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Parses, validates and (if needed) refreshes the JWT token of the request.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param next - the express next function to continue processing of the request.
   */
  private async authenticate(req: RequestWithToken, res: Response, next: NextFunction): Promise<void> {
    // Check that a token exist in the request headers.
    let tokenString = req.headers.authorization;
    if (!tokenString || !tokenString.startsWith('Bearer ')) {
      sendError<TokenErrorResponse>(res, 401, 'MISSING_TOKEN', 'No token in Authorization header.');
      return;
    }

    // Validate the request token.
    try {
      tokenString = tokenString.slice('Bearer '.length);
      req.token = await this.options.tokenHandler.verifyToken(tokenString);
    } catch {
      sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
      return;
    }
    let deleted: boolean;
    try {
      deleted = await this.options.isUserDeleted(req.token.user.id);
    } catch (error) {
      this.logger.error('token.check_deleted.failed', { userId: req.token.user.id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      return;
    }
    if (deleted) {
      sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
      return;
    }
    setRequestActor(req.token.user.id);

    // Permission checks match roles by name. Resolve the names from the role ids
    // in the token, so a deleted role stops counting at once and a role that
    // reuses its name does not inherit the token.
    if (Array.isArray(req.token.roleIds)) {
      try {
        req.token = { ...req.token, roles: await this.options.resolveRoleNames(req.token.roleIds) };
      } catch (error) {
        this.logger.error('token.resolve_roles.failed', { userId: req.token.user.id }, error);
        sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
        return;
      }
    }

    // Refresh the token if needed.
    // There is no need to check if now is after the expiry, as verification would've failed.
    const now = Math.round(new Date().getTime() / 1000);
    const { expiry } = this.options.tokenHandler.getOptions();
    const refreshAfter = req.token.exp - expiry * (1.0 - this.options.refreshFactor);
    if (now >= refreshAfter) {
      let resolvedPayload: JsonWebToken | undefined;
      if (this.options.resolveRefreshPayload) {
        let refreshed: JsonWebToken | null;
        try {
          refreshed = await this.options.resolveRefreshPayload(req.token);
        } catch (error) {
          this.logger.error('token.refresh_claims.failed', { userId: req.token.user.id }, error);
          sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
          return;
        }
        if (refreshed === null) {
          sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
          return;
        }
        resolvedPayload = refreshed;
      }
      let newToken: string;
      try {
        newToken = await this.options.tokenHandler.refreshToken(tokenString, randomUUID(), resolvedPayload);
      } catch (error) {
        this.logger.error('token.refresh.failed', { userId: req.token.user.id }, error);
        sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
        return;
      }
      if (resolvedPayload) {
        req.token = {
          ...resolvedPayload,
          iat: req.token.iat,
          exp: req.token.exp,
          nbf: req.token.nbf,
        };
      }
      res.header('Set-Authorization', newToken);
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
