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
 * Service layer for {@link stripe/payment-request!PaymentRequest | PaymentRequest}.
 * Owns creation, lookup, cancellation, external fulfilment, and the
 * settlement-time hook invoked from the Stripe webhook flow in
 * {@link stripe!StripeWebhookService | StripeWebhookService}.
 *
 * @module stripe/payment-request-service
 */

import Config from '../config';
import dinero, { Dinero, DineroObject } from 'dinero.js';
import { Brackets, EntityManager, SelectQueryBuilder } from 'typeorm';
import PaymentRequest from '../entity/payment-request/payment-request';
import { PaymentRequestStatus } from '../entity/payment-request/payment-request-status';
import User, { UserType } from '../entity/user/user';
import PaymentRequestAttempt from '../entity/payment-request/payment-request-attempt';
import StripePaymentIntent, { STRIPE_MIN_AMOUNT } from '../entity/stripe/stripe-payment-intent';
import TransferService from './transfer-service';
import WithManager from '../database/with-manager';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';
import AuditService from './audit-service';
import PaymentStartService from './payment-start-service';
import UserService from './user-service';
import { AuditAction, AuditEntityType, SystemActor } from '../entity/audit/audit-log-entry';
import { PaginationParameters } from '../helpers/pagination';
import { isPaymentIntentPayable } from '../helpers/payment-intent-state';
import { toMySQLString } from '../helpers/timestamps';
import { getConfiguredLogger } from '../helpers/logging';
import Notifier from '../notifications';
import { NotificationTypes } from '../notifications/notification-types';
import { PaymentRequestCreatedOptions } from '../notifications/notification-options';
import paymentRequestLink from '../mailer/payment-request-link';
import {
  BasePaymentRequestResponse,
  PublicPaymentRequestResponse,
} from '../controller/response/payment-request-response';
import {
  ConflictError,
  IllegalPaymentRequestTransitionError,
  InvalidInputError,
  InvalidPaymentRequestBeneficiaryError,
  InvalidPaymentRequestError,
  InvariantViolationError,
  NotFoundError,
  PaymentInProgressError,
} from '../errors';

/**
 * User types allowed to be the beneficiary of a PaymentRequest. Anything not
 * on this list is rejected, so the default for newly-added user types is
 * fail-closed. Soft-deleted users are rejected at runtime regardless of type.
 *
 * Excluded types and why:
 * - `ORGAN` -- committee account, no human counterpart for share-link UX.
 * - `POINT_OF_SALE` -- synthetic POS account, no human.
 * - `INTEGRATION` -- bot/service account, no human.
 *
 * Returned via a function rather than a top-level const because a circular import
 * leaves `UserType` undefined at module-evaluation time.
 */
export const validPaymentRequestBeneficiaryTypes = (): UserType[] => [
  UserType.MEMBER,
  UserType.LOCAL_USER,
  UserType.LOCAL_ADMIN,
  UserType.INVOICE,
];

/**
 * Maximum length of `PaymentRequest.description` and `Transfer.description`,
 * both persisted as `varchar(255)`. Validated up-front in the service so the
 * caller gets a clear error instead of a low-level DB constraint failure.
 */
export const PAYMENT_REQUEST_DESCRIPTION_MAX_LENGTH = 255;
export const TRANSFER_DESCRIPTION_MAX_LENGTH = 255;

export interface CreatePaymentRequestParams {
  /** The user whose balance will be credited on successful payment. */
  for: User;
  /** Audit: the user issuing this request (admin or the `for` user themselves). */
  createdBy: User;
  /** Fixed, immutable amount (Dinero). */
  amount: Dinero;
  /** When the request stops accepting payments. Must be in the future. */
  expiresAt: Date;
  /** Optional human-readable description (e.g. invoice reference). */
  description?: string | null;
}

export interface PaymentRequestFilterParameters {
  id?: string;
  forId?: number;
  createdById?: number;
  /**
   * Filter by one or more derived statuses. Status is derived from
   * `paidAt` / `cancelledAt` / `expiresAt`, but we translate each candidate
   * status into an equivalent SQL predicate so pagination happens in the DB.
   */
  status?: PaymentRequestStatus[];
  /** Only requests created on or after this date. */
  fromDate?: Date;
  /** Only requests created strictly before this date. */
  tillDate?: Date;
}

