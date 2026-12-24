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
 * @module stripe/terminal-payment
 */

import { EntityManager, FindOptionsRelations, QueryFailedError } from 'typeorm';
import { randomUUID } from 'node:crypto';
import { CreateTerminalPaymentRequest, StartTerminalPaymentRequest } from '../controller/request/terminal-payment-request';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import TmpTransaction from '../entity/transactions/terminal/tmp-transaction';
import Transaction from '../entity/transactions/transaction';
import TransactionService, {
  TransactionContext,
  TransactionVerificationFailureReason,
} from './transaction-service';
import StripeService from './stripe-service';
import DineroFactory from 'dinero.js';
import TerminalPayment, { TerminalPaymentState } from '../entity/transactions/terminal/terminal-payment';
import StripePaymentIntent from '../entity/stripe/stripe-payment-intent';
import TransferService from './transfer-service';
import { TerminalPaymentResponse } from '../controller/response/terminal-payment-response';
import User, { UserType } from '../entity/user/user';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import TerminalReaderClaim from '../entity/transactions/terminal/terminal-reader-claim';
import UserService from './user-service';
import AuditService, { AuditActor } from './audit-service';
import { getConfiguredLogger } from '../helpers/logging';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import {
  ConflictError,
  InvalidInputError,
  InvalidStateTransitionError,
  InvariantViolationError,
  NotFoundError,
  TerminalNotFoundError,
  TerminalUnavailableError,
} from '../errors';

export type TerminalPaymentVerificationFailureReason =
  | TransactionVerificationFailureReason
  | 'UNSUPPORTED_USER_TYPE'
  | 'INVALID_GUEST_PAYER';

export interface TerminalPaymentVerificationResult {
  valid: boolean;
  context?: TransactionContext;
  reason?: TerminalPaymentVerificationFailureReason;
}

/**
 * How long a terminal reader stays claimed when its start never releases the
 * claim. Inside the claim a start makes two Stripe requests: list the readers
 * and process the payment intent. The Stripe client is used with its default
 * configuration: an 80 s timeout per request and two network retries (three
 * attempts), so each request can take about 240 s and the two together about
 * 480 s. Fifteen minutes leaves room for retry backoff and the database write
 * around them.
 */
export const TERMINAL_READER_CLAIM_TTL_MS = 15 * 60 * 1000;

/**
 * The relations needed to turn a TerminalPayment into a
 * {@link TerminalPaymentResponse}. Shared by every lookup so a payment fetched
 * by payment intent is as complete as one fetched by ID.
 */
const TERMINAL_PAYMENT_RELATIONS: FindOptionsRelations<TerminalPayment> = {
  temporaryTransaction: {
    pointOfSale: { pointOfSale: true },
    from: true,
    createdBy: true,
    subTransactions: {
      container: { container: true },
      to: true,
      subTransactionRows: { product: { product: true, vat: true } },
    },
  },
  finalTransaction: {
    pointOfSale: { pointOfSale: true },
    from: true,
    createdBy: true,
    subTransactions: {
      container: { container: true },
      to: true,
      subTransactionRows: { product: { product: true, vat: true } },
    },
  },
  transfer: true,
  stripePaymentIntent: { paymentIntentStatuses: true },
  createdBy: true,
  from: true,
};

export default class TerminalPaymentService extends WithManager {
  private transactionService: TransactionService;

  private stripeService: StripeService;

  constructor(manager?: EntityManager) {
    super(manager);
    this.transactionService = new TransactionService(manager);
    this.stripeService = new StripeService(manager);
  }

  /**
   * Converts a {@link TerminalPayment} entity into its API response shape. The
   * embedded transaction is taken from the temporary transaction when present,
   * otherwise from the final transaction.
   * @param tp - The entity to convert.
   */
  public static asTerminalPaymentResponse(
    tp: TerminalPayment,
  ): TerminalPaymentResponse {
    return {
      id: tp.id,
      createdAt: tp.createdAt.toISOString(),
      updatedAt: tp.updatedAt.toISOString(),
      version: tp.version,
      amount: tp.stripePaymentIntent.amount.toObject(),
      transaction: tp.temporaryTransaction
        ? TransactionService.asTransactionResponse(tp.temporaryTransaction, false)
        : (tp.finalTransaction
          ? TransactionService.asTransactionResponse(tp.finalTransaction, true)
          : undefined ),
      transfer: tp.transfer ? TransferService.asTransferResponse(tp.transfer) : undefined,
      createdBy: UserService.asBaseUserResponse(tp.createdBy, false),
      state: tp.getState(),
    };
  }

