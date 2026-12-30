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

export { CloseAccountNotAllowedError } from './close-account-not-allowed-error';
export { ApiKeyAccountNameError } from './api-key-account-name-error';
export { ApiKeyError } from './api-key-error';
export type { ApiKeyErrorCode } from './api-key-error';
export { ConfigurationError } from './configuration-error';
export { ConflictError } from './conflict-error';
export { ConflictingPaymentIntentStateError } from './conflicting-payment-intent-state-error';
export { DecoratedTransferError } from './decorated-transfer-error';
export { DeletedUserError } from './deleted-user-error';
export { ExternalServiceError } from './external-service-error';
export { HighVatGroupNotConfiguredError } from './high-vat-group-not-configured-error';
export { IdempotencyKeyReusedError } from './idempotency-key-reused-error';
export { IllegalPaymentRequestTransitionError } from './illegal-payment-request-transition-error';
export { InsufficientBalanceError } from './insufficient-balance-error';
export { InvalidInputError } from './invalid-input-error';
export { InvalidPaymentRequestBeneficiaryError } from './invalid-payment-request-beneficiary-error';
export { InvalidPaymentRequestError } from './invalid-payment-request-error';
export { InvalidStateTransitionError } from './invalid-state-transition-error';
export { InvalidVatGroupError } from './invalid-vat-group-error';
export { InvariantViolationError } from './invariant-violation-error';
export { MandatoryNotificationPreferenceError } from './mandatory-notification-preference-error';
export { NoNotificationChannelError } from './no-notification-channel-error';
export { NotFoundError } from './not-found-error';
export { NotImplementedError } from './not-implemented-error';
export { OpenDepositsError } from './open-deposits-error';
export { OpenPayoutRequestError } from './open-payout-request-error';
export { PaymentInProgressError } from './payment-in-progress-error';
export { PayoutAmountChangedError } from './payout-amount-changed-error';
export { PdfError } from './pdf-error';
export { ReportedRecordError } from './reported-record-error';
export { ReportedWaiverError } from './reported-waiver-error';
export { RateLimitedError } from './rate-limited-error';
export {
  isRbacAssignmentError,
  isRbacWriteError,
  RBAC_ASSIGNMENT_ERROR_CODES,
  RBAC_ERROR_CODES,
  RbacError,
} from './rbac-error';
export type { RbacAssignmentErrorCode, RbacErrorCode } from './rbac-error';
export { TerminalNotFoundError } from './terminal-not-found-error';
export { TerminalPaidTransactionError } from './terminal-paid-transaction-error';
export { TerminalUnavailableError } from './terminal-unavailable-error';
export { SellerPayoutNotAllowedError } from './seller-payout-not-allowed-error';
export { TransactionDeletedError } from './transaction-deleted-error';
export { TransferNotReversibleError } from './transfer-not-reversible-error';
export { UnknownFinancialMutationCursorError } from './unknown-financial-mutation-cursor-error';
export { PayoutBlocksPaymentError, UserInactiveError } from './user-inactive-error';
export { VatGroupNotDeletableError } from './vat-group-not-deletable-error';
export { WriteOffNotAllowedError } from './write-off-not-allowed-error';
