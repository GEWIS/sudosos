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
 * This is the module page of the tab service.
 *
 * @module tabs
 */

import {
  EntityManager, FindOptionsWhere, In, IsNull, Not, QueryFailedError,
} from 'typeorm';
import DineroFactory, { Dinero } from 'dinero.js';
import log4js, { Logger } from 'log4js';
import WithManager from '../database/with-manager';
import { writeLock } from '../database/row-lock';
import Tab, { TabStatus } from '../entity/tab/tab';
import TabPaymentAttempt from '../entity/tab/tab-payment-attempt';
import User, { UserType } from '../entity/user/user';
import InvoiceUser from '../entity/user/invoice-user';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import StripeDeposit from '../entity/stripe/stripe-deposit';
import StripeService from './stripe-service';
import BalanceService from './balance-service';
import FileService from './file-service';
import TabReceiptPdfService from './pdf/tab-receipt-pdf-service';
import Mailer from '../mailer';
import TabReceipt from '../mailer/messages/tab-receipt';
import { Language } from '../mailer/mail-message';
import { CreateTabRequest, UpdateTabRequest } from '../controller/request/tab-request';
import { TabResponse } from '../controller/response/tab-response';
import { parseUserToBaseResponse } from '../helpers/revision-to-response';
import { TAB_RECEIPT_PDF_LOCATION } from '../files/storage';
import { applyConfiguredLogLevel } from '../helpers/logging';
import { PaginationParameters } from '../helpers/pagination';
import WebSocketService from './websocket-service';

/**
 * Thrown when an action is not allowed in the tab's current state, for
 * example paying a tab that is already paid.
 */
export class TabStateError extends Error {
  public constructor(message: string) {
    super(message);
    this.name = 'TabStateError';
  }
}

/**
 * Thrown when the tab to change does not exist.
 */
export class TabNotFoundError extends Error {
  public constructor(id: number) {
    super(`Tab with ID "${id}" not found.`);
    this.name = 'TabNotFoundError';
  }
}

/**
 * Thrown when the Stripe Terminal to pay a tab on does not exist.
 */
export class TerminalNotFoundError extends Error {
  public constructor(id: string) {
    super(`Stripe Terminal with ID "${id}" not found.`);
    this.name = 'TerminalNotFoundError';
  }
}

/**
 * Thrown when the Stripe Terminal to pay a tab on is busy with another
 * payment. Starting a payment on a busy reader silently replaces the payment
 * it is collecting.
 */
export class TerminalUnavailableError extends Error {
  public constructor(id: string) {
    super(`Stripe Terminal with ID "${id}" is busy with another payment.`);
    this.name = 'TerminalUnavailableError';
  }
}

/**
 * Minimum EUR charge accepted by Stripe (in cents).
 */
const STRIPE_MIN_AMOUNT_CENTS = 50;

/**
 * The status that Stripe reports for the payment intent in an error, if any.
 */
function intentStatusOf(error: unknown): string | undefined {
  return (error as { payment_intent?: { status?: string } })?.payment_intent?.status;
}

/**
 * Whether Stripe refused a reader action because the reader is busy with
 * another one, for example a payment another cashier just started.
 */
function isReaderBusy(error: unknown): boolean {
  return (error as { code?: string })?.code === 'terminal_reader_busy';
}

export interface TabFilterParameters {
  status?: TabStatus;
}

/**
 * The `where` clause that selects the tabs with the given derived status.
 * Mirrors the precedence in {@link Tab.status}.
 */
function whereStatus(status: TabStatus): FindOptionsWhere<Tab> {
  switch (status) {
    case TabStatus.PAID:
      return { paidAt: Not(IsNull()) };
    case TabStatus.INVOICED:
      return { paidAt: IsNull(), invoicedAt: Not(IsNull()) };
    case TabStatus.CANCELLED:
      return { paidAt: IsNull(), invoicedAt: IsNull(), cancelledAt: Not(IsNull()) };
    case TabStatus.LOCKED:
      return { paidAt: IsNull(), invoicedAt: IsNull(), cancelledAt: IsNull(), lockedAt: Not(IsNull()) };
    case TabStatus.OPEN:
    default:
      return { paidAt: IsNull(), invoicedAt: IsNull(), cancelledAt: IsNull(), lockedAt: IsNull() };
  }
}

