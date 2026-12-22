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
 * This is the module page of the payment-request-response.
 *
 * @module stripe/payment-request
 */

import { z } from 'zod';
import BaseResponseWithoutId from './base-response-without-id';
import { BaseUserResponse } from './user-response';
import { DineroObject } from './dinero-object';
import { PaginationResult } from '../../helpers/pagination';
import { PaymentRequestStatus } from '../../entity/payment-request/payment-request-status';
import { nullable } from '../../openapi/nullable';

export const BasePaymentRequestResponse = BaseResponseWithoutId.extend({
  uuid: z.string().meta({ description: 'UUID v4 identifier (also the public share-link id).' }),
  for: BaseUserResponse.meta({ description: 'The user whose balance will be credited on payment.' }),
  createdBy: BaseUserResponse.meta({ description: 'The user that issued this request.' }),
  amount: DineroObject.meta({ description: 'Fixed, immutable amount.' }),
  expiresAt: z.string().meta({ description: 'ISO-8601 timestamp after which payments stop being accepted.' }),
  paidAt: nullable(z.string()).meta({ description: 'ISO-8601 timestamp the request was marked paid (null if not paid).' }),
  cancelledAt: nullable(z.string()).meta({ description: 'ISO-8601 timestamp the request was cancelled (null if not cancelled).' }),
  cancelledBy: nullable(BaseUserResponse).meta({ description: 'The user that cancelled the request (null if not cancelled).' }),
  fulfilledBy: nullable(BaseUserResponse).meta({ description: 'The admin that marked the request paid out-of-band (null for Stripe-settled or unpaid requests).' }),
  description: nullable(z.string()).meta({ description: 'Optional human-readable description.' }),
  status: z.enum(PaymentRequestStatus).meta({ description: 'Derived lifecycle status.' }),
}).meta({ id: 'BasePaymentRequestResponse', description: 'PaymentRequest is UUID-keyed. To avoid overloading the `id` slot (which on other responses is the numeric DB id), the UUID is exposed under a semantically named field, mirroring how `QRAuthenticator` exposes its UUID as `sessionId`. The response therefore extends `BaseResponseWithoutId` (timestamps + version, no `id`) and declares a `uuid` of its own.' });
export type BasePaymentRequestResponse = z.infer<typeof BasePaymentRequestResponse>;

export const PublicPaymentRequestResponse = z.object({
  uuid: z.string().meta({ description: 'UUID v4 identifier.' }),
  forDisplayName: z.string().meta({ description: 'Recipient display name (e.g. "John D.").' }),
  amount: DineroObject.meta({ description: 'Fixed amount to be paid.' }),
  expiresAt: z.string().meta({ description: 'ISO-8601 timestamp after which payments stop being accepted.' }),
  description: nullable(z.string()).meta({ description: 'Optional human-readable description.' }),
  status: z.enum(PaymentRequestStatus).meta({ description: 'Derived lifecycle status.' }),
}).meta({ id: 'PublicPaymentRequestResponse', description: 'Minimal response returned to unauthenticated callers of the public share link endpoint. It deliberately omits `createdBy`, `cancelledBy`, and other internal audit fields — anyone with the link can see it, so we leak as little user info as possible.' });
export type PublicPaymentRequestResponse = z.infer<typeof PublicPaymentRequestResponse>;

export const PaymentRequestStartResponse = z.object({
  paymentRequestId: z.string().meta({ description: 'The PaymentRequest id the intent is linked to.' }),
  stripeId: z.string().meta({ description: 'Stripe payment intent id.' }),
  clientSecret: z.string().meta({ description: 'Stripe client secret for the intent.' }),
}).meta({ id: 'PaymentRequestStartResponse', description: 'Response returned from the "start payment" endpoint. Contains just enough to let the browser redirect into the Stripe Payment Element.' });
export type PaymentRequestStartResponse = z.infer<typeof PaymentRequestStartResponse>;

export const PaginatedBasePaymentRequestResponse = z.object({
  _pagination: PaginationResult.meta({ description: 'Pagination metadata' }),
  records: z.array(BasePaymentRequestResponse).meta({ description: 'Returned payment requests' }),
}).meta({ id: 'PaginatedBasePaymentRequestResponse' });
export type PaginatedBasePaymentRequestResponse = z.infer<typeof PaginatedBasePaymentRequestResponse>;
