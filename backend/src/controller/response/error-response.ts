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
 * Shared structured error response types.
 *
 * @module
 * @hidden
 */

/**
 * @typedef {object} ErrorResponse
 * @property {string} code.required - Machine-readable error code
 * @property {string} message.required - Human-readable error message
 */
export interface ErrorResponse<C extends string = string> {
  code: C;
  message: string;
}

/**
 * @typedef {object} AcceptTosErrorResponse
 * @property {string} code.required - enum:NOT_CURRENT_VERSION,ALREADY_ACCEPTED - Reason the ToS acceptance was rejected
 * @property {string} message.required - Human-readable error message
 */
export type AcceptTosErrorResponse = ErrorResponse<'NOT_CURRENT_VERSION' | 'ALREADY_ACCEPTED'>;

/**
 * @typedef {object} QRErrorResponse
 * @property {string} code.required - enum:SESSION_NOT_FOUND,SESSION_EXPIRED,SESSION_NOT_PENDING,USER_NOT_FOUND,NOT_POINT_OF_SALE,SESSION_OWNER_MISMATCH - Reason the QR authentication request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type QRErrorResponse = ErrorResponse<
| 'SESSION_NOT_FOUND'
| 'SESSION_EXPIRED'
| 'SESSION_NOT_PENDING'
| 'USER_NOT_FOUND'
| 'NOT_POINT_OF_SALE'
| 'SESSION_OWNER_MISMATCH'
>;

/**
 * @typedef {object} TokenErrorResponse
 * @property {string} code.required - enum:MISSING_TOKEN,INVALID_TOKEN - Reason the JWT authorization header was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TokenErrorResponse = ErrorResponse<'MISSING_TOKEN' | 'INVALID_TOKEN'>;

/**
 * @typedef {object} UpdateLocalErrorResponse
 * @property {string} code.required - enum:CURRENT_PASSWORD_REQUIRED,INVALID_CURRENT_PASSWORD - Reason the local password change was rejected
 * @property {string} message.required - Human-readable error message
 */
export type UpdateLocalErrorResponse = ErrorResponse<'CURRENT_PASSWORD_REQUIRED' | 'INVALID_CURRENT_PASSWORD'>;

/**
 * @typedef {object} OpenDepositsErrorResponse
 * @property {string} code.required - enum:DEPOSIT_PENDING - A Stripe deposit to the account is processing or paid but not yet credited
 * @property {string} message.required - Human-readable error message
 */
export type OpenDepositsErrorResponse = ErrorResponse<'DEPOSIT_PENDING'>;

/**
 * @typedef {object} IdempotencyKeyErrorResponse
 * @property {string} code.required - enum:IDEMPOTENCY_KEY_REUSED - The Idempotency-Key was already used for a request with another body
 * @property {string} message.required - Human-readable error message
 */
export type IdempotencyKeyErrorResponse = ErrorResponse<'IDEMPOTENCY_KEY_REUSED'>;