export default class TabService extends WithManager {
  private logger: Logger = log4js.getLogger('TabService');

  constructor(manager?: EntityManager) {
    super(manager);
    applyConfiguredLogLevel(this.logger);
  }

  /**
   * Convert a tab to its API response.
   * @param tab - The tab, with `createdBy` loaded.
   * @param outstanding - The amount that still has to be paid.
   * @param processedByTerminal - The reader handling the current payment, if any.
   */
  public static asTabResponse(tab: Tab, outstanding: Dinero, processedByTerminal?: string): TabResponse {
    return {
      id: tab.id,
      createdAt: tab.createdAt.toISOString(),
      updatedAt: tab.updatedAt.toISOString(),
      version: tab.version,
      name: tab.name,
      contactName: tab.contactName,
      contactEmail: tab.contactEmail,
      status: tab.status,
      user: parseUserToBaseResponse(tab.user, false),
      createdBy: parseUserToBaseResponse(tab.createdBy, false),
      outstanding: outstanding.toObject(),
      paidAt: tab.paidAt?.toISOString(),
      invoicedAt: tab.invoicedAt?.toISOString(),
      cancelledAt: tab.cancelledAt?.toISOString(),
      processedByTerminal: tab.status === TabStatus.LOCKED ? processedByTerminal : undefined,
    };
  }

  /**
   * Build the response for a tab, looking up its outstanding amount and the
   * reader handling its current payment.
   */
  public async toResponse(tab: Tab): Promise<TabResponse> {
    return (await this.toResponses([tab]))[0];
  }

  /**
   * Build the responses for many tabs, looking up their balances and the
   * readers handling their payments in one query each.
   */
  public async toResponses(tabs: Tab[]): Promise<TabResponse[]> {
    if (tabs.length === 0) return [];

    const [balances] = await new BalanceService(this.manager)
      .getBalances({ ids: tabs.map((t) => t.user.id), allowDeleted: true });
    const balanceByUser = new Map(balances.map((b) => [b.id, b.amount?.amount ?? 0]));

    const lockedIds = tabs.filter((t) => t.status === TabStatus.LOCKED).map((t) => t.id);
    const terminalByTab = new Map<number, string>();
    if (lockedIds.length > 0) {
      const attempts = await this.manager.find(TabPaymentAttempt, {
        where: { tabId: In(lockedIds) },
        order: { paymentIntentId: 'DESC' },
      });
      attempts.forEach((a) => {
        if (!terminalByTab.has(a.tabId)) terminalByTab.set(a.tabId, a.processedByTerminal);
      });
    }

    return tabs.map((t) => TabService.asTabResponse(
      t, TabService.asOutstanding(balanceByUser.get(t.user.id) ?? 0), terminalByTab.get(t.id),
    ));
  }

  /**
   * The amount owed for a tab user with the given balance: the negated
   * balance, never below zero.
   */
  private static asOutstanding(balance: number): Dinero {
    return DineroFactory({ amount: Math.max(0, -balance) });
  }

  /**
   * The amount the group still owes: the negated balance of the tab user,
   * never below zero.
   */
  public async getOutstanding(tab: Tab): Promise<Dinero> {
    const balance = await new BalanceService(this.manager).getBalance(tab.user.id);
    return TabService.asOutstanding(balance?.amount?.amount ?? 0);
  }

  public async getTabs(
    { status }: TabFilterParameters = {}, { take, skip }: PaginationParameters = {},
  ): Promise<[Tab[], number]> {
    return this.manager.findAndCount(Tab, {
      where: status ? whereStatus(status) : undefined,
      relations: { createdBy: true },
      order: { createdAt: 'DESC' },
      take,
      skip,
    });
  }

