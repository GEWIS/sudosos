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
 * @hidden
 * @module
 */

import { Response } from 'express';

/**
 * A request body that failed validation. Carries the same `code` and `message`
 * as an `ErrorResponse`, so clients can match every 400 on `code`.
 * @typedef {object} ValidationResponse
 * @property {string} code.required - enum:VALIDATION_ERROR - Machine-readable error code
 * @property {string} message.required - Human-readable error message
 * @property {boolean} valid.required - Whether the request passed validation.
 * @property {Array<string>} errors.required - List of validation error messages.
 */
export interface ValidationResponse {
  code: 'VALIDATION_ERROR';
  message: string;
  valid: boolean;
  errors: string[];
}

/**
 * Send a 400 {@link ValidationResponse} for the given error messages.
 * @param res - the express response.
 * @param errors - the validation error messages.
 */
export function sendValidationError(res: Response, errors: string[]): void {
  const body: ValidationResponse = {
    code: 'VALIDATION_ERROR',
    message: errors.join(' '),
    valid: false,
    errors,
  };
  res.status(400).json(body);
}
