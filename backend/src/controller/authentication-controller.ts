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
 * This is the module page of authentication-controller.
 *
 * @module internal/controllers
 */

import { Request, Response } from 'express';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import AuthenticationMockRequest from './request/authentication-mock-request';
import TokenHandler from '../authentication/token-handler';
import AuthenticationService, { AuthenticationContext } from '../service/authentication-service';
import AuthenticationLDAPRequest from './request/authentication-ldap-request';
import RoleManager from '../rbac/role-manager';
import { getRequestBody } from '../helpers/request-body';
import AuthenticationLocalRequest from './request/authentication-local-request';
import ResetLocalRequest from './request/reset-local-request';
import AuthenticationResetTokenRequest from './request/authentication-reset-token-request';
import AuthenticationKeyRequest from './request/authentication-key-request';
import { NotificationTypes } from '../notifications/notification-types';
import Notifier, { WelcomeWithResetOptions } from '../notifications';
import UserService from '../service/user-service';
import { UserType } from '../entity/user/user';
import Config from '../config';
import { AuthProvidersResponse } from './response/authentication-response';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { authenticationResetTokenRequestSpecFactory } from './request/validators/authentication-reset-token-request-spec';
import {
  AuthErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';
import AuthenticationResponse from './response/authentication-response';
import { ValidationResponse } from './response/validation-response';
import { Operation } from '../openapi/operation';

/**
 * The authentication controller is responsible for verifying user authentications and handing out json web tokens.
 */
export default class AuthenticationController extends BaseController {
  /**
   * Reference to the logger instance.
   */
  private logger: Logger = log4js.getLogger('AuthenticationController');

  /**
   * Reference to the token handler of the application.
   */
  protected tokenHandler: TokenHandler;

  /**
   * Creates a new authentication controller instance.
   * @param options - The options passed to the base controller.
   * @param tokenHandler - The token handler for creating signed tokens.
   */
  public constructor(
    options: BaseControllerOptions,
    tokenHandler: TokenHandler,
  ) {
    super(options);
    this.configureLogger(this.logger);
    this.tokenHandler = tokenHandler;
    globalAsyncValidatorRegistry.register(
      AuthenticationResetTokenRequest,
      authenticationResetTokenRequestSpecFactory,
    );
  }

  /**
   * @inheritdoc
   */
  public getPolicy(): Policy {
    return {
      '/public': {
        GET: {
          policy: async () => true,
          handler: this.getJWTPublicKey.bind(this),
        },
      },
      '/mock': {
        POST: {
          body: { schema: AuthenticationMockRequest },
          policy: AuthenticationController.canPerformMock.bind(this),
          handler: this.mockLogin.bind(this),
        },
      },
      '/ldap': {
        POST: {
          body: { schema: AuthenticationLDAPRequest },
          policy: async () => true,
          handler: this.LDAPLogin.bind(this),
        },
      },
      '/providers': {
        GET: {
          policy: async () => true,
          handler: this.getProviders.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
      '/key': {
        POST: {
          body: { schema: AuthenticationKeyRequest },
          policy: async () => true,
          handler: this.keyLogin.bind(this),
        },
      },
      '/local': {
        POST: {
          body: { schema: AuthenticationLocalRequest },
          policy: async () => true,
          handler: this.LocalLogin.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
        PUT: {
          body: { schema: AuthenticationResetTokenRequest },
          policy: async () => true,
          handler: this.resetLocalUsingToken.bind(this),
        },
      },
      '/local/reset': {
        POST: {
          body: { schema: ResetLocalRequest },
          policy: async () => true,
          handler: this.createResetToken.bind(this),
        },
      },
    };
  }

  /**
   * Validates that the request is authorized by the policy.
   * @param req - The incoming request.
   */
  static async canPerformMock(req: Request): Promise<boolean> {
    const body = getRequestBody<AuthenticationMockRequest>(req);

    // Only allow in development setups
    if (!Config.get().app.isDevelopment && !Config.get().app.isTest) return false;

    // Check the existence of the user
    const user = await new UserService().getSingleUser(body.userId);
    if (!user) return false;

    return true;
  }

  @Operation({
    method: 'get',
    path: '/authentication/public',
    operationId: 'getJWTPublicKey',
    summary: 'Get the JWT public key used by SudoSOS',
    tag: 'authenticate',
    public: true,
    responses: {
      200: [z.string(), 'Public key'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async getJWTPublicKey(req: Request, res: Response<string>): Promise<void> {
    this.logger.trace('authentication.get_jwt_public_key');

    try {
      const publicKey = this.tokenHandler.getOptions().publicKey;
      res.json(typeof publicKey === 'string' ? publicKey : publicKey.toString());
    } catch (error) {
      this.logger.error('authentication.get_jwt_public_key.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Construct a login function for PIN.
   * This was done such that it is easily adaptable.
   * @param roleManager
   * @param tokenHandler
   * @param pin - Provided PIN code
   * @param userId - Provided User
   * @param posId - Optional POS identifier (only used by secure endpoints)
   */
  public static PINLoginConstructor(roleManager: RoleManager, tokenHandler: TokenHandler,
    pin: string, userId: number, posId?: number) {
    return async (req: Request, res: Response) => {
      const user = await new UserService().getSingleUser(userId);

      if (!user) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const pinAuthenticator = await new AuthenticationService().getPinAuthenticator(user.id);
      if (!pinAuthenticator) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }
      const context: AuthenticationContext = {
        roleManager,
        tokenHandler,
      };

      const result = await new AuthenticationService().HashAuthentication(pin,
        pinAuthenticator, context, posId);

      if (!result) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      res.json(AuthenticationService.asAuthenticationResponse(result));
    };
  }

  @Operation({
    method: 'get',
    path: '/authentication/providers',
    operationId: 'getAuthProviders',
    summary: 'Get which optional authentication providers are enabled',
    tag: 'authenticate',
    public: true,
    responses: {
      200: [AuthProvidersResponse, 'Enabled authentication providers'],
    },
  })
  public async getProviders(req: Request, res: Response<AuthProvidersResponse>): Promise<void> {
    this.logger.trace('authentication.providers');
    const response: AuthProvidersResponse = {
      ldap: Config.get().ldap.enabled,
    };
    res.status(200).json(response);
  }

  @Operation({
    method: 'post',
    path: '/authentication/ldap',
    operationId: 'ldapAuthentication',
    summary: 'LDAP login and hand out token If user has never signed in before this also creates an account.',
    tag: 'authenticate',
    public: true,
    body: { schema: AuthenticationLDAPRequest, description: 'The LDAP login.' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token.'],
      400: [ValidationResponse, 'Validation error.'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_CREDENTIALS`).'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`).'],
      503: [AuthErrorResponse, 'LDAP authentication is disabled (`LDAP_DISABLED`).'],
    },
  })
  public async LDAPLogin(req: Request, res: Response<AuthenticationResponse>): Promise<void> {
    this.logger.trace('authentication.ldap_login');

    if (!Config.get().ldap.enabled) {
      sendError<AuthErrorResponse>(res, 503, 'LDAP_DISABLED', 'LDAP authentication is disabled.');
      return;
    }

    try {
      const body = req.body as AuthenticationLDAPRequest;
      const result = await new AuthenticationService().ldapLogin(
        body.accountName, body.password,
        { roleManager: this.roleManager, tokenHandler: this.tokenHandler },
      );
      if (!result) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.ldap_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/authentication/local',
    operationId: 'localAuthentication',
    summary: 'Local login and hand out token',
    tag: 'authenticate',
    public: true,
    body: { schema: AuthenticationLocalRequest, description: 'The local login.' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token.'],
      400: [ValidationResponse, 'Validation error.'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_CREDENTIALS`).'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`).'],
    },
  })
  public async LocalLogin(req: Request, res: Response<AuthenticationResponse>): Promise<void> {
    const body = req.body as AuthenticationLocalRequest;
    this.logger.trace('authentication.local_login');

    try {
      const authService = new AuthenticationService();
      const user = await authService.getLocalUserForLogin(body.accountMail);

      if (!user) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const localAuthenticator = await authService.getLocalAuthenticator(user.id);
      if (!localAuthenticator) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const context: AuthenticationContext = {
        roleManager: this.roleManager,
        tokenHandler: this.tokenHandler,
      };

      const result = await new AuthenticationService().HashAuthentication(body.password,
        localAuthenticator, context);

      if (!result) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.local_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'put',
    path: '/authentication/local',
    operationId: 'resetLocalWithToken',
    summary: 'Reset local authentication using the provided token',
    tag: 'authenticate',
    public: true,
    body: { schema: AuthenticationResetTokenRequest, description: 'The reset token.' },
    responses: {
      204: 'Successfully reset',
      400: [ValidationResponse, 'Validation error.'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_RESET_TOKEN`, `RESET_TOKEN_EXPIRED`).'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`).'],
    },
  })
  public async resetLocalUsingToken(req: Request, res: Response<never>): Promise<void> {
    const body = req.body as AuthenticationResetTokenRequest;
    this.logger.trace('authentication.reset_local');

    try {
      const service = new AuthenticationService();
      const resetToken = await service.isResetTokenRequestValid(body);
      if (!resetToken) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_RESET_TOKEN', 'Invalid request.');
        return;
      }

      if (AuthenticationService.isTokenExpired(resetToken)) {
        sendError<AuthErrorResponse>(res, 401, 'RESET_TOKEN_EXPIRED', 'Token expired.');
        return;
      }

      await service.resetLocalUsingToken(resetToken, body.token, body.password);
      res.status(204).send();
      return;
    } catch (error) {
      this.logger.error('authentication.reset_local.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/authentication/local/reset',
    operationId: 'resetLocal',
    summary: 'Creates a reset token for the local authentication',
    tag: 'authenticate',
    public: true,
    body: { schema: ResetLocalRequest, description: 'The reset info.' },
    responses: {
      204: 'Creation success',
      400: [ValidationResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async createResetToken(req: Request, res: Response<never>): Promise<void> {
    const body = req.body as ResetLocalRequest;
    this.logger.trace('authentication.request_reset');
    try {
      const user = await new AuthenticationService().getLocalUserForReset(body.accountMail);
      // If the user does not exist we simply return a success code as to not leak info.
      if (!user) {
        res.status(204).send();
        return;
      }

      const resetTokenInfo = await new AuthenticationService().requestResetToken(user);
      // Silently succeed if within cooldown or active-token cap so we neither leak accounts nor flood inboxes.
      if (!resetTokenInfo) {
        res.status(204).send();
        return;
      }

      await Notifier.getInstance().notify({
        type: NotificationTypes.PasswordReset,
        userId: user.id,
        params: new WelcomeWithResetOptions(
          user.email,
          resetTokenInfo,
        ),
      });
      // send email with link.
      res.status(204).send();
      return;
    } catch (error) {
      this.logger.error('authentication.request_reset.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/authentication/key',
    operationId: 'keyAuthentication',
    summary: 'Key login and hand out token.',
    tag: 'authenticate',
    public: true,
    body: { schema: AuthenticationKeyRequest, description: 'The key login.' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token.'],
      400: [ValidationResponse, 'Validation error.'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_CREDENTIALS`).'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`).'],
    },
  })
  public async keyLogin(req: Request, res: Response<AuthenticationResponse>): Promise<void> {
    const body = req.body as AuthenticationKeyRequest;
    this.logger.trace('authentication.key_login', { userId: body.userId });

    try {
      const user = await new UserService().getSingleUser(body.userId, { allowPos: true });

      if (!user || (user.type === UserType.POINT_OF_SALE && !user.pointOfSale)) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const keyAuthenticator = await new AuthenticationService().getKeyAuthenticator(user.id);
      if (!keyAuthenticator) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const context: AuthenticationContext = {
        roleManager: this.roleManager,
        tokenHandler: this.tokenHandler,
      };

      const result = await new AuthenticationService().HashAuthentication(body.key,
        keyAuthenticator, context);

      if (!result) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.key_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/authentication/mock',
    operationId: 'mockAuthentication',
    summary: 'Mock login and hand out token.',
    tag: 'authenticate',
    public: true,
    body: { schema: AuthenticationMockRequest, description: 'The mock login.' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token.'],
      400: [ValidationResponse, 'Validation error.'],
      404: [AuthErrorResponse, 'User not found (`USER_NOT_FOUND`).'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`).'],
    },
  })
  public async mockLogin(req: Request, res: Response<AuthenticationResponse>): Promise<void> {
    const body = req.body as AuthenticationMockRequest;
    this.logger.trace('authentication.mock_login', { userId: body.userId });

    try {
      const user = await new UserService().getSingleUser(body.userId);
      if (!user) {
        sendError<AuthErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }
      const result = await new AuthenticationService().getSaltedToken({
        user,
        context: { tokenHandler: this.tokenHandler, roleManager: this.roleManager },
        salt: body.nonce,
      });
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.mock_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