  public async getTab(id: number): Promise<Tab | null> {
    return this.manager.findOne(Tab, {
      where: { id },
      relations: { createdBy: true, transfer: true },
    });
  }

  /**
   * Tell websocket subscribers about a tab's new state. Only call this after
   * the change has been committed. Failures are logged and swallowed.
   */
  public async emitUpdate(tab: Tab | TabResponse): Promise<void> {
    try {
      const response = tab instanceof Tab ? await this.toResponse(tab) : tab;
      await WebSocketService.emitTabUpdated(response);
    } catch (error) {
      this.logger.error('tab.emit_update.failed', { tabId: tab.id }, error);
    }
  }

  /**
   * Tell websocket subscribers the new state of the tabs of the given users,
   * for example after a sale, transfer, invoice or write-off changed what a
   * tab owes. Users without a tab are skipped. Only call this after the
   * change has been committed. Failures are logged and swallowed.
   */
  public async emitUpdatesForUsers(userIds: (number | null | undefined)[]): Promise<void> {
    const ids = [...new Set(userIds.filter((id): id is number => id != null))];
    if (ids.length === 0) return;
    try {
      const tabs = await this.manager.find(Tab, {
        where: { userId: In(ids) },
        relations: { createdBy: true, transfer: true },
      });
      if (tabs.length === 0) return;
      const responses = await this.toResponses(tabs);
      await Promise.all(responses.map((r) => WebSocketService.emitTabUpdated(r)));
    } catch (error) {
      this.logger.error('tab.emit_updates.failed', { userIds: ids }, error);
    }
  }

  /**
   * Find the tab that the given Stripe payment intent was an attempt to pay.
   * @param paymentIntentId - Database ID of the {@link StripePaymentIntent}.
   */
  public async getTabByPaymentIntentId(paymentIntentId: number): Promise<Tab | null> {
    const attempt = await this.manager.findOne(TabPaymentAttempt, {
      where: { paymentIntentId },
      relations: { tab: { createdBy: true, transfer: true } },
    });
    return attempt?.tab ?? null;
  }

  /**
   * The newest payment attempt of the tab. Ordered by the auto-increment ID
   * of its intent, because attempts made within the same second have equal
   * creation times.
   */
  private async getLatestAttempt(tab: Tab): Promise<TabPaymentAttempt | null> {
    return this.manager.findOne(TabPaymentAttempt, {
      where: { tabId: tab.id },
      relations: { paymentIntent: true },
      order: { paymentIntentId: 'DESC' },
    });
  }

  /**
   * Get the tab to change it, or throw a {@link TabNotFoundError}. Inside a transaction, the tab row is locked
   * first, so a change and a purchase on the same tab (which locks it too, see
   * {@link TransactionService.createTransaction}) never interleave.
   */
  private async getTabOrFail(id: number): Promise<Tab> {
    const lock = writeLock(this.manager);
    // Only the tab row is locked: a locking read with the relations would lock their rows too.
    const locked = lock ? await this.manager.findOne(Tab, { where: { id }, lock, loadEagerRelations: false }) : null;

    const tab = await this.getTab(id);
    if (!tab || (lock && !locked)) throw new TabNotFoundError(id);
    if (locked) {
      // The plain read may return an older snapshot (see writeLock), so the
      // status comes from the locking read.
      tab.lockedAt = locked.lockedAt;
      tab.paidAt = locked.paidAt;
      tab.invoicedAt = locked.invoicedAt;
      tab.cancelledAt = locked.cancelledAt;
    }
    return tab;
  }

  private static assertStatus(tab: Tab, ...allowed: TabStatus[]) {
    if (!allowed.includes(tab.status)) {
      throw new TabStateError(`Tab has status "${tab.status}", but expected one of "${allowed.join('", "')}".`);
    }
  }