  /**
   * Verify whether the given terminal payment request is valid.
   *
   * Terminal payments are the guest card-reader exception on a staffed point of
   * sale, so besides the regular transaction checks this requires:
   * - the point of sale not to require buyer authentication (`useAuthentication` false);
   * - the payer to be the point of sale's own dedicated `POINT_OF_SALE` account;
   * - the transaction creator and the authenticated caller to be authorised for
   *   the point of sale (or a `LOCAL_ADMIN`).
   *
   * @param params - Terminal payment request to verify.
   * @param actor - Authenticated caller, when there is one.
   * @param posTokenPosId - Optional `posId` claim from a POS-bound token.
   */
  public async verifyTerminalPaymentRequest(
    params: CreateTerminalPaymentRequest,
    actor?: User,
    posTokenPosId?: number,
  ): Promise<TerminalPaymentVerificationResult> {
    // Terminal payment authorization is stricter than general transaction POS
    // authorization (staffed till, POS's own account as payer, and an
    // authorised cashier or LOCAL_ADMIN for both createdBy and actor). Skip
    // the general POS check here and enforce the terminal policy once below.
    const verification = await this.transactionService.verifyTransaction(
      params.transaction, false, undefined, posTokenPosId,
      { skipPosAuthorization: true, allowPointOfSaleBuyer: true },
    );
    if (!verification.valid) {
      return verification;
    }

    const { context } = verification;
    if (!context?.pointOfSale) {
      return { valid: false };
    }

    const { pointOfSale } = context;
    if (pointOfSale.useAuthentication) {
      return { valid: false, reason: 'POS_REQUIRES_AUTHENTICATION' };
    }

    if (posTokenPosId !== undefined && posTokenPosId !== pointOfSale.pointOfSaleId) {
      return { valid: false, reason: 'NOT_POS_CASHIER', context };
    }

    const fromUser = context.users.get(params.transaction.from);
    if (!fromUser || fromUser.type !== UserType.POINT_OF_SALE) {
      return { valid: false, reason: 'UNSUPPORTED_USER_TYPE', context };
    }

    const pos = pointOfSale.pointOfSale;
    if (!pos.user || fromUser.id !== pos.user.id) {
      return { valid: false, reason: 'INVALID_GUEST_PAYER', context };
    }

    const createdByUser = context.users.get(params.transaction.createdBy);
    if (!(await this.isAuthorizedPosCashier(createdByUser, pos))) {
      return { valid: false, reason: 'NOT_POS_CASHIER', context };
    }

    if (actor) {
      const actorUser = context.users.get(actor.id)
        ?? await this.manager.findOne(User, UserService.getOptions({ id: actor.id, allowPos: true }));
      if (!(await this.isAuthorizedPosCashier(actorUser, pos))) {
        return { valid: false, reason: 'NOT_POS_CASHIER', context };
      }
    }

    return verification;
  }

  /**
   * Whether the given user may act as cashier for the point of sale. A
   * `LOCAL_ADMIN` may act on any point of sale, matching `TransactionService.verifyPosAuthorization`.
   */
  private async isAuthorizedPosCashier(user: User | undefined, pos: PointOfSale): Promise<boolean> {
    if (!user) return false;
    if (user.type === UserType.LOCAL_ADMIN) return true;
    return this.transactionService.isAuthorizedForPos(user, pos);
  }

  public async getTerminalPayment(id: number): Promise<TerminalPayment | undefined> {
    const terminalPayment = await this.manager.getRepository(TerminalPayment).findOne({
      where: { id },
      relations: TERMINAL_PAYMENT_RELATIONS,
      // The point of sale, containers or products may have been deleted since.
      withDeleted: true,
    });
    return terminalPayment ?? undefined;
  }

