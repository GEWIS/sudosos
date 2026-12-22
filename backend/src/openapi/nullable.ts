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
 * Helper for nullable fields in Zod schemas.
 *
 * @module internal/openapi
 */

import type { z } from 'zod';

/**
 * Makes a schema nullable. Use this instead of `.nullable()` for a field that is always present:
 * without `strictNullChecks`, Zod infers `.nullable()` fields as optional, so leaving one out of
 * a response would compile.
 */
export function nullable<T extends z.ZodType>(schema: T): z.ZodType<z.output<T> | null> {
  return schema.nullable();
}
