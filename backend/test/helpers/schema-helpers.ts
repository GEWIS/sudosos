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

import type { z } from 'zod';
import { ValidationOptions, validationErrors } from '../../src/openapi/validation';

/**
 * Validates a value against an API schema, in the same way as request bodies are validated.
 * Properties that the schema does not define are errors by default, so that a response
 * cannot contain undocumented properties.
 */
export function validateSchema(schema: z.ZodType, value: unknown, options?: ValidationOptions) {
  const errors = validationErrors(schema, value, options);
  return { valid: errors.length === 0, errors };
}
