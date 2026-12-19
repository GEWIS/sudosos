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
 * Shared structured error response types and response helper.
 *
 * @module
 * @hidden
 */

import { Response } from 'express';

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
 * @typedef {object} InternalServerErrorResponse
 * @property {string} code.required - enum:INTERNAL_SERVER_ERROR - Unexpected internal server error
 * @property {string} message.required - Human-readable error message
 */
export type InternalServerErrorResponse = ErrorResponse<'INTERNAL_SERVER_ERROR'>;

/**
 * @typedef {object} RestrictionErrorResponse
 * @property {string} code.required - enum:MAINTENANCE_MODE,LESSER_TOKEN_FORBIDDEN,LESSER_TOKEN_OWN_ONLY,TOS_NOT_ACCEPTED - Reason the request was rejected by server or token restrictions
 * @property {string} message.required - Human-readable error message
 */
export type RestrictionErrorResponse = ErrorResponse<
| 'MAINTENANCE_MODE'
| 'LESSER_TOKEN_FORBIDDEN'
| 'LESSER_TOKEN_OWN_ONLY'
| 'TOS_NOT_ACCEPTED'
>;

/**
 * @typedef {object} PolicyErrorResponse
 * @property {string} code.required - enum:INSUFFICIENT_PERMISSIONS - Reason the RBAC policy rejected the request
 * @property {string} message.required - Human-readable error message
 */
export type PolicyErrorResponse = ErrorResponse<'INSUFFICIENT_PERMISSIONS'>;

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

/**
 * @typedef {object} AuthErrorResponse
 * @property {string} code.required - enum:INVALID_CREDENTIALS,INVALID_GEWISWEB_TOKEN,LDAP_DISABLED,INVALID_RESET_TOKEN,RESET_TOKEN_EXPIRED,USER_NOT_FOUND,POS_NOT_FOUND,NOT_POINT_OF_SALE,POS_MISMATCH - Reason the authentication request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type AuthErrorResponse = ErrorResponse<
| 'INVALID_CREDENTIALS'
| 'INVALID_GEWISWEB_TOKEN'
| 'LDAP_DISABLED'
| 'INVALID_RESET_TOKEN'
| 'RESET_TOKEN_EXPIRED'
| 'USER_NOT_FOUND'
| 'POS_NOT_FOUND'
| 'NOT_POINT_OF_SALE'
| 'POS_MISMATCH'
>;

/**
 * @typedef {object} StripeErrorResponse
 * @property {string} code.required - enum:INVALID_DEPOSIT_ID,DEPOSIT_NOT_FOUND - Reason the Stripe request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type StripeErrorResponse = ErrorResponse<'INVALID_DEPOSIT_ID' | 'DEPOSIT_NOT_FOUND'>;

/**
 * @typedef {object} StripeWebhookErrorResponse
 * @property {string} code.required - enum:INVALID_WEBHOOK_SIGNATURE,PAYMENT_INTENT_NOT_FOUND - Reason the Stripe webhook event was rejected
 * @property {string} message.required - Human-readable error message
 */
export type StripeWebhookErrorResponse = ErrorResponse<'INVALID_WEBHOOK_SIGNATURE' | 'PAYMENT_INTENT_NOT_FOUND'>;

/**
 * @typedef {object} TransactionErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,INVALID_POS_TOKEN,INVALID_TRANSACTION,INSUFFICIENT_BALANCE,TRANSACTION_NOT_FOUND,TRANSACTION_UPDATE_FAILED,TERMINAL_PAID_TRANSACTION,PDF_GENERATION_FAILED - Reason the transaction request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TransactionErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'INVALID_POS_TOKEN'
| 'INVALID_TRANSACTION'
| 'INSUFFICIENT_BALANCE'
| 'TRANSACTION_NOT_FOUND'
| 'TRANSACTION_UPDATE_FAILED'
| 'TERMINAL_PAID_TRANSACTION'
| 'PDF_GENERATION_FAILED'
>;

/**
 * @typedef {object} TerminalPaymentErrorResponse
 * @property {string} code.required - enum:INVALID_TERMINAL_PAYMENT,UNSUPPORTED_USER_TYPE,TERMINAL_PAYMENT_NOT_FOUND,TERMINAL_PAYMENT_ALREADY_PAID,TERMINAL_PAYMENT_CANCELLED,TERMINAL_NOT_FOUND,TERMINAL_UNAVAILABLE,TERMINAL_PAYMENT_NOT_CANCELLABLE - Reason the terminal payment request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TerminalPaymentErrorResponse = ErrorResponse<
| 'INVALID_TERMINAL_PAYMENT'
| 'UNSUPPORTED_USER_TYPE'
| 'TERMINAL_PAYMENT_NOT_FOUND'
| 'TERMINAL_PAYMENT_ALREADY_PAID'
| 'TERMINAL_PAYMENT_CANCELLED'
| 'TERMINAL_NOT_FOUND'
| 'TERMINAL_UNAVAILABLE'
| 'TERMINAL_PAYMENT_NOT_CANCELLABLE'
>;

/**
 * @typedef {object} TermsOfServiceErrorResponse
 * @property {string} code.required - enum:MISSING_VERSION,TOS_NOT_FOUND - Reason the terms of service request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TermsOfServiceErrorResponse = ErrorResponse<'MISSING_VERSION' | 'TOS_NOT_FOUND'>;

/**
 * Send a structured `{ code, message }` JSON error response.
 * Pass a narrower `ErrorResponse` subtype as `T` to type-check `code` against that response's enum.
 */
export function sendError<T extends ErrorResponse = ErrorResponse>(
  res: Response,
  status: number,
  code: T['code'],
  message: string,
): void {
  res.status(status).json({ code, message } satisfies ErrorResponse<T['code']>);
}
