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
 * - Only a point of sale (a non-lesser `POINT_OF_SALE` token) can generate or cancel a session,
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
          restrictions: { lesser: false },
        },
      },
      '/:sessionId/status': {
        GET: {
          policy: async () => true,
          handler: this.getQRStatus.bind(this),
          restrictions: { lesser: false },
        },
      },
      '/:sessionId/cancel': {
        POST: {
          policy: async () => true,
          handler: this.cancelQRCode.bind(this),
          restrictions: { lesser: false },
        },
      },
    };
  }

  /**
   * POST /authentication/qr/generate
   * @summary Generate a QR code for authentication at the calling point of sale
   * @operationId generateQRCode
   * @tags authenticate - Operations of authentication controller
   * @security JWT
   * @return {QRCodeResponse} 200 - The QR code session information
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
      res.json(qr.response());
    } catch (error) {
      this.logger.error('authentication.qr_generate.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /authentication/qr/{sessionId}/status
   * @summary Get the status of a QR authentication session and the point of sale that requested it
   * @operationId getQRStatus
   * @tags authenticate - Operations of authentication controller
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
   * POST /authentication/qr/{sessionId}/cancel
   * @summary Cancel QR code authentication. Only the point of sale that started the session can cancel it.
   * @operationId cancelQRCode
   * @tags authenticate - Operations of authentication controller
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
