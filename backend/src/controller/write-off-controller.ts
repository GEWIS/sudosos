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
 * @module write-offs
 */

import UserService from '../service/user-service';
import { Response } from 'express';
import BaseController from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { getConfiguredLogger } from '../helpers/logging';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import WriteOffService, { WriteOffFilterParameters } from '../service/write-off-service';
import { parseWriteOffFilterParameters } from './request/filters/write-off-filters';
import WriteOffRequest from './request/write-off-request';
import {
  ConflictError, HighVatGroupNotConfiguredError, OpenDepositsError, PdfError, WriteOffNotAllowedError,
} from '../errors';
import { ReturnFileType } from '../helpers/pdf';
import { sendPdfOrHtml } from '../helpers/express-pdf';
import WriteOffPdfService from '../service/pdf/write-off-pdf-service';
import {
  InternalServerErrorResponse,
  OpenDepositsErrorResponse,
  WriteOffErrorResponse,
  sendError,
} from './response/error-response';

/**
 * Controller for the `/write-offs` endpoints in the {@link write-offs | write-offs}
 * module. `POST /write-offs` is the only mutating endpoint and is irreversible: it zeroes
 * the user's negative balance and closes the account in one go. The rest are reads and
 * the PDF receipt.
 */
export default class WriteOffController extends BaseController {
  private logger = getConfiguredLogger('WriteOffController');

