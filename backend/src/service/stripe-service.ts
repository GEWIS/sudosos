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

import Stripe from 'stripe';
import { Dinero } from 'dinero.js';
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
import UserService from './user-service';
import { EntityManager, FindOptionsRelations, IsNull } from 'typeorm';
import BalanceResponse from '../controller/response/balance-response';
import { StripeRequest } from '../controller/request/stripe-request';
import StripePaymentIntent, { STRIPE_MIN_AMOUNT } from '../entity/stripe/stripe-payment-intent';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import Config from '../config';
import { STRIPE_API_VERSION } from './stripe-api-version';
import { AppDataSource } from '../database/app-data-source';
import BalanceService from './balance-service';
import PaymentStartService from './payment-start-service';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import {
  ConfigurationError,
  ConflictError,
  ExternalServiceError,
  InvalidStateTransitionError,
  InvariantViolationError,
  UserInactiveError,
} from '../errors';
import {
  hasPaymentIntentState, isPaymentIntentCancelled, isPaymentIntentPayable, isPaymentIntentProcessing,
} from '../helpers/payment-intent-state';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';
import { getConfiguredLogger } from '../helpers/logging';
import { hashIdempotencyKey } from '../helpers/idempotency-key';

export { STRIPE_API_VERSION };

/**
 * How long an unpaid deposit keeps holding room under the balance cap. A Stripe payment intent
 * never expires, so without a limit an abandoned checkout would block top-ups near the cap forever.
 * It blocks other payments of an inactive account just as long, see
 * {@link PaymentStartService.assertMayStart}.
 */
export const DEPOSIT_RESERVATION_WINDOW_MS = 60 * 60 * 1000;

/**
 * Why {@link StripeService.startStripeDeposit} refused to start a deposit.
 */
export type StartStripeDepositError = 'AMOUNT_TOO_LOW' | 'AMOUNT_TOO_HIGH' | 'IDEMPOTENCY_KEY_REUSED';

/**
 * Result of {@link StripeService.startStripeDeposit}: the deposit to pay, or why none was started.
 */
export type StartStripeDepositResult =
  | { deposit: StripeDeposit, clientSecret: string }
  | { error: StartStripeDepositError };

/**
 * Why a start must not create a new deposit: it is refused, or it repeats an earlier start.
 */
type DepositStartStop = { error: StartStripeDepositError } | { replay: StripeDeposit };

/**
 * Outcome of checking a start: why it must not create a new deposit, if so, and the abandoned
 * checkouts to cancel at Stripe before the payer can pay.
 */
type DepositStartCheck = { stop?: DepositStartStop, abandoned: StripePaymentIntent[] };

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
   * @throws ConfigurationError when the `STRIPE_PRIVATE_KEY` environment variable is not set.
   */
  public static create(): Stripe {
    const config = Config.get();
    if (!config.stripe.privateKey) {
      throw new ConfigurationError('STRIPE_PRIVATE_KEY environment variable is not set.');
    }

    return new Stripe(config.stripe.privateKey, {
      apiVersion: STRIPE_API_VERSION,
    });
  }
}

export default class StripeService extends WithManager {
  /** Tail of the queue of deposit starts per user, see {@link withDepositLock}. */
  private static depositLocks = new Map<number, Promise<void>>();

  private stripe: Stripe;

  private logger = getConfiguredLogger('StripeService');

  /**
   * @param manager - Entity manager to use, e.g. the manager of a running transaction.
   * @param stripe - Stripe client to reuse; a new one is created when omitted.
   */
  constructor(manager?: EntityManager, stripe?: Stripe) {
    super(manager);
    this.stripe = stripe ?? StripeFactory.create();
  }

  /**
   * A top-up must be at least the configured minimum (`MIN_TOPUP`, default 10 euros)
   * or equal the user's negative balance, and never less than {@link STRIPE_MIN_AMOUNT}.
   * @param balance - The user's current balance, in cents.
   * @param request - The top-up to check, in cents.
   */
  public static validateStripeRequestMinimumAmount(balance: BalanceResponse, request: StripeRequest): boolean {
    const minimumTopup = Config.get().stripe.minTopupAmount;

    if (request.amount.amount < STRIPE_MIN_AMOUNT) return false;

    if (request.amount.amount >= minimumTopup) return true;
    return request.amount.amount === -1 * balance.amount.amount;
  }

