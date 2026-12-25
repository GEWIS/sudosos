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
 * @module stripe/payment-request
 */

import BaseResponseWithoutId from './base-response-without-id';
import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';
import { PaymentRequestStatus } from '../../entity/payment-request/payment-request-status';

/**
 * The beneficiary of a payment request, with the state of their account. That state can block
 * a payment, but an active account does not guarantee that one can start.
 *
 * @typedef {allOf|BaseUserResponse} PaymentRequestBeneficiaryResponse
 * @property {boolean} active.required - Whether the account is active. An inactive account can only pay off its exact debt.
 * @property {boolean} deleted.required - Whether the account is soft-deleted. A request for a deleted account cannot be paid or marked as paid.
 */
export interface PaymentRequestBeneficiaryResponse extends BaseUserResponse {
  active: boolean;
  deleted: boolean;
}

/**
 * PaymentRequest is UUID-keyed. To avoid overloading the `id` slot (which on
 * other responses is the numeric DB id), the UUID is exposed under a
 * semantically named field, mirroring how `QRAuthenticator` exposes its UUID
 * as `sessionId`. The response therefore extends `BaseResponseWithoutId`
 * (timestamps + version, no `id`) and declares a `uuid` of its own.
 *
 * @typedef {object} BasePaymentRequestResponse
 * @property {string} uuid.required - UUID v4 identifier (also the public share-link id).
 * @property {string} createdAt - ISO-8601 creation timestamp.
 * @property {string} updatedAt - ISO-8601 last update timestamp.
 * @property {integer} version - Optimistic-locking version.
 * @property {PaymentRequestBeneficiaryResponse} for.required - The user whose balance will be credited on payment.
 * @property {BaseUserResponse} createdBy.required - The user that issued this request.
 * @property {DineroObject} amount.required - Fixed, immutable amount.
 * @property {string} expiresAt.required - ISO-8601 timestamp after which payments stop being accepted.
 * @property {string} paidAt - ISO-8601 timestamp the request was marked paid (null if not paid). - json:{"nullable":true}
 * @property {string} cancelledAt - ISO-8601 timestamp the request was cancelled (null if not cancelled). - json:{"nullable":true}
 * @property {BaseUserResponse} cancelledBy - The user that cancelled the request (null if not cancelled). - json:{"nullable":true}
 * @property {BaseUserResponse} fulfilledBy - The admin that marked the request paid out-of-band (null for Stripe-settled or unpaid requests). - json:{"nullable":true}
 * @property {string} description - Optional human-readable description. - json:{"nullable":true}
 * @property {string} status.required - enum:PENDING,PAID,EXPIRED,CANCELLED - Derived lifecycle status.
 */
export interface BasePaymentRequestResponse extends BaseResponseWithoutId {
  uuid: string;
  for: PaymentRequestBeneficiaryResponse;
  createdBy: BaseUserResponse;
  amount: DineroObject;
  expiresAt: string;
  paidAt: string | null;
  cancelledAt: string | null;
  cancelledBy: BaseUserResponse | null;
  fulfilledBy: BaseUserResponse | null;
  description: string | null;
  status: PaymentRequestStatus;
}

/**
 * Response to creating a payment request. `emailSent` tells the creator whether they have
 * to share the link themselves.
 *
 * @typedef {allOf|BasePaymentRequestResponse} CreatedPaymentRequestResponse
 * @property {boolean} emailSent.required - Whether an email with the payment link was accepted for sending to the beneficiary. False when they have no email address or sending failed.
 */
export interface CreatedPaymentRequestResponse extends BasePaymentRequestResponse {
  emailSent: boolean;
}

/**
 * Minimal response returned to unauthenticated callers of the public share
 * link endpoint. It deliberately omits `createdBy`, `cancelledBy`, and other
 * internal audit fields — anyone with the link can see it, so we leak as
 * little user info as possible.
 *
 * @typedef {object} PublicPaymentRequestResponse
 * @property {string} uuid.required - UUID v4 identifier.
 * @property {string} forDisplayName.required - Recipient display name (e.g. "John D.").
 * @property {DineroObject} amount.required - Fixed amount to be paid.
 * @property {string} expiresAt.required - ISO-8601 timestamp after which payments stop being accepted.
 * @property {string} description - Optional human-readable description. - json:{"nullable":true}
 * @property {string} status.required - enum:PENDING,PAID,EXPIRED,CANCELLED - Derived lifecycle status.
 */
export interface PublicPaymentRequestResponse {
  uuid: string;
  forDisplayName: string;
  amount: DineroObject;
  expiresAt: string;
  description: string | null;
  status: PaymentRequestStatus;
}

/**
 * Response returned from the "start payment" endpoint. Contains just enough
 * to let the browser redirect into the Stripe Payment Element.
 *
 * @typedef {object} PaymentRequestStartResponse
 * @property {string} paymentRequestId.required - The PaymentRequest id the intent is linked to.
 * @property {string} stripeId.required - Stripe payment intent id.
 * @property {string} clientSecret.required - Stripe client secret for the intent.
 */
export interface PaymentRequestStartResponse {
  paymentRequestId: string;
  stripeId: string;
  clientSecret: string;
}

/**
 * @typedef {object} PaginatedBasePaymentRequestResponse
 * @property {PaginationResult} _pagination.required - Pagination metadata
 * @property {Array<BasePaymentRequestResponse>} records.required - Returned payment requests
 */
export interface PaginatedBasePaymentRequestResponse {
  _pagination: PaginationResult;
  records: BasePaymentRequestResponse[];
}