  /**
   * Open a new tab. Creates the internal `TAB` user that the point of sale
   * sells to. The user cannot log in, so no welcome email is sent.
   * @param params - The tab details.
   * @param createdBy - The user that opens the tab.
   */
  public async createTab(params: CreateTabRequest, createdBy: User): Promise<Tab> {
    const user = await this.manager.save(User, Object.assign(new User(), {
      firstName: params.name,
      lastName: '',
      email: '',
      type: UserType.TAB,
      active: true,
      canGoIntoDebt: true,
      ofAge: params.ofAge,
      tosRequired: false,
    }));

    const tab = await this.manager.save(Tab, Object.assign(new Tab(), {
      name: params.name,
      contactName: params.contactName,
      contactEmail: params.contactEmail,
      user,
      createdBy,
    }));
    return (await this.getTab(tab.id))!;
  }

  /**
   * Change the name or contact details of an open tab. The tab user's name is
   * kept in sync because the point of sale shows it; the contact email stays
   * on the tab so generic user notifications are never sent to it.
   *
   * The contact details of a paid tab can still be corrected, so a receipt
   * sent to a mistyped address can be sent again to the right one. Its name
   * cannot change, because the receipt and the ledger show it.
   */
  public async updateTab(id: number, params: UpdateTabRequest): Promise<Tab> {
    const tab = await this.getTabOrFail(id);
    if (params.name !== undefined) TabService.assertStatus(tab, TabStatus.OPEN);
    else TabService.assertStatus(tab, TabStatus.OPEN, TabStatus.PAID);

    const changes: Partial<Tab> = {};
    if (params.name !== undefined) changes.name = params.name;
    if (params.contactName !== undefined) changes.contactName = params.contactName;
    if (params.contactEmail !== undefined) changes.contactEmail = params.contactEmail;

    if (params.name !== undefined) await this.manager.update(User, tab.user.id, { firstName: params.name });
    if (Object.keys(changes).length > 0) await this.manager.update(Tab, id, changes);
    return (await this.getTab(id))!;
  }

  /**
   * Close the tab user so nothing more can be sold to it. The user is kept
   * (not deleted) so its transactions keep their buyer.
   */
  private async closeTabUser(userId: number) {
    await this.manager.update(User, userId, { active: false, canGoIntoDebt: false });
  }

  /**
   * Cancel an open tab that nothing was bought on.
   */
  public async cancelTab(id: number): Promise<Tab> {
    const tab = await this.getTabOrFail(id);
    TabService.assertStatus(tab, TabStatus.OPEN);

    const balance = await new BalanceService(this.manager).getBalance(tab.user.id);
    if ((balance?.amount?.amount ?? 0) !== 0) {
      throw new TabStateError('Only a tab with a zero balance can be cancelled.');
    }

    await this.manager.update(Tab, id, { cancelledAt: new Date() });
    await this.closeTabUser(tab.user.id);
    return (await this.getTab(id))!;
  }

