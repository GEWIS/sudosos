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
import BaseController, { BaseControllerOptions } from './base-controller';
import log4js, { Logger } from 'log4js';
import { z } from 'zod';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import WriteOffService from '../service/write-off-service';
import { parseWriteOffFilterParameters } from './request/filters/write-off-filters';
import WriteOffRequest from './request/write-off-request';
import { ConflictError, OpenDepositsError, PdfError } from '../errors';
import { PdfUrlResponse } from './response/simple-file-response';
import { asBoolean } from '../helpers/validators';
import WriteOffPdfService from '../service/pdf/write-off-pdf-service';
import {
  InternalServerErrorResponse,
  OpenDepositsErrorResponse,
  WriteOffErrorResponse,
  sendError,
} from './response/error-response';
import { ValidationResponse } from './response/validation-response';
import { PaginatedWriteOffResponse, WriteOffResponse } from './response/write-off-response';
import { Operation } from '../openapi/operation';

/**
 * Controller for the `/write-offs` endpoints in the {@link write-offs | write-offs}
 * module. `POST /write-offs` is the only mutating endpoint and is irreversible: it zeroes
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
          body: { schema: WriteOffRequest },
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

  @Operation({
    method: 'get',
    path: '/write-offs',
    operationId: 'getAllWriteOffs',
    summary: 'Returns all write-offs in the system.',
    tag: 'writeOffs',
    query: {
      toId: z.int().optional().meta({ description: 'Filter on Id of the debtor' }),
      amount: z.int().optional().meta({ description: 'Filter on the amount of the write-off' }),
      take: z.int().optional().meta({ description: 'Number of write-offs to return' }),
      skip: z.int().optional().meta({ description: 'Number of write-offs to skip' }),
      fromDate: z.string().optional().meta({ description: 'Start date for selected write-offs (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'End date for selected write-offs (exclusive)' }),
    },
    responses: {
      200: [PaginatedWriteOffResponse, 'All existing write-offs'],
      400: [WriteOffErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllWriteOffs(req: RequestWithToken, res: Response<PaginatedWriteOffResponse>): Promise<void> {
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
      const [writeOffs, count] = await new WriteOffService().getWriteOffs(
        filters, { take, skip },
      );
      res.json(toResponse(writeOffs.map(WriteOffService.asWriteOffResponse), count, { take, skip }));
    } catch (error) {
      this.logger.error('write_off.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/write-offs/{id}',
    operationId: 'getSingleWriteOff',
    summary: 'Get a single write-off',
    tag: 'writeOffs',
    params: {
      id: z.int().meta({ description: 'The ID of the write-off object that should be returned' }),
    },
    responses: {
      200: [WriteOffResponse, 'Single write off with given id'],
      404: [WriteOffErrorResponse, 'Nonexistent write off id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async getSingleWriteOff(req: RequestWithToken, res: Response<WriteOffResponse>): Promise<void> {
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

  @Operation({
    method: 'post',
    path: '/write-offs',
    operationId: 'createWriteOff',
    summary: 'Creates a new write-off in the system. Creating a write-off will also close and delete the user\'s account.',
    tag: 'writeOffs',
    body: { schema: WriteOffRequest, description: 'New write off' },
    responses: {
      201: [WriteOffResponse, 'The created write off.'],
      400: [ValidationResponse, 'Validation error'],
      404: [WriteOffErrorResponse, 'User not found'],
      409: [z.xor([WriteOffErrorResponse, OpenDepositsErrorResponse]), 'Non-negative balance (`USER_HAS_BALANCE`) or open Stripe deposit (`DEPOSIT_PENDING`)'],
      500: [InternalServerErrorResponse, 'Internal server error.'],
    },
  })
  public async createWriteOff(req: RequestWithToken, res: Response<WriteOffResponse>): Promise<void> {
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

  @Operation({
    method: 'get',
    path: '/write-offs/{id}/pdf',
    operationId: 'getWriteOffPdf',
    summary: 'Get a write-off pdf',
    tag: 'writeOffs',
    params: {
      id: z.int().meta({ description: 'The ID of the write-off object that should be returned' }),
    },
    query: {
      force: z.boolean().optional().meta({ description: 'Whether to force regeneration of the pdf' }),
    },
    responses: {
      200: [PdfUrlResponse, 'The pdf location information.'],
      404: [WriteOffErrorResponse, 'Nonexistent write off id'],
      500: [InternalServerErrorResponse, 'Internal server error'],
      502: [WriteOffErrorResponse, 'PDF generation failed'],
    },
  })
  public async getWriteOffPdf(req: RequestWithToken, res: Response<PdfUrlResponse>): Promise<void> {
    const { id } = req.params;
    const writeOffId = parseInt(id, 10);
    this.logger.trace('write_off.get_pdf', { id });

    try {
      const force = !!asBoolean(req.query.force);
      const writeOff = await new WriteOffService().getSingleWriteOff(writeOffId);
      if (!writeOff) {
        sendError<WriteOffErrorResponse>(res, 404, 'WRITE_OFF_NOT_FOUND', 'Write Off not found.');
        return;
      }

      const pdf = await new WriteOffPdfService().getOrCreate(writeOff, force);

      res.status(200).json({ pdf: pdf.downloadName });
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
