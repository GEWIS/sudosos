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
 * This is the module page of the member-authentication-secure-controller.
 *
 * @module authentication
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TokenHandler from '../authentication/token-handler';
import { UserType } from '../entity/user/user';
import AuthenticationController from './authentication-controller';
import AuthenticationService from '../service/authentication-service';
import PointOfSaleService from '../service/point-of-sale-service';
import MemberAuthenticationPinRequest from './request/member-authentication-pin-request';
import UserService from '../service/user-service';
import {
  AuthErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';

/**
 * Handles authenticated-only member authentication endpoints for PIN authentication.
 * All endpoints require valid JWT tokens and build upon existing authentication.
 *
 * @promote
 */
export default class MemberAuthenticationSecureController extends BaseController {
  private logger: Logger = log4js.getLogger('MemberAuthenticationSecureController');

  /**
   * Reference to the token handler of the application.
   */
  protected tokenHandler: TokenHandler;

  /**
   * Creates a new member authentication secure controller instance.
   * @param options - The options passed to the base controller.
   * @param tokenHandler - The token handler for creating signed tokens.
   */
  public constructor(options: BaseControllerOptions, tokenHandler: TokenHandler) {
    super(options);
    this.configureLogger(this.logger);
    this.tokenHandler = tokenHandler;
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/member/pin': {
        POST: {
          body: { modelName: 'MemberAuthenticationPinRequest' },
          policy: async () => Promise.resolve(true),
          handler: this.memberPINLogin.bind(this),
        },
      },
    };
  }

  /**
   * POST /authentication/member/pin
   * @summary Member PIN authentication that requires POS user authentication
   * @operationId memberPINAuthentication
   * @tags authenticate - Operations of the authentication controller
   * @security JWT
   * @param {MemberAuthenticationPinRequest} request.body.required - The PIN login request with posId
   * @return {AuthenticationResponse} 200 - The created json web token
   * @return {ValidationResponse} 400 - Validation error
   * @return {AuthErrorResponse} 401 - Authentication error (`USER_NOT_FOUND`, `INVALID_CREDENTIALS`)
   * @return {AuthErrorResponse} 403 - Authentication error (`NOT_POINT_OF_SALE`, `POS_MISMATCH`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  private async memberPINLogin(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as MemberAuthenticationPinRequest;
    this.logger.trace('authentication.member_pin_login');

    try {
      // Verify the caller is a POS user
      const tokenUser = await new UserService().getSingleUser(req.token.user.id, { allowPos: true });
      if (!tokenUser || tokenUser.type !== UserType.POINT_OF_SALE) {
        sendError<AuthErrorResponse>(
          res, 403, 'NOT_POINT_OF_SALE', 'Only POS users can use member PIN authentication.',
        );
        return;
      }

      // Verify the POS user's ID matches the posId in the request
      const pointOfSale = await new PointOfSaleService().getPointOfSaleByUserId(tokenUser.id);
      if (!pointOfSale || pointOfSale.id !== body.posId) {
        sendError<AuthErrorResponse>(res, 403, 'POS_MISMATCH', 'POS user ID does not match the requested posId.');
        return;
      }

      // Look up the member user by memberId
      const memberUser = await new AuthenticationService().getUserByMemberId(body.memberId);

      if (!memberUser) {
        sendError<AuthErrorResponse>(res, 401, 'USER_NOT_FOUND', `User ${body.memberId} not registered`);
        return;
      }

      // Reuse the PIN login constructor logic
      await (AuthenticationController.PINLoginConstructor(this.roleManager,
        this.tokenHandler, body.pin, memberUser.id, body.posId))(req, res);
    } catch (error) {
      this.logger.error('authentication.member_pin_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
