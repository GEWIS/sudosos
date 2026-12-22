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
 * This is the module page of the terms-of-service-controller.
 *
 * @module terms-of-service
 */

import { Request, Response } from 'express';
import log4js, { Logger } from 'log4js';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import TermsOfServiceService from '../service/terms-of-service-service';
import {
  InternalServerErrorResponse,
  sendError,
  TermsOfServiceErrorResponse,
} from './response/error-response';
import { NotFoundError } from '../errors';

export default class TermsOfServiceController extends BaseController {
  /**
     * Reference to the logger instance.
     */
  private logger: Logger = log4js.getLogger('TermsOfServiceController');

  /**
     * Creates a new terms of service controller instance.
     * @param options - The options passed to the base controller.
     */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

  /**
     * @inheritDoc
     */
  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'own', 'TermsOfService', ['*']),
          handler: this.getTOS.bind(this),
        },
      },
    };
  }

  /**
     * GET /terms-of-service
     * @summary Get a terms of service version by version number
     * @operationId getTermsOfService
     * @tags termsOfService - Operations of the terms of service controller
     * @security JWT
     * @param {string} version.query.required - The version of the terms of service to retrieve (e.g. "1.0")
     * @return {TermsOfServiceResponse} 200 - The requested terms of service version
     * @return {TermsOfServiceErrorResponse} 400 - Version query parameter is required (`MISSING_VERSION`)
     * @return {TermsOfServiceErrorResponse} 404 - Terms of service version not found (`TOS_NOT_FOUND`)
     * @return {InternalServerErrorResponse} 500 - Internal server error (`INTERNAL_SERVER_ERROR`)
     */
  public async getTOS(req: Request, res: Response): Promise<void> {
    const { version } = req.query;
    if (!version) {
      sendError<TermsOfServiceErrorResponse>(res, 400, 'MISSING_VERSION', 'The version query parameter is required.');
      return;
    }

    try {
      const tos = await TermsOfServiceService.getTermsOfService(String(version));
      res.json(TermsOfServiceService.asTermsOfServiceResponse(tos));
    } catch (error) {
      if (error instanceof NotFoundError) {
        sendError<TermsOfServiceErrorResponse>(res, 404, 'TOS_NOT_FOUND', error.message);
        return;
      }
      this.logger.error('terms_of_service.get.failed', { version }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}