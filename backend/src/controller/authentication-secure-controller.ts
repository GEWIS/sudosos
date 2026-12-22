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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TokenHandler from '../authentication/token-handler';
import PointOfSaleController from './point-of-sale-controller';
import PointOfSaleService from '../service/point-of-sale-service';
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
import AuthenticationService, { AuthenticationContext } from '../service/authentication-service';
import UserService from '../service/user-service';
import {
  AuthErrorResponse,
  InternalServerErrorResponse,
  QRErrorResponse,
  sendError,
} from './response/error-response';
import AuthenticationResponse from './response/authentication-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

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
      '/refresh-token': {
        GET: {
          policy: async () => Promise.resolve(true),
          handler: this.refreshToken.bind(this),
          restrictions: { lesser: true, acceptedTOS: false },
        },
      },
      '/points-of-sale/:id(\\d+)': {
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
          body: { schema: AuthenticationPinRequest },
          policy: async () => Promise.resolve(true),
          handler: this.pinLogin.bind(this),
        },
      },
      '/nfc': {
        POST: {
          body: { schema: AuthenticationNfcRequest },
          policy: async () => Promise.resolve(true),
          handler: this.nfcLogin.bind(this),
        },
      },
      '/ean': {
        POST: {
          body: { schema: AuthenticationEanRequest },
          policy: async () => Promise.resolve(true),
          handler: this.eanLogin.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/authentication/refresh-token',
    operationId: 'refreshToken',
    summary: 'Get a new JWT token, maintaining the same access level (posId) as the original token',
    tag: 'authenticate',
    responses: {
      200: [AuthenticationResponse, 'The created json web token.'],
      404: [AuthErrorResponse, 'User not found (`USER_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  private async refreshToken(req: RequestWithToken, res: Response<AuthenticationResponse>): Promise<void> {
    this.logger.trace('authentication.refresh_token');

    try {
      const user = await new UserService().getSingleUser(req.token.user.id, { allowPos: true });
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

  @Operation({
    method: 'get',
    path: '/authentication/points-of-sale/{id}',
    operationId: 'authenticatePointOfSale',
    summary: 'Get a JWT token for the given POS',
    tag: 'authenticate',
    params: {
      id: z.int().meta({ description: 'The id of the user' }),
    },
    responses: {
      200: [AuthenticationResponse, 'The created json web token.'],
      404: [AuthErrorResponse, 'Point of sale not found (`POS_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  private async authenticatePointOfSale(req: RequestWithToken, res: Response<AuthenticationResponse>): Promise<void> {
    this.logger.trace('authentication.point_of_sale', { pointOfSaleId: req.params.id });

    try {
      const pointOfSaleId = Number(req.params.id);
      const user = await new UserService().getSingleUserByPointOfSaleId(pointOfSaleId);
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

  @Operation({
    method: 'post',
    path: '/authentication/qr/{sessionId}/confirm',
    operationId: 'confirmQRCode',
    summary: 'Confirm a point of sale\'s QR code session from the wallet. The point of sale receives a lesser token for the confirming user, scoped to that point of sale.',
    tag: 'authenticate',
    params: {
      sessionId: z.string().meta({ description: 'The session ID' }),
    },
    responses: {
      204: 'Successfully confirmed',
      404: [QRErrorResponse, 'Session or user not found (`SESSION_NOT_FOUND`, `USER_NOT_FOUND`)'],
      409: [QRErrorResponse, 'Session is no longer pending (`SESSION_NOT_PENDING`)'],
      410: [QRErrorResponse, 'Session expired (`SESSION_EXPIRED`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  private async confirmQRCode(req: RequestWithToken, res: Response<never>): Promise<void> {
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
        sendError<QRErrorResponse>(res, 409, 'SESSION_NOT_PENDING', 'Session is no longer pending.');
        return;
      }

      const user = await new UserService().getSingleUser(req.token.user.id);
      if (!user) {
        sendError<QRErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      // Claim the session before signing, so a concurrent confirm cannot also succeed.
      if (!await service.confirm(qrAuthenticator, user)) {
        sendError<QRErrorResponse>(res, 409, 'SESSION_NOT_PENDING', 'Session is no longer pending.');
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
      res.status(204).send();
    } catch (error) {
      this.logger.error('authentication.qr_confirm.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/authentication/pin',
    operationId: 'pinAuthentication',
    summary: 'PIN authentication that requires POS user authentication',
    tag: 'authenticate',
    body: { schema: AuthenticationPinRequest, description: 'The PIN login request with posId' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token'],
      400: [ValidationResponse, 'Validation error'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_CREDENTIALS`)'],
      403: [AuthErrorResponse, 'Authentication error (`NOT_POINT_OF_SALE`, `POS_MISMATCH`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  private async pinLogin(req: RequestWithToken, res: Response<AuthenticationResponse>): Promise<void> {
    const body = req.body as AuthenticationPinRequest;
    this.logger.trace('authentication.pin_login', { userId: body.userId });

    try {
      // Verify the caller is a POS user
      const tokenUser = await new UserService().getSingleUser(req.token.user.id, { allowPos: true });
      if (!tokenUser || tokenUser.type !== UserType.POINT_OF_SALE) {
        sendError<AuthErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only POS users can use PIN authentication.');
        return;
      }

      // Verify the POS user's ID matches the posId in the request
      const pointOfSale = await new PointOfSaleService().getPointOfSaleByUserId(tokenUser.id);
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

  @Operation({
    method: 'post',
    path: '/authentication/nfc',
    operationId: 'nfcAuthentication',
    summary: 'NFC authentication that requires POS user authentication',
    tag: 'authenticate',
    body: { schema: AuthenticationNfcRequest, description: 'The NFC login request with posId' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token'],
      400: [ValidationResponse, 'Validation error'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_CREDENTIALS`)'],
      403: [AuthErrorResponse, 'Authentication error (`NOT_POINT_OF_SALE`, `POS_MISMATCH`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  private async nfcLogin(req: RequestWithToken, res: Response<AuthenticationResponse>): Promise<void> {
    const body = req.body as AuthenticationNfcRequest;
    this.logger.trace('authentication.nfc_login');

    try {
      // Verify the caller is a POS user
      const tokenUser = await new UserService().getSingleUser(req.token.user.id, { allowPos: true });
      if (!tokenUser || tokenUser.type !== UserType.POINT_OF_SALE) {
        sendError<AuthErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only POS users can use NFC authentication.');
        return;
      }

      // Verify the POS user's ID matches the posId in the request
      const pointOfSale = await new PointOfSaleService().getPointOfSaleByUserId(tokenUser.id);
      if (!pointOfSale || pointOfSale.id !== body.posId) {
        sendError<AuthErrorResponse>(res, 403, 'POS_MISMATCH', 'POS user ID does not match the requested posId.');
        return;
      }

      // Look up the NFC authenticator
      const authenticator = await new AuthenticationService().getNfcAuthenticator(body.nfcCode);
      if (authenticator == null || authenticator.user == null) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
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

  @Operation({
    method: 'post',
    path: '/authentication/ean',
    operationId: 'eanAuthentication',
    summary: 'EAN authentication that requires POS user authentication',
    tag: 'authenticate',
    body: { schema: AuthenticationEanRequest, description: 'The EAN login request with posId' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token'],
      400: [ValidationResponse, 'Validation error'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_CREDENTIALS`)'],
      403: [AuthErrorResponse, 'Authentication error (`NOT_POINT_OF_SALE`, `POS_MISMATCH`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  private async eanLogin(req: RequestWithToken, res: Response<AuthenticationResponse>): Promise<void> {
    const body = req.body as AuthenticationEanRequest;
    this.logger.trace('authentication.ean_login');

    try {
      // Verify the caller is a POS user
      const tokenUser = await new UserService().getSingleUser(req.token.user.id, { allowPos: true });
      if (!tokenUser || tokenUser.type !== UserType.POINT_OF_SALE) {
        sendError<AuthErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only POS users can use EAN authentication.');
        return;
      }

      // Verify the POS user's ID matches the posId in the request
      const pointOfSale = await new PointOfSaleService().getPointOfSaleByUserId(tokenUser.id);
      if (!pointOfSale || pointOfSale.id !== body.posId) {
        sendError<AuthErrorResponse>(res, 403, 'POS_MISMATCH', 'POS user ID does not match the requested posId.');
        return;
      }

      // Look up the EAN authenticator
      const authenticator = await new AuthenticationService().getEanAuthenticator(body.eanCode);
      if (authenticator == null || authenticator.user == null) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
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
