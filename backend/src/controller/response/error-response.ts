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
import { z } from 'zod';
import type { RbacAssignmentErrorCode, RbacErrorCode } from '../../errors';

export interface ErrorResponse<C extends string = string> {
  /** Machine-readable error code */
  code: C;
  /** Human-readable error message */
  message: string;
}

/**
 * Defines a named error response schema that can carry the given codes.
 * @param name - the name of the schema in the OpenAPI specification.
 * @param codes - the machine-readable error codes.
 * @param description - when these codes are returned.
 * @param note - extra documentation of the schema itself.
 */
function errorResponse<const Code extends string>(name: string, codes: readonly Code[], description: string, note?: string) {
  return z.object({
    code: z.enum(codes).meta({ description }),
    message: z.string().meta({ description: 'Human-readable error message' }),
  }).meta({ id: name, ...(note && { description: note }) });
}

export const InternalServerErrorResponse = errorResponse('InternalServerErrorResponse', [
  'INTERNAL_SERVER_ERROR',
], 'Unexpected internal server error');
export type InternalServerErrorResponse = z.infer<typeof InternalServerErrorResponse>;

export const RestrictionErrorResponse = errorResponse('RestrictionErrorResponse', [
  'MAINTENANCE_MODE',
  'LESSER_TOKEN_FORBIDDEN',
  'LESSER_TOKEN_OWN_ONLY',
  'TOS_NOT_ACCEPTED',
], 'Reason the request was rejected by server or token restrictions');
export type RestrictionErrorResponse = z.infer<typeof RestrictionErrorResponse>;

export const PolicyErrorResponse = errorResponse('PolicyErrorResponse', [
  'INSUFFICIENT_PERMISSIONS',
], 'Reason the RBAC policy rejected the request');
export type PolicyErrorResponse = z.infer<typeof PolicyErrorResponse>;

export const AcceptTosErrorResponse = errorResponse('AcceptTosErrorResponse', [
  'NOT_CURRENT_VERSION',
  'ALREADY_ACCEPTED',
], 'Reason the ToS acceptance was rejected');
export type AcceptTosErrorResponse = z.infer<typeof AcceptTosErrorResponse>;

export const QRErrorResponse = errorResponse('QRErrorResponse', [
  'SESSION_NOT_FOUND',
  'SESSION_EXPIRED',
  'SESSION_NOT_PENDING',
  'USER_NOT_FOUND',
  'NOT_POINT_OF_SALE',
  'SESSION_OWNER_MISMATCH',
], 'Reason the QR authentication request was rejected');
export type QRErrorResponse = z.infer<typeof QRErrorResponse>;

export const TokenErrorResponse = errorResponse('TokenErrorResponse', [
  'MISSING_TOKEN',
  'INVALID_TOKEN',
], 'Reason the JWT authorization header was rejected');
export type TokenErrorResponse = z.infer<typeof TokenErrorResponse>;

export const UpdateLocalErrorResponse = errorResponse('UpdateLocalErrorResponse', [
  'CURRENT_PASSWORD_REQUIRED',
  'INVALID_CURRENT_PASSWORD',
], 'Reason the local password change was rejected');
export type UpdateLocalErrorResponse = z.infer<typeof UpdateLocalErrorResponse>;

export const OpenDepositsErrorResponse = errorResponse('OpenDepositsErrorResponse', [
  'DEPOSIT_PENDING',
], 'A Stripe deposit to the account is processing or paid but not yet credited');
export type OpenDepositsErrorResponse = z.infer<typeof OpenDepositsErrorResponse>;

export const IdempotencyKeyErrorResponse = errorResponse('IdempotencyKeyErrorResponse', [
  'IDEMPOTENCY_KEY_REUSED',
], 'The Idempotency-Key was already used for a request with another body');
export type IdempotencyKeyErrorResponse = z.infer<typeof IdempotencyKeyErrorResponse>;

export const AuthErrorResponse = errorResponse('AuthErrorResponse', [
  'INVALID_CREDENTIALS',
  'INVALID_GEWISWEB_TOKEN',
  'LDAP_DISABLED',
  'INVALID_RESET_TOKEN',
  'RESET_TOKEN_EXPIRED',
  'USER_NOT_FOUND',
  'POS_NOT_FOUND',
  'NOT_POINT_OF_SALE',
  'POS_MISMATCH',
], 'Reason the authentication request was rejected');
export type AuthErrorResponse = z.infer<typeof AuthErrorResponse>;

