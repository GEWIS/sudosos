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

import { Request, Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import AuthenticationMockRequest from './request/authentication-mock-request';
import TokenHandler from '../authentication/token-handler';
import AuthenticationService, { AuthenticationContext } from '../service/authentication-service';
import AuthenticationLDAPRequest from './request/authentication-ldap-request';
import RoleManager from '../rbac/role-manager';
import { getRequestBody } from '../helpers/request-body';
import { getConfiguredLogger } from '../helpers/logging';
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
  clearCredentialAttempt,
  clearPinAttempts,
  enforceCredentialAttempt,
  enforcePinAttempt,
  enforceResetRequestAttempt,
} from '../helpers/authentication-limits';
import {
  AuthErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';

/**
 * The authentication controller is responsible for verifying user authentications and handing out json web tokens.
 */
export default class AuthenticationController extends BaseController {
  private logger = getConfiguredLogger('AuthenticationController');

  protected tokenHandler: TokenHandler;

  public constructor(
    options: BaseControllerOptions,
    tokenHandler: TokenHandler,
  ) {
    super(options);
    this.tokenHandler = tokenHandler;
    globalAsyncValidatorRegistry.register(
      'AuthenticationResetTokenRequest',
      authenticationResetTokenRequestSpecFactory,
    );
  }

  /**
   * @inheritDoc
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
          body: { modelName: 'AuthenticationMockRequest' },
          policy: AuthenticationController.canPerformMock.bind(this),
          handler: this.mockLogin.bind(this),
        },
      },
      '/ldap': {
        POST: {
          body: { modelName: 'AuthenticationLDAPRequest' },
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
          body: { modelName: 'AuthenticationKeyRequest' },
          policy: async () => true,
          handler: this.keyLogin.bind(this),
        },
      },
      '/local': {
        POST: {
          body: { modelName: 'AuthenticationLocalRequest' },
          policy: async () => true,
          handler: this.LocalLogin.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
        PUT: {
          body: { modelName: 'AuthenticationResetTokenRequest' },
          policy: async () => true,
          handler: this.resetLocalUsingToken.bind(this),
        },
      },
      '/local/reset': {
        POST: {
          body: { modelName: 'ResetLocalRequest' },
          policy: async () => true,
          handler: this.createResetToken.bind(this),
        },
      },
    };
  }

  /**
   * Allows mock authentication in development and test setups for an existing user.
   */
  static async canPerformMock(req: Request): Promise<boolean> {
    const body = getRequestBody<AuthenticationMockRequest>(req);

    // Only allow in development and test setups
    if (!Config.get().app.isDevelopment && !Config.get().app.isTest) return false;

    const user = await new UserService().getSingleUser(body.userId);
    if (!user) return false;

    return true;
  }

  /**
   * GET /authentication/public
   * @summary Get the JWT public key used by SudoSOS
   * @operationId getJWTPublicKey
   * @tags authenticate - Operations of the authentication controller
   * @returns {string} 200 - Public key
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getJWTPublicKey(req: Request, res: Response): Promise<void> {
    this.logger.trace('authentication.get_jwt_public_key');

    try {
      const publicKey = this.tokenHandler.getOptions().publicKey;
      res.json(publicKey);
    } catch (error) {
      this.logger.error('authentication.get_jwt_public_key.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Creates a request handler that logs in a user with a PIN.
   * @param roleManager - Resolves the roles and organs placed in the issued token
   * @param tokenHandler - Signs the issued token
   * @param pin - PIN to check against the user's PIN authenticator
   * @param userId - Identifier of the user to log in
   * @param posId - Optional point of sale to scope the issued token to
   */
  public static PINLoginConstructor(roleManager: RoleManager, tokenHandler: TokenHandler,
    pin: string, userId: number, posId?: number) {
    return async (req: Request, res: Response) => {
      const logger = getConfiguredLogger('AuthenticationController');
      if (!enforcePinAttempt(userId, res, logger, 'authentication.pin_login.limited')) return;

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

      clearPinAttempts(userId);
      res.json(AuthenticationService.asAuthenticationResponse(result));
    };
  }

  /**
   * GET /authentication/providers
   * @summary Get which optional authentication providers are enabled
   * @operationId getAuthProviders
   * @tags authenticate - Operations of the authentication controller
   * @return {AuthProvidersResponse} 200 - Enabled authentication providers
   */
  public async getProviders(req: Request, res: Response): Promise<void> {
    this.logger.trace('authentication.providers');
    const response: AuthProvidersResponse = {
      ldap: Config.get().ldap.enabled,
    };
    res.status(200).json(response);
  }

  /**
   * POST /authentication/ldap
   * @summary LDAP login and hand out token
   * If user has never signed in before this also creates an account.
   * @operationId ldapAuthentication
   * @tags authenticate - Operations of the authentication controller
   * @param {AuthenticationLDAPRequest} request.body.required - The LDAP login.
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 401 - Authentication error (`INVALID_CREDENTIALS`).
   * @return {AuthErrorResponse} 429 - Too many attempts (`TOO_MANY_REQUESTS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   * @return {AuthErrorResponse} 503 - LDAP authentication is disabled (`LDAP_DISABLED`).
   */
  public async LDAPLogin(req: Request, res: Response): Promise<void> {
    this.logger.trace('authentication.ldap_login');

    if (!Config.get().ldap.enabled) {
      sendError<AuthErrorResponse>(res, 503, 'LDAP_DISABLED', 'LDAP authentication is disabled.');
      return;
    }

    try {
      const body = req.body as AuthenticationLDAPRequest;
      if (!enforceCredentialAttempt(
        req, res, this.logger, 'authentication.ldap_login.limited', 'ldap', body.accountName,
      )) return;

      const result = await new AuthenticationService().ldapLogin(
        body.accountName, body.password,
        { roleManager: this.roleManager, tokenHandler: this.tokenHandler },
      );
      if (!result) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }
      clearCredentialAttempt(req, 'ldap', body.accountName);
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.ldap_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/local
   * @summary Local login and hand out token
   * @operationId localAuthentication
   * @tags authenticate - Operations of the authentication controller
   * @param {AuthenticationLocalRequest} request.body.required - The local login.
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 401 - Authentication error (`INVALID_CREDENTIALS`).
   * @return {AuthErrorResponse} 429 - Too many attempts (`TOO_MANY_REQUESTS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   */
  public async LocalLogin(req: Request, res: Response): Promise<void> {
    const body = req.body as AuthenticationLocalRequest;
    this.logger.trace('authentication.local_login');

    if (!enforceCredentialAttempt(
      req, res, this.logger, 'authentication.local_login.limited', 'local', body.accountMail,
    )) return;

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

      clearCredentialAttempt(req, 'local', body.accountMail);
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.local_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * PUT /authentication/local
   * @summary Reset local authentication using the provided token
   * @operationId resetLocalWithToken
   * @tags authenticate - Operations of the authentication controller
   * @param {AuthenticationResetTokenRequest} request.body.required - The reset token.
   * @return 204 - Successfully reset
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 401 - Authentication error (`INVALID_RESET_TOKEN`, `RESET_TOKEN_EXPIRED`).
   * @return {AuthErrorResponse} 429 - Too many attempts (`TOO_MANY_REQUESTS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   */
  public async resetLocalUsingToken(req: Request, res: Response): Promise<void> {
    const body = req.body as AuthenticationResetTokenRequest;
    this.logger.trace('authentication.reset_local');

    if (!enforceCredentialAttempt(
      req, res, this.logger, 'authentication.reset_local.limited', 'reset-token', body.accountMail,
    )) return;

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

      await service.resetLocalUsingToken(resetToken, body.password);
      clearCredentialAttempt(req, 'reset-token', body.accountMail);
      res.status(204).send();
      return;
    } catch (error) {
      this.logger.error('authentication.reset_local.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/local/reset
   * @summary Creates a reset token for the local authentication
   * @operationId resetLocal
   * @tags authenticate - Operations of the authentication controller
   * @param {ResetLocalRequest} request.body.required - The reset info.
   * @return 204 - Creation success
   * @return {ValidationResponse} 400 - Validation error
   * @return {AuthErrorResponse} 429 - Too many attempts (`TOO_MANY_REQUESTS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async createResetToken(req: Request, res: Response): Promise<void> {
    const body = req.body as ResetLocalRequest;
    this.logger.trace('authentication.request_reset');
    if (!enforceResetRequestAttempt(
      req, res, this.logger, 'authentication.request_reset.limited',
    )) return;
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
      res.status(204).send();
      return;
    } catch (error) {
      this.logger.error('authentication.request_reset.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/key
   * @summary Key login and hand out token.
   * @operationId keyAuthentication
   * @tags authenticate - Operations of the authentication controller
   * @param {AuthenticationKeyRequest} request.body.required - The key login.
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 401 - Authentication error (`INVALID_CREDENTIALS`).
   * @return {AuthErrorResponse} 429 - Too many attempts (`TOO_MANY_REQUESTS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   */
  public async keyLogin(req: Request, res: Response): Promise<void> {
    const body = req.body as AuthenticationKeyRequest;
    this.logger.trace('authentication.key_login', { userId: body.userId });

    if (!enforceCredentialAttempt(
      req, res, this.logger, 'authentication.key_login.limited', 'key', body.userId,
    )) return;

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

      clearCredentialAttempt(req, 'key', body.userId);
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.key_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/mock
   * @summary Mock login and hand out token.
   * @operationId mockAuthentication
   * @tags authenticate - Operations of the authentication controller
   * @param {AuthenticationMockRequest} request.body.required - The mock login.
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 404 - User not found (`USER_NOT_FOUND`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   */
  public async mockLogin(req: Request, res: Response): Promise<void> {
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
