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
import type { ApiKeyErrorCode, RbacAssignmentErrorCode, RbacErrorCode } from '../../errors';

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
 * @property {string} code.required - enum:MAINTENANCE_MODE,LESSER_TOKEN_FORBIDDEN,LESSER_TOKEN_OWN_ONLY,TOS_NOT_ACCEPTED,API_KEY_FORBIDDEN - Reason the request was rejected by server or token restrictions
 * @property {string} message.required - Human-readable error message
 */
export type RestrictionErrorResponse = ErrorResponse<
| 'MAINTENANCE_MODE'
| 'LESSER_TOKEN_FORBIDDEN'
| 'LESSER_TOKEN_OWN_ONLY'
| 'TOS_NOT_ACCEPTED'
| 'API_KEY_FORBIDDEN'
>;

/**
 * @typedef {object} PolicyErrorResponse
 * @property {string} code.required - enum:INSUFFICIENT_PERMISSIONS - Reason the RBAC policy rejected the request
 * @property {string} message.required - Human-readable error message
 */
export type PolicyErrorResponse = ErrorResponse<'INSUFFICIENT_PERMISSIONS'>;

/**
 * @typedef {object} AcceptTosErrorResponse
 * @property {string} code.required - enum:NOT_CURRENT_VERSION,ALREADY_ACCEPTED,PAYOUT_REQUEST_OPEN - Reason the ToS acceptance was rejected
 * @property {string} message.required - Human-readable error message
 */
export type AcceptTosErrorResponse = ErrorResponse<'NOT_CURRENT_VERSION' | 'ALREADY_ACCEPTED' | 'PAYOUT_REQUEST_OPEN'>;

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
 * @typedef {object} TillPairingErrorResponse
 * @property {string} code.required - enum:INVALID_CODE,POS_NOT_FOUND,SESSION_NOT_FOUND,SESSION_ALREADY_APPROVED,SESSION_EXPIRED,SESSION_CLOSED,INVALID_DEVICE_SECRET - Reason the till pairing request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TillPairingErrorResponse = ErrorResponse<
| 'INVALID_CODE'
| 'POS_NOT_FOUND'
| 'SESSION_NOT_FOUND'
| 'SESSION_ALREADY_APPROVED'
| 'SESSION_EXPIRED'
| 'SESSION_CLOSED'
| 'INVALID_DEVICE_SECRET'
>;

/**
 * @typedef {object} TokenErrorResponse
 * @property {string} code.required - enum:MISSING_TOKEN,INVALID_TOKEN,API_KEY_EXPIRED - Reason the authorization header was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TokenErrorResponse = ErrorResponse<'MISSING_TOKEN' | 'INVALID_TOKEN' | 'API_KEY_EXPIRED'>;

/**
 * @typedef {object} UpdateLocalErrorResponse
 * @property {string} code.required - enum:CURRENT_PASSWORD_REQUIRED,INVALID_CURRENT_PASSWORD - Reason the change of the local password or email address was rejected
 * @property {string} message.required - Human-readable error message
 */
export type UpdateLocalErrorResponse = ErrorResponse<'CURRENT_PASSWORD_REQUIRED' | 'INVALID_CURRENT_PASSWORD'>;

/**
 * @typedef {object} OpenDepositsErrorResponse
 * @property {string} code.required - enum:DEPOSIT_PENDING - A Stripe deposit or payment link to the account is processing or paid but not yet credited
 * @property {string} message.required - Human-readable error message
 */
export type OpenDepositsErrorResponse = ErrorResponse<'DEPOSIT_PENDING'>;

/**
 * @typedef {object} UserInactiveErrorResponse
 * @property {string} code.required - enum:USER_INACTIVE - A payment of this amount to the account cannot start now: an inactive account can only pay off its exact debt, one payment at a time
 * @property {string} message.required - Human-readable error message
 */
export type UserInactiveErrorResponse = ErrorResponse<'USER_INACTIVE'>;

