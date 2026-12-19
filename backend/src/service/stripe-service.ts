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
 * This is the module page of the stripe-service.
 *
 * @module stripe
 */

import Stripe from 'stripe';
import { Dinero } from 'dinero.js';
import log4js, { Logger } from 'log4js';
import User from '../entity/user/user';
import StripeDeposit from '../entity/stripe/stripe-deposit';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import StripePaymentIntentStatus, { StripePaymentIntentState } from '../entity/stripe/stripe-payment-intent-status';
import {
  StripeDepositReceiptResponse,
  StripeDepositResponse,
  StripePaymentIntentStatusResponse,
  StripePaymentTerminalResponse,
} from '../controller/response/stripe-response';
import TransferService from './transfer-service';
import { EntityManager, FindOptionsRelations, IsNull } from 'typeorm';
import { parseUserToBaseResponse } from '../helpers/revision-to-response';
import BalanceResponse from '../controller/response/balance-response';
import { StripeRequest } from '../controller/request/stripe-request';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import WithManager from '../database/with-manager';
import Config from '../config';
import { STRIPE_API_VERSION } from './stripe-api-version';
import { AppDataSource } from '../database/database';

export { STRIPE_API_VERSION };

/**
 * A normalised view of a Stripe Terminal reader, as used internally by
 * SudoSOS. Derived from the Stripe SDK's reader object in
 * {@link StripeService.getTerminals}.
 */
export interface StripePaymentTerminal {
  /** The Stripe reader ID. */
  id: string;
  /** The human-readable label configured for the reader in Stripe. */
  name: string;
  /** When the reader last contacted Stripe. */
  lastSeenAt: Date;
  /** Whether the reader is free to start a new payment (not mid-action). */
  available: boolean;
}

/**
 * Payment intent statuses in which the payer has not paid yet, so cancelling stops any credit.
 * `processing` and `requires_capture` are left out: money may already be on its way.
 */
const CANCELLABLE_PAYMENT_INTENT_STATUSES: Stripe.PaymentIntent.Status[] = [
  'requires_payment_method', 'requires_confirmation', 'requires_action',
];

export class StripeFactory {
  /**
   * Create a configured Stripe SDK client using the private key from the
   * application config.
   * @throws Error when the `STRIPE_PRIVATE_KEY` environment variable is not set.
   */
  public static create(): Stripe {
    const config = Config.get();
    if (!config.stripe.privateKey) {
      throw new Error('STRIPE_PRIVATE_KEY environment variable is not set.');
    }

    return new Stripe(config.stripe.privateKey, {
      apiVersion: STRIPE_API_VERSION,
    });
  }
}

export default class StripeService extends WithManager {
  private stripe: Stripe;

  private logger: Logger;

  constructor(manager?: EntityManager) {
    super(manager);
    this.stripe = StripeFactory.create();
    this.logger = log4js.getLogger('StripeService');
  }

  /**
   * Topup should be at least 10 euros or the user's negative balance.
   * @param balance
   * @param request
   */
  public static validateStripeRequestMinimumAmount(balance: BalanceResponse, request: StripeRequest): boolean {
    const minimumTopup = Config.get().stripe.minTopupAmount;

    //check for negative and zero
    if (request.amount.amount <= 0) {
      return false;
    }

    // Check if top-up is enough
    if (request.amount.amount >= minimumTopup) return true;
    return request.amount.amount === -1 * balance.amount.amount;
  }

  /**
   * Topup should be at most 150 euros minus user's positive balance or user's negative balance.
   * @param balance
   * @param request
   */
  public static validateStripeRequestMaximumAmount(balance: BalanceResponse, request: StripeRequest): boolean {
    const maximumBalance = Config.get().stripe.maxBalanceAmount;

    // Check if top-up will not exceed max balance
    return maximumBalance >= (balance.amount.amount + request.amount.amount);
  }

  private static asStripePaymentIntentStatusResponse(status: StripePaymentIntentStatus): StripePaymentIntentStatusResponse {
    return {
      id: status.id,
      createdAt: status.createdAt.toISOString(),
      updatedAt: status.updatedAt.toISOString(),
      version: status.version,
      state: status.state,
    };
  }

  public static asStripeDepositResponse(deposit: StripeDeposit): StripeDepositResponse {
    return {
      id: deposit.id,
      createdAt: deposit.createdAt.toISOString(),
      updatedAt: deposit.updatedAt.toISOString(),
      version: deposit.version,
      stripeId: deposit.stripePaymentIntent.stripeId,
      depositStatus: deposit.stripePaymentIntent.paymentIntentStatuses.map((s) => this.asStripePaymentIntentStatusResponse(s)),
      amount: deposit.stripePaymentIntent.amount.toObject(),
      to: parseUserToBaseResponse(deposit.to, true),
    };
  }

