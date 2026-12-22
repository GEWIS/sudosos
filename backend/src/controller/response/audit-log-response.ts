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
 * This is the module page of the audit-log-response.
 *
 * @module audit-logs
 */

import { z } from 'zod';
import BaseResponse from './base-response';
import { AuditAction, AuditEntityType } from '../../entity/audit/audit-log-entry';
import { BaseUserResponse } from './user-response';
import { PaginationResult } from '../../helpers/pagination';

export const AuditLogEntryResponse = BaseResponse.extend({
  actor: BaseUserResponse.optional().meta({ description: 'The user that performed the mutation, absent once that user has been removed' }),
  actorName: z.string().meta({ description: 'The name the actor had at the time' }),
  action: z.enum(AuditAction).meta({ description: 'The recorded mutation' }),
  entityType: z.enum(AuditEntityType).meta({ description: 'The kind of object that was mutated' }),
  entityId: z.string().optional().meta({ description: 'The id of the object that was mutated' }),
  changes: z.record(z.string(), z.unknown()).optional().meta({ description: 'The fields that changed, keyed by field name' }),
}).meta({ id: 'AuditLogEntryResponse' });
export type AuditLogEntryResponse = z.infer<typeof AuditLogEntryResponse>;

export const PaginatedAuditLogEntryResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(AuditLogEntryResponse).meta({ description: 'Returned audit log entries' }),
}).meta({ id: 'PaginatedAuditLogEntryResponse' });
export type PaginatedAuditLogEntryResponse = z.infer<typeof PaginatedAuditLogEntryResponse>;