  /**
   * Start paying the outstanding amount of the tab on a Stripe Terminal:
   * create the payment intent and lock the tab, so the ledger cannot change
   * while the card reader is collecting. Run this in a transaction, and only
   * after it committed tell the reader to collect with
   * {@link collectOnTerminal}. That way the reader never collects a payment
   * that SudoSOS has no record of.
   * @param id - ID of the tab.
   * @param stripeTerminalId - ID of the reader to pay on.
   * @throws {TabStateError} when the tab is not open, has nothing to pay, or
   * owes less than Stripe's €0.50 minimum.
   * @throws {TerminalNotFoundError} when the reader does not exist.
   * @throws {TerminalUnavailableError} when the reader is busy with another payment.
   */
  public async startPayment(id: number, stripeTerminalId: string): Promise<Tab> {
    // Locks the tab row, so purchases still being rung up finish first and
    // count in the outstanding amount, and a second start waits and then
    // finds the tab locked.
    const tab = await this.getTabOrFail(id);
    TabService.assertStatus(tab, TabStatus.OPEN);

    const outstanding = await this.getOutstanding(tab);
    if (outstanding.isZero()) {
      throw new TabStateError('Tab has nothing to pay.');
    }
    if (outstanding.getAmount() < STRIPE_MIN_AMOUNT_CENTS) {
      throw new TabStateError('Tab outstanding amount must be at least €0.50 for card payment.');
    }

    const stripeService = new StripeService(this.manager);
    const terminal = await stripeService.getSingleTerminal(stripeTerminalId);
    if (!terminal) throw new TerminalNotFoundError(stripeTerminalId);
    if (!terminal.available) throw new TerminalUnavailableError(stripeTerminalId);

    // Recorded as a regular Stripe deposit for the tab user, so the payment
    // is booked under Deposits like any other Stripe top-up. On success, the
    // webhook's deposit handling creates the crediting transfer. If this
    // transaction rolls back, the intent stays behind at Stripe, but no
    // reader ever collects it.
    const { deposit: { stripePaymentIntent } } = await stripeService
      .createStripeDeposit(tab.user, outstanding, { tabId: tab.id }, 'terminal');

    await this.manager.save(TabPaymentAttempt, Object.assign(new TabPaymentAttempt(), {
      tabId: tab.id,
      tab,
      paymentIntentId: stripePaymentIntent.id,
      paymentIntent: stripePaymentIntent,
      processedByTerminal: terminal.id,
    }));

    await this.manager.update(Tab, id, { lockedAt: new Date() });
    return (await this.getTab(id))!;
  }

  /**
   * Tell the reader of the payment started with {@link startPayment} to
   * collect it. If the reader refuses, the payment is cancelled and the tab
   * reopened. When it refuses because it is busy with another action, that
   * action belongs to someone else, so the reader is left alone and only the
   * payment intent is cancelled.
   *
   * Runs in its own transaction, after the one of {@link startPayment}
   * committed. It locks the tab, so a concurrent {@link cancelPayment} waits
   * for it (or makes it fail with a {@link TabStateError}). It writes nothing
   * when the reader accepts, so the reader never collects a payment that is
   * rolled back. When the reader is busy, the cancel commits first so the tab
   * stays reopened, and {@link TerminalUnavailableError} is thrown afterwards.
   * @param id - ID of the tab.
   * @returns Whether the reader accepted the payment. When it did not, the
   * tab is open again.
   * @throws {TerminalUnavailableError} when the reader refused because it is
   * busy with another payment (the tab is reopened first).
   * @throws {TabStateError} when the tab is no longer being paid, or when the
   * reader refused but the payment can no longer be cancelled.
   */
  public async collectOnTerminal(id: number): Promise<boolean> {
    let busyTerminal: string | undefined;
    const collected = await this.manager.transaction(async (manager) => {
      const service = new TabService(manager);
      const tab = await service.getTabOrFail(id);
      TabService.assertStatus(tab, TabStatus.LOCKED);
      const attempt = await service.getLatestAttempt(tab);
      if (!attempt) throw new Error(`Locked tab "${id}" has no payment attempt.`);

      let readerBusy = false;
      try {
        await new StripeService(manager)
          .startTerminalPayment(attempt.processedByTerminal, attempt.paymentIntent.stripeId);
        return true;
      } catch (error) {
        readerBusy = isReaderBusy(error);
        this.logger.error('tab.payment.collect.failed', { tabId: id, terminal: attempt.processedByTerminal, readerBusy }, error);
      }

      // Any other failure (a timeout, say) may have left our action on the
      // reader. cancelPayment only cancels the reader's action when it is ours.
      await service.cancelPayment(id, !readerBusy);
      if (readerBusy) busyTerminal = attempt.processedByTerminal;
      return false;
    });

    if (busyTerminal) throw new TerminalUnavailableError(busyTerminal);
    return collected;
  }