/**
 * @typedef {object} PayoutRequestOpenErrorResponse
 * @property {string} code.required - enum:PAYOUT_REQUEST_OPEN - A payout request of the account waits for a decision, so no payment to it can start
 * @property {string} message.required - Human-readable error message
 */
export type PayoutRequestOpenErrorResponse = ErrorResponse<'PAYOUT_REQUEST_OPEN'>;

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
 * @property {string} code.required - enum:INVALID_FILTER,INVALID_POS_TOKEN,INVALID_TRANSACTION,INSUFFICIENT_BALANCE,IDEMPOTENCY_KEY_REUSED,TRANSACTION_DELETED,TRANSACTION_NOT_FOUND,TRANSACTION_UPDATE_FAILED,TERMINAL_PAID_TRANSACTION,PDF_SERVICE_FAILED,POS_REQUIRES_AUTHENTICATION,NOT_POS_CASHIER - Reason the transaction request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TransactionErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'INVALID_POS_TOKEN'
| 'INVALID_TRANSACTION'
| 'INSUFFICIENT_BALANCE'
| 'IDEMPOTENCY_KEY_REUSED'
| 'TRANSACTION_DELETED'
| 'TRANSACTION_NOT_FOUND'
| 'TRANSACTION_UPDATE_FAILED'
| 'TERMINAL_PAID_TRANSACTION'
| 'PDF_SERVICE_FAILED'
| 'POS_REQUIRES_AUTHENTICATION'
| 'NOT_POS_CASHIER'
>;