  /**
   * Convert an internal {@link StripePaymentTerminal} into its API response shape.
   * @param terminal
   */
  public static asStripePaymentTerminalResponse(terminal: StripePaymentTerminal): StripePaymentTerminalResponse {
    return {
      id: terminal.id,
      name: terminal.name,
      lastSeenAt: terminal.lastSeenAt.toISOString(),
      available: terminal.available,
    };
  }

  public static async getProcessingStripeDepositsFromUser(userId: number): Promise<StripeDeposit[]> {
    const deposits = await StripeDeposit.find({
      where: {
        to: {
          id: userId,
        },
        transfer: IsNull(),
      },
      relations: {
        to: true,
        stripePaymentIntent: {
          paymentIntentStatuses: true,
        },
      },
    });

    return deposits.filter((d) => {
      const statuses = d.stripePaymentIntent?.paymentIntentStatuses ?? [];
      const hasProcessing = statuses.some((s) => s.state === StripePaymentIntentState.PROCESSING);
      const isTerminal = statuses.some(
        (s) => s.state === StripePaymentIntentState.SUCCEEDED
          || s.state === StripePaymentIntentState.FAILED
          || s.state === StripePaymentIntentState.CANCELLED,
      );
      return hasProcessing && !isTerminal;
    });
  }

  /**
   * Deposits to the user that may still credit them: not yet linked to a transfer, and not
   * cancelled (failed intents reset to `requires_payment_method` at Stripe and remain payable).
   * Includes deposits that succeeded but were never credited.
   * @param userId The recipient of the deposits.
   * @param manager Entity manager to use, e.g. the manager of a running transaction.
   */
  public static async getOpenStripeDeposits(
    userId: number, manager: EntityManager = AppDataSource.manager,
  ): Promise<StripeDeposit[]> {
    const deposits = await manager.find(StripeDeposit, {
      where: { to: { id: userId }, transfer: IsNull() },
      relations: { stripePaymentIntent: { paymentIntentStatuses: true } },
    });
    return deposits.filter((d) => !d.stripePaymentIntent.cancelledWithAPI
      && !d.stripePaymentIntent.paymentIntentStatuses.some(
        (s) => s.state === StripePaymentIntentState.CANCELLED,
      ));
  }

  /**
   * Cancel the given open deposits at Stripe where the payer has not paid yet, so they can
   * no longer credit the recipient. Checks every deposit first so a payable deposit aborts
   * without cancelling unrelated open intents. Stripe records each cancellation through the
   * `payment_intent.canceled` webhook.
   * @param deposits Open deposits, as returned by {@link getOpenStripeDeposits}.
   * @returns The deposits that are processing or paid, and so may still credit the recipient.
   */
  public async cancelOpenStripeDeposits(deposits: StripeDeposit[]): Promise<StripeDeposit[]> {
    const payable: StripeDeposit[] = [];
    const cancellable: StripeDeposit[] = [];

    for (const deposit of deposits) {
      const { stripePaymentIntent } = deposit;
      // eslint-disable-next-line no-await-in-loop
      const { status } = await this.stripe.paymentIntents.retrieve(stripePaymentIntent.stripeId);
      if (status === 'canceled') continue;
      if (!CANCELLABLE_PAYMENT_INTENT_STATUSES.includes(status)) {
        payable.push(deposit);
      } else {
        cancellable.push(deposit);
      }
    }

    if (payable.length > 0) return payable;

    for (const deposit of cancellable) {
      try {
        // eslint-disable-next-line no-await-in-loop
        await this.cancelPaymentIntent(deposit.stripePaymentIntent);
      } catch (error) {
        const stripeError = error as { code?: string; payment_intent?: { status?: string } };
        if (stripeError?.code !== 'payment_intent_unexpected_state') throw error;
        // Already cancelled concurrently: not payable. Any other state means payment started.
        if (stripeError.payment_intent?.status !== 'canceled') {
          payable.push(deposit);
        }
      }
    }
    return payable;
  }

  public static async getOwnStripeDeposit(id: number, userId: number): Promise<StripeDeposit | null> {
    return StripeDeposit.findOne({
      where: { id, to: { id: userId } },
      relations: { stripePaymentIntent: { paymentIntentStatuses: true }, transfer: true },
    });
  }