  /**
   * Cancel the terminal payment in progress, at Stripe and in SudoSOS, and
   * reopen the tab. The reader's action is only cancelled when it is still
   * collecting this payment: once our action ended, the reader may be
   * collecting someone else's payment.
   * @param id - ID of the tab.
   * @param cancelReaderAction - Whether to look at the reader at all. False
   * when the reader is busy with someone else's action.
   * @throws {TabStateError} when Stripe no longer lets the payment be
   * cancelled, most likely because the card was just charged. The tab then
   * stays locked until the webhook settles it.
   */
  public async cancelPayment(id: number, cancelReaderAction = true): Promise<Tab> {
    const tab = await this.getTabOrFail(id);
    TabService.assertStatus(tab, TabStatus.LOCKED);

    const attempt = await this.getLatestAttempt(tab);
    if (attempt) {
      const stripeService = new StripeService(this.manager);
      try {
        if (cancelReaderAction) await stripeService.cancelTerminalActionFor(attempt.processedByTerminal, attempt.paymentIntent.stripeId);
      } catch (error) {
        // The reader may be offline, or its action may have just ended.
        // Whether the payment can still be cancelled is decided by the
        // intent below.
        this.logger.warn('tab.payment.cancel_reader_action.failed', { tabId: id, terminal: attempt.processedByTerminal }, error);
      }
      try {
        await stripeService.cancelPaymentIntent(attempt.paymentIntent);
      } catch (error) {
        // A database error (a lock-wait timeout, say) says nothing about the
        // card, so it is not reported as a payment that may have completed.
        if (error instanceof QueryFailedError) throw error;
        if (intentStatusOf(error) !== 'canceled') {
          this.logger.warn('tab.payment.cancel_intent.failed', { tabId: id, status: intentStatusOf(error) }, error);
          throw new TabStateError('The payment can no longer be cancelled. It may just have been completed.');
        }
      }
    }

    await this.manager.update(Tab, id, { lockedAt: null });
    return (await this.getTab(id))!;
  }

  /**
   * Reopen the tab after Stripe ended a payment attempt without charging the
   * card: it was cancelled, or it failed (for example a declined card). The
   * reader is free again, so the tab can be paid with a new attempt. Only
   * reopens the tab when that attempt is the one in progress; otherwise does
   * nothing, so a late webhook never rolls back the status it was delivered
   * with.
   *
   * A failure is not final at Stripe: the intent goes back to
   * `requires_payment_method` and could still be charged. SudoSOS refuses a
   * success after a failure (see
   * {@link StripeWebhookService.createNewPaymentIntentStatus}), so such a
   * charge would never be booked. A failed intent is therefore cancelled
   * first, and the tab is only reopened once that worked. Otherwise the tab
   * stays locked, so the cashier sees it and can cancel the payment by hand.
   *
   * The tab and its latest attempt are read with locking reads (see
   * {@link writeLock}).
   * @param paymentIntent - The intent that Stripe ended.
   * @param failed - Whether the intent failed, rather than being cancelled.
   */
  public async reopenAfterStripe(paymentIntent: StripePaymentIntent, failed = false): Promise<void> {
    const attempt = await this.manager.findOne(TabPaymentAttempt, { where: { paymentIntentId: paymentIntent.id } });
    if (!attempt) return;

    const lock = writeLock(this.manager);
    const tab = await this.manager.findOne(Tab, { where: { id: attempt.tabId }, lock, loadEagerRelations: false });
    if (!tab || tab.status !== TabStatus.LOCKED) return;

    const latest = await this.manager.findOne(TabPaymentAttempt, {
      where: { tabId: tab.id }, order: { paymentIntentId: 'DESC' }, lock,
    });
    if (latest?.paymentIntentId !== paymentIntent.id) return;

    if (failed) {
      try {
        await new StripeService(this.manager).cancelPaymentIntent(paymentIntent);
      } catch (error) {
        if (intentStatusOf(error) !== 'canceled') {
          // Not thrown: that would roll back the FAILED status and make Stripe
          // resend the event. Keeping the tab locked is enough, the cashier
          // sees it and cancels the payment by hand.
          this.logger.error('tab.payment.cancel_failed_intent.failed', {
            tabId: tab.id, paymentIntentId: paymentIntent.id, status: intentStatusOf(error),
          }, error);
          return;
        }
      }
    }

    await this.manager.update(Tab, { id: tab.id }, { lockedAt: null });
  }

