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

import { v4 as uuid4 } from 'uuid';
import log4js from 'log4js';
import { RequestHandler, Response } from 'express';
import TokenHandler from '../authentication/token-handler';
import JsonWebToken from '../authentication/json-web-token';
import { RequestWithRawBody } from '../helpers/raw-body';
import { setRequestActor } from '../helpers/request-context';
import User, { UserType } from '../entity/user/user';
import { applyConfiguredLogLevel } from '../helpers/logging';
import { ErrorResponse, TokenErrorResponse } from '../controller/response/error-response';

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
   * Defaults to a database lookup that also checks `tokenVersion`.
   */
  isUserDeleted?: (userId: number) => Promise<boolean>;
  /**
   * Returns the current `tokenVersion` for the given user id, or `null` if the user
   * does not exist. Only needed when overriding `isUserDeleted` in tests.
   */
  getTokenVersion?: (userId: number) => Promise<number | null>;
  /**
   * Re-derives JWT claims from the database when issuing a sliding refresh token.
   * Returning `null` rejects the request instead of issuing a refreshed token.
   */
  resolveRefreshPayload?: (token: JsonWebToken) => Promise<JsonWebToken | null>;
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
    this.options = options;
    applyConfiguredLogLevel(this.logger);
  }

  private async isTokenRevoked(token: JsonWebToken): Promise<boolean> {
    const userId = token.user.id;
    const tokenVersion = token.tokenVersion ?? 0;

    if (this.options.isUserDeleted) {
      if (await this.options.isUserDeleted(userId)) {
        return true;
      }
      if (this.options.getTokenVersion) {
        const currentVersion = await this.options.getTokenVersion(userId);
        return currentVersion === null || currentVersion !== tokenVersion;
      }
      return false;
    }

    const user = await User.findOne({
      where: { id: userId },
      select: { id: true, deleted: true, active: true, type: true, tokenVersion: true },
    });
    if (!user || user.deleted || (user.type === UserType.LOCAL_ADMIN && !user.active)) {
      return true;
    }
    return user.tokenVersion !== tokenVersion;
  }

  /**
   * Middleware handler for parsing and validating JWT tokens.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param next - the express next function to continue processing of the request.
   */
  public async handle(req: RequestWithToken, res: Response, next: Function): Promise<void> {
    // Check that a token exist in the request headers.
    let tokenString = req.headers.authorization;
    if (!tokenString || !tokenString.startsWith('Bearer ')) {
      res.status(401).json({
        code: 'MISSING_TOKEN',
        message: 'No token in Authorization header.',
      } satisfies TokenErrorResponse);
      return;
    }

    // Validate the request token.
    try {
      tokenString = tokenString.substr('Bearer '.length);
      req.token = await this.options.tokenHandler.verifyToken(tokenString);
    } catch {
      res.status(403).json({
        code: 'INVALID_TOKEN',
        message: 'Invalid token supplied.',
      } satisfies TokenErrorResponse);
      return;
    }
    let revoked: boolean;
    try {
      revoked = await this.isTokenRevoked(req.token);
    } catch (error) {
      this.logger.error('token.check_deleted.failed', { userId: req.token.user.id }, error);
      res.status(500).json({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      } satisfies ErrorResponse);
      return;
    }
    if (revoked) {
      res.status(403).json({
        code: 'INVALID_TOKEN',
        message: 'Invalid token supplied.',
      } satisfies TokenErrorResponse);
      return;
    }
    setRequestActor(req.token.user.id);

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
          res.status(500).json({
            code: 'INTERNAL_SERVER_ERROR',
            message: 'Internal server error.',
          } satisfies ErrorResponse);
          return;
        }
        const expectedTokenVersion = req.token.tokenVersion ?? 0;
        if (
          refreshed === null
          || (refreshed.tokenVersion !== undefined && refreshed.tokenVersion !== expectedTokenVersion)
        ) {
          res.status(403).json({
            code: 'INVALID_TOKEN',
            message: 'Invalid token supplied.',
          } satisfies TokenErrorResponse);
          return;
        }
        resolvedPayload = refreshed;
      }
      const newToken = await this.options.tokenHandler.refreshToken(tokenString, uuid4(), resolvedPayload);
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
