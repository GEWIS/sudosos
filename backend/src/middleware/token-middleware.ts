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
 * @module internal/middleware
 */

import { randomUUID } from 'node:crypto';
import { NextFunction, RequestHandler, Response } from 'express';
import TokenHandler from '../authentication/token-handler';
import JsonWebToken from '../authentication/json-web-token';
import { RequestWithRawBody } from '../helpers/raw-body';
import { setRequestActor } from '../helpers/request-context';
import User, { UserType } from '../entity/user/user';
import Role from '../entity/rbac/role';
import { In } from 'typeorm';
import { getConfiguredLogger } from '../helpers/logging';
import {
  InternalServerErrorResponse,
  sendError,
  TokenErrorResponse,
} from '../controller/response/error-response';
import PointOfSaleService from '../service/point-of-sale-service';
import ApiKeyService from '../service/api-key-service';
import { API_KEY_SECRET_PREFIX } from '../entity/api-key';

export interface MiddlewareOptions {
  tokenHandler: TokenHandler;
  /**
   * The factor of the configured expiry of the token handler at which the token will be refreshed.
   * Set to `0.0` for refreshing on every request. Setting to `1.0` or higher will prevent
   * refreshing, as tokens will expire before a possible refresh.
   */
  refreshFactor: number;
  /**
   * Checks whether the user with the given id has been soft-deleted. Tokens of deleted users
   * are rejected, so deleting a user also revokes their existing tokens.
   * Defaults to a database lookup, which also matches inactive local admins.
   */
  isUserDeleted?: (userId: number) => Promise<boolean>;
  /**
   * Checks whether a token has been revoked by unpairing its point of sale.
   * Defaults to `PointOfSaleService.isTokenRevoked`, which only queries the
   * database for tokens of a `POINT_OF_SALE` user or lesser tokens with `posId`.
   */
  isTokenRevoked?: (token: JsonWebToken) => Promise<boolean>;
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
  token: JsonWebToken;
}

/**
 * Parses and validates JWT tokens from the request Authorization header, rejects tokens of
 * deleted users and tokens revoked by unpairing their point of sale, and refreshes tokens
 * for sliding expiration. Also accepts API keys, which are never exchanged for a JWT.
 */
export default class TokenMiddleware {
  private readonly options: MiddlewareOptions;

  private readonly logger = getConfiguredLogger('TokenMiddleware');

  public constructor(options: MiddlewareOptions) {
    this.options = {
      ...options,
      isUserDeleted: options.isUserDeleted ?? ((userId) => User.exists({
        where: [
          { id: userId, deleted: true },
          { id: userId, active: false, type: UserType.LOCAL_ADMIN },
        ],
      })),
      isTokenRevoked: options.isTokenRevoked ?? ((token) => new PointOfSaleService().isTokenRevoked(token)),
      resolveRoleNames: options.resolveRoleNames ?? (async (roleIds) => {
        if (roleIds.length === 0) return [];
        const roles = await Role.find({ where: { id: In(roleIds) }, select: { id: true, name: true } });
        return roles.map((r) => r.name);
      }),
    };
  }

  /**
   * Parses and validates the JWT token or API key of the request. Any unexpected error is passed to
   * `next` instead of leaving the request hanging.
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
   */
  private async authenticate(req: RequestWithToken, res: Response, next: NextFunction): Promise<void> {
    let tokenString = req.headers.authorization;
    if (!tokenString || !tokenString.startsWith('Bearer ')) {
      sendError<TokenErrorResponse>(res, 401, 'MISSING_TOKEN', 'No token in Authorization header.');
      return;
    }

    tokenString = tokenString.slice('Bearer '.length);
    if (tokenString.startsWith(API_KEY_SECRET_PREFIX)) {
      if (await this.authenticateApiKey(req, res, tokenString)) next();
      return;
    }

    try {
      req.token = await this.options.tokenHandler.verifyToken(tokenString);
    } catch {
      sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
      return;
    }

    if (!await this.ensureUserActive(req, res)) return;
    if (!await this.ensureTokenNotRevoked(req, res)) return;
    setRequestActor(req.token.user.id);

    if (!await this.resolveTokenRoles(req, res)) return;
    if (!await this.refreshTokenIfNeeded(req, res, tokenString)) return;

    next();
  }

