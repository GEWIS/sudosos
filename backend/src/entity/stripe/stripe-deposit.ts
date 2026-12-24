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
 * A `StripeDeposit` is a balance top-up that a user pays online through Stripe. When the payment
 * succeeds, SudoSOS credits the user with a {@link transfers!Transfer | Transfer}.
 *
 * ### Flow
 * 1. `POST /stripe/deposits` checks the amount.
 *    {@link StripeService.createStripeDeposit | createStripeDeposit} creates a
 *    {@link StripePaymentIntent} at Stripe and a {@link StripeDeposit}. The response holds the
 *    client secret for Stripe's payment form. `GET /stripe/public` returns the publishable key.
 * 2. The user pays at Stripe.
 * 3. Stripe calls `POST /stripe/webhook`. {@link StripeWebhookService} stores each status change as
 *    a {@link StripePaymentIntentStatus}.
 * 4. On `SUCCEEDED`, {@link StripeService.handleStripeDepositPaid | handleStripeDepositPaid} creates
 *    the transfer and links it to the deposit.
 *
 * The local intent and deposit commit together before the client receives the payment secret.
 * On a repeated success, a linked transfer confirms settlement. Older deposits can have a success
 * status without a linked transfer. Redelivery credits the deposit unless an existing transfer
 * references that Stripe intent, in which case the discrepancy is logged for reconciliation.
 *
 * A `FAILED` status ends one attempt, not the deposit: the payer can retry the same intent, for
 * example with another card, and a later success is credited as usual.
 *
 * Deleting the recipient first resolves their open deposits: unpaid intents are cancelled at
 * Stripe, and a processing or paid one blocks the deletion with `DEPOSIT_PENDING`. A payment that
 * still races the deletion is credited and logged as `stripe_deposit.deleted_recipient`.
 *
 * ### Limits
 * The first two come from the Stripe configuration:
 * - The amount must be at least `minTopupAmount`, unless it brings a negative balance exactly to zero.
 * - The balance after the top-up may not exceed `maxBalanceAmount`. Deposits that are not yet
 *   credited or cancelled count as if they were credited: processing ones at any age, and others,
 *   including failed attempts the payer may still retry, for an hour after creation
 *   (`DEPOSIT_RESERVATION_WINDOW_MS`), so an abandoned checkout stops holding room after an hour.
 * - Stripe cannot charge less than {@link STRIPE_MIN_AMOUNT}, so a smaller debt cannot be paid
 *   online.
 *
 * ### Inactive accounts and waiting payout requests
 * An inactive account can only pay off its exact debt, and only while no other deposit or payment
 * link of the account has an open payment. An unpaid checkout of more than an hour old does not
 * count: the next start cancels it at Stripe. No deposit can start while a payout request of the
 * account waits for a decision. {@link PaymentStartService.assertMayStart} refuses with
 * `USER_INACTIVE`.
 *
 * ### Concurrency and retries
 * Deposits to one user are created one at a time, so two tabs cannot both pass the cap. A client
 * may send an `Idempotency-Key` header. A repeat with the same key and amount returns the same
 * deposit and client secret instead of a new payment; the same key with another amount is
 * refused with `IDEMPOTENCY_KEY_REUSED`. A new top-up needs a new key. While the deposit can still
 * be paid, a repeat is refused with `USER_INACTIVE` when a new deposit would be, but the deposit
 * itself does not count as another open payment.
 *
 * ### Other Stripe payments
 * {@link StripePaymentIntent} is also used by:
 * - {@link stripe/payment-request | Payment requests}: a shareable link that tops up a user without
 *   logging in.
 * - {@link stripe/terminal-payment | Terminal payments}: card payments on a Stripe Terminal reader at
 *   a point of sale.
 *
 * For API interactions, refer to the [Swagger Documentation](https://sudosos.gewis.nl/api/api-docs/#/stripe).
 *
 * @module stripe
 * @mergeTarget
 */

import {
  Column, Entity, Index, JoinColumn, ManyToOne, OneToOne,
} from 'typeorm';
import BaseEntity from '../base-entity';
import User from '../user/user';
import Transfer from '../transactions/transfer';
import StripePaymentIntent from './stripe-payment-intent';

@Entity()
@Index('IDX_stripe_deposit_to_idempotencyKey', ['idempotencyKey', 'to'], { unique: true })
export default class StripeDeposit extends BaseEntity {
  @ManyToOne(() => User, { nullable: false, eager: true, onDelete: 'CASCADE' })
  @JoinColumn()
  public to: User;

  @OneToOne(() => Transfer, { nullable: true, onDelete: 'CASCADE' })
  @JoinColumn()
  public transfer?: Transfer;

  @OneToOne(() => StripePaymentIntent, { nullable: false, eager: true, onDelete: 'RESTRICT' })
  @JoinColumn()
  public stripePaymentIntent: StripePaymentIntent;

  /**
   * Hex SHA-256 digest of the `Idempotency-Key` header of the request that created this
   * deposit, unique per recipient. Null for deposits created without one.
   */
  @Column({ type: 'varchar', length: 255, nullable: true })
  public idempotencyKey?: string | null;
}