/**
 * Service layer for {@link stripe/payment-request!PaymentRequest | PaymentRequest}.
 *
 * ## Creation & validation
 *
 * - `createPaymentRequest` validates the beneficiary user and persists a
 *   fresh PENDING request with a fixed amount and expiry. For an inactive
 *   user the amount must be their exact debt.
 * - `sendPaymentLink` emails the share link to the beneficiary.
 *
 * ## Lookup
 *
 * - `getPaymentRequest(id)` fetches a single request with its relations.
 * - `getPaymentRequests(filters, pagination)` is the paginated admin listing.
 *
 * ## Payment session bootstrap
 *
 * Lives in
 * {@link stripe/payment-request-checkout-service!PaymentRequestCheckoutService | PaymentRequestCheckoutService}
 * to keep this service free of any direct dependency on
 * {@link stripe!StripeService | StripeService}.
 *
 * ## State transitions
 *
 * Cancelling and marking fulfilled refuse a request with an open payment intent.
 * Go through `PaymentRequestCheckoutService`, which cancels those at Stripe first.
 *
 * - `cancelPaymentRequest` moves PENDING → CANCELLED (rejects all other source states).
 * - `cancelRequestsOfClosedUser` does that for every request of an account that is reopened.
 * - `markFulfilledExternally` is the admin escape hatch when a user paid
 *   out-of-band (e.g. bank transfer). Creates the void→user credit Transfer
 *   manually and marks the request PAID.
 * - `settlePaidStripeIntent` is called from the Stripe webhook when a linked
 *   payment intent reaches SUCCEEDED. It creates the credit Transfer for an
 *   open request and calls `markPaid`, which leaves already-PAID requests alone.
 */
export default class PaymentRequestService extends WithManager {
  public constructor(manager?: EntityManager) {
    super(manager);
  }

  /**
   * Validate a candidate beneficiary for a PaymentRequest.
   *
   * Rules:
   * - Soft-deleted users are always rejected.
   * - User type must be on {@link validPaymentRequestBeneficiaryTypes}.
   *   INVOICE is intentionally on the allow list so alumni with an invoice
   *   account can pay off their balance via a shareable link.
   * - Inactive users are allowed, because they can still pay off their debt.
   *   {@link stripe!PaymentStartService.assertMayStart | PaymentStartService.assertMayStart}
   *   checks that the amount is that debt, with the user locked.
   *
   * @throws InvalidPaymentRequestBeneficiaryError when the user is ineligible.
   */
  public static validatePayable(user: User): void {
    if (!user) {
      throw new InvalidPaymentRequestBeneficiaryError('user is missing');
    }
    if (user.deleted) {
      throw new InvalidPaymentRequestBeneficiaryError('user is soft-deleted');
    }
    if (!validPaymentRequestBeneficiaryTypes().includes(user.type)) {
      throw new InvalidPaymentRequestBeneficiaryError(
        `user type ${user.type} cannot be a payment-request beneficiary`,
      );
    }
  }

  /**
   * Whether an amount can be requested: an integer of at least
   * {@link STRIPE_MIN_AMOUNT} in the system currency and precision.
   * Any other precision would be stored as a different amount.
   */
  public static isPayableAmount(amount: DineroObject): boolean {
    return Number.isInteger(amount.amount) && amount.amount >= STRIPE_MIN_AMOUNT
      && amount.precision === dinero.defaultPrecision
      && amount.currency === dinero.defaultCurrency;
  }

  /**
   * Convert a PaymentRequest entity into the standard authenticated response.
   */
  public static asBasePaymentRequestResponse(request: PaymentRequest): BasePaymentRequestResponse {
    return {
      uuid: request.id,
      createdAt: request.createdAt.toISOString(),
      updatedAt: request.updatedAt.toISOString(),
      version: request.version,
      for: {
        ...UserService.asBaseUserResponse(request.for, false),
        active: request.for.active,
        deleted: request.for.deleted,
      },
      createdBy: UserService.asBaseUserResponse(request.createdBy, false),
      amount: request.amount.toObject(),
      expiresAt: request.expiresAt.toISOString(),
      paidAt: request.paidAt ? request.paidAt.toISOString() : null,
      cancelledAt: request.cancelledAt ? request.cancelledAt.toISOString() : null,
      cancelledBy: request.cancelledBy ? UserService.asBaseUserResponse(request.cancelledBy, false) : null,
      fulfilledBy: request.fulfilledBy ? UserService.asBaseUserResponse(request.fulfilledBy, false) : null,
      description: request.description,
      status: request.status,
    };
  }

