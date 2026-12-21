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

import { InvalidInputError } from '../errors';

/**
 * This is the module page of the ordering.
 *
 * @module helpers
 */

export enum OrderingDirection {
  ASC = 'ASC',
  DESC = 'DESC',
}

/**
 * Convert the given input to an OrderingDirection object or undefined if correct. Throw error otherwise
 * @throws {InvalidInputError} input not a valid OrderingDirection
 * @param input - case-insensitive, so both `asc` and `ASC` are accepted.
 */
export function asOrderingDirection(input?: any): OrderingDirection | undefined {
  if (input === undefined) return undefined;
  const normalized = typeof input === 'string' ? input.toUpperCase() : input;
  if (!Object.values(OrderingDirection).includes(normalized)) {
    throw new InvalidInputError(`Input '${input}' is not a valid OrderingDirection`);
  }

  return normalized as OrderingDirection;
}
