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
 * Handles the authenticated side of till pairing. Mounted after the token middleware, so the
 * approving user has a full session.
 *
 * @module internal/controllers
 * @promote
 */

import { Response } from 'express';
import BaseController from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import PointOfSaleService from '../service/point-of-sale-service';
import TillPairingService from '../service/till-pairing-service';
import { getRequestBody } from '../helpers/request-body';
import { getConfiguredLogger } from '../helpers/logging';
import TillPairingConfirmRequest from './request/till-pairing-confirm-request';
import {
  InternalServerErrorResponse,
  TillPairingErrorResponse,
  sendError,
} from './response/error-response';

export default class TillPairingSecureController extends BaseController {
  private logger = getConfiguredLogger('TillPairingSecureController');

  public getPolicy(): Policy {
    return {
      '/confirm': {
        POST: {
          body: { modelName: 'TillPairingConfirmRequest' },
          policy: async (req) => {
            const body = getRequestBody<TillPairingConfirmRequest>(req);
            const relation = await this.confirmRelation(req, body.pointOfSaleId);
            return this.roleManager.can(req.token.roles, 'authenticate', relation, 'User', ['pointOfSale']);
          },
          handler: this.confirm.bind(this),
        },
      },
    };
  }

  /**
   * Computes the RBAC relation from the point of sale in the validated body. Organ membership is
   * read from the database, because the token still lists organs the user has left.
   * @param req - The request carrying the approving user's token.
   * @param pointOfSaleId - The point of sale from the validated request body.
   * @returns `own` for its owner, `organ` when its owner is one of the caller's organs or when
   * the point of sale does not exist (so the handler answers 404), and `all` otherwise.
   */
  private async confirmRelation(
    req: RequestWithToken,
    pointOfSaleId: number,
  ): Promise<string> {
    const pointOfSale = await new PointOfSaleService().getSinglePointOfSaleWithUser(pointOfSaleId);
    if (!pointOfSale) return 'organ';
    if (pointOfSale.owner.id === req.token.user.id) return 'own';

    const organs = await this.roleManager.getUserOrgans(req.token.user);
    if (organs.some((organ) => organ.id === pointOfSale.owner.id)) return 'organ';
    return 'all';
  }

  /**
   * POST /authentication/till-pairing/confirm
   * @summary Approve a pairing session with the code shown on the till
   * @operationId confirmTillPairing
   * @tags authenticate - Operations of the authentication controller
   * @security JWT
   * @param {TillPairingConfirmRequest} request.body.required - The code and point of sale to pair
   * @return 204 - Successfully approved
   * @return {ValidationResponse|TillPairingErrorResponse} 400 - Validation error or wrong code (`INVALID_CODE`)
   * @return {TillPairingErrorResponse} 404 - Point of sale not found (`POS_NOT_FOUND`) or session not found (`SESSION_NOT_FOUND`)
   * @return {TillPairingErrorResponse} 409 - Session was already approved (`SESSION_ALREADY_APPROVED`)
   * @return {TillPairingErrorResponse} 410 - Session expired (`SESSION_EXPIRED`) or closed (`SESSION_CLOSED`)
   * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
   */
  public async confirm(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as TillPairingConfirmRequest;
    this.logger.trace('authentication.till_pairing_confirm', { pointOfSaleId: body.pointOfSaleId });

    try {
      const sessionId = body.sessionId?.trim() || undefined;
      const result = await new TillPairingService().confirm({
        code: body.code,
        pointOfSaleId: body.pointOfSaleId,
        sessionId,
      }, req.token.user);

      switch (result.status) {
        case 'APPROVED':
          res.status(204).send();
          return;
        case 'INVALID_CODE':
          sendError<TillPairingErrorResponse>(res, 400, 'INVALID_CODE', 'Incorrect pairing code.');
          return;
        case 'POS_NOT_FOUND':
          sendError<TillPairingErrorResponse>(res, 404, 'POS_NOT_FOUND', 'Point of sale not found.');
          return;
        case 'SESSION_NOT_FOUND':
          sendError<TillPairingErrorResponse>(res, 404, 'SESSION_NOT_FOUND', 'Session not found.');
          return;
        case 'SESSION_ALREADY_APPROVED':
          sendError<TillPairingErrorResponse>(
            res, 409, 'SESSION_ALREADY_APPROVED', 'Session is already approved.',
          );
          return;
        case 'SESSION_EXPIRED':
          sendError<TillPairingErrorResponse>(res, 410, 'SESSION_EXPIRED', 'Session has expired.');
          return;
        case 'SESSION_CLOSED':
          sendError<TillPairingErrorResponse>(res, 410, 'SESSION_CLOSED', 'Session is closed.');
          return;
      }
    } catch (error) {
      this.logger.error('authentication.till_pairing_confirm.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
