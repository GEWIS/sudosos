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
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import TokenHandler from '../authentication/token-handler';
import QRService from '../service/qr-service';
import { QRStatusResponse, QRCodeResponse } from './response/authentication-qr-response';
import {
  InternalServerErrorResponse,
  QRErrorResponse,
  sendError,
} from './response/error-response';
import { Operation } from '../openapi/operation';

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
      '/:sessionId/cancel': {
        POST: {
          policy: async () => true,
          handler: this.cancelQRCode.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'post',
    path: '/authentication/qr/generate',
    operationId: 'generateQRCode',
    summary: 'Generate a QR code for authentication at the calling point of sale',
    tag: 'authenticate',
    responses: {
      201: [QRCodeResponse, 'The QR code session information'],
      403: [QRErrorResponse, 'The token does not belong to a point of sale (`NOT_POINT_OF_SALE`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async generateQRCode(req: RequestWithToken, res: Response<QRCodeResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/authentication/qr/{sessionId}/status',
    operationId: 'getQRStatus',
    summary: 'Get the status of a QR authentication session and the point of sale that requested it',
    tag: 'authenticate',
    params: {
      sessionId: z.string().meta({ description: 'The session ID' }),
    },
    responses: {
      200: [QRStatusResponse, 'The session status'],
      404: [QRErrorResponse, 'Session not found (`SESSION_NOT_FOUND`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async getQRStatus(req: RequestWithToken, res: Response<QRStatusResponse>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/authentication/qr/{sessionId}/cancel',
    operationId: 'cancelQRCode',
    summary: 'Cancel QR code authentication. Only the point of sale that started the session can cancel it.',
    tag: 'authenticate',
    params: {
      sessionId: z.string().meta({ description: 'The session ID' }),
    },
    responses: {
      204: 'Successfully cancelled, or the session does not exist',
      403: [QRErrorResponse, 'The session belongs to another point of sale (`SESSION_OWNER_MISMATCH`)'],
      500: [InternalServerErrorResponse, 'Internal server error (`INTERNAL_SERVER_ERROR`)'],
    },
  })
  public async cancelQRCode(req: RequestWithToken, res: Response<never>): Promise<void> {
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