  /**
   * A top-up may not take the balance, plus reserved open deposits, above the configured
   * maximum balance (`MAX_BALANCE`, default 150 euros).
   * @param balance - The user's current balance, in cents.
   * @param request - The top-up to check, in cents.
   * @param reserved - Amount of open deposits that may still credit the user, in cents.
   */
  public static validateStripeRequestMaximumAmount(
    balance: BalanceResponse, request: StripeRequest, reserved = 0,
  ): boolean {
    const maximumBalance = Config.get().stripe.maxBalanceAmount;

    return maximumBalance >= (balance.amount.amount + reserved + request.amount.amount);
  }

  /**
   * Total amount, in cents, of the user's deposits that still hold room under the balance cap.
   * A deposit holds room until it is credited or cancelled. A failed attempt does not end it:
   * Stripe lets the payer retry the same intent. A processing deposit without a failure holds
   * room at any age; any other one only for {@link DEPOSIT_RESERVATION_WINDOW_MS} after creation.
   * @param userId - The recipient of the deposits.
   * @param now - The current time.
   */
  public async getReservedDepositAmount(userId: number, now = new Date()): Promise<number> {
    const deposits = await this.manager.find(StripeDeposit, {
      where: { to: { id: userId }, transfer: IsNull() },
      relations: { stripePaymentIntent: { paymentIntentStatuses: true } },
    });
    const since = now.getTime() - DEPOSIT_RESERVATION_WINDOW_MS;
    return deposits.filter(({ stripePaymentIntent, createdAt }) => {
      if (isPaymentIntentCancelled(stripePaymentIntent)) return false;
      // A paid deposit whose settlement failed is still waiting for Stripe's retry or recovery.
      if (stripePaymentIntent.settlementFailedAt) return true;
      return isPaymentIntentProcessing(stripePaymentIntent) || createdAt.getTime() >= since;
    }).reduce((sum, d) => sum + d.stripePaymentIntent.amount.getAmount(), 0);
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
      to: UserService.asBaseUserResponse(deposit.to, true),
    };
  }

  /**
   * Convert an internal {@link StripePaymentTerminal} into its API response shape.
   */
  public static asStripePaymentTerminalResponse(terminal: StripePaymentTerminal): StripePaymentTerminalResponse {
    return {
      id: terminal.id,
      name: terminal.name,
      lastSeenAt: terminal.lastSeenAt.toISOString(),
      available: terminal.available,
    };
  }

  public static async getProcessingStripeDepositsFromUser(
    userId: number, manager: EntityManager = AppDataSource.manager,
  ): Promise<StripeDeposit[]> {
    const deposits = await manager.find(StripeDeposit, {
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

    return deposits.filter((d) => isPaymentIntentProcessing(d.stripePaymentIntent));
  }

  /**
   * Deposits to the user that may still credit them: not yet linked to a transfer, and not
   * cancelled (failed intents reset to `requires_payment_method` at Stripe and remain payable).
   * Includes deposits that succeeded but were never credited.
   * @param userId - The recipient of the deposits.
   * @param manager - Entity manager to use, e.g. the manager of a running transaction.
   */
  public static async getOpenStripeDeposits(
    userId: number, manager: EntityManager = AppDataSource.manager,
  ): Promise<StripeDeposit[]> {
    const deposits = await manager.find(StripeDeposit, {
      where: { to: { id: userId }, transfer: IsNull() },
      relations: { stripePaymentIntent: { paymentIntentStatuses: true } },
    });
    return deposits.filter((d) => !isPaymentIntentCancelled(d.stripePaymentIntent));
  }

  /**
   * Cancel the given open payment intents at Stripe where the payer has not paid yet. Checks
   * every intent first, so a payable one aborts without cancelling the others. Stripe records
   * each cancellation through the `payment_intent.canceled` webhook.
   *
   * This talks to Stripe, so call it outside a transaction.
   * @param paymentIntents - Payment intents that may still be open.
   * @returns The intents that are processing or paid, and so may still settle.
   */
  public async cancelOpenPaymentIntents(paymentIntents: StripePaymentIntent[]): Promise<StripePaymentIntent[]> {
    const payable: StripePaymentIntent[] = [];
    const cancellable: StripePaymentIntent[] = [];

    for (const paymentIntent of paymentIntents) {
      const { status } = await this.stripe.paymentIntents.retrieve(paymentIntent.stripeId);
      if (status === 'canceled') continue;
      if (!CANCELLABLE_PAYMENT_INTENT_STATUSES.includes(status)) {
        payable.push(paymentIntent);
      } else {
        cancellable.push(paymentIntent);
      }
    }

    if (payable.length > 0) return payable;

    for (const paymentIntent of cancellable) {
      try {
        await this.cancelPaymentIntent(paymentIntent);
      } catch (error) {
        const stripeError = error as { code?: string; payment_intent?: { status?: string } };
        if (stripeError?.code !== 'payment_intent_unexpected_state') throw error;
        // Already cancelled concurrently: not payable. Any other state means payment started.
        if (stripeError.payment_intent?.status !== 'canceled') {
          payable.push(paymentIntent);
        }
      }
    }
    return payable;
  }

  /**
   * Cancel the checkouts that {@link PaymentStartService.assertMayStart} found abandoned, so the
   * payer cannot also pay one of those.
   *
   * This talks to Stripe, so call it outside a transaction.
   * @throws UserInactiveError if one of them is being paid or was paid after all.
   */
  public async cancelAbandonedIntents(abandoned: StripePaymentIntent[]): Promise<void> {
    const payable = await this.cancelOpenPaymentIntents(abandoned);
    if (payable.length > 0) throw new UserInactiveError();
  }

  /**
   * Resume the open checkout of one payment request, or refuse when a payment is already in
   * progress. Older open intents are cancelled so only one intent stays payable. Only an intent
   * in `requires_payment_method` can be resumed in Payment Element; intents in `requires_action`
   * or `requires_confirmation` are cancelled along with any older intents so the caller creates
   * a fresh one.
   *
   * This talks to Stripe, so call it outside a transaction.
   * @param paymentIntents - Open payment intents of one payment request.
   * @returns `'IN_PROGRESS'` if a payment may still succeed, `undefined` if no resumable intent
   *   remains at Stripe, or the newest intent to resume.
   * @throws ExternalServiceError if Stripe returns no usable client secret.
   */
  public async resumePaymentIntent(
    paymentIntents: StripePaymentIntent[],
  ): Promise<'IN_PROGRESS' | { stripeId: string, clientSecret: string } | undefined> {
    const newestFirst = [...paymentIntents].sort((a, b) => b.id - a.id);
    const intents: {
      intent: StripePaymentIntent,
      status: Stripe.PaymentIntent.Status,
      clientSecret: string | null,
    }[] = [];
    for (const intent of newestFirst) {
      const { status, client_secret: clientSecret } = await this.stripe.paymentIntents.retrieve(intent.stripeId);
      if (status === 'canceled') continue;
      intents.push({ intent, status, clientSecret });
    }

    const resumed = intents[0];
    if (!resumed) return undefined;
    if (intents.some(({ status }) => !CANCELLABLE_PAYMENT_INTENT_STATUSES.includes(status))) {
      return 'IN_PROGRESS';
    }

    // Payment Element rejects intents in `requires_action` or `requires_confirmation` with
    // `payment_intent_unexpected_state` (e.g. after backing out of an iDEAL redirect or 3DS
    // challenge). Cancel every open intent so the caller mints a clean `requires_payment_method` one.
    if (resumed.status !== 'requires_payment_method') {
      const payable = await this.cancelOpenPaymentIntents(intents.map(({ intent }) => intent));
      return payable.length > 0 ? 'IN_PROGRESS' : undefined;
    }

    const others = intents.slice(1).map(({ intent }) => intent);
    if (others.length > 0 && (await this.cancelOpenPaymentIntents(others)).length > 0) {
      return 'IN_PROGRESS';
    }

    if (!resumed.clientSecret?.trim()) {
      throw new ExternalServiceError('Stripe did not return a usable client secret.');
    }
    return { stripeId: resumed.intent.stripeId, clientSecret: resumed.clientSecret };
  }

  public static async getOwnStripeDeposit(
    id: number, userId: number, manager: EntityManager = AppDataSource.manager,
  ): Promise<StripeDeposit | undefined> {
    const deposit = await manager.findOne(StripeDeposit, {
      where: { id, to: { id: userId } },
      relations: { stripePaymentIntent: { paymentIntentStatuses: true }, transfer: true },
    });
    return deposit ?? undefined;
  }

  public static asStripeDepositReceiptResponse(deposit: StripeDeposit): StripeDepositReceiptResponse {
    const status = StripeService.getReceiptStatus(deposit);
    return {
      id: deposit.id,
      amount: deposit.stripePaymentIntent.amount.toObject(),
      status,
      transferId: status === 'POSTED' ? deposit.transfer.id : null,
    };
  }

  /**
   * Events are unordered. Success and cancellation are final and exclude each other, so both
   * together cannot confirm an outcome. A failure only ends one attempt: the same intent can
   * still succeed or be cancelled, and that outcome wins.
   */
  private static getReceiptStatus(
    { stripePaymentIntent, transfer, to }: StripeDeposit,
  ): StripeDepositReceiptResponse['status'] {
    const { amount } = stripePaymentIntent;
    const succeeded = hasPaymentIntentState(stripePaymentIntent, StripePaymentIntentState.SUCCEEDED);
    const cancelled = hasPaymentIntentState(stripePaymentIntent, StripePaymentIntentState.CANCELLED);

    if (succeeded && !cancelled) {
      const credited = transfer && transfer.fromId === null && transfer.toId === to.id
        && amount.getAmount() > 0 && amount.equalsTo(transfer.amountInclVat);
      return credited ? 'POSTED' : 'PENDING';
    }
    // The events contradict each other, or there is a transfer without a success.
    if (succeeded || transfer) return 'PENDING';

    if (cancelled) return 'CANCELLED';
    if (hasPaymentIntentState(stripePaymentIntent, StripePaymentIntentState.FAILED)) return 'FAILED';
    if (hasPaymentIntentState(stripePaymentIntent, StripePaymentIntentState.PROCESSING)) return 'PROCESSING';
    return 'PENDING';
  }

  public static async getStripeDeposit(
    id: number,
    relations: FindOptionsRelations<StripeDeposit> = {},
    manager: EntityManager = AppDataSource.manager,
  ): Promise<StripeDeposit | undefined> {
    const deposit = await manager.findOne(StripeDeposit, {
      where: { id },
      relations: {
        stripePaymentIntent: { paymentIntentStatuses: true },
        ...relations,
      },
    });
    return deposit ?? undefined;
  }

  /**
   * Get a payment intent with the given ID, if it exists
   * @param stripeId - ID of the payment intent at Stripe, not the database ID.
   */
  public async getPaymentIntent(stripeId: string): Promise<StripePaymentIntent | undefined> {
    const paymentIntent = await this.manager.getRepository(StripePaymentIntent).findOne({
      where: { stripeId },
      relations: { deposit: { transfer: true }, terminalPayment: true },
    });
    return paymentIntent ?? undefined;
  }

  /**
   * Take a write lock on a payment intent's row for the rest of the open
   * transaction, so webhook deliveries and cancellations for one intent run one
   * after another. Call it before any other read in the transaction, see
   * `lockUsers` in helpers/lock-users. Does nothing on SQLite, which has no row locks.
   * @param where - The Stripe id of the intent, or the id of the terminal payment it belongs to.
   */
  public async lockPaymentIntent(where: { stripeId: string } | { terminalPaymentId: number }): Promise<void> {
    if (Config.get().database.isSqlite) return;
    const query = this.manager.createQueryBuilder(StripePaymentIntent, 'pi').setLock('pessimistic_write');
    if ('stripeId' in where) {
      await query.where('pi.stripeId = :stripeId', { stripeId: where.stripeId }).getOne();
    } else {
      await query.innerJoin('pi.terminalPayment', 'tp')
        .where('tp.id = :id', { id: where.terminalPaymentId }).getOne();
    }
  }

  /**
   * Create a Stripe Payment Intent and save it to the database, together with whatever `link`
   * saves with it, in one transaction.
   *
   * Stripe is called before that transaction opens, so no pooled connection or row lock waits
   * on the network. Call this outside a transaction for the same reason. If the save fails,
   * the intent is cancelled at Stripe: nobody received its client secret, and it must not stay
   * payable without a record that settles it.
   * @param user - For whom the payment intent is for
   * @param amount - The amount to be deposited/paid using Stripe
   * @param paymentMethod - The payment method to use: 'digital' for an online
   * deposit (automatic payment methods) or 'terminal' for a card-present
   * payment captured automatically by a Stripe Terminal.
   * @param metadata - Optional extra metadata to attach to the payment intent
   * @param link - Optional work that saves the records the intent belongs to, run with the
   * transaction's manager right after the intent is saved
   * @param beforeSave - Optional work run at the start of the save transaction, before any read or
   * insert (e.g. taking a row lock on MariaDB without hitting `ER_CHECKREAD`). Uses
   * {@link runInSerialTransaction} when provided.
   * @param recipientName - Name in the description, which anyone with the client secret can read
   * (defaults to the user's full name)
   * @returns The saved {@link StripePaymentIntent}, the Stripe client secret
   * (nullable for terminal payments), and what `link` returned.
   */
  public async createStripePaymentIntent<T = undefined>(
    user: User, amount: Dinero, paymentMethod: 'digital' | 'terminal', metadata?: Record<string, any>,
    link?: (manager: EntityManager, stripePaymentIntent: StripePaymentIntent) => Promise<T>,
    beforeSave?: (manager: EntityManager) => Promise<void>,
    recipientName = User.fullName(user),
  ): Promise<{
    stripePaymentIntent: StripePaymentIntent,
    clientSecret: string | null,
    linked: T | undefined,
  }> {
    const paymentIntent = await this.requestPaymentIntent(user, amount, paymentMethod, metadata, recipientName);
    const run = beforeSave ? runInSerialTransaction : runInTransaction;
    try {
      const saved = await run(this.manager, async (manager) => {
        if (beforeSave) await beforeSave(manager);
        const stripePaymentIntent = await StripeService.savePaymentIntent(manager, paymentIntent.id, amount);
        const linked = link ? await link(manager, stripePaymentIntent) : undefined;
        return { stripePaymentIntent, linked };
      });
      return { ...saved, clientSecret: paymentIntent.client_secret };
    } catch (error) {
      await this.cancelUnsavedPaymentIntent(paymentIntent.id);
      throw error;
    }
  }

  private static savePaymentIntent(manager: EntityManager, stripeId: string, amount: Dinero): Promise<StripePaymentIntent> {
    return manager.save(StripePaymentIntent, { stripeId, amount, paymentIntentStatuses: [] });
  }

  /**
   * Cancel a payment intent at Stripe that has no record in the database, so it cannot be paid.
   * Best effort: a failure is logged, as the intent was never shown to anyone.
   */
  private async cancelUnsavedPaymentIntent(stripeId: string): Promise<void> {
    try {
      await this.stripe.paymentIntents.cancel(stripeId);
    } catch (error) {
      this.logger.warn('stripe.payment_intent.cancel_unsaved_failed', { stripeId, error });
    }
  }

  private async requestPaymentIntent(user: User, amount: Dinero, paymentMethod: 'digital' | 'terminal',
    metadata?: Record<string, any>, recipientName = User.fullName(user)) {
    const config = Config.get();
    const recipient = recipientName.replace(/\.$/, '');

    let paymentIntent: Stripe.Response<Stripe.PaymentIntent>;
    if (paymentMethod === 'digital') {
      paymentIntent = await this.stripe.paymentIntents.create({
        amount: DineroTransformer.Instance.to(amount),
        currency: amount.getCurrency(),
        automatic_payment_methods: { enabled: true },
        description: `SudoSOS deposit of ${amount.getCurrency()} ${(amount.getAmount() / 100).toFixed(2)} for ${recipient}.`,
        metadata: {
          ...metadata,
          'service': config.app.name,
          'userId': user.id,
        },
      });
      if (!paymentIntent.client_secret?.trim()) {
        throw new ExternalServiceError('Stripe did not return a usable client secret.');
      }
    } else if (paymentMethod === 'terminal') {
      paymentIntent = await this.stripe.paymentIntents.create({
        amount: DineroTransformer.Instance.to(amount),
        currency: amount.getCurrency(),
        allowed_payment_method_types: ['card_present'],
        capture_method: 'automatic',
        description: `SudoSOS terminal payment of ${amount.getCurrency()} ${(amount.getAmount() / 100).toFixed(2)} for ${recipient}.`,
        metadata: {
          ...metadata,
          'service': config.app.name,
          'userId': user.id,
        },
      });
    }

    return paymentIntent;
  }

  private static async saveDeposit(
    manager: EntityManager,
    stripePaymentIntent: StripePaymentIntent,
    user: User,
    amount: Dinero,
    idempotencyKey: string | null,
  ): Promise<StripeDeposit> {
    const savedDeposit = await manager.save(StripeDeposit, {
      stripePaymentIntent, to: user, idempotencyKey,
    });
    await new AuditService(manager).log(user, {
      action: AuditAction.STRIPE_DEPOSIT_CREATE,
      entityType: AuditEntityType.STRIPE_DEPOSIT,
      entityId: savedDeposit.id,
      changes: { toId: user.id, amount: amount.toObject() },
    });
    return savedDeposit;
  }

  /**
   * Creates a deposit with a payment intent and saves both to the database.
   * @param user - User that wants to deposit some money into their account
   * @param amount - The amount to be deposited
   * @param metadata - Optional metadata to attach to the payment intent
   * @param idempotencyKey - Optional key from the client, unique per user
   * @returns The created deposit entity and the Stripe client secret
   */
  public async createStripeDeposit(
    user: User, amount: Dinero, metadata?: Record<string, any>, idempotencyKey?: string,
  ): Promise<{ deposit: StripeDeposit, clientSecret: string }> {
    // The key is not passed on to Stripe, which replays a saved 500 for the same key for a day.
    const storedKey = idempotencyKey === undefined ? null : hashIdempotencyKey(idempotencyKey);
    // Webhooks must only see a committed wallet intent together with its recipient.
    const { linked, clientSecret } = await this.createStripePaymentIntent(
      user, amount, 'digital', metadata,
      (manager, stripePaymentIntent) => StripeService.saveDeposit(manager, stripePaymentIntent, user, amount, storedKey),
    );
    // A digital intent always has a client secret: requestPaymentIntent checks it.
    return { deposit: linked, clientSecret: clientSecret! };
  }

  /**
   * Start a deposit for the user after checking the top-up limits, one start per user at a time.
   * Open deposits count against the balance cap (see {@link getReservedDepositAmount}), so
   * concurrent starts cannot together pass it.
   *
   * The limits are checked under a lock on the user, both before the payment intent is created
   * at Stripe and again when the deposit is saved. The lock is not held across the Stripe call,
   * so no pooled connection or row lock waits on the network. If the second check refuses, the
   * new intent is cancelled at Stripe.
   *
   * With an idempotency key, a repeat returns the deposit and client secret of the first start
   * without checking the limits again. A repeat with another amount is refused. While the first
   * deposit can still be paid, {@link PaymentStartService.assertMayStart} also holds for a repeat.
   * @param user - User that wants to deposit some money into their account
   * @param amount - The amount to be deposited
   * @param idempotencyKey - Optional key from the client, unique per user
   * @throws UserInactiveError when no payment of the amount may start for the user now.
   */
  public async startStripeDeposit(
    user: User, amount: Dinero, idempotencyKey?: string,
  ): Promise<StartStripeDepositResult> {
    const storedKey = idempotencyKey === undefined ? null : hashIdempotencyKey(idempotencyKey);

    const result = await StripeService.withDepositLock(user.id, async () => {
      // Check first, so a refused start creates no intent at Stripe.
      const { stop, abandoned } = await this.runWithLockedUser(
        user.id, (service) => service.checkDepositStart(user, amount, storedKey),
      );
      await this.cancelAbandonedIntents(abandoned);
      return stop ?? this.createCheckedDeposit(user, amount, storedKey, abandoned.map((intent) => intent.id));
    });
    if (!('replay' in result)) return result;

    // Retrieve outside the DB transaction so Stripe I/O does not hold a pooled connection or row lock.
    const intent = await this.stripe.paymentIntents.retrieve(result.replay.stripePaymentIntent.stripeId);
    if (!intent.client_secret?.trim()) throw new ExternalServiceError('Stripe did not return a usable client secret.');
    return { deposit: result.replay, clientSecret: intent.client_secret };
  }

  /**
   * Create the payment intent at Stripe, then check the start again and save the deposit. The
   * intent is cancelled at Stripe when no deposit is saved for it.
   * @param user - The recipient of the deposit.
   * @param amount - The amount to be deposited.
   * @param storedKey - The hashed idempotency key, or null without one.
   * @param resolvedIntentIds - Abandoned checkouts that the first check found and that were
   *   cancelled at Stripe.
   */
  private async createCheckedDeposit(
    user: User, amount: Dinero, storedKey: string | null, resolvedIntentIds: number[],
  ): Promise<StartStripeDepositResult | DepositStartStop> {
    const paymentIntent = await this.requestPaymentIntent(user, amount, 'digital');

    let result: StartStripeDepositResult | DepositStartStop;
    try {
      result = await this.runWithLockedUser(user.id, async (service) => {
        // Check again: another process may have started a deposit while Stripe was called.
        const { stop } = await service.checkDepositStart(user, amount, storedKey, resolvedIntentIds);
        if (stop) return stop;
        // Webhooks must only see a committed wallet intent together with its recipient.
        const stripePaymentIntent = await StripeService.savePaymentIntent(service.manager, paymentIntent.id, amount);
        const deposit = await StripeService.saveDeposit(
          service.manager, stripePaymentIntent, user, amount, storedKey,
        );
        return { deposit, clientSecret: paymentIntent.client_secret };
      });
    } catch (error) {
      await this.cancelUnsavedPaymentIntent(paymentIntent.id);
      throw error;
    }
    if (!('deposit' in result)) await this.cancelUnsavedPaymentIntent(paymentIntent.id);
    return result;
  }

  /**
   * Run the work in a transaction that locks the user, so other payment starts for the user, also
   * those of other processes, wait until it is done.
   * @param userId - The user to lock.
   * @param work - The work to run, with the service to use for it.
   */
  private runWithLockedUser<T>(userId: number, work: (service: StripeService) => Promise<T>): Promise<T> {
    return runInTransactionWithLockedUsers(
      this.manager, [userId], (manager) => work(new StripeService(manager, this.stripe)),
    );
  }

  /**
   * Check whether the user may start a deposit. Call it through {@link runWithLockedUser}.
   * @param user - The recipient of the deposit.
   * @param amount - The amount to be deposited.
   * @param storedKey - The hashed idempotency key, or null without one.
   * @param resolvedIntentIds - When saving the deposit, the abandoned checkouts that were
   *   cancelled at Stripe. Any other one refuses the start.
   * @throws UserInactiveError when no payment of the amount may start for the user now.
   */
  private async checkDepositStart(
    user: User, amount: Dinero, storedKey: string | null, resolvedIntentIds?: number[],
  ): Promise<DepositStartCheck> {
    if (!await this.manager.exists(User, UserService.getOptions({ id: user.id, allowPos: true }))) {
      throw new ConflictError('Cannot start deposit for deleted user.');
    }

    const paymentStart = new PaymentStartService(this.manager);
    if (storedKey !== null) {
      const existing = await this.manager.findOne(StripeDeposit, {
        where: { to: { id: user.id }, idempotencyKey: storedKey },
        relations: { stripePaymentIntent: { paymentIntentStatuses: true } },
      });
      if (existing) {
        const { stripePaymentIntent } = existing;
        if (!stripePaymentIntent.amount.equalsTo(amount)) {
          return { stop: { error: 'IDEMPOTENCY_KEY_REUSED' }, abandoned: [] };
        }
        // A repeat of a paid or cancelled deposit gives the payer nothing to pay.
        const abandoned = isPaymentIntentPayable(stripePaymentIntent)
          ? await paymentStart.assertMayStart(user.id, amount, [stripePaymentIntent.id], resolvedIntentIds)
          : [];
        return { stop: { replay: existing }, abandoned };
      }
    }

    const abandoned = await paymentStart.assertMayStart(user.id, amount, [], resolvedIntentIds);

    const request: StripeRequest = { amount: amount.toObject() };
    const balance = await new BalanceService(this.manager).getBalance(user.id);
    if (!StripeService.validateStripeRequestMinimumAmount(balance, request)) {
      return { stop: { error: 'AMOUNT_TOO_LOW' }, abandoned: [] };
    }

    const reserved = await this.getReservedDepositAmount(user.id);
    if (!StripeService.validateStripeRequestMaximumAmount(balance, request, reserved)) {
      return { stop: { error: 'AMOUNT_TOO_HIGH' }, abandoned: [] };
    }
    return { abandoned };
  }

  /**
   * Run the given work after any earlier deposit start for the same user in this process. The lock
   * on the user is not held while Stripe is called, so without this a double tap would create two
   * payment intents at Stripe before one of them is refused.
   */
  private static async withDepositLock<T>(userId: number, work: () => Promise<T>): Promise<T> {
    const previous = StripeService.depositLocks.get(userId) ?? Promise.resolve();
    let release!: () => void;
    const current = new Promise<void>((resolve) => { release = resolve; });
    const tail = previous.then(() => current);
    StripeService.depositLocks.set(userId, tail);

    await previous;
    try {
      return await work();
    } finally {
      release();
      if (StripeService.depositLocks.get(userId) === tail) StripeService.depositLocks.delete(userId);
    }
  }

  /**
   * Create the transfer that belongs to the now paid paymentIntent
   * @param paymentIntent - Stripe PaymentIntent that has been successfully paid
   */
  public async handleStripeDepositPaid(paymentIntent: StripePaymentIntent) {
    return runInTransaction(this.manager, async (manager) => {
      const deposit = paymentIntent.deposit;
      if (!deposit) throw new InvariantViolationError('Given paymentIntent does not have a deposit');
      if (deposit.transfer) throw new ConflictError('Given paymentIntent\'s deposit already has a transfer attached');

      const transfer = await new TransferService(manager).createTransfer({
        amount: paymentIntent.amount.toObject(),
        toId: deposit.to.id,
        description: paymentIntent.stripeId,
        fromId: undefined,
      });

      // Another delivery may have settled the deposit since we read it. Roll back the losing transfer.
      const { affected } = await manager.update(StripeDeposit, { id: deposit.id, transfer: IsNull() }, { transfer });
      if (affected !== 1) throw new ConflictError('Deposit already settled');
      deposit.transfer = transfer;

      await new AuditService(manager).log(SystemActor.STRIPE, {
        action: AuditAction.STRIPE_DEPOSIT_SETTLE,
        entityType: AuditEntityType.STRIPE_DEPOSIT,
        entityId: deposit.id,
        changes: { toId: deposit.to.id, amount: paymentIntent.amount.toObject(), transferId: transfer.id },
      });

      // Closure cancels unpaid deposits and waits for paying ones, but a payment can still race it.
      // The money was received, so credit it anyway and flag the balance for a refund.
      if (deposit.to.deleted) {
        this.logger.error('stripe_deposit.deleted_recipient', {
          depositId: deposit.id,
          userId: deposit.to.id,
          transferId: transfer.id,
          stripeId: paymentIntent.stripeId,
        });
      }
    });
  }

  /**
   * Cancel the in-progress action (e.g. a payment being collected) on a Stripe
   * Terminal reader, freeing it up for a new payment.
   * @param readerId - The Stripe reader ID whose current action should be cancelled.
   * @returns The updated Stripe reader.
   * @throws InvalidStateTransitionError if the reader is authorising a presented card: Stripe
   *   answers `terminal_reader_busy` and the action cannot be cancelled until it finishes.
   */
  public async cancelTerminalAction(readerId: string) {
    try {
      return await this.stripe.terminal.readers.cancelAction(readerId);
    } catch (error) {
      const stripeError = error as { code?: string };
      if (stripeError?.code === 'terminal_reader_busy') {
        throw new InvalidStateTransitionError(
          'Terminal Payment cannot be cancelled, because the terminal reader is processing a card.',
        );
      }
      throw error;
    }
  }

  /**
   * Cancel a payment intent on Stripe. Note that this will trigger a webhook
   * by Stripe, which should be handled correctly to prevent infinite loops.
   * Stripe errors propagate unchanged, including `payment_intent_unexpected_state`
   * with the current intent status, so callers can decide whether refusing is a conflict.
   */
  public async cancelPaymentIntent(paymentIntent: StripePaymentIntent) {
    paymentIntent.cancelledWithAPI = true;
    await this.stripe.paymentIntents.cancel(paymentIntent.stripeId);
    await this.manager.save(paymentIntent);
    return paymentIntent;
  }

  /**
   * Lists the Stripe Terminal readers and maps them to {@link StripePaymentTerminal}.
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

  public async getSingleTerminal(id: string): Promise<StripePaymentTerminal | undefined> {
    const terminals = await this.getTerminals();
    return terminals.find((t) => t.id === id);
  }

  /**
   * Instruct a Stripe Terminal reader to start collecting payment for the
   * given payment intent.
   * WATCH OUT: when a terminal is already processing a payment, this "new"
   * payment will silently override the existing payment. Only call this while
   * holding the reader's TerminalReaderClaim and after confirming the reader
   * is available; TerminalPaymentService.startTerminalPayment does both.
   * @param terminalId - The Stripe reader ID that should process the payment.
   * @param paymentIntent - The Stripe ID of the payment intent to collect.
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