/**
 * @typedef {object} TerminalPaymentErrorResponse
 * @property {string} code.required - enum:INVALID_TERMINAL_PAYMENT,UNSUPPORTED_USER_TYPE,POS_REQUIRES_AUTHENTICATION,NOT_POS_CASHIER,TERMINAL_PAYMENT_NOT_FOUND,TERMINAL_PAYMENT_ALREADY_PAID,TERMINAL_PAYMENT_CANCELLED,TERMINAL_NOT_FOUND,TERMINAL_UNAVAILABLE,TERMINAL_PAYMENT_NOT_CANCELLABLE - Reason the terminal payment request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TerminalPaymentErrorResponse = ErrorResponse<
| 'INVALID_TERMINAL_PAYMENT'
| 'UNSUPPORTED_USER_TYPE'
| 'POS_REQUIRES_AUTHENTICATION'
| 'NOT_POS_CASHIER'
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
 * @typedef {object} BalanceErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,INVALID_DATE,MISSING_DATE,USER_NOT_FOUND - Reason the balance request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type BalanceErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'INVALID_DATE'
| 'MISSING_DATE'
| 'USER_NOT_FOUND'
>;

/**
 * @typedef {object} DebtorErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,FINE_HANDOUT_EVENT_NOT_FOUND,FINE_NOT_FOUND,USER_DELETED,FINES_ALREADY_HANDED_OUT,PDF_SERVICE_FAILED,INVALID_DATE_RANGE,FINE_REPORT_NOT_FOUND,OVERLAPPING_REPORT,REPORTED_FINE,REPORTED_FINE_HANDOUT,REPORTED_WAIVER,VAT_GROUP_NOT_CONFIGURED,FINE_REPORT_CANCELLED,PDF_NOT_FOUND - Reason the debtor request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type DebtorErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'FINE_HANDOUT_EVENT_NOT_FOUND'
| 'FINE_NOT_FOUND'
| 'USER_DELETED'
| 'FINES_ALREADY_HANDED_OUT'
| 'PDF_SERVICE_FAILED'
| 'INVALID_DATE_RANGE'
| 'FINE_REPORT_NOT_FOUND'
| 'OVERLAPPING_REPORT'
| 'REPORTED_FINE'
| 'REPORTED_FINE_HANDOUT'
| 'REPORTED_WAIVER'
| 'VAT_GROUP_NOT_CONFIGURED'
| 'FINE_REPORT_CANCELLED'
| 'PDF_NOT_FOUND'
>;

/**
 * @typedef {object} InactiveAdministrativeCostErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,COST_NOT_FOUND,USER_DELETED,INSUFFICIENT_BALANCE,NOT_IMPLEMENTED,PDF_SERVICE_FAILED,INVALID_DATE_RANGE,COST_REPORT_NOT_FOUND,OVERLAPPING_REPORT,REPORTED_COST,VAT_GROUP_NOT_CONFIGURED,COST_REPORT_CANCELLED,PDF_NOT_FOUND - Reason the inactive administrative cost request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type InactiveAdministrativeCostErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'COST_NOT_FOUND'
| 'USER_DELETED'
| 'INSUFFICIENT_BALANCE'
| 'NOT_IMPLEMENTED'
| 'PDF_SERVICE_FAILED'
| 'INVALID_DATE_RANGE'
| 'COST_REPORT_NOT_FOUND'
| 'COST_REPORT_CANCELLED'
| 'PDF_NOT_FOUND'
| 'OVERLAPPING_REPORT'
| 'REPORTED_COST'
| 'VAT_GROUP_NOT_CONFIGURED'
>;

/**
 * @typedef {object} InvoiceErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,INVOICE_NOT_FOUND,TRANSACTION_NOT_FOUND,INVOICE_CONFLICT,USER_NOT_FOUND,INVOICE_USER_NOT_FOUND,INVALID_USER_TYPE,PDF_SERVICE_FAILED,PDF_NOT_FOUND - Reason the invoice request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type InvoiceErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'INVOICE_NOT_FOUND'
| 'TRANSACTION_NOT_FOUND'
| 'INVOICE_CONFLICT'
| 'USER_NOT_FOUND'
| 'INVOICE_USER_NOT_FOUND'
| 'INVALID_USER_TYPE'
| 'PDF_SERVICE_FAILED'
| 'PDF_NOT_FOUND'
>;

/**
 * @typedef {object} PaymentRequestErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,PAYMENT_REQUEST_NOT_FOUND,BENEFICIARY_NOT_FOUND,INVALID_EXPIRES_AT,INVALID_AMOUNT,DESCRIPTION_TOO_LONG,INVALID_BENEFICIARY,USER_DELETED,USER_INACTIVE,INVALID_STATE_TRANSITION,PAYMENT_IN_PROGRESS,REASON_REQUIRED,REASON_TOO_LONG - Reason the payment request operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type PaymentRequestErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'PAYMENT_REQUEST_NOT_FOUND'
| 'BENEFICIARY_NOT_FOUND'
| 'INVALID_EXPIRES_AT'
| 'INVALID_AMOUNT'
| 'DESCRIPTION_TOO_LONG'
| 'INVALID_BENEFICIARY'
| 'USER_DELETED'
| 'USER_INACTIVE'
| 'INVALID_STATE_TRANSITION'
| 'PAYMENT_IN_PROGRESS'
| 'REASON_REQUIRED'
| 'REASON_TOO_LONG'
>;

/**
 * @typedef {object} PayoutRequestErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,INVALID_AMOUNT,PAYOUT_REQUEST_NOT_FOUND,PAYOUT_REQUEST_NOT_APPROVED,USER_NOT_FOUND,INVALID_USER_TYPE,CLOSE_ACCOUNT_NOT_ALLOWED,USER_DELETED,OPEN_REQUEST_EXISTS,INSUFFICIENT_BALANCE,DEPOSIT_PENDING,AMOUNT_CHANGED,FORBIDDEN_STATE_CHANGE,INVALID_STATE_TRANSITION,PDF_SERVICE_FAILED - Reason the payout request operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type PayoutRequestErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'INVALID_AMOUNT'
| 'PAYOUT_REQUEST_NOT_FOUND'
| 'PAYOUT_REQUEST_NOT_APPROVED'
| 'USER_NOT_FOUND'
| 'INVALID_USER_TYPE'
| 'CLOSE_ACCOUNT_NOT_ALLOWED'
| 'USER_DELETED'
| 'OPEN_REQUEST_EXISTS'
| 'INSUFFICIENT_BALANCE'
| 'DEPOSIT_PENDING'
| 'AMOUNT_CHANGED'
| 'FORBIDDEN_STATE_CHANGE'
| 'INVALID_STATE_TRANSITION'
| 'PDF_SERVICE_FAILED'
>;

/**
 * @typedef {object} SellerPayoutErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,SELLER_PAYOUT_NOT_FOUND,USER_NOT_FOUND,INVALID_USER_TYPE,INVALID_DATE,INVALID_DATE_RANGE,EMPTY_WINDOW,OVERLAPPING_WINDOW,SELLER_PAYOUT_REVERSED,USER_DELETED,PDF_SERVICE_FAILED,PDF_NOT_FOUND - Reason the seller payout operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type SellerPayoutErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'SELLER_PAYOUT_NOT_FOUND'
| 'USER_NOT_FOUND'
| 'INVALID_USER_TYPE'
| 'INVALID_DATE'
| 'INVALID_DATE_RANGE'
| 'EMPTY_WINDOW'
| 'OVERLAPPING_WINDOW'
| 'SELLER_PAYOUT_REVERSED'
| 'USER_DELETED'
| 'PDF_SERVICE_FAILED'
| 'PDF_NOT_FOUND'
>;

/**
 * @typedef {object} TransferErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,MISSING_PARTY,SAME_PARTY,INVALID_AMOUNT,USER_NOT_FOUND,USER_TYPE_NOT_ALLOWED,DESCRIPTION_REQUIRED,DESCRIPTION_TOO_LONG,VAT_GROUP_NOT_FOUND,INVALID_CREATED_AT,TRANSFER_NOT_FOUND,TRANSFER_REFERENCED,TRANSFER_ALREADY_REVERSED,TRANSFER_IS_REVERSAL,USER_DELETED,PDF_SERVICE_FAILED,DECORATED_TRANSFER - Reason the transfer operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TransferErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'MISSING_PARTY'
| 'SAME_PARTY'
| 'INVALID_AMOUNT'
| 'USER_NOT_FOUND'
| 'USER_TYPE_NOT_ALLOWED'
| 'DESCRIPTION_REQUIRED'
| 'DESCRIPTION_TOO_LONG'
| 'VAT_GROUP_NOT_FOUND'
| 'INVALID_CREATED_AT'
| 'TRANSFER_NOT_FOUND'
| 'TRANSFER_REFERENCED'
| 'TRANSFER_ALREADY_REVERSED'
| 'TRANSFER_IS_REVERSAL'
| 'USER_DELETED'
| 'PDF_SERVICE_FAILED'
| 'DECORATED_TRANSFER'
>;

/**
 * @typedef {object} VatGroupErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,VAT_GROUP_NOT_FOUND,INVALID_VAT_GROUP,CANNOT_CREATE_DELETED,VAT_GROUP_IN_USE,VAT_GROUP_CONFIGURED - Reason the VAT group operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type VatGroupErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'VAT_GROUP_NOT_FOUND'
| 'INVALID_VAT_GROUP'
| 'CANNOT_CREATE_DELETED'
| 'VAT_GROUP_IN_USE'
| 'VAT_GROUP_CONFIGURED'
>;

/**
 * @typedef {object} WriteOffErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,WRITE_OFF_NOT_FOUND,USER_NOT_FOUND,CANNOT_WRITE_OFF_SELF,INVALID_USER_TYPE,USER_HAS_BALANCE,VAT_GROUP_NOT_CONFIGURED,WRITE_OFF_WITHOUT_TRANSFER,PDF_SERVICE_FAILED - Reason the write-off operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type WriteOffErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'WRITE_OFF_NOT_FOUND'
| 'USER_NOT_FOUND'
| 'CANNOT_WRITE_OFF_SELF'
| 'INVALID_USER_TYPE'
| 'USER_HAS_BALANCE'
| 'VAT_GROUP_NOT_CONFIGURED'
| 'WRITE_OFF_WITHOUT_TRANSFER'
| 'PDF_SERVICE_FAILED'
>;

/**
 * @typedef {object} BannerErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,INVALID_UPLOAD,BANNER_NOT_FOUND - Reason the banner operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type BannerErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'INVALID_UPLOAD'
| 'BANNER_NOT_FOUND'
>;

/**
 * @typedef {object} ContainerErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,CONTAINER_NOT_FOUND,OWNER_NOT_FOUND - Reason the container operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type ContainerErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'CONTAINER_NOT_FOUND'
| 'OWNER_NOT_FOUND'
>;

/**
 * @typedef {object} PointOfSaleErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,POS_NOT_FOUND,POS_REVISION_NOT_FOUND,POS_REVISION_OUTDATED,OWNER_NOT_FOUND - Reason the point of sale operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type PointOfSaleErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'POS_NOT_FOUND'
| 'POS_REVISION_NOT_FOUND'
| 'POS_REVISION_OUTDATED'
| 'OWNER_NOT_FOUND'
>;

/**
 * @typedef {object} ProductCategoryErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,INVALID_PRODUCT_CATEGORY,PRODUCT_CATEGORY_NOT_FOUND,PRODUCT_CATEGORY_HAS_CHILDREN,PRODUCT_CATEGORY_IN_USE - Reason the product category operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type ProductCategoryErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'INVALID_PRODUCT_CATEGORY'
| 'PRODUCT_CATEGORY_NOT_FOUND'
| 'PRODUCT_CATEGORY_HAS_CHILDREN'
| 'PRODUCT_CATEGORY_IN_USE'
>;

/**
 * @typedef {object} ProductErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,OWNER_NOT_FOUND,PRODUCT_NOT_FOUND,INVALID_UPLOAD,INVALID_VAT_GROUP - Reason the product operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type ProductErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'OWNER_NOT_FOUND'
| 'PRODUCT_NOT_FOUND'
| 'INVALID_UPLOAD'
| 'INVALID_VAT_GROUP'
>;

/**
 * `VALIDATION_ERROR` comes from the request body validation and is a
 * `ValidationResponse`, which also carries `valid` and `errors`.
 * @typedef {object} RbacErrorResponse
 * @property {string} code.required - enum:VALIDATION_ERROR,ROLE_NOT_FOUND,PERMISSION_NOT_FOUND,SYSTEM_DEFAULT_ROLE,DUPLICATE_PERMISSIONS,INVALID_ROLE_NAME,DUPLICATE_ROLE_NAME,RESERVED_ROLE_NAME,INVALID_PERMISSION,UNKNOWN_PERMISSION,ROLE_ESCALATION,ROLE_MANAGEMENT_LOCKOUT - Reason the RBAC operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type RbacErrorResponse = ErrorResponse<RbacErrorCode | 'VALIDATION_ERROR'>;

/**
 * @typedef {object} UserNotificationPreferenceErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,PREFERENCE_NOT_FOUND,PREFERENCE_ID_MISMATCH,MANDATORY_PREFERENCE - Reason the notification preference operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type UserNotificationPreferenceErrorResponse = ErrorResponse<
| 'INVALID_FILTER'
| 'PREFERENCE_NOT_FOUND'
| 'PREFERENCE_ID_MISMATCH'
| 'MANDATORY_PREFERENCE'
>;

/**
 * `VALIDATION_ERROR` comes from request body validation and is a
 * `ValidationResponse`, which also carries `valid` and `errors`.
 * @typedef {object} UserErrorResponse
 * @property {string} code.required - enum:VALIDATION_ERROR,INVALID_FILTER,UNKNOWN_USER_TYPE,USER_NOT_FOUND,ROLE_NOT_FOUND,SYSTEM_DEFAULT_ROLE,NO_SAVED_NFC,NFC_NOT_FOUND,NFC_ALREADY_IN_USE,INVALID_USER_TYPE,EMAIL_ALREADY_IN_USE,DELETE_VIA_PATCH_FORBIDDEN,INVALID_FIELD,INVALID_EXPIRY_DATE,CANNOT_DELETE_SELF,NON_ZERO_BALANCE,PAYOUT_REQUEST_OPEN,USER_NOT_DELETED,NO_FINES,INVALID_WAIVE_AMOUNT,WRAPPED_NOT_FOUND,INVALID_THEME_CHOICE,INVALID_THEME,INVALID_USER_TYPE_CHANGE,USER_ALREADY_HAS_TYPE,MISSING_EMAIL,MISSING_MEMBER_ID,PDF_SERVICE_FAILED,ROLE_ESCALATION,ROLE_MANAGEMENT_LOCKOUT,REPORTED_WAIVER,POS_NOT_FOUND,QUICK_BUY_FORBIDDEN,API_KEY_ACCOUNT_NAME - Reason the user operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type UserErrorResponse = ErrorResponse<
| 'VALIDATION_ERROR'
| 'INVALID_FILTER'
| 'UNKNOWN_USER_TYPE'
| 'USER_NOT_FOUND'
| 'ROLE_NOT_FOUND'
| 'SYSTEM_DEFAULT_ROLE'
| 'NO_SAVED_NFC'
| 'NFC_NOT_FOUND'
| 'NFC_ALREADY_IN_USE'
| 'INVALID_USER_TYPE'
| 'EMAIL_ALREADY_IN_USE'
| 'DELETE_VIA_PATCH_FORBIDDEN'
| 'INVALID_FIELD'
| 'INVALID_EXPIRY_DATE'
| 'CANNOT_DELETE_SELF'
| 'NON_ZERO_BALANCE'
| 'PAYOUT_REQUEST_OPEN'
| 'USER_NOT_DELETED'
| 'NO_FINES'
| 'INVALID_WAIVE_AMOUNT'
| 'WRAPPED_NOT_FOUND'
| 'QUICK_BUY_FORBIDDEN'
| 'INVALID_THEME_CHOICE'
| 'INVALID_THEME'
| 'INVALID_USER_TYPE_CHANGE'
| 'USER_ALREADY_HAS_TYPE'
| 'MISSING_EMAIL'
| 'MISSING_MEMBER_ID'
| 'PDF_SERVICE_FAILED'
| 'ROLE_ESCALATION'
| 'ROLE_MANAGEMENT_LOCKOUT'
| 'REPORTED_WAIVER'
| 'POS_NOT_FOUND'
| 'API_KEY_ACCOUNT_NAME'
>;

/**
 * @typedef {object} MethodNotAllowedErrorResponse
 * @property {string} code.required - enum:METHOD_NOT_ALLOWED - HTTP method is not supported on this route
 * @property {string} message.required - Human-readable error message
 */
