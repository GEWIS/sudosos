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
 * @module internal/request-filters
 */

import { RequestWithToken } from '../../../middleware/token-middleware';
import { asDate, asNumber, asStrictBoolean } from '../../../helpers/validators';
import { InvalidInputError } from '../../../errors';
import { AuditAction, AuditEntityType, SystemActor } from '../../../entity/audit/audit-log-entry';
import { AuditLogFilterParameters } from '../../../service/audit-service';

export function parseAuditLogFilterParameters(req: RequestWithToken): AuditLogFilterParameters {
  const { systemActor, action, entityType, entityId } = req.query;
  if (systemActor !== undefined && !Object.values(SystemActor).includes(systemActor as SystemActor)) {
    throw new InvalidInputError(`Invalid systemActor '${systemActor}'. Must be one of: ${Object.values(SystemActor).join(', ')}`);
  }
  if (action !== undefined && !Object.values(AuditAction).includes(action as AuditAction)) {
    throw new InvalidInputError(`Invalid action '${action}'. Must be one of: ${Object.values(AuditAction).join(', ')}`);
  }
  if (entityType !== undefined && !Object.values(AuditEntityType).includes(entityType as AuditEntityType)) {
    throw new InvalidInputError(`Invalid entityType '${entityType}'. Must be one of: ${Object.values(AuditEntityType).join(', ')}`);
  }
  if (entityId !== undefined && (typeof entityId !== 'string' || entityId.length === 0 || entityId.length > 64)) {
    throw new InvalidInputError('Invalid entityId. Must be a single non-empty value of at most 64 characters.');
  }
  return {
    actorId: asNumber(req.query.actorId),
    systemActor: systemActor as SystemActor | undefined,
    automated: asStrictBoolean(req.query.automated, 'automated'),
    action: action as AuditAction,
    entityType: entityType as AuditEntityType,
    entityId: entityId as string | undefined,
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
  };
}