  public getPolicy(): Policy {
    return {
      '/': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'WriteOff', ['*']),
          handler: this.returnAllWriteOffs.bind(this),
        },
        POST: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'WriteOff', ['*']),
          handler: this.createWriteOff.bind(this),
          body: { modelName: 'WriteOffRequest' },
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'WriteOff', ['*']),
          handler: this.getSingleWriteOff.bind(this),
        },
      },
      '/:id(\\d+)/pdf/download': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'WriteOff', ['*']),
          handler: this.downloadWriteOffPdf.bind(this),
        },
      },
    };
  }


  /**
   * GET /write-offs
   * @summary Returns all write-offs in the system.
   * @operationId getAllWriteOffs
   * @tags writeOffs - Operations of the write-off controller
   * @security JWT
   * @param {integer} toId.query - Filter on Id of the debtor
   * @param {integer} writeOffId.query - Filter on the ID of the write-off
   * @param {integer} take.query - Number of write-offs to return
   * @param {integer} skip.query - Number of write-offs to skip
   * @param {string} fromDate.query - Start date for selected write-offs (inclusive)
   * @param {string} tillDate.query - End date for selected write-offs (exclusive)
   * @return {PaginatedWriteOffResponse} 200 - All existing write-offs
   * @return {WriteOffErrorResponse} 400 - Validation error
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async returnAllWriteOffs(req: RequestWithToken, res: Response): Promise<void> {
    this.logger.trace('write_off.list');

    let take;
    let skip;
    let filters: WriteOffFilterParameters;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
      filters = parseWriteOffFilterParameters(req);
    } catch (e) {
      sendError<WriteOffErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [writeOffs, count] = await new WriteOffService().getWriteOffs(
        filters, { take, skip },
      );
      res.json(toResponse(writeOffs.map(WriteOffService.asWriteOffResponse), count, { take, skip }));
    } catch (error) {
      this.logger.error('write_off.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /write-offs/{id}
   * @summary Get a single write-off
   * @operationId getSingleWriteOff
   * @tags writeOffs - Operations of the write-off controller
   * @param {integer} id.path.required - The ID of the write-off object that should be returned
   * @security JWT
   * @return {WriteOffResponse} 200 - Single write off with given id
   * @return {WriteOffErrorResponse} 404 - Nonexistent write off id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   */
  public async getSingleWriteOff(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    this.logger.trace('write_off.get', { id });

    try {
      const writeOffId = parseInt(id, 10);
      const writeOff = await new WriteOffService().getSingleWriteOff(writeOffId);
      if (!writeOff) {
        sendError<WriteOffErrorResponse>(res, 404, 'WRITE_OFF_NOT_FOUND', 'Unknown write off ID.');
        return;
      }

      res.status(200).json(WriteOffService.asWriteOffResponse(writeOff));
    } catch (error) {
      this.logger.error('write_off.get.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * POST /write-offs
   * @summary Write off the debt of a member or local user. This also closes and deletes their account, and removes its NFC card.
   * @operationId createWriteOff
   * @tags writeOffs - Operations of the write-off controller
   * @param {WriteOffRequest} request.body.required - New write off
   * @security JWT
   * @return {WriteOffResponse} 201 - The created write off.
   * @return {ValidationResponse|WriteOffErrorResponse} 400 - Validation error, your own account (`CANNOT_WRITE_OFF_SELF`) or a user that is not a member or local user (`INVALID_USER_TYPE`)
   * @return {WriteOffErrorResponse} 404 - User not found
   * @return {WriteOffErrorResponse|OpenDepositsErrorResponse} 409 - Non-negative balance (`USER_HAS_BALANCE`), no high VAT group in the server settings (`VAT_GROUP_NOT_CONFIGURED`) or open Stripe deposit or payment link (`DEPOSIT_PENDING`)
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async createWriteOff(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as WriteOffRequest;
    this.logger.trace('write_off.create', { request: body });

    try {
      const user = await new UserService().getSingleUser(body.toId);
      if (!user) {
        sendError<WriteOffErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      const writeOff = await new WriteOffService().createWriteOffAndCloseUser(user, req.token.user);
      res.status(201).json(WriteOffService.asWriteOffResponse(writeOff));
    } catch (error) {
      if (error instanceof WriteOffNotAllowedError) {
        sendError<WriteOffErrorResponse>(res, 400, error.code, error.message);
        return;
      }
      if (error instanceof HighVatGroupNotConfiguredError) {
        sendError<WriteOffErrorResponse>(res, 409, 'VAT_GROUP_NOT_CONFIGURED', 'The high VAT group is not set in the server settings, or it is deleted.');
        return;
      }
      if (error instanceof ConflictError) {
        sendError<WriteOffErrorResponse>(res, 409, 'USER_HAS_BALANCE', 'User has balance, cannot create write off.');
        return;
      }
      if (error instanceof OpenDepositsError) {
        sendError<OpenDepositsErrorResponse>(res, 409, 'DEPOSIT_PENDING', error.message);
        return;
      }
      this.logger.error('write_off.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /write-offs/{id}/pdf/download
   * @summary Download a write-off pdf.
   * @operationId downloadWriteOffPdf
   * @tags writeOffs - Operations of the write-off controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the write-off to download
   * @returns {string} 200 - The requested write-off PDF - application/pdf
   * @return {WriteOffErrorResponse} 404 - Nonexistent write off id
   * @return {WriteOffErrorResponse} 409 - The write-off has no transfer with a VAT group (`WRITE_OFF_WITHOUT_TRANSFER`)
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {WriteOffErrorResponse} 502 - PDF generation failed
   */
  public async downloadWriteOffPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const writeOffId = parseInt(id, 10);
    this.logger.trace('write_off.download_pdf', { id });

    try {
      const writeOff = await new WriteOffService().getSingleWriteOff(writeOffId);
      if (!writeOff) {
        sendError<WriteOffErrorResponse>(res, 404, 'WRITE_OFF_NOT_FOUND', 'Write Off not found.');
        return;
      }

      const data = await new WriteOffPdfService().download(writeOff);
      sendPdfOrHtml(res, data, `write-off-${writeOff.id}`, ReturnFileType.PDF);
    } catch (error) {
      if (error instanceof ConflictError) {
        sendError<WriteOffErrorResponse>(res, 409, 'WRITE_OFF_WITHOUT_TRANSFER', error.message);
        return;
      }
      this.logger.error('write_off.download_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<WriteOffErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
