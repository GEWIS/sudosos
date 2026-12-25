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
 * @module stripe
 */

import { Dinero } from 'dinero.js';
import WithManager from '../database/with-manager';
import PayoutRequest from '../entity/transactions/payout/payout-request';
import { PayoutRequestState } from '../entity/transactions/payout/payout-request-status';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import User from '../entity/user/user';
import { UserInactiveError } from '../errors';
import { isPaymentIntentPayable, isPaymentIntentProcessing } from '../helpers/payment-intent-state';
import BalanceService from './balance-service';
import PayoutRequestService from './payout-request-service';
import { DEPOSIT_RESERVATION_WINDOW_MS } from './stripe-service';
import UserService from './user-service';

/**
 * Decides whether a Stripe payment that credits an account may start. Top-ups and payment links
 * share this check, so an open payment of one kind also blocks the other.
 */
export default class PaymentStartService extends WithManager {
  /**
   * Check that a payment to the account may start. No payment can start for a deleted account, or
   * while a payout request of the account waits for a decision. An inactive account can only pay
   * off its exact debt, and only while it has no other open payment, so two payments cannot
   * together add money to it.
   *
   * An unpaid checkout stops blocking after {@link DEPOSIT_RESERVATION_WINDOW_MS}. Otherwise one
   * that the payer abandoned would keep the account from ever paying its debt. It can still be paid
   * at Stripe, so cancel the returned intents with {@link StripeService.cancelAbandonedIntents}
   * before the payer gets a new or resumed checkout. Pass their ids as `resolvedIntentIds` when
   * checking again to save a new payment: the account may have become inactive in the meantime,
   * and then an abandoned checkout that was never cancelled could be paid as well.
   *
   * Call it in a transaction that holds the lock on the user.
   * @param userId - The account that the payment credits.
   * @param amount - What the payer would pay, compared with the debt to the cent.
   * @param ownIntentIds - Open intents of the payment itself, when it is resumed or repeated.
   * @param resolvedIntentIds - Abandoned intents that can no longer be paid at Stripe. Any other
   *   one refuses the payment. Leave it out when the caller can still cancel the returned intents.
   * @returns The abandoned checkouts of an inactive account. Always empty for an active one.
   * @throws UserInactiveError when the payment may not start.
   */
  public async assertMayStart(
    userId: number, amount: Dinero, ownIntentIds: number[] = [], resolvedIntentIds?: number[],
  ): Promise<StripePaymentIntent[]> {
    const hasOpenPayoutRequest = await this.manager.exists(PayoutRequest, PayoutRequestService.getOptions({
      requestedById: userId, status: [PayoutRequestState.CREATED],
    }));
    if (hasOpenPayoutRequest) throw new UserInactiveError();

    const user = await this.manager.findOne(User, UserService.getOptions({
      id: userId, allowDeleted: true, allowPos: true,
    }));
    if (user?.deleted) throw new UserInactiveError();
    if (user?.active) return [];

    const balance = await new BalanceService(this.manager).getBalance(userId);
    const debt = -balance.amount.amount;
    if (debt <= 0 || amount.getAmount() !== debt) throw new UserInactiveError();

    const others = (await UserService.collectOpenIntents(userId, this.manager))
      .filter((intent) => !ownIntentIds.includes(intent.id));
    if (!others.every(PaymentStartService.isAbandoned)) throw new UserInactiveError();
    // A cancelled intent stays in the list until its webhook arrives, so compare the ids.
    if (resolvedIntentIds && others.some((intent) => !resolvedIntentIds.includes(intent.id))) {
      throw new UserInactiveError();
    }
    return others;
  }

  /**
   * Whether the payer left the checkout of an open intent, going by its age. Money may be on its
   * way for an intent that is processing, already paid without its transfer yet, or that could not
   * be booked, so those never count.
   */
  private static isAbandoned(intent: StripePaymentIntent): boolean {
    return isPaymentIntentPayable(intent)
      && !isPaymentIntentProcessing(intent)
      && !intent.settlementFailedAt
      && intent.createdAt.getTime() < Date.now() - DEPOSIT_RESERVATION_WINDOW_MS;
  }
}