export const StripeErrorResponse = errorResponse('StripeErrorResponse', [
  'INVALID_DEPOSIT_ID',
  'DEPOSIT_NOT_FOUND',
], 'Reason the Stripe request was rejected');
export type StripeErrorResponse = z.infer<typeof StripeErrorResponse>;

export const StripeWebhookErrorResponse = errorResponse('StripeWebhookErrorResponse', [
  'INVALID_WEBHOOK_SIGNATURE',
  'PAYMENT_INTENT_NOT_FOUND',
], 'Reason the Stripe webhook event was rejected');
export type StripeWebhookErrorResponse = z.infer<typeof StripeWebhookErrorResponse>;

export const TransactionErrorResponse = errorResponse('TransactionErrorResponse', [
  'INVALID_FILTER',
  'INVALID_POS_TOKEN',
  'INVALID_TRANSACTION',
  'INSUFFICIENT_BALANCE',
  'TRANSACTION_NOT_FOUND',
  'TRANSACTION_UPDATE_FAILED',
  'TERMINAL_PAID_TRANSACTION',
  'PDF_SERVICE_FAILED',
  'POS_REQUIRES_AUTHENTICATION',
  'NOT_POS_CASHIER',
], 'Reason the transaction request was rejected');
export type TransactionErrorResponse = z.infer<typeof TransactionErrorResponse>;

export const TerminalPaymentErrorResponse = errorResponse('TerminalPaymentErrorResponse', [
  'INVALID_TERMINAL_PAYMENT',
  'UNSUPPORTED_USER_TYPE',
  'POS_REQUIRES_AUTHENTICATION',
  'NOT_POS_CASHIER',
  'TERMINAL_PAYMENT_NOT_FOUND',
  'TERMINAL_PAYMENT_ALREADY_PAID',
  'TERMINAL_PAYMENT_CANCELLED',
  'TERMINAL_NOT_FOUND',
  'TERMINAL_UNAVAILABLE',
  'TERMINAL_PAYMENT_NOT_CANCELLABLE',
], 'Reason the terminal payment request was rejected');
export type TerminalPaymentErrorResponse = z.infer<typeof TerminalPaymentErrorResponse>;

export const TermsOfServiceErrorResponse = errorResponse('TermsOfServiceErrorResponse', [
  'MISSING_VERSION',
  'TOS_NOT_FOUND',
], 'Reason the terms of service request was rejected');
export type TermsOfServiceErrorResponse = z.infer<typeof TermsOfServiceErrorResponse>;

export const BalanceErrorResponse = errorResponse('BalanceErrorResponse', [
  'INVALID_FILTER',
  'INVALID_DATE',
  'MISSING_DATE',
  'USER_NOT_FOUND',
], 'Reason the balance request was rejected');
export type BalanceErrorResponse = z.infer<typeof BalanceErrorResponse>;

export const DebtorErrorResponse = errorResponse('DebtorErrorResponse', [
  'INVALID_FILTER',
  'FINE_HANDOUT_EVENT_NOT_FOUND',
  'FINE_NOT_FOUND',
  'PDF_SERVICE_FAILED',
], 'Reason the debtor request was rejected');
export type DebtorErrorResponse = z.infer<typeof DebtorErrorResponse>;

export const InactiveAdministrativeCostErrorResponse = errorResponse('InactiveAdministrativeCostErrorResponse', [
  'INVALID_FILTER',
  'COST_NOT_FOUND',
  'NOT_IMPLEMENTED',
  'PDF_SERVICE_FAILED',
], 'Reason the inactive administrative cost request was rejected');
export type InactiveAdministrativeCostErrorResponse = z.infer<typeof InactiveAdministrativeCostErrorResponse>;