  public static asStripeDepositReceiptResponse(deposit: StripeDeposit): StripeDepositReceiptResponse {
    const { id, stripePaymentIntent, transfer } = deposit;
    const { amount, paymentIntentStatuses } = stripePaymentIntent;
    const receipt: StripeDepositReceiptResponse = {
      id, amount: amount.toObject(), status: 'PENDING', transferId: null,
    };

    // Events are unordered. Conflicting terminal states cannot confirm an outcome.
    const states = new Set(paymentIntentStatuses.map((event) => event.state));
    const terminal = [...states].filter((state) => state !== StripePaymentIntentState.CREATED
      && state !== StripePaymentIntentState.PROCESSING);
    if (terminal.length > 1) return receipt;

    if (transfer) {
      if (terminal[0] === StripePaymentIntentState.SUCCEEDED && transfer.fromId === null
        && transfer.toId === deposit.to.id && amount.getAmount() > 0 && amount.equalsTo(transfer.amountInclVat)) {
        return { ...receipt, status: 'POSTED', transferId: transfer.id };
      }
      return receipt;
    }

    if (terminal[0] === StripePaymentIntentState.FAILED) receipt.status = 'FAILED';
    else if (terminal[0] === StripePaymentIntentState.CANCELLED) receipt.status = 'CANCELLED';
    else if (!terminal.length && states.has(StripePaymentIntentState.PROCESSING)) receipt.status = 'PROCESSING';
    return receipt;
  }

  public static async getStripeDeposit(
    id: number,
    relations: FindOptionsRelations<StripeDeposit> = {},
  ): Promise<StripeDeposit> {
    return StripeDeposit.findOne({
      where: { id },
      relations: {
        stripePaymentIntent: { paymentIntentStatuses: true },
        ...relations,
      },
    });
  }

  /**
   * Get a payment intent with the given ID, if it exists
   * @param stripeId
   */
  public async getPaymentIntent(stripeId: string): Promise<StripePaymentIntent | null> {
    return this.manager.getRepository(StripePaymentIntent).findOne({ where: { stripeId }, relations: { deposit: { transfer: true } } });
  }

  /**
   * Create a Stripe Payment Intent and save it to the database
   * @param user For whom the payment intent is for
   * @param amount The amount to be deposited/paid using Stripe
   * @param paymentMethod The payment method to use: 'digital' for an online
   * deposit (automatic payment methods) or 'terminal' for a card-present
   * payment captured automatically by a Stripe Terminal.
   * @param metadata Optional extra metadata to attach to the payment intent
   * @returns The saved {@link StripePaymentIntent} and the Stripe client secret
   * (nullable for terminal payments).
   */
  public async createStripePaymentIntent(user: User, amount: Dinero, paymentMethod: 'digital' | 'terminal', metadata?: Record<string, any>): Promise<{
    stripePaymentIntent: StripePaymentIntent,
    clientSecret: string | null,
  }> {
    const paymentIntent = await this.requestPaymentIntent(user, amount, paymentMethod, metadata);
    const stripePaymentIntent = await this.manager.save(StripePaymentIntent, {
      stripeId: paymentIntent.id, amount, paymentIntentStatuses: [],
    });
    return { stripePaymentIntent, clientSecret: paymentIntent.client_secret };
  }

  private async requestPaymentIntent(user: User, amount: Dinero, paymentMethod: 'digital' | 'terminal', metadata?: Record<string, any>) {
    const config = Config.get();

    let paymentIntent: Stripe.Response<Stripe.PaymentIntent>;
    if (paymentMethod === 'digital') {
      paymentIntent = await this.stripe.paymentIntents.create({
        amount: DineroTransformer.Instance.to(amount),
        currency: amount.getCurrency(),
        automatic_payment_methods: { enabled: true },
        description: `SudoSOS deposit of ${amount.getCurrency()} ${(amount.getAmount() / 100).toFixed(2)} for ${User.fullName(user)}.`,
        metadata: {
          ...metadata,
          'service': config.app.name,
          'userId': user.id,
        },
      });
      if (!paymentIntent.client_secret?.trim()) {
        throw new Error('Stripe did not return a usable client secret.');
      }
    } else if (paymentMethod === 'terminal') {
      paymentIntent = await this.stripe.paymentIntents.create({
        amount: DineroTransformer.Instance.to(amount),
        currency: amount.getCurrency(),
        payment_method_types: [
          'card_present',
        ],
        capture_method: 'automatic',
        description: `SudoSOS terminal payment of ${amount.getCurrency()} ${(amount.getAmount() / 100).toFixed(2)} for ${User.fullName(user)}.`,
        metadata: {
          ...metadata,
          'service': config.app.name,
          'userId': user.id,
        },
      });
    }

    return paymentIntent;
  }