  /**
   * Settle a tab after its terminal payment succeeded: link the transfer that
   * credited the tab user, mark the tab paid and close the tab user. The
   * receipt is sent separately with {@link sendReceipt}, after the database
   * transaction has committed.
   *
   * An older attempt can be charged after the tab was reopened and more was
   * sold on it. Then the payment does not cover the tab: it is booked, but
   * the tab is left as it is and still owes the rest.
   *
   * The payment is a {@link StripeDeposit}, so the webhook's deposit handling
   * ({@link StripeService.handleStripeDepositPaid}) has already created the
   * crediting transfer; it must run first.
   *
   * The card has been charged, so this never throws for a tab in the wrong
   * state: that would roll back the crediting transfer too. A tab that was
   * already paid, invoiced or cancelled is left as it is and an error is
   * logged; the credit stays on the tab user, to be refunded by hand.
   *
   * Other failures (no attempt, no paid deposit, a lock-wait timeout) do
   * throw, and the webhook rolls back as a whole, including the crediting
   * transfer (see {@link StripeWebhookService.handleWebhookEvent}).
   * @param paymentIntent - The intent that Stripe reported as succeeded.
   * @returns The settled tab, or `null` when the tab was left as it is.
   */
  public async settlePaidIntent(paymentIntent: StripePaymentIntent): Promise<Tab | null> {
    const attempt = await this.manager.findOne(TabPaymentAttempt, { where: { paymentIntentId: paymentIntent.id } });
    if (!attempt) throw new Error(`No tab found for payment intent "${paymentIntent.id}".`);
    const tab = await this.getTabOrFail(attempt.tabId);

    if (tab.transfer || ![TabStatus.LOCKED, TabStatus.OPEN].includes(tab.status)) {
      this.logger.error('tab.settle.not_payable', {
        tabId: tab.id, status: tab.status, paymentIntentId: paymentIntent.id, settledBy: tab.transfer?.id,
      });
      return null;
    }
    if (tab.status !== TabStatus.LOCKED) {
      this.logger.warn('tab.settle.unexpected_status', { tabId: tab.id, status: tab.status });
    }
    // A newer attempt may still be collecting on a reader and must then be
    // cancelled by hand.
    const latest = await this.manager.findOne(TabPaymentAttempt, {
      where: { tabId: tab.id }, order: { paymentIntentId: 'DESC' }, lock: writeLock(this.manager),
    });
    if (latest && latest.paymentIntentId !== paymentIntent.id) {
      this.logger.error('tab.settle.not_latest_attempt', {
        tabId: tab.id, paymentIntentId: paymentIntent.id, latestPaymentIntentId: latest.paymentIntentId,
      });
    }

    const deposit = await this.manager.findOne(StripeDeposit, {
      where: { stripePaymentIntent: { id: paymentIntent.id } },
      relations: { transfer: true },
    });
    if (!deposit?.transfer) {
      throw new Error(`Payment intent "${paymentIntent.id}" of tab "${tab.id}" has no paid deposit.`);
    }

    const outstanding = await this.getOutstanding(tab);
    if (!outstanding.isZero()) {
      this.logger.error('tab.settle.underpaid', {
        tabId: tab.id, paymentIntentId: paymentIntent.id, outstanding: outstanding.getAmount(),
      });
      return null;
    }

    await this.manager.update(Tab, tab.id, {
      transfer: deposit.transfer,
      paidAt: new Date(),
      lockedAt: null,
    });
    await this.closeTabUser(tab.user.id);

    return (await this.getTab(tab.id))!;
  }