export type MethodNotAllowedErrorResponse = ErrorResponse<'METHOD_NOT_ALLOWED'>;

/**
 * @typedef {object} SimpleFileErrorResponse
 * @property {string} code.required - enum:INVALID_UPLOAD,FILE_NOT_FOUND - Reason the file operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type SimpleFileErrorResponse = ErrorResponse<'INVALID_UPLOAD' | 'FILE_NOT_FOUND'>;

/**
 * @typedef {object} RootErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER - Reason the public route request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type RootErrorResponse = ErrorResponse<'INVALID_FILTER'>;

/**
 * @typedef {object} ServerSettingsErrorResponse
 * @property {string} code.required - enum:INVALID_SERVICE_MESSAGE,PRODUCT_CATEGORY_NOT_FOUND - Reason the server setting update was rejected
 * @property {string} message.required - Human-readable error message
 */
export type ServerSettingsErrorResponse = ErrorResponse<'INVALID_SERVICE_MESSAGE' | 'PRODUCT_CATEGORY_NOT_FOUND'>;

/**
 * @typedef {object} SyncErrorResponse
 * @property {string} code.required - enum:INVALID_SERVICE,NO_SYNC_SERVICES,SYNC_ALREADY_RUNNING - Reason the sync operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type SyncErrorResponse = ErrorResponse<'INVALID_SERVICE' | 'NO_SYNC_SERVICES' | 'SYNC_ALREADY_RUNNING'>;

/**
 * @typedef {object} SyncForbiddenErrorResponse
 * @property {string} code.required - enum:TOS_NOT_ACCEPTED,LESSER_TOKEN_FORBIDDEN,INSUFFICIENT_PERMISSIONS - Reason access to the sync operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type SyncForbiddenErrorResponse = ErrorResponse<
| 'TOS_NOT_ACCEPTED'
| 'LESSER_TOKEN_FORBIDDEN'
| 'INSUFFICIENT_PERMISSIONS'
>;

/**
 * @typedef {object} AuditErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER - Reason the audit log request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type AuditErrorResponse = ErrorResponse<'INVALID_FILTER'>;

/**
 * Sent by the global error middleware when the request body cannot be read
 * (too large, unsupported encoding, aborted, ...). Not documented as a Swagger
 * schema, since it is not specific to any route.
 */
