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
 * This is the module page of the audit controller.
 *
 * @module audit-logs
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import AuditService from '../service/audit-service';
import { parseAuditLogFilterParameters } from './request/filters/audit-filters';
import { AuditErrorResponse, InternalServerErrorResponse, sendError } from './response/error-response';
import { parseRequestPagination, toResponse } from '../helpers/pagination';
import { PaginatedAuditLogEntryResponse } from './response/audit-log-response';
import { Operation } from '../openapi/operation';

/**
 * The audit log controller.
 */
export default class AuditController extends BaseController {
  private logger: Logger = log4js.getLogger('AuditController');

  /**
   * Creates a new audit controller instance.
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
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'AuditLog', ['*']),
          handler: this.returnAllAuditLogEntries.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'get',
    path: '/audit-logs',
    operationId: 'getAllAuditLogEntries',
    summary: 'Returns the recorded financial mutations, newest first.',
    tag: 'auditLogs',
    query: {
      actorId: z.int().optional().meta({ description: 'Filter on the user that performed the mutation' }),
      action: z.enum(AuditAction).optional().meta({ description: 'Filter on the recorded mutation' }),
      entityType: z.enum(AuditEntityType).optional().meta({ description: 'Filter on the kind of object that was mutated' }),
      entityId: z.string().optional().meta({ description: 'Filter on the id of the object that was mutated' }),
      fromDate: z.string().optional().meta({ description: 'Filter on mutations recorded on or after this ISO date (inclusive)' }),
      tillDate: z.string().optional().meta({ description: 'Filter on mutations recorded strictly before this ISO date (exclusive)' }),
      take: z.int().optional().meta({ description: 'Number of entries to return' }),
      skip: z.int().optional().meta({ description: 'Number of entries to skip' }),
    },
    responses: {
      200: [PaginatedAuditLogEntryResponse, 'The recorded mutations'],
      400: [AuditErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async returnAllAuditLogEntries(req: RequestWithToken, res: Response<PaginatedAuditLogEntryResponse>): Promise<void> {
    this.logger.trace('audit_log.list', { query: req.query });

    let take;
    let skip;
    let filters;
    try {
      const pagination = parseRequestPagination(req);
      take = pagination.take;
      skip = pagination.skip;
      filters = parseAuditLogFilterParameters(req);
    } catch (e) {
      sendError<AuditErrorResponse>(res, 400, 'INVALID_FILTER', e.message);
      return;
    }

    try {
      const [entries, count] = await new AuditService().getAuditLogEntries(filters, { take, skip });
      res.json(toResponse(
        entries.map(AuditService.asAuditLogEntryResponse), count, { take, skip },
      ));
    } catch (error) {
      this.logger.error('audit_log.list.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