  /**
   * Convert a PaymentRequest entity into the trimmed unauthenticated response
   * served from the public share-link surface.
   */
  public static asPublicPaymentRequestResponse(
    request: PaymentRequest,
  ): PublicPaymentRequestResponse {
    return {
      uuid: request.id,
      forDisplayName: User.publicName(request.for),
      amount: request.amount.toObject(),
      expiresAt: request.expiresAt.toISOString(),
      description: request.description,
      status: request.status,
    };
  }

  /**
   * Create and persist a new PaymentRequest, together with the audit entry for it,
   * which records `params.createdBy` as the actor. Amount is immutable after this.
   * @throws InvalidPaymentRequestBeneficiaryError if `params.for` is ineligible.
   * @throws InvalidPaymentRequestError if `params.expiresAt` is not strictly in the future,
   *   `params.amount` is not an integer of at least {@link STRIPE_MIN_AMOUNT} in the
   *   default currency and precision, or
   *   `params.description` exceeds {@link PAYMENT_REQUEST_DESCRIPTION_MAX_LENGTH}.
   * @throws UserInactiveError if a payment of the amount may not start now, see
   *   {@link stripe!PaymentStartService.assertMayStart | PaymentStartService.assertMayStart}.
   */
  public async createPaymentRequest(params: CreatePaymentRequestParams): Promise<PaymentRequest> {
    PaymentRequestService.validatePayable(params.for);

    if (!params.expiresAt || params.expiresAt.getTime() <= Date.now()) {
      throw new InvalidPaymentRequestError(
        'INVALID_EXPIRES_AT',
        'PaymentRequest expiresAt must be strictly in the future.',
      );
    }
    if (!params.amount || !PaymentRequestService.isPayableAmount(params.amount.toObject())) {
      throw new InvalidPaymentRequestError(
        'INVALID_AMOUNT',
        `PaymentRequest amount must be an integer of at least ${STRIPE_MIN_AMOUNT} in ${dinero.defaultCurrency} with precision ${dinero.defaultPrecision}.`,
      );
    }
    if (
      params.description != null
      && params.description.length > PAYMENT_REQUEST_DESCRIPTION_MAX_LENGTH
    ) {
      throw new InvalidPaymentRequestError(
        'DESCRIPTION_TOO_LONG',
        `PaymentRequest description must be at most ${PAYMENT_REQUEST_DESCRIPTION_MAX_LENGTH} characters.`,
      );
    }

    const request = new PaymentRequest();
    request.for = params.for;
    request.createdBy = params.createdBy;
    request.amount = params.amount;
    request.expiresAt = params.expiresAt;
    request.description = params.description ?? null;

    return runInTransactionWithLockedUsers(this.manager, [params.for.id], async (manager) => {
      const beneficiary = await manager.findOne(User, UserService.getOptions({
        id: params.for.id, allowDeleted: true, allowPos: true,
      }));
      PaymentRequestService.validatePayable(beneficiary);
      request.for = beneficiary;
      await new PaymentStartService(manager).assertMayStart(beneficiary.id, params.amount);
      const created = await manager.save(PaymentRequest, request);
      await new AuditService(manager).log(params.createdBy, {
        action: AuditAction.PAYMENT_REQUEST_CREATE,
        entityType: AuditEntityType.PAYMENT_REQUEST,
        entityId: created.id,
        changes: { forId: params.for.id, amount: params.amount.toObject() },
      });
      return created;
    });
  }

  /**
   * Email the beneficiary the link to pay the request. Call this after the request is
   * committed. Never throws: the request exists whether or not the email goes out, so a
   * failure is logged and returned.
   * @returns Whether the email was accepted for sending. False when the beneficiary has no
   *   email address.
   */
  public static async sendPaymentLink(request: PaymentRequest): Promise<boolean> {
    if (!request.for.email?.trim()) return false;
    try {
      return await Notifier.getInstance().notify({
        type: NotificationTypes.PaymentRequestCreated,
        userId: request.for.id,
        params: new PaymentRequestCreatedOptions(
          paymentRequestLink(Config.get().app.frontendUrl, request.id),
          request.amount,
          request.expiresAt,
          request.description,
        ),
      });
    } catch (error) {
      getConfiguredLogger('PaymentRequestService')
        .error('payment_request.send_link.failed', { paymentRequestId: request.id }, error);
      return false;
    }
  }

