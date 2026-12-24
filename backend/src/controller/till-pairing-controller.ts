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
 * Handles the public side of till pairing: starting a session and claiming its token. Mounted
 * before the token middleware, because an unpaired till has no token yet.
 *
 * @module internal/controllers
 * @promote
 */

import { Request, Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import TokenHandler from '../authentication/token-handler';
import TillPairingService from '../service/till-pairing-service';
import AuthenticationService from '../service/authentication-service';
import ServerSettingsStore from '../server-settings/server-settings-store';
import { ISettings } from '../entity/server-setting';
import { getConfiguredLogger } from '../helpers/logging';
import TillPairingClaimRequest from './request/till-pairing-claim-request';
import {
  InternalServerErrorResponse,
  TillPairingErrorResponse,
  sendError,
} from './response/error-response';

export default class TillPairingController extends BaseController {
  private logger = getConfiguredLogger('TillPairingController');

  protected tokenHandler: TokenHandler;

  public constructor(options: BaseControllerOptions, tokenHandler: TokenHandler) {
    super(options);
    this.tokenHandler = tokenHandler;
  }

  public getPolicy(): Policy {
    return {
      '/': {
        POST: {
          policy: async () => true,
          handler: this.createSession.bind(this),
        },
      },
      '/:sessionId/claim': {
        POST: {
          body: { modelName: 'TillPairingClaimRequest' },
          policy: async () => true,
          handler: this.claimSession.bind(this),
        },
      },
    };
  }

  /**
   * POST /authentication/till-pairing/sessions
   * @summary Start a pairing session for an unpaired till
   * @operationId createTillPairingSession
   * @tags authenticate - Operations of the authentication controller
   * @return {TillPairingSessionResponse} 201 - The pairing session, with the secret and code shown only here
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async createSession(_req: Request, res: Response): Promise<void> {
    this.logger.trace('authentication.till_pairing_create');

    try {
      const created = await new TillPairingService().create();
      res.status(201).json(TillPairingService.asTillPairingSessionResponse(created));
    } catch (error) {
      this.logger.error('authentication.till_pairing_create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/till-pairing/sessions/{sessionId}/claim
   * @summary Claim the token of an approved pairing session
   * @operationId claimTillPairingSession
   * @tags authenticate - Operations of the authentication controller
   * @param {string} sessionId.path.required - The pairing session ID
   * @param {TillPairingClaimRequest} request.body.required - The secret returned when the session was created
   * @return {AuthenticationResponse} 200 - A token for the point-of-sale account
   * @return {TillPairingPendingResponse} 202 - The session is still waiting for approval
   * @return {ValidationResponse} 400 - Validation error
   * @return {TillPairingErrorResponse} 403 - Wrong device secret (`INVALID_DEVICE_SECRET`)
   * @return {TillPairingErrorResponse} 404 - Session not found (`SESSION_NOT_FOUND`)
   * @return {TillPairingErrorResponse} 410 - Session expired (`SESSION_EXPIRED`) or closed (`SESSION_CLOSED`), also when the point of sale was deleted
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async claimSession(req: Request<{ sessionId: string }>, res: Response): Promise<void> {
    const { sessionId } = req.params;
    const { deviceSecret } = req.body as TillPairingClaimRequest;
    this.logger.trace('authentication.till_pairing_claim');

    try {
      const service = new TillPairingService();
      const result = await service.claim(sessionId, deviceSecret);

      switch (result.status) {
        case 'PENDING':
          res.status(202).json(TillPairingService.asPendingClaimResponse(result));
          return;
        case 'APPROVED': {
          const expiry = ServerSettingsStore.getInstance()
            .getSetting('jwtExpiryPointOfSale') as ISettings['jwtExpiryPointOfSale'];
          // The version from the claim, not the current one: an unpair since then must end this token too.
          const authResult = await new AuthenticationService().getSaltedToken({
            user: result.pointOfSale.user,
            context: {
              roleManager: this.roleManager,
              tokenHandler: this.tokenHandler,
            },
            expiry,
            posTokenVersion: result.posTokenVersion,
          });
          res.json(AuthenticationService.asAuthenticationResponse(authResult));
          return;
        }
        case 'INVALID_DEVICE_SECRET':
          sendError<TillPairingErrorResponse>(res, 403, 'INVALID_DEVICE_SECRET', 'Invalid device secret.');
          return;
        case 'SESSION_NOT_FOUND':
          sendError<TillPairingErrorResponse>(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
          return;
        case 'SESSION_EXPIRED':
          sendError<TillPairingErrorResponse>(res, 410, 'SESSION_EXPIRED', 'Session has expired.');
          return;
        case 'SESSION_CLOSED':
          sendError<TillPairingErrorResponse>(res, 410, 'SESSION_CLOSED', 'Session is closed.');
          return;
      }
    } catch (error) {
      this.logger.error('authentication.till_pairing_claim.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
