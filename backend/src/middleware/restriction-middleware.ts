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

import { NextFunction, RequestHandler, Response } from 'express';
import { RequestWithToken } from './token-middleware';
import { TermsOfServiceStatus } from '../entity/user/user';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { ISettings } from '../entity/server-setting';
import { getConfiguredLogger } from '../helpers/logging';
import {
  InternalServerErrorResponse,
  RestrictionErrorResponse,
  sendError,
} from '../controller/response/error-response';

export interface TokenRestrictions {
  /**
   * Whether lesser tokens are accepted on this endpoint. A token is considered
   * "lesser" if it has a posId property set (PIN/NFC/EAN login at a point of
   * sale). Endpoints must explicitly opt in with `lesser: true`; the default
   * is to reject lesser tokens.
   */
  lesser: boolean;

  /**
   * Whether lesser tokens are restricted to the user identified by the `id`
   * path parameter (their own account). Only meaningful together with
   * `lesser: true`; full tokens are unaffected.
   *
   * The owner is always read from `req.params.id`, so only use this on routes
   * with an `:id` parameter. On any other route a lesser token is always refused.
   */
  own: boolean;

  /**
   * Whether the TOS should be accepted to access this endpoint. True by default.
   * `false` opens the whole endpoint, so use `ownBeforeTOS` when a role can grant more than
   * the caller's own records.
   */
  acceptedTOS: boolean;

  /**
   * Opens this endpoint to callers who have not accepted the TOS, but only for their own records,
   * whatever their roles grant. Give it the same relation as the policy of the route: any other
   * relation than `own` is refused, so a record that does not exist looks like someone else's.
   * It runs before the body validation, and only for callers who have not accepted the TOS.
   */
  ownBeforeTOS: (req: RequestWithToken) => string | Promise<string>;

  /**
   * Whether this endpoint should remain accessible when maintenance mode is enabled.
   */
  availableDuringMaintenance: boolean;
}

export default class RestrictionMiddleware {
  private readonly restrictionsImpl: () => Partial<TokenRestrictions>;

  public constructor(restrictionsImplementation?: () => Partial<TokenRestrictions>) {
    this.restrictionsImpl = restrictionsImplementation || (() => ({}));
  }

  /**
   * Middleware handler for enforcing restrictions on tokens.
   * Any unexpected error is passed to `next` instead of leaving the request hanging.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param next - the express next function to continue processing of the request.
   */
  public async handle(req: RequestWithToken, res: Response, next: NextFunction): Promise<void> {
    try {
      await this.enforce(req, res, next);
    } catch (error) {
      next(error);
    }
  }

  /**
   * Enforces the maintenance mode and token restrictions of this endpoint.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param next - the express next function to continue processing of the request.
   */
  private async enforce(req: RequestWithToken, res: Response, next: NextFunction): Promise<void> {
    const restrictions = this.restrictionsImpl();

    // Endpoints available during maintenance skip the lookup, so probes like
    // GET /ping keep answering when the database is down.
    if (!restrictions.availableDuringMaintenance && await this.rejectDuringMaintenance(req, res)) return;

    // Without a token no token middleware ran before this point, so there is nothing to restrict.
    if (req.token && await this.rejectRestrictedToken(req, res, req.token, restrictions)) return;

    next();
  }

  /**
   * Sends an error response when maintenance mode, or a failing lookup of it, blocks the request.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @returns whether a response was sent.
   */
  private async rejectDuringMaintenance(req: RequestWithToken, res: Response): Promise<boolean> {
    try {
      const maintenance = await ServerSettingsStore.getSettingFromDatabase('maintenanceMode') as ISettings['maintenanceMode'];
      if (maintenance && !req.token?.overrideMaintenance) {
        sendError<RestrictionErrorResponse>(
          res, 503, 'MAINTENANCE_MODE', 'Service is in maintenance mode. Please try again later.',
        );
        return true;
      }
    } catch (e) {
      getConfiguredLogger('RestrictionMiddleware').error('restriction.check.failed', e);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
      return true;
    }

    return false;
  }

  /**
   * Sends an error response when the token violates the lesser token or TOS restrictions.
   * @param req - the express request to handle.
   * @param res - the express response object.
   * @param token - the token of the request.
   * @param restrictions - the restrictions of this endpoint.
   * @returns whether a response was sent.
   */
  private async rejectRestrictedToken(
    req: RequestWithToken,
    res: Response,
    token: NonNullable<RequestWithToken['token']>,
    { lesser, own, acceptedTOS, ownBeforeTOS }: Partial<TokenRestrictions>,
  ): Promise<boolean> {
    // Default-deny: a token that carries a posId ("lesser" token, minted by PIN/NFC/EAN
    // login at a point of sale) is only accepted on endpoints that explicitly opt in via
    // `restrictions: { lesser: true }`. Endpoints without a lesser opt-in reject such
    // tokens so a PIN-derived token can never be used as a full member identity.
    if (!lesser && token.posId) {
      sendError<RestrictionErrorResponse>(
        res, 403, 'LESSER_TOKEN_FORBIDDEN',
        'You have a lesser token, but this endpoint only accepts full-rights tokens.',
      );
      return true;
    }

    // Lesser tokens may only act on their own account: the `id` path parameter
    // must reference the user the token was minted for. Full tokens are unaffected.
    if (own && token.posId && Number(req.params.id) !== token.user.id) {
      sendError<RestrictionErrorResponse>(
        res, 403, 'LESSER_TOKEN_OWN_ONLY',
        'You have a lesser token, but this endpoint only accepts requests for your own account.',
      );
      return true;
    }

    if (acceptedTOS !== false && token.acceptedToS === TermsOfServiceStatus.NOT_ACCEPTED
      && await ownBeforeTOS?.(req) !== 'own') {
      sendError<RestrictionErrorResponse>(
        res, 403, 'TOS_NOT_ACCEPTED',
        'You have not yet accepted the Terms of Service. Please do this first.',
      );
      return true;
    }

    return false;
  }

  /**
   * @returns a middleware handler to be used by express.
   */
  public getMiddleware(): RequestHandler {
    return this.handle.bind(this);
  }
}
