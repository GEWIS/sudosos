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

import { z } from 'zod';
import BaseResponse from './base-response';
import { DineroObject } from './dinero-object';
import { StripePaymentIntentState } from '../../entity/stripe/stripe-payment-intent-status';
import { BaseUserResponse } from './user-response';
import { nullable } from '../../openapi/nullable';

export const StripePublicKeyResponse = z.object({
  publicKey: z.string().meta({ description: 'Stripe public key' }),
  returnUrl: z.string().meta({ description: 'Redirect url after payment' }),
  minTopupAmount: z.int().meta({ description: 'Minimum top-up amount in euro cents' }),
  maxBalanceAmount: z.int().meta({ description: 'Maximum balance allowed after a top-up in euro cents' }),
}).meta({ id: 'StripePublicKeyResponse' });
export type StripePublicKeyResponse = z.infer<typeof StripePublicKeyResponse>;

export const StripePaymentIntentResponse = BaseResponse.extend({
  stripeId: z.string().meta({ description: 'ID of the intent in Stripe.' }),
  clientSecret: z.string().meta({ description: 'The client secret of the created Payment Intent.' }),
}).meta({ id: 'StripePaymentIntentResponse' });
export type StripePaymentIntentResponse = z.infer<typeof StripePaymentIntentResponse>;

export const StripeDepositReceiptResponse = z.object({
  id: z.int().meta({ description: 'Deposit ID returned by deposit' }),
  amount: DineroObject.meta({ description: 'Requested deposit amount' }),
  status: z.enum(['PENDING', 'PROCESSING', 'POSTED', 'FAILED', 'CANCELLED']).meta({ description: 'Only POSTED confirms credit' }),
  transferId: nullable(z.int()).meta({ description: 'Verified credit ID, null unless POSTED' }),
}).meta({ id: 'StripeDepositReceiptResponse' });
export type StripeDepositReceiptResponse = z.infer<typeof StripeDepositReceiptResponse>;

export const StripePaymentIntentStatusResponse = BaseResponse.extend({
  state: z.enum(StripePaymentIntentState).meta({ type: 'integer', 'x-enum-varnames': Object.keys(StripePaymentIntentState).filter((key) => Number.isNaN(Number(key))), description: 'State of the Stripe deposit: 1 (CREATED), 2 (PROCESSING), 3 (SUCCEEDED), 4 (FAILED), 5 (CANCELLED)' }),
}).meta({ id: 'StripePaymentIntentStatusResponse' });
export type StripePaymentIntentStatusResponse = z.infer<typeof StripePaymentIntentStatusResponse>;

export const StripeDepositResponse = BaseResponse.extend({
  stripeId: z.string().meta({ description: 'The ID of the payment intent in Stripe' }),
  depositStatus: z.array(StripePaymentIntentStatusResponse).meta({ description: 'Current status of the deposit' }),
  amount: DineroObject.meta({ description: 'The amount deposited' }),
  to: BaseUserResponse.meta({ description: 'User that deposited money' }),
}).meta({ id: 'StripeDepositResponse' });
export type StripeDepositResponse = z.infer<typeof StripeDepositResponse>;

export const StripePaymentTerminalResponse = z.object({
  id: z.string().meta({ description: 'The ID of the payment terminal' }),
  name: z.string().meta({ description: 'The name of the payment terminal' }),
  lastSeenAt: z.string().meta({ description: 'When the terminal was last seen. If more than 1 minute ago, the terminal might be offline. If more than 5 minutes ago, it is definitely offline.' }),
  available: z.boolean().meta({ description: 'Whether the terminal is available to start processing a payment' }),
}).meta({ id: 'StripePaymentTerminalResponse' });
export type StripePaymentTerminalResponse = z.infer<typeof StripePaymentTerminalResponse>;
