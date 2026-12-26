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
 * This is the module page of the stripe-response.
 *
 * @module stripe
 */

import BaseResponse from './base-response';
import { DineroObjectResponse } from './dinero-response';
import { StripePaymentIntentState } from '../../entity/stripe/stripe-payment-intent-status';
import { BaseUserResponse } from './user-response';
import { ErrorResponse } from './error-response';

/**
 * @typedef {object} StripePublicKeyResponse
 * @property {string} publicKey.required - Stripe public key
 * @property {string} returnUrl.required - Redirect url after payment
 * @property {integer} minTopupAmount.required - Minimum top-up amount in euro cents
 * @property {integer} maxBalanceAmount.required - Maximum balance allowed after a top-up in euro cents
 */
export interface StripePublicKeyResponse {
  publicKey: string;
  returnUrl: string;
  minTopupAmount: number;
  maxBalanceAmount: number;
}

/**
 * @typedef {allOf|BaseResponse} StripePaymentIntentResponse
 * @property {string} stripeId.required - ID of the intent in Stripe.
 * @property {string} clientSecret.required - The client secret of the created Payment Intent.
 */
export interface StripePaymentIntentResponse extends BaseResponse {
  stripeId: string;
  clientSecret: string;
}

/**
 * @typedef {object} StripeDepositLimitResponse
 * @property {string} code.required - enum:AMOUNT_TOO_LOW,AMOUNT_TOO_HIGH - Violated top-up limit
 * @property {string} message.required - Description of the limit violation
 */
export type StripeDepositLimitResponse = ErrorResponse<'AMOUNT_TOO_LOW' | 'AMOUNT_TOO_HIGH'>;

/**
 * @typedef {object} StripeDepositReceiptResponse
 * @property {integer} id.required - Deposit ID returned by deposit
 * @property {DineroObjectResponse} amount.required - Requested deposit amount
 * @property {string} status.required - enum:PENDING,PROCESSING,POSTED,FAILED,CANCELLED - Only POSTED confirms credit
 * @property {integer} transferId.required - Verified credit ID, null unless POSTED - json:{"nullable":true}
 */
export interface StripeDepositReceiptResponse {
  id: number;
  amount: DineroObjectResponse;
  status: 'PENDING' | 'PROCESSING' | 'POSTED' | 'FAILED' | 'CANCELLED';
  transferId: number | null;
}

/**
 * @typedef {allOf|BaseResponse} StripePaymentIntentStatusResponse
 * @property {integer} state.required - State of the Stripe deposit: 1 (CREATED), 2 (PROCESSING), 3 (SUCCEEDED), 4 (FAILED), 5 (CANCELLED) - json:{"enum":[1,2,3,4,5],"x-enum-varnames":["CREATED","PROCESSING","SUCCEEDED","FAILED","CANCELLED"]}
 */
export interface StripePaymentIntentStatusResponse extends BaseResponse {
  state: StripePaymentIntentState;
}

/**
 * @typedef {allOf|BaseResponse} StripeDepositResponse
 * @property {string} stripeId.required - The ID of the payment intent in Stripe
 * @property {Array<StripePaymentIntentStatusResponse>} depositStatus.required - Current status of the deposit
 * @property {DineroObjectResponse} amount.required - The amount deposited
 * @property {BaseUserResponse} to.required - User that deposited money
 */
export interface StripeDepositResponse extends BaseResponse {
  stripeId: string;
  depositStatus: StripePaymentIntentStatusResponse[];
  amount: DineroObjectResponse;
  to: BaseUserResponse;
}

/**
 * @typedef {object} StripePaymentTerminalResponse
 * @property {string} id.required - The ID of the payment terminal
 * @property {string} name.required - The name of the payment terminal
 * @property {string} lastSeenAt.required - When the terminal was last seen. If
 * more than 1 minute ago, the terminal might be offline. If more than 5
 * minutes ago, it is definitely offline.
 * @property {boolean} available.required - Whether the terminal is available
 * to start processing a payment
 */
export interface StripePaymentTerminalResponse {
  id: string;
  name: string;
  lastSeenAt: string;
  available: boolean;
}
