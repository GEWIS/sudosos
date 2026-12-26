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
 * @module internal/errors
 */

import { InvalidInputError } from './invalid-input-error';

/**
 * Validation failures a PaymentRequest answers with a dedicated API code.
 */
export type InvalidPaymentRequestErrorCode =
  | 'INVALID_EXPIRES_AT'
  | 'INVALID_AMOUNT'
  | 'DESCRIPTION_TOO_LONG'
  | 'REASON_REQUIRED'
  | 'REASON_TOO_LONG';

/**
 * Thrown when a PaymentRequest input breaks a specific rule, carrying the API
 * error code to answer with instead of a generic validation error.
 */
export class InvalidPaymentRequestError extends InvalidInputError {
  public readonly code: InvalidPaymentRequestErrorCode;

  public constructor(code: InvalidPaymentRequestErrorCode, message: string) {
    super(message);
    this.name = 'InvalidPaymentRequestError';
    this.code = code;
  }
}