  /**
   * Fetch a single PaymentRequest by id, including its relations. Returns
   * `undefined` when no request with that id exists.
   */
  public async getPaymentRequest(id: string): Promise<PaymentRequest | undefined> {
    const request = await this.manager.getRepository(PaymentRequest).findOne({
      where: { id },
      relations: {
        for: true,
        createdBy: true,
        cancelledBy: true,
        fulfilledBy: true,
      },
    });
    return request ?? undefined;
  }

  /**
   * Lighter-weight lookup for the public share-link surface: loads only the
   * `for` relation (needed for `forDisplayName`) and skips the audit joins
   * that the public response intentionally omits. Keeps the unauthenticated
   * route lean since anyone holding a link can hit it.
   */
  public async getPublicPaymentRequest(id: string): Promise<PaymentRequest | undefined> {
    const request = await this.manager.getRepository(PaymentRequest).findOne({
      where: { id },
      relations: { for: true },
    });
    return request ?? undefined;
  }

  /**
   * Paginated filtered listing of PaymentRequests. Status is a derived
   * getter (see {@link PaymentRequest.status}), but we translate each
   * candidate status into an equivalent SQL predicate on the stored
   * `paidAt` / `cancelledAt` / `expiresAt` columns so pagination happens
   * in the database.
   *
   * Status → predicate mapping (precedence: PAID > CANCELLED > EXPIRED > PENDING):
   * - `PAID`      → `paidAt IS NOT NULL`
   * - `CANCELLED` → `paidAt IS NULL AND cancelledAt IS NOT NULL`
   * - `EXPIRED`   → `paidAt IS NULL AND cancelledAt IS NULL AND expiresAt < NOW()`
   * - `PENDING`   → `paidAt IS NULL AND cancelledAt IS NULL AND expiresAt >= NOW()`
   *
   * Multiple statuses are OR-combined inside the brackets so the `AND` with
   * the non-status predicates stays correct.
   */
  public async getPaymentRequests(
    filters: PaymentRequestFilterParameters = {},
    pagination: PaginationParameters = {},
  ): Promise<[PaymentRequest[], number]> {
    const { take, skip } = pagination;
    const qb = this.manager.getRepository(PaymentRequest)
      .createQueryBuilder('pr')
      .leftJoinAndSelect('pr.for', 'pr_for')
      .leftJoinAndSelect('pr.createdBy', 'pr_createdBy')
      .leftJoinAndSelect('pr.cancelledBy', 'pr_cancelledBy')
      .leftJoinAndSelect('pr.fulfilledBy', 'pr_fulfilledBy');

    if (filters.id) qb.andWhere('pr.id = :id', { id: filters.id });
    if (filters.forId !== undefined) qb.andWhere('pr.forId = :forId', { forId: filters.forId });
    if (filters.createdById !== undefined) {
      qb.andWhere('pr.createdById = :createdById', { createdById: filters.createdById });
    }
    if (filters.fromDate) {
      qb.andWhere('pr.createdAt >= :fromDate', { fromDate: toMySQLString(filters.fromDate) });
    }
    if (filters.tillDate) {
      qb.andWhere('pr.createdAt < :tillDate', { tillDate: toMySQLString(filters.tillDate) });
    }

    if (filters.status && filters.status.length > 0) {
      PaymentRequestService.applyStatusFilter(qb, filters.status);
    }

    qb.orderBy('pr.createdAt', 'DESC').addOrderBy('pr.id', 'DESC');
    if (take !== undefined) qb.take(take);
    if (skip !== undefined) qb.skip(skip);

    return qb.getManyAndCount();
  }