  /**
   * Finds the TerminalPayment of a payment intent so a processed webhook can
   * report its new state to subscribers.
   * @param paymentIntentId - The database ID of the {@link stripe!StripePaymentIntent | StripePaymentIntent}.
   */
  public async getTerminalPaymentByPaymentIntentId(paymentIntentId: number): Promise<TerminalPayment | undefined> {
    const terminalPayment = await this.manager.getRepository(TerminalPayment).findOne({
      where: { stripePaymentIntent: { id: paymentIntentId } },
      relations: TERMINAL_PAYMENT_RELATIONS,
      withDeleted: true,
    });
    return terminalPayment ?? undefined;
  }

  /**
   * Determine whether the given user is connected to the TerminalPayment with
   * the given ID:
   *   - `own` if they created it, it is booked on them, or they are the buyer
   *     or creator of its final transaction
   *   - `all` otherwise, and when the TerminalPayment does not exist
   * @param id - Database ID of the TerminalPayment, which does not have to exist.
   * @param userId - ID of the user whose relation to it is being determined.
   */
  public async getRelation(id: number, userId: number): Promise<'all' | 'own'> {
    const t = await this.getTerminalPayment(id);
    if (!t) return 'all';

    return t.isRelatedToUser(userId) ? 'own' : 'all';
  }

  /**
   * Create a new TerminalPayment. Save the transaction as a temporary,
   * immutable record to the database.
   *
   * The payment intent is created at Stripe first; the temporary transaction,
   * the intent and the TerminalPayment are then saved in one transaction, so
   * Stripe is never called with a transaction open. Call this outside a
   * transaction for the same reason.
   * @param params - Request holding the transaction to pay for.
   * @param context - Transaction context returned by the transaction
   * validator.
   * @param actor - The user creating the terminal payment, recorded in the audit log.
   */
  public async createTerminalPayment(
    params: CreateTerminalPaymentRequest, context: TransactionContext, actor: User,
  ) {
    const tmpTransaction: TmpTransaction | undefined = await this.transactionService.asTransaction(params.transaction, context);
    if (!tmpTransaction) {
      throw new InvalidInputError('Could not transform transaction request into a transaction entity');
    }

    const totalCost: DineroFactory.Dinero = tmpTransaction.subTransactions.reduce((prevTotalSt, st) => {
      const strTotal = st.subTransactionRows.reduce((prevTotalStr, str) => {
        return prevTotalStr.add(str.product.priceInclVat.multiply(str.amount));
      }, DineroFactory());
      return prevTotalSt.add(strTotal);
    }, DineroFactory());

    const { linked: tp } = await this.stripeService.createStripePaymentIntent(
      tmpTransaction.from, totalCost, 'terminal', undefined,
      async (manager, stripePaymentIntent) => {
        const savedTmpTransaction = await manager.save(TmpTransaction, tmpTransaction);
        const saved = await manager.getRepository(TerminalPayment).save({
          stripePaymentIntent,
          temporaryTransaction: savedTmpTransaction,
          createdBy: savedTmpTransaction.createdBy,
          from: savedTmpTransaction.from,
        } as TerminalPayment);
        await new AuditService(manager).log(actor, {
          action: AuditAction.TERMINAL_PAYMENT_CREATE,
          entityType: AuditEntityType.TERMINAL_PAYMENT,
          entityId: saved.id,
          changes: {
            fromId: params.transaction.from,
            pointOfSaleId: params.transaction.pointOfSale.id,
            amount: totalCost.toObject(),
          },
        });
        return saved;
      },
    );
    const dbTerminalPayment = await this.getTerminalPayment(tp!.id);

    return dbTerminalPayment!;
  }

