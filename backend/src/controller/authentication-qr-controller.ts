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
 * Handles the point-of-sale side and the status of QR code authentication sessions.
 * Mounted after the token middleware: every endpoint needs a token.
 *
 * ## Internal Implementation Notes
 * - Only a point of sale (a non-lesser `POINT_OF_SALE` token) can generate, claim or cancel a session,
 *   and a session is bound to the point of sale that generated it.
 * - The status endpoint is read by the wallet before confirming, so it names the point of sale.
 * - Confirmation lives in AuthenticationSecureController (`/authentication/qr/{sessionId}/confirm`).
 * - Session expiration is configurable via environment variables (default: 5 minutes).
 *
 * @module internal/controllers
 * @promote
 */

import { Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TokenHandler from '../authentication/token-handler';
import QRService from '../service/qr-service';
import AuthenticationService from '../service/authentication-service';
import UserService from '../service/user-service';
import { QRStatusResponse } from './response/authentication-qr-response';
import {
  InternalServerErrorResponse,
  QRErrorResponse,
  sendError,
} from './response/error-response';

export default class AuthenticationQRController extends BaseController {
  private logger: Logger = log4js.getLogger('AuthenticationQRController');

  protected tokenHandler: TokenHandler;

  public constructor(options: BaseControllerOptions, tokenHandler: TokenHandler) {
    super(options);
    this.configureLogger(this.logger);
    this.tokenHandler = tokenHandler;
  }

  public getPolicy(): Policy {
    return {
      '/generate': {
        POST: {
          policy: async () => true,
          handler: this.generateQRCode.bind(this),
        },
      },
      '/:sessionId/status': {
        GET: {
          policy: async () => true,
          handler: this.getQRStatus.bind(this),
        },
      },
      '/:sessionId/claim': {
        POST: {
          policy: async () => true,
          handler: this.claimQRCode.bind(this),
        },
      },
      '/:sessionId/cancel': {
        POST: {
          policy: async () => true,
          handler: this.cancelQRCode.bind(this),
        },
      },
    };
  }

  /**
   * POST /authentication/qr/generate
   * @summary Generate a QR code for authentication at the calling point of sale
   * @operationId generateQRCode
   * @tags authenticate - Operations of the authentication controller
   * @security JWT
   * @return {QRCodeResponse} 201 - The QR code session information
   * @return {QRErrorResponse} 403 - The token does not belong to a point of sale (`NOT_POINT_OF_SALE`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async generateQRCode(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('authentication.qr_generate');

    try {
      const service = new QRService();
      const pointOfSale = await service.getPointOfSaleOfUser(req.token.user.id);
      if (!pointOfSale) {
        sendError<QRErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only a point of sale can start a QR session.');
        return;
      }

      const qr = await service.create(pointOfSale);
      res.status(201).json(QRService.asQRCodeResponse(qr));
    } catch (error) {
      this.logger.error('authentication.qr_generate.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /authentication/qr/{sessionId}/status
   * @summary Get the status of a QR authentication session and the point of sale that requested it
   * @operationId getQRStatus
   * @tags authenticate - Operations of the authentication controller
   * @security JWT
   * @param {string} sessionId.path.required - The session ID
   * @return {QRStatusResponse} 200 - The session status
   * @return {QRErrorResponse} 404 - Session not found (`SESSION_NOT_FOUND`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async getQRStatus(req: RequestWithToken, res: Response): Promise<void> {
    const { sessionId } = req.params;
    this.logger.trace('authentication.qr_get_status');

    try {
      const service = new QRService();
      const qr = await service.get(sessionId);

      if (!qr) {
        sendError<QRErrorResponse>(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
        return;
      }

      const response: QRStatusResponse = {
        status: qr.status,
        expiresAt: qr.expiresAt.toISOString(),
        pointOfSale: {
          id: qr.pointOfSale.id,
          name: await service.getPointOfSaleName(qr),
        },
      };
      res.json(response);
    } catch (error) {
      this.logger.error('authentication.qr_get_status.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/qr/{sessionId}/claim
   * @summary Claim the token of a confirmed QR session. Only the point of sale that started the session
   * can claim it, until a minute after the confirmation. It may repeat the claim in that time.
   * @operationId claimQRCode
   * @tags authenticate - Operations of the authentication controller
   * @param {string} sessionId.path.required - The session ID
   * @security JWT
   * @return {AuthenticationResponse} 200 - A lesser token of the confirming user, scoped to the point of sale
   * @return {QRPendingResponse} 202 - The session is still waiting for confirmation
   * @return {QRErrorResponse} 403 - Not a point of sale (`NOT_POINT_OF_SALE`), or the session belongs to another one (`SESSION_OWNER_MISMATCH`)
   * @return {QRErrorResponse} 404 - Session or confirming user not found (`SESSION_NOT_FOUND`, `USER_NOT_FOUND`)
   * @return {QRErrorResponse} 409 - Session was cancelled (`SESSION_NOT_PENDING`)
   * @return {QRErrorResponse} 410 - Session expired, or was confirmed more than a minute ago (`SESSION_EXPIRED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async claimQRCode(req: RequestWithToken, res: Response): Promise<void> {
    const { sessionId } = req.params;
    this.logger.trace('authentication.qr_claim');

    try {
      const service = new QRService();
      const pointOfSale = await service.getPointOfSaleOfUser(req.token.user.id);
      if (!pointOfSale) {
        sendError<QRErrorResponse>(res, 403, 'NOT_POINT_OF_SALE', 'Only a point of sale can claim a QR session.');
        return;
      }

      const result = await service.claim(sessionId, pointOfSale);
      switch (result.status) {
        case 'PENDING':
          res.status(202).json(QRService.asQRPendingResponse(result.qr));
          return;
        case 'CONFIRMED': {
          const user = await new UserService().getSingleUser(result.qr.user.id);
          if (!user) {
            sendError<QRErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
            return;
          }

          const authResult = await new AuthenticationService().getSaltedToken({
            user,
            context: {
              roleManager: this.roleManager,
              tokenHandler: this.tokenHandler,
            },
            posId: pointOfSale.id,
            // The version of the till's own token, not the current one: an unpair since then must end this token too.
            posTokenVersion: req.token.posTokenVersion ?? 0,
          });
          res.json(AuthenticationService.asAuthenticationResponse(authResult));
          return;
        }
        case 'SESSION_NOT_FOUND':
          sendError<QRErrorResponse>(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
          return;
        case 'SESSION_OWNER_MISMATCH':
          sendError<QRErrorResponse>(
            res, 403, 'SESSION_OWNER_MISMATCH', 'Only the point of sale that started this session can claim it.',
          );
          return;
        case 'SESSION_NOT_PENDING':
          sendError<QRErrorResponse>(res, 409, 'SESSION_NOT_PENDING', 'Session was cancelled.');
          return;
        case 'SESSION_EXPIRED':
          sendError<QRErrorResponse>(res, 410, 'SESSION_EXPIRED', 'Session has expired.');
          return;
      }
    } catch (error) {
      this.logger.error('authentication.qr_claim.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /authentication/qr/{sessionId}/cancel
   * @summary Cancel QR code authentication. Only the point of sale that started the session can cancel it.
   * @operationId cancelQRCode
   * @tags authenticate - Operations of the authentication controller
   * @param {string} sessionId.path.required - The session ID
   * @security JWT
   * @return 204 - Successfully cancelled, or the session does not exist
   * @return {QRErrorResponse} 403 - The session belongs to another point of sale (`SESSION_OWNER_MISMATCH`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async cancelQRCode(req: RequestWithToken, res: Response): Promise<void> {
    const { sessionId } = req.params;
    this.logger.trace('authentication.qr_cancel');

    try {
      const service = new QRService();
      const qr = await service.get(sessionId);

      if (!qr) {
        res.status(204).send();
        return;
      }

      if (qr.pointOfSale.user.id !== req.token.user.id) {
        sendError<QRErrorResponse>(
          res, 403, 'SESSION_OWNER_MISMATCH', 'Only the point of sale that started this session can cancel it.',
        );
        return;
      }

      await service.cancel(qr);
      res.status(204).send();
    } catch (error) {
      this.logger.error('authentication.qr_cancel.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