  /**
   * Whether the tab was paid with the given payment intent, and not with
   * another attempt.
   * @param tab - The tab, with its settling transfer.
   * @param paymentIntentId - Database ID of the {@link StripePaymentIntent}.
   */
  public async wasPaidWith(tab: Tab, paymentIntentId: number): Promise<boolean> {
    if (!tab.transfer) return false;
    const deposit = await this.manager.findOne(StripeDeposit, {
      where: { stripePaymentIntent: { id: paymentIntentId } },
      relations: { transfer: true },
    });
    return deposit?.transfer?.id === tab.transfer.id;
  }

  /**
   * Email the receipt of a paid tab, unless it was emailed before. The send
   * is claimed first with a conditional update, so two deliveries of the
   * same Stripe success never both send it. When sending fails, the claim is
   * released, so the failure is not mistaken for a sent receipt.
   * @returns Whether the receipt was sent by this call.
   */
  public async sendReceiptOnce(tab: Tab): Promise<boolean> {
    const sentAt = new Date();
    const { affected } = await this.manager.update(
      Tab, { id: tab.id, receiptSentAt: IsNull() }, { receiptSentAt: sentAt },
    );
    if (!affected) return false;
    // eslint-disable-next-line no-param-reassign
    tab.receiptSentAt = sentAt;

    try {
      await this.sendReceipt(tab);
    } catch (error) {
      await this.manager.update(Tab, { id: tab.id }, { receiptSentAt: null });
      // eslint-disable-next-line no-param-reassign
      tab.receiptSentAt = null;
      throw error;
    }
    return true;
  }

  /**
   * Generate (or reuse) the receipt PDF of a paid tab and email it to the
   * contact person.
   */
  public async sendReceipt(tab: Tab): Promise<void> {
    TabService.assertStatus(tab, TabStatus.PAID);
    if (!tab.transfer) throw new Error(`Paid tab "${tab.id}" has no settling transfer.`);

    const pdf = await new TabReceiptPdfService(this.manager).getOrCreate(tab);
    const data = await new FileService(TAB_RECEIPT_PDF_LOCATION).readFile(pdf);

    const recipient = Object.assign(new User(), tab.user, {
      firstName: tab.contactName,
      email: tab.contactEmail,
    });
    await Mailer.getInstance().send(recipient, new TabReceipt({
      tabName: tab.name,
      amount: tab.transfer.amountInclVat.toFormat(),
    }), Language.ENGLISH, {
      attachments: [{
        filename: `receipt-tab-${tab.id}.pdf`,
        // A base64 string, not a Buffer: queued mails are serialized to JSON.
        content: data.toString('base64'),
        encoding: 'base64',
        contentType: 'application/pdf',
      }],
    });
    this.logger.info('tab.receipt.sent', { tabId: tab.id });
  }

  /**
   * Convert an unpaid tab into an invoice account. The tab user becomes an
   * `INVOICE` user, keeping all its transactions, so it can be billed with
   * the regular invoice flow. The user type is changed directly, so no "user
   * type updated" email is sent: the tab user never logs in.
   *
   * The invoice account gets no default address. The invoice form asks for
   * the address anyway, and it is often not known yet when the group leaves.
   * Invoices are not generated automatically for it.
   * @param id - ID of the tab.
   * @param by - The user that converts the tab.
   */
  public async convertToInvoiceAccount(id: number, by: User): Promise<Tab> {
    const tab = await this.getTabOrFail(id);
    TabService.assertStatus(tab, TabStatus.OPEN);

    const outstanding = await this.getOutstanding(tab);
    if (outstanding.isZero()) {
      throw new TabStateError('Tab has nothing to invoice.');
    }

    await this.manager.update(User, tab.user.id, {
      type: UserType.INVOICE,
      email: tab.contactEmail,
    });
    await this.closeTabUser(tab.user.id);
    // The address columns are required, so "no default" is stored as empty.
    await this.manager.save(InvoiceUser, Object.assign(new InvoiceUser(), {
      automatic: false,
      street: '',
      postalCode: '',
      city: '',
      country: '',
      userId: tab.user.id,
      user: tab.user,
    }));

    await this.manager.update(Tab, id, { invoicedAt: new Date(), invoicedBy: by });
    return (await this.getTab(id))!;
  }
}
