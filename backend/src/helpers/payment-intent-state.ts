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
 * @module helpers
 */

import type StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import { StripePaymentIntentState } from '../entity/stripe/stripe-payment-intent-status';

/**
 * Whether Stripe ever reported the state for the intent, not whether it is the latest one:
 * Stripe does not deliver its events in order.
 */
export function hasPaymentIntentState(
  { paymentIntentStatuses }: StripePaymentIntent, state: StripePaymentIntentState,
): boolean {
  return paymentIntentStatuses.some((status) => status.state === state);
}

/**
 * Whether the intent is cancelled. Stripe accepts a cancellation through the API before the
 * webhook records its status, so the flag for that counts too.
 */
export function isPaymentIntentCancelled(intent: StripePaymentIntent): boolean {
  return intent.cancelledWithAPI || hasPaymentIntentState(intent, StripePaymentIntentState.CANCELLED);
}

/**
 * Whether the payer may still complete the intent: not succeeded and not cancelled.
 * A failed intent stays payable at Stripe.
 */
export function isPaymentIntentPayable(intent: StripePaymentIntent): boolean {
  return !isPaymentIntentCancelled(intent)
    && !hasPaymentIntentState(intent, StripePaymentIntentState.SUCCEEDED);
}

/**
 * Whether a payment is on its way: the intent is processing, without any outcome yet.
 */
export function isPaymentIntentProcessing(intent: StripePaymentIntent): boolean {
  return hasPaymentIntentState(intent, StripePaymentIntentState.PROCESSING)
    && !hasPaymentIntentState(intent, StripePaymentIntentState.SUCCEEDED)
    && !hasPaymentIntentState(intent, StripePaymentIntentState.FAILED)
    && !hasPaymentIntentState(intent, StripePaymentIntentState.CANCELLED);
}
