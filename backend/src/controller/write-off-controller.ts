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

import { Response } from 'express';
import BaseController, { BaseControllerOptions } from './base-controller';
import log4js, { Logger } from 'log4js';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import WriteOffService, { parseWriteOffFilterParameters } from '../service/write-off-service';
import WriteOff from '../entity/transactions/write-off';
import WriteOffRequest from './request/write-off-request';
import User from '../entity/user/user';
import BalanceService from '../service/balance-service';
import { PdfError } from '../errors';
import { PdfUrlResponse } from './response/simple-file-response';
import { asBoolean } from '../helpers/validators';
import WriteOffPdfService from '../service/pdf/write-off-pdf-service';
import AuditService from '../service/audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { AppDataSource } from '../database/database';
import { OpenDepositsError } from '../errors';
import {
  InternalServerErrorResponse,
  OpenDepositsErrorResponse,
  WriteOffErrorResponse,
  sendError,
} from './response/error-response';

/**
 * Controller for the `/writeoffs` endpoints in the {@link write-offs | write-offs}
 * module. `POST /writeoffs` is the only mutating endpoint and is irreversible: it zeroes
 * the user's negative balance and closes the account in one go. The rest are reads and
 * the PDF receipt.
 */
export default class WriteOffController extends BaseController {
  private logger: Logger = log4js.getLogger('WriteOffController');

  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
  }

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
      '/:id(\\d+)/pdf': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'WriteOff', ['*']),
          handler: this.getWriteOffPdf.bind(this),
        },
      },
    };
  }


  /**
   * GET /writeoffs
   * @summary Returns all write-offs in the system.
   * @operationId getAllWriteOffs
   * @tags writeoffs - Operations of the writeoffs controller
   * @security JWT
   * @param {integer} toId.query - Filter on Id of the debtor
   * @param {integer} amount.query - Filter on the amount of the write-off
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
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
    } catch (e) {
      sendError<WriteOffErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const filters = parseWriteOffFilterParameters(req);
      const [writeOffs, count] = await WriteOffService.getWriteOffs(
        filters, { take, skip },
      );
      res.json(toResponse(writeOffs.map(WriteOffService.asWriteOffResponse), count, { take, skip }));
    } catch (error) {
      this.logger.error('write_off.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /writeoffs/{id}
   * @summary Get a single write-off
   * @operationId getSingleWriteOff
   * @tags writeoffs - Operations of the writeoff controller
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
      const options = WriteOffService.getOptions({ writeOffId });
      const writeOff = await WriteOff.findOne({ ...options });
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
   * POST /writeoffs
   * @summary Creates a new write-off in the system. Creating a write-off will also close and delete the user's account.
   * @operationId createWriteOff
   * @tags writeoffs - Operations of the writeoff controller
   * @param {WriteOffRequest} request.body.required - New write off
   * @security JWT
   * @return {WriteOffResponse} 200 - The created write off.
   * @return {WriteOffErrorResponse} 400 - Validation error
   * @return {WriteOffErrorResponse} 404 - User not found
   * @return {OpenDepositsErrorResponse} 409 - A Stripe deposit to the user is processing or paid but not yet credited (`DEPOSIT_PENDING`)
   * @return {InternalServerErrorResponse} 500 - Internal server error.
   */
  public async createWriteOff(req: RequestWithToken, res: Response): Promise<void> {
    const body = req.body as WriteOffRequest;
    this.logger.trace('write_off.create', { request: body });

    try {
      const user = await User.findOne({ where: { id: body.toId, deleted: false } });
      if (!user) {
        sendError<WriteOffErrorResponse>(res, 404, 'USER_NOT_FOUND', 'User not found.');
        return;
      }

      const balance = await new BalanceService().getBalance(user.id);
      if (balance.amount.amount > 0) {
        sendError<WriteOffErrorResponse>(res, 400, 'USER_HAS_BALANCE', 'User has balance, cannot create write off.');
        return;
      }

      const writeOff = await AppDataSource.manager.transaction(async (manager) => {
        const created = await new WriteOffService(manager).createWriteOffAndCloseUser(user);
        await new AuditService(manager).log(req.token.user, {
          action: AuditAction.WRITE_OFF_CREATE,
          entityType: AuditEntityType.WRITE_OFF,
          entityId: created.id,
          changes: { toId: user.id, amount: created.amount.toObject() },
        });
        return created;
      });

      res.status(200).json(WriteOffService.asWriteOffResponse(writeOff));
    } catch (error) {
      if (error instanceof OpenDepositsError) {
        sendError<OpenDepositsErrorResponse>(res, 409, 'DEPOSIT_PENDING', error.message);
        return;
      }
      this.logger.error('write_off.create.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  /**
   * GET /writeoffs/{id}/pdf
   * @summary Get a write-off pdf
   * @operationId getWriteOffPdf
   * @tags writeoffs - Operations of the writeoff controller
   * @security JWT
   * @param {integer} id.path.required - The ID of the write-off object that should be returned
   * @param {boolean} force.query - Whether to force regeneration of the pdf
   * @return {PdfUrlResponse} 200 - The pdf location information.
   * @return {WriteOffErrorResponse} 404 - Nonexistent write off id
   * @return {InternalServerErrorResponse} 500 - Internal server error
   * @return {WriteOffErrorResponse} 502 - PDF generation failed
   */
  public async getWriteOffPdf(req: RequestWithToken, res: Response): Promise<void> {
    const { id } = req.params;
    const writeOffId = parseInt(id, 10);
    this.logger.trace('write_off.get_pdf', { id });

    try {
      const force = !!asBoolean(req.query.force);
      const writeOff = await WriteOff.findOne({ where: { id: writeOffId }, relations: {
        transfer: true,
      } });
      if (!writeOff) {
        sendError<WriteOffErrorResponse>(res, 404, 'WRITE_OFF_NOT_FOUND', 'Write Off not found.');
        return;
      }

      const pdf = await new WriteOffPdfService().getOrCreate(writeOff, force);

      res.status(200).json({ pdf: pdf.downloadName } as PdfUrlResponse);
    } catch (error) {
      this.logger.error('write_off.get_pdf.failed', error);
      if (error instanceof PdfError) {
        sendError<WriteOffErrorResponse>(res, 502, 'PDF_SERVICE_FAILED', 'PDF Generator service failed.');
        return;
      }
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
