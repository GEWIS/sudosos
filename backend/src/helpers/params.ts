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

import { InvariantViolationError } from '../errors';

/**
 * Converts SQL with :named parameters and a params object
 * to SQL with positional (?) placeholders and a matching array.
 * Handles each parameter only in the order it appears in the SQL.
 */
export function convertToPositional<T extends Record<string, unknown>>(
  sql: string,
  params: T,
): { sql: string; values: Array<T[keyof T]> } {
  const values: unknown[] = [];
  // `:...name` is TypeORM's array spread: one placeholder per element.
  const newSql = sql.replace(/:(\.\.\.)?(\w+)/g, (_match, spread, name) => {
    if (!(name in params)) {
      throw new InvariantViolationError(`Missing param: ${name}`);
    }
    const value = params[name];
    if (!spread) {
      values.push(value);
      return '?';
    }
    if (!Array.isArray(value) || value.length === 0) {
      throw new Error(`Param ${name} must be a non-empty array.`);
    }
    values.push(...value);
    return value.map(() => '?').join(', ');
  });
  return { sql: newSql, values: values as Array<T[keyof T]> };
}