export const InvoiceErrorResponse = errorResponse('InvoiceErrorResponse', [
  'INVALID_FILTER',
  'INVOICE_NOT_FOUND',
  'TRANSACTION_NOT_FOUND',
  'INVOICE_CONFLICT',
  'USER_NOT_FOUND',
  'INVOICE_USER_NOT_FOUND',
  'INVALID_USER_TYPE',
  'PDF_SERVICE_FAILED',
], 'Reason the invoice request was rejected');
export type InvoiceErrorResponse = z.infer<typeof InvoiceErrorResponse>;

export const PaymentRequestErrorResponse = errorResponse('PaymentRequestErrorResponse', [
  'INVALID_FILTER',
  'PAYMENT_REQUEST_NOT_FOUND',
  'BENEFICIARY_NOT_FOUND',
  'INVALID_EXPIRES_AT',
  'INVALID_BENEFICIARY',
  'INVALID_STATE_TRANSITION',
  'REASON_REQUIRED',
], 'Reason the payment request operation was rejected');
export type PaymentRequestErrorResponse = z.infer<typeof PaymentRequestErrorResponse>;

export const PayoutRequestErrorResponse = errorResponse('PayoutRequestErrorResponse', [
  'INVALID_FILTER',
  'INVALID_AMOUNT',
  'PAYOUT_REQUEST_NOT_FOUND',
  'USER_NOT_FOUND',
  'INSUFFICIENT_BALANCE',
  'FORBIDDEN_STATE_CHANGE',
  'INVALID_STATE_TRANSITION',
  'PDF_SERVICE_FAILED',
], 'Reason the payout request operation was rejected');
export type PayoutRequestErrorResponse = z.infer<typeof PayoutRequestErrorResponse>;

export const SellerPayoutErrorResponse = errorResponse('SellerPayoutErrorResponse', [
  'INVALID_FILTER',
  'SELLER_PAYOUT_NOT_FOUND',
  'USER_NOT_FOUND',
  'INVALID_DATE',
  'INVALID_DATE_RANGE',
  'OVERLAPPING_WINDOW',
  'PDF_SERVICE_FAILED',
], 'Reason the seller payout operation was rejected');
export type SellerPayoutErrorResponse = z.infer<typeof SellerPayoutErrorResponse>;

export const TransferErrorResponse = errorResponse('TransferErrorResponse', [
  'INVALID_FILTER',
  'MISSING_PARTY',
  'SAME_PARTY',
  'INVALID_AMOUNT',
  'USER_NOT_FOUND',
  'USER_TYPE_NOT_ALLOWED',
  'DESCRIPTION_REQUIRED',
  'DESCRIPTION_TOO_LONG',
  'VAT_GROUP_NOT_FOUND',
  'INVALID_CREATED_AT',
  'TRANSFER_NOT_FOUND',
  'TRANSFER_REFERENCED',
  'PDF_SERVICE_FAILED',
  'DECORATED_TRANSFER',
], 'Reason the transfer operation was rejected');
export type TransferErrorResponse = z.infer<typeof TransferErrorResponse>;

export const VatGroupErrorResponse = errorResponse('VatGroupErrorResponse', [
  'INVALID_FILTER',
  'VAT_GROUP_NOT_FOUND',
  'INVALID_VAT_GROUP',
  'CANNOT_CREATE_DELETED',
  'VAT_GROUP_IN_USE',
], 'Reason the VAT group operation was rejected');
export type VatGroupErrorResponse = z.infer<typeof VatGroupErrorResponse>;

export const WriteOffErrorResponse = errorResponse('WriteOffErrorResponse', [
  'INVALID_FILTER',
  'WRITE_OFF_NOT_FOUND',
  'USER_NOT_FOUND',
  'USER_HAS_BALANCE',
  'PDF_SERVICE_FAILED',
], 'Reason the write-off operation was rejected');
export type WriteOffErrorResponse = z.infer<typeof WriteOffErrorResponse>;

export const BannerErrorResponse = errorResponse('BannerErrorResponse', [
  'INVALID_FILTER',
  'INVALID_UPLOAD',
  'BANNER_NOT_FOUND',
], 'Reason the banner operation was rejected');
export type BannerErrorResponse = z.infer<typeof BannerErrorResponse>;