  /**
   * Create deposit with a payment intent and save it to the database
   * @param user User that wants to deposit some money into their account
   * @param amount The amount to be deposited
   * @param metadata Optional metadata to attach to the payment intent
   * @returns The created deposit entity and the Stripe client secret
   */
  public async createStripeDeposit(
    user: User, amount: Dinero, metadata?: Record<string, any>,
  ): Promise<{ deposit: StripeDeposit, clientSecret: string }> {
    const paymentIntent = await this.requestPaymentIntent(user, amount, 'digital', metadata);
    // Webhooks must only see a committed wallet intent together with its recipient.
    const deposit = await this.manager.transaction(async (manager) => {
      const stripePaymentIntent = await manager.save(StripePaymentIntent, {
        stripeId: paymentIntent.id, amount, paymentIntentStatuses: [],
      });
      return manager.save(StripeDeposit, { stripePaymentIntent, to: user });
    });
    return { deposit, clientSecret: paymentIntent.client_secret };
  }

  /**
   * Create the transfer that belongs to the now paid paymentIntent
   * @param paymentIntent Stripe PaymentIntent that has been successfully paid
   */
  public async handleStripeDepositPaid(paymentIntent: StripePaymentIntent) {
    if (!paymentIntent.deposit) throw new Error('Given paymentIntent does not have a deposit');
    if (paymentIntent.deposit.transfer) throw new Error('Given paymentIntent\'s deposit already has a transfer attached');

    const transfer = await new TransferService(this.manager).createTransfer({
      amount: paymentIntent.amount.toObject(),
      toId: paymentIntent.deposit.to.id,
      description: paymentIntent.stripeId,
      fromId: undefined,
    });

    // Another delivery may have settled the deposit since we read it. Roll back the losing transfer.
    const { affected } = await this.manager.update(StripeDeposit, { id: paymentIntent.deposit.id, transfer: IsNull() }, { transfer });
    if (affected !== 1) throw new Error('Deposit already settled');
    paymentIntent.deposit.transfer = transfer;

    // Closure cancels unpaid deposits and waits for paying ones, but a payment can still race it.
    // The money was received, so credit it anyway and flag the balance for a refund.
    if (paymentIntent.deposit.to.deleted) {
      this.logger.error('stripe_deposit.deleted_recipient', {
        depositId: paymentIntent.deposit.id,
        userId: paymentIntent.deposit.to.id,
        transferId: transfer.id,
        stripeId: paymentIntent.stripeId,
      });
    }
  }

  /**
   * Cancel the in-progress action (e.g. a payment being collected) on a Stripe
   * Terminal reader, freeing it up for a new payment.
   * @param readerId The Stripe reader ID whose current action should be cancelled.
   * @returns The updated Stripe reader.
   */
  public async cancelTerminalAction(readerId: string) {
    const terminal = await this.stripe.terminal.readers.cancelAction(readerId);
    return terminal;
  }

  /**
   * Cancel a payment intent on Stripe. Note that this will trigger a webhook
   * by Stripe, which should be handled correctly to prevent infinite loops.
   * @param paymentIntent
   */
  public async cancelPaymentIntent(paymentIntent: StripePaymentIntent) {
    paymentIntent.cancelledWithAPI = true;
    await this.stripe.paymentIntents.cancel(paymentIntent.stripeId);
    await this.manager.save(paymentIntent);
    return paymentIntent;
  }

  /**
   * Get all Stripe Payment Terminals available in Stripe
   */
  public async getTerminals(): Promise<StripePaymentTerminal[]> {
    const terminals = await this.stripe.terminal.readers.list();

    return terminals.data.map((t) => {
      return {
        id: t.id,
        name: t.label,
        lastSeenAt: new Date(t.last_seen_at),
        available: t.action?.status !== 'in_progress',
      };
    });
  }

  /**
   * Get the Stripe Payment Terminal with the given ID
   */
  public async getSingleTerminal(id: string): Promise<StripePaymentTerminal | null> {
    const terminals = await this.getTerminals();
    const match = terminals.find((t) => t.id === id);
    if (!match) return null;
    return match;
  }

  /**
   * Instruct a Stripe Terminal reader to start collecting payment for the
   * given payment intent.
   * WATCH OUT: when a terminal is already processing a payment, this "new"
   * payment will silently override the existing payment! Only call this
   * method when you are sure that the reader is available.
   * @param terminalId The Stripe reader ID that should process the payment.
   * @param paymentIntent The Stripe ID of the payment intent to collect.
   */
  public async startTerminalPayment(terminalId: string, paymentIntent: string): Promise<void> {
    await this.stripe.terminal.readers.processPaymentIntent(
      terminalId,
      {
        payment_intent: paymentIntent,
      },
    );
  }
}