  /**
   * Applies the OR-combined derived-status predicate group to `qb` in a
   * single bracketed clause so it composes correctly with the outer AND
   * filters. Each expiry comparison gets its own parameter (`now_<i>`) because
   * TypeORM requires unique parameter names within a single query.
   */
  private static applyStatusFilter(
    qb: SelectQueryBuilder<PaymentRequest>,
    statuses: PaymentRequestStatus[],
  ): void {
    const nowSql = toMySQLString(new Date());
    qb.andWhere(new Brackets((inner) => {
      statuses.forEach((status, i) => {
        const paramKey = `now_${i}`;
        switch (status) {
          case PaymentRequestStatus.PAID:
            inner.orWhere('pr.paidAt IS NOT NULL');
            break;
          case PaymentRequestStatus.CANCELLED:
            inner.orWhere('(pr.paidAt IS NULL AND pr.cancelledAt IS NOT NULL)');
            break;
          case PaymentRequestStatus.EXPIRED:
            inner.orWhere(
              `(pr.paidAt IS NULL AND pr.cancelledAt IS NULL AND pr.expiresAt < :${paramKey})`,
              { [paramKey]: nowSql },
            );
            break;
          case PaymentRequestStatus.PENDING:
            inner.orWhere(
              `(pr.paidAt IS NULL AND pr.cancelledAt IS NULL AND pr.expiresAt >= :${paramKey})`,
              { [paramKey]: nowSql },
            );
            break;
          default:
            // Exhaustive: a new PaymentRequestStatus value must be added above.
            throw new InvariantViolationError(`Unknown PaymentRequestStatus: ${status as string}`);
        }
      });
    }));
  }

  /**
   * Payment intents of the request that the payer may still complete.
   */
  public async getOpenPaymentIntents(requestId: string): Promise<StripePaymentIntent[]> {
    const attempts = await this.manager.find(PaymentRequestAttempt, {
      where: { paymentRequestUuid: requestId },
      relations: { paymentIntent: { paymentIntentStatuses: true } },
    });
    return attempts.map((attempt) => attempt.paymentIntent).filter(isPaymentIntentPayable);
  }

  /**
   * Payment intents of every payment request for the user that the payer may still
   * complete, whatever the request status: a late payment on an expired request settles.
   *
   * Unlike {@link stripe!StripeService.getOpenStripeDeposits | StripeService.getOpenStripeDeposits},
   * this leaves out every succeeded intent. A payment link settles in the same transaction as that
   * status, so one without a transfer was refused, for example because the account was deleted, and
   * is refunded by hand. Counting it as open would block the account for good after reopening.
   * @param userId - The user that is the beneficiary of the requests.
   */
  public async getOpenPaymentIntentsOfUser(userId: number): Promise<StripePaymentIntent[]> {
    const attempts = await this.manager.find(PaymentRequestAttempt, {
      where: { paymentRequest: { for: { id: userId } } },
      relations: { paymentIntent: { paymentIntentStatuses: true } },
    });
    return attempts.map((attempt) => attempt.paymentIntent).filter(isPaymentIntentPayable);
  }

  /**
   * @param request - The request to check.
   * @param action - What the caller wants to do, for the error message.
   * @throws IllegalPaymentRequestTransitionError if the request is not PENDING.
   */
  public static assertPending(request: PaymentRequest, action: string): void {
    if (request.status !== PaymentRequestStatus.PENDING) {
      throw new IllegalPaymentRequestTransitionError(`cannot ${action} request in state ${request.status}`);
    }
  }

  /**
   * Lock a request for the rest of the open transaction and check that it is still PENDING.
   * @param id - UUID of the request, as used in the payment link.
   * @param action - What the caller wants to do, for the error message.
   * @throws IllegalPaymentRequestTransitionError if the request is not PENDING.
   */
  public async lockPendingRequest(id: string, action: string): Promise<PaymentRequest> {
    const request = await this.findForUpdate(id);
    if (!request) throw new NotFoundError(`PaymentRequest ${id} not found.`);
    PaymentRequestService.assertPending(request, action);
    return request;
  }

  /**
   * Refuse to start or close a request that can still be paid. Call it while holding the
   * lock of {@link lockPendingRequest}.
   * @param requestId - The id of the locked request.
   * @param resolvedIntentIds - Intents already known to be cancelled at Stripe.
   * @throws PaymentInProgressError if any other intent is open.
   */
  public async assertNoOpenIntents(requestId: string, resolvedIntentIds: number[]): Promise<void> {
    const open = await this.getOpenPaymentIntents(requestId);
    if (open.some((intent) => !resolvedIntentIds.includes(intent.id))) {
      throw new PaymentInProgressError(requestId);
    }
  }