  /**
   * Fills the token of the request for an API key.
   * @returns whether the request may continue. If not, the error response is already sent.
   */
  private async authenticateApiKey(req: RequestWithToken, res: Response, secret: string): Promise<boolean> {
    const result = await new ApiKeyService().authenticate(secret);
    if (result.status === 'EXPIRED') {
      sendError<TokenErrorResponse>(res, 401, 'API_KEY_EXPIRED', 'This API key has expired.');
      return false;
    }
    if (result.status === 'INVALID') {
      sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
      return false;
    }
    req.token = result.token;
    setRequestActor(req.token.user.id);
    return true;
  }

  /**
   * Rejects the token of a deleted user.
   * @returns whether the request may continue. If not, the error response is already sent.
   */
  private async ensureUserActive(req: RequestWithToken, res: Response): Promise<boolean> {
    let deleted: boolean;
    try {
      deleted = await this.options.isUserDeleted(req.token.user.id);
    } catch (error) {
      this.logger.error('token.check_deleted.failed', { userId: req.token.user.id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      return false;
    }
    if (deleted) {
      sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
      return false;
    }
    return true;
  }

  /**
   * Rejects a token whose point of sale was unpaired.
   * @returns whether the request may continue. If not, the error response is already sent.
   */
  private async ensureTokenNotRevoked(req: RequestWithToken, res: Response): Promise<boolean> {
    let revoked: boolean;
    try {
      revoked = await this.options.isTokenRevoked(req.token);
    } catch (error) {
      this.logger.error('token.check_revoked.failed', { userId: req.token.user.id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      return false;
    }
    if (revoked) {
      sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
      return false;
    }
    return true;
  }

  /**
   * Permission checks match roles by name. Resolve the names from the role ids
   * in the token, so a deleted role stops counting at once and a role that
   * reuses its name does not inherit the token.
   * @returns whether the request may continue. If not, the error response is already sent.
   */
  private async resolveTokenRoles(req: RequestWithToken, res: Response): Promise<boolean> {
    if (!Array.isArray(req.token.roleIds)) return true;
    try {
      req.token = { ...req.token, roles: await this.options.resolveRoleNames(req.token.roleIds) };
      return true;
    } catch (error) {
      this.logger.error('token.resolve_roles.failed', { userId: req.token.user.id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      return false;
    }
  }

  /**
   * Sends a refreshed token in the `Set-Authorization` header once the token is past its
   * refresh threshold.
   * @returns whether the request may continue. If not, the error response is already sent.
   */
  private async refreshTokenIfNeeded(req: RequestWithToken, res: Response, tokenString: string): Promise<boolean> {
    // There is no need to check if now is after the expiry, as verification would've failed.
    const now = Math.round(new Date().getTime() / 1000);
    const { expiry } = this.options.tokenHandler.getOptions();
    const refreshAfter = req.token.exp - expiry * (1.0 - this.options.refreshFactor);
    if (now < refreshAfter) return true;

    let resolvedPayload: JsonWebToken | undefined;
    if (this.options.resolveRefreshPayload) {
      let refreshed: JsonWebToken | null;
      try {
        refreshed = await this.options.resolveRefreshPayload(req.token);
      } catch (error) {
        this.logger.error('token.refresh_claims.failed', { userId: req.token.user.id }, error);
        sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
        return false;
      }
      if (refreshed === null) {
        sendError<TokenErrorResponse>(res, 401, 'INVALID_TOKEN', 'Invalid token supplied.');
        return false;
      }
      resolvedPayload = refreshed;
    }

    let newToken: string;
    try {
      newToken = await this.options.tokenHandler.refreshToken(tokenString, randomUUID(), resolvedPayload);
    } catch (error) {
      this.logger.error('token.refresh.failed', { userId: req.token.user.id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      return false;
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
    return true;
  }

  public getMiddleware(): RequestHandler {
    return this.handle.bind(this);
  }
}
