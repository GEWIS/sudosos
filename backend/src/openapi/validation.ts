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
 * Validation of values against the Zod schemas of the API.
 *
 * @module internal/openapi
 */

import type { z } from 'zod';

export interface ValidationOptions {
  /** Accept an absent or empty (`{}`) value. */
  allowBlank?: boolean;
  /** Accept properties that the schema does not define. */
  allowExtraProperties?: boolean;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function isBlank(value: unknown): boolean {
  return value === undefined || value === null
    || (isObject(value) && !Array.isArray(value) && Object.keys(value).length === 0);
}

/**
 * Zod drops unknown properties while parsing, so everything in the input that is missing from
 * the parsed value is unknown. This keeps the schemas free of `additionalProperties: false`,
 * which cannot be combined with `allOf` in the specification.
 */
function unknownProperties(input: unknown, parsed: unknown, path: string): string[] {
  if (!isObject(input) || !isObject(parsed)) return [];
  return Object.keys(input).flatMap((key) => {
    if (input[key] === undefined) return [];
    const keyPath = path ? `${path}.${key}` : key;
    return key in parsed ? unknownProperties(input[key], parsed[key], keyPath) : [keyPath];
  });
}

/**
 * Validate a value against a schema.
 * @returns the validation error messages, empty when the value is valid.
 */
export function validationErrors(
  schema: z.ZodType, value: unknown, options: ValidationOptions = {},
): string[] {
  if (isBlank(value)) return options.allowBlank ? [] : ['Value must not be empty'];

  const result = schema.safeParse(value);
  if (!result.success) {
    return result.error.issues.map(({ path, message }) => (
      path.length > 0 ? `${path.join('.')}: ${message}` : message));
  }
  if (options.allowExtraProperties) return [];
  return unknownProperties(value, result.data, '').map((path) => `${path}: Unknown property`);
}