  /**
   * Cancel a PENDING request. Rejects any other source state (PAID, already
   * CANCELLED, EXPIRED). Records `cancelledAt` and `cancelledBy` for audit.
   *
   * @param request - The request to cancel. Its state is read again under a lock.
   * @param cancelledBy - The user that cancels the request.
   * @param resolvedIntentIds - Open intents that were already cancelled at Stripe.
   * @throws PaymentInProgressError if any other intent of the request is open.
   */
  public async cancelPaymentRequest(
    request: PaymentRequest,
    cancelledBy: User,
    resolvedIntentIds: number[] = [],
  ): Promise<PaymentRequest> {
    const beneficiaryId = request.for?.id
      ?? (await this.manager.findOne(PaymentRequest, { where: { id: request.id } }))?.for.id;
    return runInTransactionWithLockedUsers(this.manager, [beneficiaryId], async (manager) => {
      const service = new PaymentRequestService(manager);
      const current = await service.lockPendingRequest(request.id, 'cancel');
      await service.assertNoOpenIntents(current.id, resolvedIntentIds);
      current.cancelledAt = new Date();
      current.cancelledBy = cancelledBy;
      await manager.save(PaymentRequest, current);
      await new AuditService(manager).log(cancelledBy, {
        action: AuditAction.PAYMENT_REQUEST_CANCEL,
        entityType: AuditEntityType.PAYMENT_REQUEST,
        entityId: current.id,
      });
      // The locking read skips the user relations that the response needs.
      return (await service.getPaymentRequest(current.id))!;
    });
  }

  /**
   * Cancel every PENDING request of a closed user, each with its own audit entry. An account only
   * closes at a zero balance, so its old payment links ask for money that it no longer owes. Call
   * it in the transaction that reopens the user, with the user locked, so no payment can start.
   *
   * Closing the account already cancelled the open intents at Stripe. One that still looks open
   * waits for its webhook, so it does not block the cancellation.
   * @param userId - The closed user that is the beneficiary of the requests.
   * @param cancelledBy - The user that reopens the account.
   */
  public async cancelRequestsOfClosedUser(userId: number, cancelledBy: User): Promise<void> {
    const [pending] = await this.getPaymentRequests({ forId: userId, status: [PaymentRequestStatus.PENDING] });
    if (pending.length === 0) return;
    const intentIds = (await this.getOpenPaymentIntentsOfUser(userId)).map((intent) => intent.id);
    for (const request of pending) {
      try {
        await this.cancelPaymentRequest(request, cancelledBy, intentIds);
      } catch (error) {
        // A link can expire between the listing query and the locking read.
        if (error instanceof IllegalPaymentRequestTransitionError) continue;
        throw error;
      }
    }
  }

  /**
   * Admin escape hatch: the user paid out-of-band (e.g. bank transfer).
   * Creates the void→user credit Transfer manually and flips the request
   * to PAID. A `reason` is required for the audit description; the acting
   * admin is persisted on the request as `fulfilledBy` for audit.
   *
   * Rejects any non-PENDING source state and a soft-deleted beneficiary, after
   * locking the beneficiary row so a concurrent deletion cannot slip in.
   *
   * @param request - The PENDING PaymentRequest to fulfill.
   * @param reason - Non-empty audit reason (included in the Transfer description).
   * @param actor - The admin performing the escape hatch. Persisted as
   *   `fulfilledBy` so the audit trail shows who flipped the request.
   * @param resolvedIntentIds - Open intents that were already cancelled at Stripe.
   * @throws PaymentInProgressError if any other intent of the request is open.
   */
  public async markFulfilledExternally(
    request: PaymentRequest,
    reason: string,
    actor: User,
    resolvedIntentIds: number[] = [],
  ): Promise<PaymentRequest> {
    const beneficiaryId = request.for?.id
      ?? (await this.manager.findOne(PaymentRequest, { where: { id: request.id } }))?.for.id;
    return runInTransactionWithLockedUsers(this.manager, [beneficiaryId], async (manager) => {
      const service = new PaymentRequestService(manager);
      const current = await service.lockPendingRequest(request.id, 'mark-fulfilled');
      const beneficiary = await manager.findOne(User, UserService.getOptions({
        id: current.for.id,
        allowDeleted: true,
        allowPos: true,
      }));
      if (beneficiary?.deleted) {
        throw new ConflictError(`Beneficiary user ${current.for.id} is deleted.`);
      }
      await service.assertNoOpenIntents(current.id, resolvedIntentIds);
      const fulfilled = await service.fulfillExternally(current, reason, actor);
      await new AuditService(manager).log(actor, {
        action: AuditAction.PAYMENT_REQUEST_MARK_FULFILLED,
        entityType: AuditEntityType.PAYMENT_REQUEST,
        entityId: fulfilled.id,
        changes: { reason },
      });
      // The locking read skips the user relations that the response needs.
      return (await service.getPaymentRequest(fulfilled.id))!;
    });
  }

