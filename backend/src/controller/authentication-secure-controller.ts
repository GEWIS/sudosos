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
 * @module internal/controllers
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TokenHandler from '../authentication/token-handler';
import User from '../entity/user/user';
import PointOfSaleController from './point-of-sale-controller';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { ISettings } from '../entity/server-setting';
import { QRAuthenticatorStatus } from '../entity/authenticator/qr-authenticator';
import WebSocketService from '../service/websocket-service';
import QRService from '../service/qr-service';
import AuthenticationPinRequest from './request/authentication-pin-request';
import AuthenticationNfcRequest from './request/authentication-nfc-request';
import AuthenticationEanRequest from './request/authentication-ean-request';
import { UserType } from '../entity/user/user';
import AuthenticationController from './authentication-controller';
import AuthenticationService from '../service/authentication-service';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import EanAuthenticator from '../entity/authenticator/ean-authenticator';
import { AuthenticationContext } from '../service/authentication-service';
import UserService from '../service/user-service';
import {
  AuthErrorResponse,
  InternalServerErrorResponse,
  QRErrorResponse,
  sendError,
} from './response/error-response';

/**
 * Handles authenticated-only authentication endpoints for token management and specialized flows.
 * All endpoints require valid JWT tokens and build upon existing authentication.
 *
 * ## Internal Implementation Notes
 * - Token refresh maintains the same access level by preserving the posId property (if present)
 * - POS authentication uses custom expiry settings from server settings
 * - QR confirmation claims the session once and sends a lesser token, scoped to the session's
 *   point of sale, to that point of sale's socket
 * - All methods use the role manager for permission validation
 *
 * @promote
 */
export default class AuthenticationSecureController extends BaseController {
  private logger: Logger = log4js.getLogger('AuthenticationSecureController');

  /**
   * Reference to the token handler of the application.
   */
  protected tokenHandler: TokenHandler;