export const ContainerErrorResponse = errorResponse('ContainerErrorResponse', [
  'INVALID_FILTER',
  'CONTAINER_NOT_FOUND',
  'OWNER_NOT_FOUND',
], 'Reason the container operation was rejected');
export type ContainerErrorResponse = z.infer<typeof ContainerErrorResponse>;

export const PointOfSaleErrorResponse = errorResponse('PointOfSaleErrorResponse', [
  'INVALID_FILTER',
  'POS_NOT_FOUND',
  'POS_REVISION_NOT_FOUND',
  'OWNER_NOT_FOUND',
], 'Reason the point of sale operation was rejected');
export type PointOfSaleErrorResponse = z.infer<typeof PointOfSaleErrorResponse>;

export const ProductCategoryErrorResponse = errorResponse('ProductCategoryErrorResponse', [
  'INVALID_FILTER',
  'INVALID_PRODUCT_CATEGORY',
  'PRODUCT_CATEGORY_NOT_FOUND',
  'PRODUCT_CATEGORY_HAS_CHILDREN',
  'PRODUCT_CATEGORY_IN_USE',
], 'Reason the product category operation was rejected');
export type ProductCategoryErrorResponse = z.infer<typeof ProductCategoryErrorResponse>;

export const ProductErrorResponse = errorResponse('ProductErrorResponse', [
  'INVALID_FILTER',
  'OWNER_NOT_FOUND',
  'PRODUCT_NOT_FOUND',
  'INVALID_UPLOAD',
], 'Reason the product operation was rejected');
export type ProductErrorResponse = z.infer<typeof ProductErrorResponse>;

export const RbacErrorResponse = errorResponse('RbacErrorResponse', [
  'VALIDATION_ERROR',
  'ROLE_NOT_FOUND',
  'PERMISSION_NOT_FOUND',
  'SYSTEM_DEFAULT_ROLE',
  'DUPLICATE_PERMISSIONS',
  'INVALID_ROLE_NAME',
  'DUPLICATE_ROLE_NAME',
  'RESERVED_ROLE_NAME',
  'INVALID_PERMISSION',
  'UNKNOWN_PERMISSION',
  'ROLE_ESCALATION',
  'ROLE_MANAGEMENT_LOCKOUT',
], 'Reason the RBAC operation was rejected', '`VALIDATION_ERROR` comes from the request body validation and is a `ValidationResponse`, which also carries `valid` and `errors`.');
export type RbacErrorResponse = z.infer<typeof RbacErrorResponse>;

export const UserNotificationPreferenceErrorResponse = errorResponse('UserNotificationPreferenceErrorResponse', [
  'INVALID_FILTER',
  'PREFERENCE_NOT_FOUND',
  'PREFERENCE_ID_MISMATCH',
  'MANDATORY_PREFERENCE',
], 'Reason the notification preference operation was rejected');
export type UserNotificationPreferenceErrorResponse = z.infer<typeof UserNotificationPreferenceErrorResponse>;

export const UserErrorResponse = errorResponse('UserErrorResponse', [
  'VALIDATION_ERROR',
  'INVALID_FILTER',
  'UNKNOWN_USER_TYPE',
  'USER_NOT_FOUND',
  'ROLE_NOT_FOUND',
  'SYSTEM_DEFAULT_ROLE',
  'NO_SAVED_NFC',
  'NFC_NOT_FOUND',
  'INVALID_USER_TYPE',
  'EMAIL_ALREADY_IN_USE',
  'DELETE_VIA_PATCH_FORBIDDEN',
  'INVALID_FIELD',
  'INVALID_EXPIRY_DATE',
  'CANNOT_DELETE_SELF',
  'NON_ZERO_BALANCE',
  'NO_FINES',
  'INVALID_WAIVE_AMOUNT',
  'WRAPPED_NOT_FOUND',
  'INVALID_THEME_CHOICE',
  'INVALID_THEME',
  'INVALID_USER_TYPE_CHANGE',
  'USER_ALREADY_HAS_TYPE',
  'MISSING_EMAIL',
  'MISSING_MEMBER_ID',
  'PDF_SERVICE_FAILED',
  'ROLE_ESCALATION',
  'ROLE_MANAGEMENT_LOCKOUT',
], 'Reason the user operation was rejected', '`VALIDATION_ERROR` comes from the request body validation and is a `ValidationResponse`, which also carries `valid` and `errors`.');
export type UserErrorResponse = z.infer<typeof UserErrorResponse>;

