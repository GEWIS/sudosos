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
 * This is the module page of the gewis-authentication-controller.
 *
 * @module GEWIS
 */

import { Request, Response } from 'express';
import * as jwt from 'jsonwebtoken';
import log4js, { Logger } from 'log4js';
import * as util from 'util';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from '../../controller/base-controller';
import Policy from '../../controller/policy';
import TokenHandler from '../../authentication/token-handler';
import GewiswebToken from '../gewisweb-token';
import GewiswebAuthenticationRequest from './request/gewisweb-authentication-request';
import AuthenticationService from '../../service/authentication-service';
import Gewis from '../gewis';
import Config from '../../config';
import AuthenticationLDAPRequest from '../../controller/request/authentication-ldap-request';
import {
  AuthErrorResponse,
  InternalServerErrorResponse,
  sendError,
} from '../../controller/response/error-response';
import AuthenticationResponse from '../../controller/response/authentication-response';
import { ValidationResponse } from '../../controller/response/validation-response';
import { Operation } from '../../openapi/operation';

/**
  * The GEWIS authentication controller is responsible for:
  * - Verifying user authentications.
  * - Handing out json web tokens.
  */
export default class GewisAuthenticationController extends BaseController {
  /**
    * Reference to the logger instance.
    */
  private logger: Logger = log4js.getLogger('GewisAuthenticationController');

  /**
    * Reference to the token handler of the application.
    */
  private tokenHandler: TokenHandler;

  /**
   * The secret key shared with gewisweb for JWT HMAC verification.
   */
  private gewiswebSecret: string;

  /**
    * Creates a new authentication controller instance.
    * @param options - The options passed to the base controller.
    * @param tokenHandler - The token handler for creating signed tokens.
    * @param gewiswebSecret - The shared JWT secret with gewisweb.
    */
  public constructor(
    options: BaseControllerOptions,
    tokenHandler: TokenHandler,
    gewiswebSecret: string,
  ) {
    super(options);
    this.configureLogger(this.logger);
    this.tokenHandler = tokenHandler;
    this.gewiswebSecret = gewiswebSecret;
  }

  /**
    * @inheritdoc
    */
  public getPolicy(): Policy {
    return {
      '/gewisweb': {
        GET: {
          policy: async () => true,
          handler: this.getGEWISWebPublic.bind(this),
        },
        POST: {
          body: { schema: GewiswebAuthenticationRequest },
          policy: async () => true,
          handler: this.gewiswebLogin.bind(this),
        },
      },
      '/gewis/ldap': {
        POST: {
          body: { schema: AuthenticationLDAPRequest },
          policy: async () => true,
          handler: this.ldapLogin.bind(this),
          restrictions: { availableDuringMaintenance: true },
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/authentication/gewisweb',
    operationId: 'getGEWISWebPublic',
    summary: 'Get the GEWISWeb public token used by SudoSOS',
    tag: 'authenticate',
    public: true,
    responses: {
      200: [z.string(), 'Public key'],
    },
  })
  public async getGEWISWebPublic(req: Request, res: Response<string>): Promise<void> {
    this.logger.trace('authentication.get_gewisweb_public_key');

    res.json(Config.get().gewis.gewiswebPublicToken);
  }

  @Operation({
    method: 'post',
    path: '/authentication/gewisweb',
    operationId: 'gewisWebAuthentication',
    summary: 'GEWIS login verification based on gewisweb JWT tokens. This method verifies the validity of the gewisweb JWT token, and returns a SudoSOS token if the GEWIS token is valid.',
    tag: 'authenticate',
    public: true,
    body: { schema: GewiswebAuthenticationRequest, description: 'The mock login.' },
    responses: {
      200: [AuthenticationResponse, 'The created json web token.'],
      400: [ValidationResponse, 'Validation error.'],
      401: [AuthErrorResponse, 'Authentication error (`INVALID_GEWISWEB_TOKEN`, `INVALID_CREDENTIALS`).'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`).'],
    },
  })
  public async gewiswebLogin(req: Request, res: Response<AuthenticationResponse>): Promise<void> {
    const body = req.body as GewiswebAuthenticationRequest;

    try {
      let gewisweb: GewiswebToken;
      try {
        gewisweb = await util.promisify(jwt.verify)
          .bind(null, body.token, this.gewiswebSecret, {
            algorithms: ['HS512'],
            complete: false,
          })();
      } catch (error) {
        // Invalid token supplied.
        sendError<AuthErrorResponse>(res, 401, 'INVALID_GEWISWEB_TOKEN', 'Invalid JWT signature.');
        return;
      }
      // GEWIS Web echoes the nonce the wallet sent when starting the login. A token issued for
      // another login attempt is a replay.
      const memberId = Number(gewisweb.sub);
      if (gewisweb.nonce !== body.nonce || !Number.isInteger(memberId) || memberId <= 0) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }
      this.logger.trace('authentication.gewisweb_login');

      const memberUser = await new Gewis().findOrCreateUserFromWeb(gewisweb);
      if (!memberUser) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }

      const result = await new AuthenticationService().getSaltedToken({
        user: memberUser.user,
        context: { roleManager: this.roleManager, tokenHandler: this.tokenHandler },
        salt: body.nonce,
      });
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.gewisweb_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'post',
    path: '/authentication/gewis/ldap',
    operationId: 'gewisLDAPAuthentication',
    summary: 'LDAP login and hand out token If user has never signed in before this also creates an GEWIS account.',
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
  public async ldapLogin(req: Request, res: Response<AuthenticationResponse>): Promise<void> {
    this.logger.trace('authentication.gewis_ldap_login');

    if (!Config.get().ldap.enabled) {
      sendError<AuthErrorResponse>(res, 503, 'LDAP_DISABLED', 'LDAP authentication is disabled.');
      return;
    }

    try {
      const body = req.body as AuthenticationLDAPRequest;
      const result = await new AuthenticationService().ldapLogin(
        body.accountName,
        body.password,
        { roleManager: this.roleManager, tokenHandler: this.tokenHandler },
        (adUser, manager) => new Gewis(manager).findOrCreateGEWISUserAndBind(adUser),
      );
      if (!result) {
        sendError<AuthErrorResponse>(res, 401, 'INVALID_CREDENTIALS', 'Invalid credentials.');
        return;
      }
      res.json(AuthenticationService.asAuthenticationResponse(result));
    } catch (error) {
      this.logger.error('authentication.gewis_ldap_login.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

}