  /**
   * Send the payment to the terminal: claim the reader, instruct Stripe to
   * start collecting the payment, then record which reader is handling it. A
   * declined payment is sent again with the same payment intent, as Stripe
   * advises. The claim is taken before the reader lookup and released in
   * `finally`, so Stripe is called with no transaction open and a failed start
   * leaves neither a reader nor a claim. Call this outside a transaction: the
   * claim must be visible to other server processes while it is held.
   * @param id - ID of the TerminalPayment to process.
   * @param params - Request holding the Stripe terminal ID to process with.
   * @param actor - The user starting the terminal payment, recorded in the audit log.
   * @returns The updated TerminalPayment.
   * @throws TerminalNotFoundError when the Stripe terminal does not exist.
   * @throws TerminalUnavailableError when the terminal is claimed or in use.
   */
  public async startTerminalPayment(
    id: number, params: StartTerminalPaymentRequest, actor: User,
  ): Promise<TerminalPayment> {
    const tp = await this.getTerminalPayment(id);
    if (!tp) {
      throw new NotFoundError(`TerminalPayment with ID "${id}" not found`);
    }

    const claimToken = await this.claimTerminalReader(params.stripeTerminalId);
    try {
      const terminal = await this.stripeService.getSingleTerminal(params.stripeTerminalId);
      if (!terminal) {
        throw new TerminalNotFoundError(params.stripeTerminalId);
      }
      if (!terminal.available) {
        throw new TerminalUnavailableError();
      }

      await this.stripeService.startTerminalPayment(terminal.id, tp.stripePaymentIntent.stripeId);

      return await runInTransaction(this.manager, async (manager) => {
        tp.processedByTerminal = terminal.id;
        const saved = await manager.save(tp);
        await new AuditService(manager).log(actor, {
          action: AuditAction.TERMINAL_PAYMENT_START,
          entityType: AuditEntityType.TERMINAL_PAYMENT,
          entityId: saved.id,
          changes: { stripeTerminalId: terminal.id },
        });
        return saved;
      });
    } finally {
      await this.releaseTerminalReaderClaim(params.stripeTerminalId, claimToken);
    }
  }