export const MethodNotAllowedErrorResponse = errorResponse('MethodNotAllowedErrorResponse', [
  'METHOD_NOT_ALLOWED',
], 'HTTP method is not supported on this route');
export type MethodNotAllowedErrorResponse = z.infer<typeof MethodNotAllowedErrorResponse>;

export const SimpleFileErrorResponse = errorResponse('SimpleFileErrorResponse', [
  'INVALID_UPLOAD',
  'FILE_NOT_FOUND',
], 'Reason the file operation was rejected');
export type SimpleFileErrorResponse = z.infer<typeof SimpleFileErrorResponse>;

export const RootErrorResponse = errorResponse('RootErrorResponse', [
  'INVALID_FILTER',
], 'Reason the public route request was rejected');
export type RootErrorResponse = z.infer<typeof RootErrorResponse>;

export const SyncErrorResponse = errorResponse('SyncErrorResponse', [
  'INVALID_SERVICE',
  'NO_SYNC_SERVICES',
  'SYNC_SOURCE_UNAVAILABLE',
], 'Reason the sync operation was rejected');
export type SyncErrorResponse = z.infer<typeof SyncErrorResponse>;

export const SyncForbiddenErrorResponse = errorResponse('SyncForbiddenErrorResponse', [
  'TOS_NOT_ACCEPTED',
  'LESSER_TOKEN_FORBIDDEN',
  'INSUFFICIENT_PERMISSIONS',
], 'Reason access to the sync operation was rejected');
export type SyncForbiddenErrorResponse = z.infer<typeof SyncForbiddenErrorResponse>;

export const SyncUnavailableErrorResponse = errorResponse('SyncUnavailableErrorResponse', [
  'MAINTENANCE_MODE',
  'SYNC_SOURCE_UNAVAILABLE',
], 'Reason the sync operation is temporarily unavailable');
export type SyncUnavailableErrorResponse = z.infer<typeof SyncUnavailableErrorResponse>;

export const AuditErrorResponse = errorResponse('AuditErrorResponse', [
  'INVALID_FILTER',
], 'Reason the audit log request was rejected');
export type AuditErrorResponse = z.infer<typeof AuditErrorResponse>;

/**
 * Sent by the global error middleware when the request body cannot be read
 * (too large, unsupported encoding, aborted, ...). Not documented as an OpenAPI
 * schema, since it is not specific to any route.
 */
export type RequestBodyErrorResponse = ErrorResponse<'PAYLOAD_TOO_LARGE' | 'INVALID_REQUEST_BODY'>;

export const StripeDepositLimitResponse = z.object({
  code: z.enum(['AMOUNT_TOO_LOW', 'AMOUNT_TOO_HIGH']).meta({ description: 'Violated top-up limit' }),
  message: z.string().meta({ description: 'Description of the limit violation' }),
}).meta({ id: 'StripeDepositLimitResponse' });
export type StripeDepositLimitResponse = z.infer<typeof StripeDepositLimitResponse>;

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

const RBAC_ERROR_STATUS: Record<RbacErrorCode | RbacAssignmentErrorCode, 400 | 403 | 404 | 409> = {
  ROLE_NOT_FOUND: 404,
  PERMISSION_NOT_FOUND: 404,
  USER_NOT_FOUND: 404,
  SYSTEM_DEFAULT_ROLE: 400,
  DUPLICATE_PERMISSIONS: 409,
  INVALID_ROLE_NAME: 400,
  DUPLICATE_ROLE_NAME: 409,
  RESERVED_ROLE_NAME: 409,
  INVALID_PERMISSION: 400,
  UNKNOWN_PERMISSION: 400,
  ROLE_ESCALATION: 403,
  ROLE_MANAGEMENT_LOCKOUT: 409,
};

/**
 * The HTTP status an RBAC error code is answered with.
 * @param code - the RBAC error code.
 */
export function rbacErrorStatus(code: RbacErrorCode | RbacAssignmentErrorCode): 400 | 403 | 404 | 409 {
  return RBAC_ERROR_STATUS[code];
}