  /**
   * Creates a new authentication secure controller instance.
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
      '/refreshToken': {
        GET: {
          policy: async () => Promise.resolve(true),
          handler: this.refreshToken.bind(this),
          restrictions: { lesser: true, acceptedTOS: false },
        },
      },
      '/pointofsale/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'authenticate', await PointOfSaleController.getRelation(req), 'User', ['pointOfSale']),
          handler: this.authenticatePointOfSale.bind(this),
          // Switching tills exchanges the authorized operator's token for the selected till's device token.
          restrictions: { lesser: true },
        },
      },
      '/qr/:sessionId/confirm': {
        POST: {
          policy: async () => Promise.resolve(true),
          handler: this.confirmQRCode.bind(this),
        },
      },
      '/pin': {
        POST: {
          body: { modelName: 'AuthenticationPinRequest' },
          policy: async () => Promise.resolve(true),
          handler: this.pinLogin.bind(this),
        },
      },
      '/nfc': {
        POST: {
          body: { modelName: 'AuthenticationNfcRequest' },
          policy: async () => Promise.resolve(true),
          handler: this.nfcLogin.bind(this),
        },
      },
      '/ean': {
        POST: {
          body: { modelName: 'AuthenticationEanRequest' },
          policy: async () => Promise.resolve(true),
          handler: this.eanLogin.bind(this),
        },
      },
    };
  }

  /**
   * GET /authentication/refreshToken
   * @summary Get a new JWT token, maintaining the same access level (posId) as the original token
   * @operationId refreshToken
   * @tags authenticate - Operations of the authentication controller
   * @security JWT
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {AuthErrorResponse} 404 - User not found (`USER_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  private async refreshToken(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('authentication.refresh_token');

    try {
      const userOptions = UserService.getOptions({ id: req.token.user.id, allowPos: true });
      const user = await User.findOne(userOptions);
      if (!user) {
        sendError<AuthErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      let expiry: number | undefined = undefined;

      if (user.type === UserType.POINT_OF_SALE) {
        expiry = ServerSettingsStore.getInstance().getSetting('jwtExpiryPointOfSale') as ISettings['jwtExpiryPointOfSale'];
      }

      const result = await new AuthenticationService().getSaltedToken({
        user,
        context: {
          roleManager: this.roleManager,
          tokenHandler: this.tokenHandler,
        },
        expiry,
        posId: req.token.posId,
      });
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.refresh_token.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /authentication/pointofsale/{id}
   * @summary Get a JWT token for the given POS
   * @operationId authenticatePointOfSale
   * @tags authenticate - Operations of the authentication controller
   * @security JWT
   * @param {integer} id.path.required - The id of the user
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {AuthErrorResponse} 404 - Point of sale not found (`POS_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  private async authenticatePointOfSale(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('authentication.point_of_sale', { pointOfSaleId: req.params.id });

    try {
      const pointOfSaleId = Number(req.params.id);
      const options = UserService.getOptions({ pointOfSaleId });
      const user = await User.findOne(options);
      if (!user || !user.pointOfSale) {
        sendError<AuthErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
        return;
      }

      const expiry = ServerSettingsStore.getInstance().getSetting('jwtExpiryPointOfSale') as ISettings['jwtExpiryPointOfSale'];
      const result = await new AuthenticationService().getSaltedToken({
        user,
        context: {
          roleManager: this.roleManager,
          tokenHandler: this.tokenHandler,
        },
        expiry,
      });
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.point_of_sale.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/qr/{sessionId}/confirm
   * @summary Confirm a point of sale's QR code session from the wallet. The point of sale receives
   * a lesser token for the confirming user, scoped to that point of sale.
   * @operationId confirmQRCode
   * @tags authenticate - Operations of authentication controller
   * @param {string} sessionId.path.required - The session ID
   * @security JWT
   * @return 200 - Successfully confirmed
   * @return {QRErrorResponse} 400 - Session is no longer pending (`SESSION_NOT_PENDING`)
   * @return {QRErrorResponse} 404 - Session or user not found (`SESSION_NOT_FOUND`, `USER_NOT_FOUND`)
   * @return {QRErrorResponse} 410 - Session expired (`SESSION_EXPIRED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  private async confirmQRCode(req: RequestWithToken, res: Response): Promise<void> {
    const { sessionId } = req.params;
    this.logger.trace('authentication.qr_confirm');

    try {
      const service = new QRService();
      const qrAuthenticator = await service.get(sessionId);
      if (!qrAuthenticator) {
        sendError<QRErrorResponse>(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
        return;
      }

      if (qrAuthenticator.status === QRAuthenticatorStatus.EXPIRED) {
        sendError<QRErrorResponse>(res, 410, 'SESSION_EXPIRED', 'Session has expired.');
        return;
      }

      if (qrAuthenticator.status !== QRAuthenticatorStatus.PENDING) {
        sendError<QRErrorResponse>(res, 400, 'SESSION_NOT_PENDING', 'Session is no longer pending.');
        return;
      }

      const user = await User.findOne(UserService.getOptions({ id: req.token.user.id }));
      if (!user) {
        sendError<QRErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      // Claim the session before signing, so a concurrent confirm cannot also succeed.
      if (!await service.confirm(qrAuthenticator, user)) {
        sendError<QRErrorResponse>(res, 400, 'SESSION_NOT_PENDING', 'Session is no longer pending.');
        return;
      }

      const result = await new AuthenticationService().getSaltedToken({
        user,
        context: {
          roleManager: this.roleManager,
          tokenHandler: this.tokenHandler,
        },
        posId: qrAuthenticator.pointOfSale.id,
      });

      // Only sockets authenticated as this point of sale are in the session's room.
      await WebSocketService.emitQRConfirmed(qrAuthenticator, AuthenticationService.asAuthenticationResponse(result));
      res.status(200).json({ message: 'QR code confirmed successfully.' });
    } catch (error) {
      this.logger.error('authentication.qr_confirm.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/pin
   * @summary PIN authentication that requires POS user authentication
   * @operationId pinAuthentication
   * @tags authenticate - Operations of authentication controller
   * @security JWT
   * @param {AuthenticationPinRequest} request.body.required - The PIN login request with posId
   * @return {AuthenticationResponse} 200 - The created json web token
   * @return {ValidationResponse} 400 - Validation error
   * @return {AuthErrorResponse} 403 - Authentication error (`NOT_POINT_OF_SALE`, `POS_MISMATCH`, `INVALID_CREDENTIALS`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  private async pinLogin(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as AuthenticationPinRequest;
    this.logger.trace('authentication.pin_login', { userId: body.userId });

    try {
      // Verify the caller is a POS user
      const tokenUser = await User.findOne(UserService.getOptions({ id: req.token.user.id, allowPos: true }));
      if (!tokenUser || tokenUser.type !== UserType.POINT_OF_SALE) {
        sendError<AuthErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only POS users can use PIN authentication.');
        return;
      }

      // Verify the POS user's ID matches the posId in the request
      const pointOfSale = await PointOfSale.findOne({ where: { user: { id: tokenUser.id } } });
      if (!pointOfSale || pointOfSale.id !== body.posId) {
        sendError<AuthErrorResponse>(res, 403, 'POS_MISMATCH', 'POS user ID does not match the requested posId.');
        return;
      }

      // Reuse the PIN login constructor logic
      await (AuthenticationController.PINLoginConstructor(this.roleManager,
        this.tokenHandler, body.pin, body.userId, body.posId))(req, res);
    } catch (error) {
      this.logger.error('authentication.pin_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/nfc
   * @summary NFC authentication that requires POS user authentication
   * @operationId nfcAuthentication
   * @tags authenticate - Operations of authentication controller
   * @security JWT
   * @param {AuthenticationNfcRequest} request.body.required - The NFC login request with posId
   * @return {AuthenticationResponse} 200 - The created json web token
   * @return {ValidationResponse} 400 - Validation error
   * @return {AuthErrorResponse} 403 - Authentication error (`NOT_POINT_OF_SALE`, `POS_MISMATCH`, `INVALID_CREDENTIALS`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  private async nfcLogin(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as AuthenticationNfcRequest;
    this.logger.trace('authentication.nfc_login');

    try {
      // Verify the caller is a POS user
      const tokenUser = await User.findOne(UserService.getOptions({ id: req.token.user.id, allowPos: true }));
      if (!tokenUser || tokenUser.type !== UserType.POINT_OF_SALE) {
        sendError<AuthErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only POS users can use NFC authentication.');
        return;
      }

      // Verify the POS user's ID matches the posId in the request
      const pointOfSale = await PointOfSale.findOne({ where: { user: { id: tokenUser.id } } });
      if (!pointOfSale || pointOfSale.id !== body.posId) {
        sendError<AuthErrorResponse>(res, 403, 'POS_MISMATCH', 'POS user ID does not match the requested posId.');
        return;
      }

      // Look up the NFC authenticator
      const authenticator = await NfcAuthenticator.findOne({
        where: { nfcCode: body.nfcCode, user: { deleted: false } },
        relations: UserService.getRelations<NfcAuthenticator>(),
      });
      if (authenticator == null || authenticator.user == null) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const context: AuthenticationContext = {
        roleManager: this.roleManager,
        tokenHandler: this.tokenHandler,
      };

      this.logger.trace('authentication.nfc_login.succeeded', { userId: authenticator.user.id });

      const result = await new AuthenticationService().getSaltedToken({
        user: authenticator.user,
        context,
        posId: body.posId,
      });
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.nfc_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/ean
   * @summary EAN authentication that requires POS user authentication
   * @operationId eanAuthentication
   * @tags authenticate - Operations of authentication controller
   * @security JWT
   * @param {AuthenticationEanRequest} request.body.required - The EAN login request with posId
   * @return {AuthenticationResponse} 200 - The created json web token
   * @return {ValidationResponse} 400 - Validation error
   * @return {AuthErrorResponse} 403 - Authentication error (`NOT_POINT_OF_SALE`, `POS_MISMATCH`, `INVALID_CREDENTIALS`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  private async eanLogin(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as AuthenticationEanRequest;
    this.logger.trace('authentication.ean_login');

    try {
      // Verify the caller is a POS user
      const tokenUser = await User.findOne(UserService.getOptions({ id: req.token.user.id, allowPos: true }));
      if (!tokenUser || tokenUser.type !== UserType.POINT_OF_SALE) {
        sendError<AuthErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only POS users can use EAN authentication.');
        return;
      }

      // Verify the POS user's ID matches the posId in the request
      const pointOfSale = await PointOfSale.findOne({ where: { user: { id: tokenUser.id } } });
      if (!pointOfSale || pointOfSale.id !== body.posId) {
        sendError<AuthErrorResponse>(res, 403, 'POS_MISMATCH', 'POS user ID does not match the requested posId.');
        return;
      }

      // Look up the EAN authenticator
      const authenticator = await EanAuthenticator.findOne({
        where: { eanCode: body.eanCode, user: { deleted: false } },
        relations: UserService.getRelations<EanAuthenticator>(),
      });
      if (authenticator == null || authenticator.user == null) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const context: AuthenticationContext = {
        roleManager: this.roleManager,
        tokenHandler: this.tokenHandler,
      };

      this.logger.trace('authentication.ean_login.succeeded', { userId: authenticator.user.id });

      const result = await new AuthenticationService().getSaltedToken({
        user: authenticator.user,
        context,
        posId: body.posId,
      });
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.ean_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