  private static isUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const { driverError } = error;
    return typeof driverError === 'object' && driverError !== null && 'code' in driverError
      && (driverError.code === 'ER_DUP_ENTRY'
        || driverError.code === 'SQLITE_CONSTRAINT_UNIQUE'
        || driverError.code === 'SQLITE_CONSTRAINT_PRIMARYKEY');
  }

  private static isDeadlock(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const { driverError } = error;
    return typeof driverError === 'object' && driverError !== null && 'code' in driverError
      && driverError.code === 'ER_LOCK_DEADLOCK';
  }

  /**
   * Claims one Stripe Terminal reader for this start. The conditional update
   * replaces an expired claim; when it updates no row, the insert decides, and
   * a duplicate primary key means another start holds the reader. MariaDB can
   * also answer a deadlock when several inserts wait for the same release: it
   * rolls this insert back and lets another start take the reader.
   * @param stripeTerminalId - Stripe ID of the reader to claim.
   * @returns The token used to release only this start's claim.
   * @throws TerminalUnavailableError when another start holds the reader.
   */
  private async claimTerminalReader(stripeTerminalId: string): Promise<string> {
    const token = randomUUID();
    const now = new Date();
    const expiresAt = new Date(now.getTime() + TERMINAL_READER_CLAIM_TTL_MS);
    const updated = await this.manager.createQueryBuilder()
      .update(TerminalReaderClaim)
      .set({ token, expiresAt })
      .where('stripeTerminalId = :stripeTerminalId', { stripeTerminalId })
      .andWhere('expiresAt <= :now', { now })
      .execute();
    if (updated.affected === 1) return token;

    try {
      await this.manager.insert(TerminalReaderClaim, { stripeTerminalId, token, expiresAt });
      return token;
    } catch (error) {
      if (TerminalPaymentService.isUniqueViolation(error) || TerminalPaymentService.isDeadlock(error)) {
        throw new TerminalUnavailableError();
      }
      throw error;
    }
  }

  /**
   * Releases a reader claim only when it still carries this start's token, so
   * a start that outlived its expiry cannot free the claim that replaced it.
   * A failed release is logged and swallowed; the claim expires on its own.
   * @param stripeTerminalId - Stripe ID of the claimed reader.
   * @param token - Token returned by {@link claimTerminalReader}.
   */
  private async releaseTerminalReaderClaim(stripeTerminalId: string, token: string): Promise<void> {
    try {
      await this.manager.createQueryBuilder()
        .delete()
        .from(TerminalReaderClaim)
        .where('stripeTerminalId = :stripeTerminalId', { stripeTerminalId })
        .andWhere('token = :token', { token })
        .execute();
    } catch (error) {
      getConfiguredLogger('TerminalPaymentService').error(
        'terminal_payment.release_reader_claim.failed',
        { stripeTerminalId },
        error,
      );
    }
  }

  /**
   * Cancel a CREATED, PROCESSING or DECLINED terminal payment. Removes the temporary transaction.
   *
   * With `sendStripeCancellation`, the reader action and payment intent are
   * cancelled at Stripe before the database is changed, so Stripe is never
   * called with a transaction open; call it outside a transaction. If the
   * database change then fails, Stripe's `payment_intent.canceled` webhook
   * cancels the TerminalPayment instead.
   * @param id - Database ID of the TerminalPayment.
   * @param actor - The user or system part cancelling the payment, recorded in the audit log.
   * @param sendStripeCancellation - Whether the corresponding PaymentIntent must
   * also be cancelled at Stripe. Defaults to true, but should be false when
   * Stripe is cancelling the terminalPayment.
   * @returns The cancelled TerminalPayment.
   * @throws NotFoundError if the terminal payment does not exist.
   * @throws InvalidStateTransitionError if the terminal payment is no longer open, or its
   *   reader or payment intent can no longer be cancelled because payment is processing.
   */
  public async cancelTerminalPayment(
    id: number, actor: AuditActor, sendStripeCancellation = true,
  ): Promise<TerminalPayment> {
    const initial = await this.getOpenTerminalPayment(id);
    let intentAlreadyCancelled = false;

    if (sendStripeCancellation) {
      if (initial.processedByTerminal) {
        await this.stripeService.cancelTerminalAction(initial.processedByTerminal);
      }

      try {
        await this.stripeService.cancelPaymentIntent(initial.stripePaymentIntent);
      } catch (error) {
        const stripeError = error as { code?: string; payment_intent?: { status?: string } };
        if (stripeError?.code !== 'payment_intent_unexpected_state') throw error;
        if (stripeError.payment_intent?.status === 'canceled') {
          intentAlreadyCancelled = true;
        } else {
          const status = stripeError.payment_intent?.status;
          throw new InvalidStateTransitionError(
            `Terminal Payment cannot be cancelled, because its payment intent at Stripe ${status ? `has status "${status}"` : 'is no longer open'}.`,
          );
        }
      }
    }

    return runInSerialTransaction(this.manager, async (manager) => {
      // Serialise with the success webhook, which holds the same lock while it settles the payment.
      await new StripeService(manager).lockPaymentIntent({ terminalPaymentId: id });
      const service = new TerminalPaymentService(manager);
      const tp = await service.getOpenTerminalPayment(id);
      if (intentAlreadyCancelled) {
        await manager.update(StripePaymentIntent, tp.stripePaymentIntent.id, { cancelledWithAPI: true });
        tp.stripePaymentIntent.cancelledWithAPI = true;
      }
      await service.saveWithoutTemporaryTransaction(tp);
      await new AuditService(manager).log(actor, {
        action: AuditAction.TERMINAL_PAYMENT_CANCEL,
        entityType: AuditEntityType.TERMINAL_PAYMENT,
        entityId: tp.id,
      });
      return tp;
    });
  }

  private async getOpenTerminalPayment(id: number): Promise<TerminalPayment> {
    const tp = await this.getTerminalPayment(id);
    if (!tp) throw new NotFoundError(`TerminalPayment with ID "${id}" not found`);
    if (!tp.isOpen()) {
      throw new InvalidStateTransitionError(`TerminalPayment has state "${tp.getState()}", but expected state "${TerminalPaymentState.CREATED}", "${TerminalPaymentState.PROCESSING}" or "${TerminalPaymentState.DECLINED}"`);
    }
    return tp;
  }

  /** Save the payment without its temporary transaction, which is then deleted. */
  private async saveWithoutTemporaryTransaction(tp: TerminalPayment): Promise<void> {
    const { temporaryTransaction } = tp;
    tp.temporaryTransaction = null;
    await this.manager.save(tp);
    await this.manager.getRepository(TmpTransaction).remove(temporaryTransaction);
  }

  /**
   * Take a PROCESSING terminal payment off its reader after the card was
   * declined there. The payment keeps its temporary transaction and its
   * payment intent, so its state becomes DECLINED (given the FAILED intent
   * status has been recorded): the cashier sends it to a reader again, or
   * cancels it.
   *
   * Nothing is cancelled at Stripe: the reader action has already ended, and
   * Stripe advises processing a declined PaymentIntent again rather than
   * creating a new one.
   */
  public async declineTerminalPayment(id: number): Promise<TerminalPayment> {
    return runInTransaction(this.manager, async (manager) => {
      const tp = await new TerminalPaymentService(manager).getTerminalPayment(id);
      if (!tp) throw new NotFoundError(`TerminalPayment with ID "${id}" not found`);

      if (tp.getState() !== TerminalPaymentState.PROCESSING) {
        throw new InvalidStateTransitionError(`TerminalPayment has state "${tp.getState()}", but expected state "${TerminalPaymentState.PROCESSING}"`);
      }

      const stripeTerminalId = tp.processedByTerminal;
      tp.processedByTerminal = null;
      const saved = await manager.save(tp);
      await new AuditService(manager).log(SystemActor.STRIPE, {
        action: AuditAction.TERMINAL_PAYMENT_DECLINE,
        entityType: AuditEntityType.TERMINAL_PAYMENT,
        entityId: saved.id,
        changes: { stripeTerminalId },
      });
      return saved;
    });
  }

  /**
   * Create the transaction and corresponding transfer in the database. A
   * DECLINED payment is accepted too: its intent can still succeed after the
   * reader has stopped, and the customer has then paid.
   * @param paymentIntent - PaymentIntent that has been paid
   */
  public async handleTerminalPaymentSuccess(paymentIntent: StripePaymentIntent) {
    return runInTransaction(this.manager, async (manager) => {
      if (!paymentIntent.terminalPayment) throw new InvariantViolationError('Given paymentIntent does not have a TerminalPayment');

      const service = new TerminalPaymentService(manager);
      const tp = await service.getTerminalPayment(paymentIntent.terminalPayment.id);
      if (!tp) throw new NotFoundError(`TerminalPayment with ID "${paymentIntent.terminalPayment.id}" not found!`);

      if (tp.getState() !== TerminalPaymentState.PROCESSING && tp.getState() !== TerminalPaymentState.DECLINED) {
        throw new InvalidStateTransitionError(`TerminalPayment has state "${tp.getState()}", but expected state "${TerminalPaymentState.PROCESSING}" or "${TerminalPaymentState.DECLINED}"`);
      }
      const { temporaryTransaction } = tp;
      if (!temporaryTransaction) {
        throw new InvariantViolationError('No temporary transaction found to convert to an actual transaction.');
      }

      const finalTransaction = await service.createFinalTransaction(temporaryTransaction);
      tp.finalTransaction = finalTransaction;

      const transfer = await new TransferService(manager).createTransfer({
        amount: paymentIntent.amount.toObject(),
        description: `Terminal Payment for transaction "${finalTransaction.id}"`,
        toId: temporaryTransaction.from.id,
        fromId: undefined,
      });
      tp.transfer = transfer;

      await service.saveWithoutTemporaryTransaction(tp);

      await new AuditService(manager).log(SystemActor.STRIPE, {
        action: AuditAction.TERMINAL_PAYMENT_SETTLE,
        entityType: AuditEntityType.TERMINAL_PAYMENT,
        entityId: tp.id,
        changes: {
          transactionId: finalTransaction.id,
          transferId: transfer.id,
          amount: paymentIntent.amount.toObject(),
        },
      });

      return tp;
    });
  }

  private async createFinalTransaction(temporaryTransaction: TmpTransaction): Promise<Transaction> {
    const request = this.transactionService.asTransactionRequest(temporaryTransaction);
    // The card is already charged, so only check that the stored purchase is well-formed: users
    // going inactive, POS access changing, or the point of sale, a container or a product being
    // deleted after the payment started must not block it.
    const { valid, context } = await this.transactionService.verifyTransaction(
      request, true, undefined, undefined,
      { allowDeletedCatalogue: true, allowPointOfSaleBuyer: true },
    );
    if (!valid) throw new ConflictError('Stored transaction is invalid');
    if (!context) throw new InvariantViolationError('No context given');
    return this.transactionService.createTransaction(request, context);
  }
}
