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
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import User, { LocalUserTypes, UserType } from '../entity/user/user';
import AuthenticationMockRequest from './request/authentication-mock-request';
import TokenHandler from '../authentication/token-handler';
import AuthenticationService, { AuthenticationContext } from '../service/authentication-service';
import AuthenticationLDAPRequest from './request/authentication-ldap-request';
import RoleManager from '../rbac/role-manager';
import { LDAPUser } from '../helpers/ad';
import { getRequestBody } from '../helpers/request-body';
import AuthenticationLocalRequest from './request/authentication-local-request';
import PinAuthenticator from '../entity/authenticator/pin-authenticator';
import LocalAuthenticator from '../entity/authenticator/local-authenticator';
import ResetLocalRequest from './request/reset-local-request';
import AuthenticationResetTokenRequest from './request/authentication-reset-token-request';
import AuthenticationKeyRequest from './request/authentication-key-request';
import KeyAuthenticator from '../entity/authenticator/key-authenticator';
import { AppDataSource } from '../database/database';
import { NotificationTypes } from '../notifications/notification-types';
import Notifier, { WelcomeWithResetOptions } from '../notifications';
import UserService from '../service/user-service';
import Config from '../config';
import { AuthProvidersResponse } from './response/authentication-response';
import { globalAsyncValidatorRegistry } from '../middleware/async-validator-registry';
import { authenticationResetTokenRequestSpecFactory } from './request/validators/authentication-reset-token-request-spec';
import {
  AuthErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from './response/error-response';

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
      'AuthenticationResetTokenRequest',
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
          body: { modelName: 'AuthenticationMockRequest' },
          policy: AuthenticationController.canPerformMock.bind(this),
          handler: this.mockLogin.bind(this),
        },
      },
      '/LDAP': {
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
   * Validates that the request is authorized by the policy.
   * @param req - The incoming request.
   */
  static async canPerformMock(req: Request): Promise<boolean> {
    const body = getRequestBody<AuthenticationMockRequest>(req);

    // Only allow in development setups
    if (!Config.get().app.isDevelopment && !Config.get().app.isTest) return false;

    // Check the existence of the user
    const user = await User.findOne(UserService.getOptions({ id: body.userId }));
    if (!user) return false;

    return true;
  }

  /**
   * GET /authentication/public
   * @summary Get the JWT public key used by SudoSOS
   * @operationId getJWTPublicKey
   * @tags authenticate - Operations of authentication controller
   * @returns {string} 200 - Public key
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getJWTPublicKey(req: Request, res: Response): Promise<void> {
    this.logger.trace('authentication.get_jwt_public_key', { ip: req.ip });

    try {
      const publicKey = this.tokenHandler.getOptions().publicKey;
      res.json(publicKey);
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
      const user = await User.findOne(UserService.getOptions({ id: userId }));

      if (!user) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const pinAuthenticator = await PinAuthenticator.findOne({
        where: { user: { id: user.id } },
        relations: UserService.getRelations<PinAuthenticator>(),
      });
      if (!pinAuthenticator) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }
      const context: AuthenticationContext = {
        roleManager,
        tokenHandler,
      };

      const result = await new AuthenticationService().HashAuthentication(pin,
        pinAuthenticator, context, posId);

      if (!result) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      res.json(AuthenticationService.asAuthenticationResponse(result));
    };
  }

  /**
   * GET /authentication/providers
   * @summary Get which optional authentication providers are enabled
   * @operationId getAuthProviders
   * @tags authenticate - Operations of authentication controller
   * @return {AuthProvidersResponse} 200 - Enabled authentication providers
   */
  public async getProviders(req: Request, res: Response): Promise<void> {
    this.logger.trace('authentication.providers', { ip: req.ip });
    const response: AuthProvidersResponse = {
      ldap: Config.get().ldap.enabled,
    };
    res.status(200).json(response);
  }

  /**
   * POST /authentication/LDAP
   * @summary LDAP login and hand out token
   * If user has never signed in before this also creates an account.
   * @operationId ldapAuthentication
   * @tags authenticate - Operations of authentication controller
   * @param {AuthenticationLDAPRequest} request.body.required - The LDAP login.
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 403 - Authentication error (`INVALID_CREDENTIALS`).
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
      await AppDataSource.transaction(async (manager) => {
        const service = new AuthenticationService(manager);
        await AuthenticationController.LDAPLoginConstructor(this.roleManager, this.tokenHandler, service.createUserAndBind.bind(service))(req, res);
      });
    } catch (error) {
      this.logger.error('authentication.ldap_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * Constructor for the LDAP function to make it easily adaptable.
   */
  public static LDAPLoginConstructor(roleManager: RoleManager, tokenHandler: TokenHandler,
    onNewUser: (ADUser: LDAPUser) => Promise<User>) {
    return async (req: Request, res: Response) => {
      if (!Config.get().ldap.enabled) {
        sendError<AuthErrorResponse>(res, 503, 'LDAP_DISABLED', 'LDAP authentication is disabled.');
        return;
      }

      const service = new AuthenticationService();
      const body = req.body as AuthenticationLDAPRequest;
      const user = await service.LDAPAuthentication(
        body.accountName, body.password, onNewUser,
      );

      // If user is undefined something went wrong.
      if (!user) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const context: AuthenticationContext = {
        roleManager,
        tokenHandler,
      };

      // AD login gives full access.
      const result = await service.getSaltedToken({ user, context });
      res.json(AuthenticationService.asAuthenticationResponse(result));
    };
  }

  /**
   * POST /authentication/local
   * @summary Local login and hand out token
   * @operationId localAuthentication
   * @tags authenticate - Operations of authentication controller
   * @param {AuthenticationLocalRequest} request.body.required - The local login.
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 403 - Authentication error (`INVALID_CREDENTIALS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   */
  public async LocalLogin(req: Request, res: Response): Promise<void> {
    const body = req.body as AuthenticationLocalRequest;
    this.logger.trace('authentication.local_login');

    try {
      const normalizedMail = body.accountMail?.trim().toLowerCase();
      if (!normalizedMail) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      // Email-based lookup is specific to local auth; UserService.getOptions does not support email filter
      const user = await User.createQueryBuilder('user')
        .where('LOWER(user.email) = :email', { email: normalizedMail })
        .andWhere('user.deleted = :deleted', { deleted: false })
        .andWhere('user.type IN (:...types)', { types: LocalUserTypes })
        .andWhere('(user.type != :adminType OR user.active = :active)', {
          adminType: UserType.LOCAL_ADMIN,
          active: true,
        })
        .getOne();

      if (!user) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const localAuthenticator = await LocalAuthenticator.findOne({
        where: { user: { id: user.id } },
        relations: UserService.getRelations<LocalAuthenticator>(),
      });
      if (!localAuthenticator) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const context: AuthenticationContext = {
        roleManager: this.roleManager,
        tokenHandler: this.tokenHandler,
      };

      const result = await new AuthenticationService().HashAuthentication(body.password,
        localAuthenticator, context);

      if (!result) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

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
   * @tags authenticate - Operations of authentication controller
   * @param {AuthenticationResetTokenRequest} request.body.required - The reset token.
   * @return 204 - Successfully reset
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 403 - Authentication error (`INVALID_RESET_TOKEN`, `RESET_TOKEN_EXPIRED`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   */
  public async resetLocalUsingToken(req: Request, res: Response): Promise<void> {
    const body = req.body as AuthenticationResetTokenRequest;
    this.logger.trace('authentication.reset_local');

    try {
      const service = new AuthenticationService();
      const resetToken = await service.isResetTokenRequestValid(body);
      if (!resetToken) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_RESET_TOKEN', 'Invalid request.');
        return;
      }

      if (AuthenticationService.isTokenExpired(resetToken)) {
        sendError<AuthErrorResponse>(res, 403, 'RESET_TOKEN_EXPIRED', 'Token expired.');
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

  /**
   * POST /authentication/local/reset
   * @summary Creates a reset token for the local authentication
   * @operationId resetLocal
   * @tags authenticate - Operations of authentication controller
   * @param {ResetLocalRequest} request.body.required - The reset info.
   * @return 204 - Creation success
   * @return {ValidationResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async createResetToken(req: Request, res: Response): Promise<void> {
    const body = req.body as ResetLocalRequest;
    this.logger.trace('authentication.request_reset');
    try {
      // Email-based lookup is specific to local auth; UserService.getOptions does not support email filter
      const user = await User.findOne({
        where: { email: body.accountMail, deleted: false, type: UserType.LOCAL_USER },
      });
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

  /**
   * POST /authentication/key
   * @summary Key login and hand out token.
   * @operationId keyAuthentication
   * @tags authenticate - Operations of authentication controller
   * @param {AuthenticationKeyRequest} request.body.required - The key login.
   * @return {AuthenticationResponse} 200 - The created json web token.
   * @return {ValidationResponse} 400 - Validation error.
   * @return {AuthErrorResponse} 403 - Authentication error (`INVALID_CREDENTIALS`).
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`).
   */
  public async keyLogin(req: Request, res: Response): Promise<void> {
    const body = req.body as AuthenticationKeyRequest;
    this.logger.trace('authentication.key_login', { userId: body.userId });

    try {
      const user = await User.findOne(UserService.getOptions({ id: body.userId, allowPos: true }));

      if (!user) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const keyAuthenticator = await KeyAuthenticator.findOne({
        where: { user: { id: body.userId } },
        relations: UserService.getRelations<KeyAuthenticator>({ pos: true }),
      });
      if (!keyAuthenticator) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const context: AuthenticationContext = {
        roleManager: this.roleManager,
        tokenHandler: this.tokenHandler,
      };

      const result = await new AuthenticationService().HashAuthentication(body.key,
        keyAuthenticator, context);

      if (!result) {
        sendError<AuthErrorResponse>(res, 403, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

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
   * @tags authenticate - Operations of authentication controller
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
      const userOptions = UserService.getOptions({ id: body.userId });
      const user = await User.findOne(userOptions);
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
