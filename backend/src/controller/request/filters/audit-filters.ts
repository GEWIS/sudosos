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

/**
 * Parses a query parameter that can be repeated, and leaves out duplicates.
 * @param name - The name of the parameter, for the error message.
 * @param input - The parsed value or values.
 * @param options - The values that are allowed.
 * @returns `undefined` if the parameter is not given.
 * @throws InvalidInputError if any of the values is not allowed.
 */
function asValues<T extends string>(name: string, input: unknown, options: T[]): T[] | undefined {
  if (input === undefined) return undefined;
  // The query parser returns more than 20 repeated values as an object with their indexes as keys.
  const values = typeof input === 'object' ? Object.values(input) : [input];
  const invalid = values.filter((value) => !options.includes(value));
  if (invalid.length > 0) {
    throw new InvalidInputError(`Invalid ${name} '${invalid.join(', ')}'. Must be one of: ${options.join(', ')}`);
  }
  return [...new Set(values)];
}

export function parseAuditLogFilterParameters(req: RequestWithToken): AuditLogFilterParameters {
  const { systemActor, entityId } = req.query;
  const actions = asValues('action', req.query.action, Object.values(AuditAction));
  const entityTypes = asValues('entityType', req.query.entityType, Object.values(AuditEntityType));
  if (systemActor !== undefined && !Object.values(SystemActor).includes(systemActor as SystemActor)) {
    throw new InvalidInputError(`Invalid systemActor '${systemActor}'. Must be one of: ${Object.values(SystemActor).join(', ')}`);
  }
  if (entityId !== undefined && (typeof entityId !== 'string' || entityId.length === 0 || entityId.length > 64)) {
    throw new InvalidInputError('Invalid entityId. Must be a single non-empty value of at most 64 characters.');
  }
  // Ids repeat across entity types, so an id alone does not point to one object.
  if (entityId !== undefined && entityTypes?.length !== 1) {
    throw new InvalidInputError('An entityId needs exactly one entityType.');
  }
  return {
    actorId: asNumber(req.query.actorId),
    systemActor: systemActor as SystemActor | undefined,
    automated: asStrictBoolean(req.query.automated, 'automated'),
    actions,
    entityTypes,
    entityId: entityId as string | undefined,
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
  };
}