export type RequestBodyErrorResponse = ErrorResponse<'PAYLOAD_TOO_LARGE' | 'INVALID_REQUEST_BODY'>;

/**
 * @typedef {object} StripeDepositLimitResponse
 * @property {string} code.required - enum:AMOUNT_TOO_LOW,AMOUNT_TOO_HIGH - Violated top-up limit
 * @property {string} message.required - Description of the limit violation
 */
export type StripeDepositLimitResponse = ErrorResponse<'AMOUNT_TOO_LOW' | 'AMOUNT_TOO_HIGH'>;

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
 * Returns the HTTP status an RBAC error code is answered with.
 */
export function rbacErrorStatus(code: RbacErrorCode | RbacAssignmentErrorCode): 400 | 403 | 404 | 409 {
  return RBAC_ERROR_STATUS[code];
}

/**
 * `VALIDATION_ERROR` comes from the request body validation and is a
 * `ValidationResponse`, which also carries `valid` and `errors`.
 * @typedef {object} ApiKeyErrorResponse
 * @property {string} code.required - enum:VALIDATION_ERROR,API_KEY_NOT_FOUND,INVALID_API_KEY_NAME,DUPLICATE_API_KEY_NAME,INVALID_EXPIRY,SCOPE_NOT_ALLOWED,SCOPE_ESCALATION,API_KEY_CHANGED,API_KEY_EXPIRED - Reason the API key operation was rejected
 * @property {string} message.required - Human-readable error message
 */