  /**
   * Read a payment request with a write lock for the rest of the open transaction.
   * Takes no lock on SQLite, which has no row locks. A locking read sees settlements
   * committed by concurrent requests or Stripe webhooks, and holds them off until
   * this transaction ends.
   *
   * Because {@link PaymentRequest.for} is eagerly joined, MariaDB locks both the
   * `PaymentRequest` row and its beneficiary `User` row. Callers must follow the
   * canonical lock order `User -> PaymentRequest -> StripePaymentIntent`: lock the
   * beneficiary user before calling this method, and take any `StripePaymentIntent`
   * lock afterwards.
   */
  public async findForUpdate(id: string): Promise<PaymentRequest | null> {
    return this.manager.findOne(PaymentRequest, {
      where: { id },
      ...(Config.get().database.isSqlite ? {} : { lock: { mode: 'pessimistic_write' as const } }),
    });
  }

  /**
   * Description of the credit transfer for an external fulfilment.
   * @throws InvalidPaymentRequestError if the reason is empty or does not fit.
   * @throws InvalidInputError if there is no actor.
   */
  public static describeExternalFulfilment(request: PaymentRequest, reason: string, actor: User): string {
    const trimmedReason = reason?.trim();
    if (!trimmedReason) {
      throw new InvalidPaymentRequestError(
        'REASON_REQUIRED',
        'markFulfilledExternally requires a non-empty reason for audit.',
      );
    }
    if (!actor) {
      throw new InvalidInputError('markFulfilledExternally requires an actor (the admin performing the action).');
    }

    // Transfer.description is varchar(255). Validate up-front so the caller
    // gets a clear error rather than a low-level DB constraint failure when
    // a long reason combined with the audit prefix overflows the column.
    const descriptionPrefix = `PaymentRequest ${request.id} fulfilled externally by ${actor.id}: `;
    const maxReasonLength = TRANSFER_DESCRIPTION_MAX_LENGTH - descriptionPrefix.length;
    if (maxReasonLength <= 0) {
      // Defensive: would only trigger if id widths grow beyond expectation.
      throw new InvariantViolationError(
        'markFulfilledExternally audit prefix exceeds the transfer description limit.',
      );
    }
    if (trimmedReason.length > maxReasonLength) {
      throw new InvalidPaymentRequestError(
        'REASON_TOO_LONG',
        `markFulfilledExternally reason must be at most ${maxReasonLength} characters to fit within the transfer description limit.`,
      );
    }
    return `${descriptionPrefix}${trimmedReason}`;
  }

  private async fulfillExternally(
    request: PaymentRequest,
    reason: string,
    actor: User,
  ): Promise<PaymentRequest> {
    await new TransferService(this.manager).createTransfer({
      amount: request.amount.toObject(),
      toId: request.for.id,
      description: PaymentRequestService.describeExternalFulfilment(request, reason, actor),
      fromId: undefined,
    }, request);

    request.paidAt = new Date();
    request.fulfilledBy = actor;
    return this.manager.getRepository(PaymentRequest).save(request);
  }