export type ApiKeyErrorResponse = ErrorResponse<ApiKeyErrorCode | 'VALIDATION_ERROR'>;

const API_KEY_ERROR_STATUS: Record<ApiKeyErrorCode, 400 | 403 | 404 | 409> = {
  API_KEY_NOT_FOUND: 404,
  INVALID_API_KEY_NAME: 400,
  DUPLICATE_API_KEY_NAME: 409,
  INVALID_EXPIRY: 400,
  SCOPE_NOT_ALLOWED: 400,
  SCOPE_ESCALATION: 403,
  API_KEY_CHANGED: 409,
  API_KEY_EXPIRED: 409,
};

/**
 * Returns the HTTP status an API key error code is answered with.
 */
export function apiKeyErrorStatus(code: ApiKeyErrorCode): 400 | 403 | 404 | 409 {
  return API_KEY_ERROR_STATUS[code];
}

/**
 * @typedef {object} TaskErrorResponse
 * @property {string} code.required - enum:INVALID_FILTER,INVALID_TASK_ID,TASK_NOT_FOUND,TASK_NOT_RETRYABLE - Reason the task request was rejected
 * @property {string} message.required - Human-readable error message
 */
export type TaskErrorResponse = ErrorResponse<'INVALID_FILTER' | 'INVALID_TASK_ID' | 'TASK_NOT_FOUND' | 'TASK_NOT_RETRYABLE'>;