  /**
   * Idempotent: already-PAID requests are left unchanged.
   *
   * Does **not** create a credit Transfer itself; callers own that. For a
   * StripeDeposit-backed intent, {@link stripe!StripeService.handleStripeDepositPaid
   * | StripeService.handleStripeDepositPaid} creates it; for a PaymentRequest-
   * originated intent (which never gets a StripeDeposit row), {@link
   * settlePaidStripeIntent} creates it before calling this. This method only
   * records the `paidAt` timestamp.
   * @throws IllegalPaymentRequestTransitionError if the request is CANCELLED.
   */
  public async markPaid(request: PaymentRequest): Promise<PaymentRequest> {
    if (request.status === PaymentRequestStatus.PAID) {
      return request;
    }
    if (request.status === PaymentRequestStatus.CANCELLED) {
      throw new IllegalPaymentRequestTransitionError(
        'cannot mark paid a request that is already CANCELLED',
      );
    }
    // EXPIRED requests that successfully settle via a late Stripe webhook
    // are still marked PAID — the money arrived, ignoring the clock.
    request.paidAt = new Date();
    return this.manager.getRepository(PaymentRequest).save(request);
  }

  /**
   * Called by the Stripe webhook ingestion path
   * ({@link stripe!StripeWebhookService.createNewPaymentIntentStatus}) when a
   * linked payment intent reaches SUCCEEDED. Returns `undefined` when no request
   * is linked.
   *
   * A PaymentRequest-originated payment intent never gets a StripeDeposit
   * row (see {@link stripe/payment-request-checkout-service!PaymentRequestCheckoutService.startPayment
   * | PaymentRequestCheckoutService.startPayment}), so unlike a deposit it
   * has no other settlement path creating its credit Transfer. This method
   * is that path: it creates the Transfer and then marks the request PAID.
   *
   * A request that is already PAID or CANCELLED is never credited (again), nor is
   * a request whose beneficiary was deleted. Stripe did receive the money, so the
   * payment is logged as an error
   * (`payment_request.settle.already_closed` or `payment_request.settle.deleted_beneficiary`)
   * and recorded in the audit log for a manual refund, and the request stays as it is.
   *
   * The caller is expected to have loaded the `paymentRequestAttempt`
   * relation (nested down to the `PaymentRequest` itself) on `paymentIntent`
   * already.
   */
  public async settlePaidStripeIntent(
    paymentIntent: StripePaymentIntent,
  ): Promise<PaymentRequest | undefined> {
    if (!paymentIntent.paymentRequestAttempt) return undefined;
    const { id, for: beneficiary } = paymentIntent.paymentRequestAttempt.paymentRequest;
    const beneficiaryId = beneficiary?.id
      ?? (await this.manager.findOne(PaymentRequest, { where: { id } }))?.for.id;

    return runInTransactionWithLockedUsers(this.manager, [beneficiaryId], async (manager) => {
      const service = new PaymentRequestService(manager);
      // Lock before looking at the state: the request may be closed at the same moment.
      const request = (await service.findForUpdate(id))!;

      const isClosed = request.status === PaymentRequestStatus.PAID
        || request.status === PaymentRequestStatus.CANCELLED;
      if (isClosed || request.for.deleted) {
        const reason = isClosed ? 'already_closed' : 'deleted_beneficiary';
        getConfiguredLogger('PaymentRequestService').error(
          isClosed ? 'payment_request.settle.already_closed' : 'payment_request.settle.deleted_beneficiary',
          {
            paymentRequestId: request.id,
            status: request.status,
            paymentIntentId: paymentIntent.id,
            stripeId: paymentIntent.stripeId,
          },
        );
        await new AuditService(manager).log(SystemActor.STRIPE, {
          action: AuditAction.PAYMENT_REQUEST_SETTLE_REFUSED,
          entityType: AuditEntityType.PAYMENT_REQUEST,
          entityId: request.id,
          changes: {
            forId: request.for.id,
            amount: paymentIntent.amount.toObject(),
            status: request.status,
            stripeId: paymentIntent.stripeId,
            reason,
          },
        });
        return request;
      }

      const transfer = await new TransferService(manager).createTransfer({
        amount: paymentIntent.amount.toObject(),
        toId: request.for.id,
        description: paymentIntent.stripeId,
        fromId: undefined,
      }, request);

      const settled = await service.markPaid(request);
      await new AuditService(manager).log(SystemActor.STRIPE, {
        action: AuditAction.PAYMENT_REQUEST_SETTLE,
        entityType: AuditEntityType.PAYMENT_REQUEST,
        entityId: request.id,
        changes: {
          forId: request.for.id,
          amount: paymentIntent.amount.toObject(),
          transferId: transfer.id,
        },
      });
      return settled;
    });
  }
}
