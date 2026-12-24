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
 * @module payout-requests
 */

import {
  FindManyOptions,
  FindOptionsRelations,
  FindOptionsWhere, In,
  Raw,
} from 'typeorm';
import dinero from 'dinero.js';
import { PaginationParameters } from '../helpers/pagination';
import PayoutRequest from '../entity/transactions/payout/payout-request';
import PayoutRequestStatus, { PayoutRequestState } from '../entity/transactions/payout/payout-request-status';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import {
  BasePayoutRequestResponse,
  PayoutRequestResponse,
  PayoutRequestStatusResponse,
} from '../controller/response/payout-request-response';
import PayoutRequestRequest from '../controller/request/payout-request-request';
import { DineroObject } from '../controller/response/dinero-object';
import User, { PayoutRequestUserTypes, TermsOfServiceStatus, UserType } from '../entity/user/user';
import TransferService from './transfer-service';
import WithManager from '../database/with-manager';
import Config from '../config';
import {
  CloseAccountNotAllowedError, ConflictError, InsufficientBalanceError, InvalidInputError,
  InvalidStateTransitionError, NotFoundError, OpenPayoutRequestError, PayoutAmountChangedError,
} from '../errors';
import BalanceService from './balance-service';
import UserService from './user-service';
import TermsOfServiceService from './terms-of-service-service';
import AuditService, { AuditActor } from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';
import { getLatestStatus, latestStatusSubQuery } from '../helpers/latest-status';
import { afterCommit } from '../subscriber/after-commit-subscriber';
import Notifier from '../notifications';
import { NotificationTypes } from '../notifications/notification-types';
import { PayoutRequestApprovedOptions, PayoutRequestDeniedOptions } from '../notifications/notification-options';

export interface PayoutRequestFilters {
  id?: number | number[],
  requestedById?: number | number[],
  approvedById?: number | number[],
  fromDate?: Date,
  tillDate?: Date,
  status?: PayoutRequestState[],
  closeAccount?: boolean,
}

/** A payout request in one of these states cannot move to another state, and its amount is final. */
const FINAL_STATES = [
  PayoutRequestState.APPROVED, PayoutRequestState.DENIED, PayoutRequestState.CANCELLED,
];

export default class PayoutRequestService extends WithManager {
  /**
   * Pass a request from {@link getPayoutRequests} or {@link getSinglePayoutRequest}. The stored
   * amount of a waiting request is out of date, and those methods replace it with the balance.
   */
  public static asBasePayoutRequestResponse(req: PayoutRequest): BasePayoutRequestResponse {
    const latestStatus = getLatestStatus(req.payoutRequestStatus);
    return {
      id: req.id,
      createdAt: req.createdAt.toISOString(),
      // Without a change of the amount, denying or cancelling only adds a status, so the
      // request's own updatedAt stays behind.
      updatedAt: (latestStatus?.createdAt ?? req.updatedAt).toISOString(),
      amount: req.amount.toObject(),
      requestedBy: UserService.asBaseUserResponse(req.requestedBy, true),
      approvedBy: req.approvedBy == null ? undefined : UserService.asBaseUserResponse(req.approvedBy, true),
      status: latestStatus?.state,
      closeAccount: req.closeAccount,
    };
  }

  public static asPayoutRequestResponse(req: PayoutRequest): PayoutRequestResponse {
    return {
      ...this.asBasePayoutRequestResponse(req),
      bankAccountNumber: req.bankAccountNumber,
      bankAccountName: req.bankAccountName,
      statuses: req.payoutRequestStatus.map((status): PayoutRequestStatusResponse => ({
        id: status.id,
        createdAt: status.createdAt.toISOString(),
        updatedAt: status.updatedAt.toISOString(),
        state: status.state,
        changedBy: status.changedBy == null ? undefined : UserService.asBaseUserResponse(status.changedBy, true),
      })),
    };
  }


  /**
   * Get all payout requests with the given filters, the most recent status change first.
   * The order comes from the status history, like `updatedAt` in the response, because the
   * column can stay the same when a request is denied or cancelled. Requests with an equal
   * time are ordered by id, so they keep their place across pages. The amount of a request that
   * waits for a decision is the current balance.
   * @returns payout requests and total count
   */
  public async getPayoutRequests(
    filters: PayoutRequestFilters, pagination: PaginationParameters = {},
  ): Promise<[PayoutRequest[], number]> {
    const { take, skip } = pagination;

    // The alias must be `PayoutRequest`, because stateSubQuery refers to it.
    const [payoutRequests, count] = await this.manager.createQueryBuilder(PayoutRequest, 'PayoutRequest')
      .setFindOptions({ ...PayoutRequestService.getOptions(filters), take, skip })
      .addSelect((qb) => qb
        .select('MAX(statusChange.createdAt)')
        .from(PayoutRequestStatus, 'statusChange')
        .where('statusChange.payoutRequestId = PayoutRequest.id'), 'lastStatusChangeAt')
      .orderBy('lastStatusChangeAt', 'DESC')
      .addOrderBy('PayoutRequest.id', 'DESC')
      .getManyAndCount();
    await this.setCurrentAmounts(payoutRequests);
    return [payoutRequests, count];
  }

  /**
   * Replace the amount of every request that waits for a decision with the current balance of its
   * requester, which can be negative. The other requests keep the amount that was stored when they
   * were approved, denied or cancelled. This changes the loaded entities only.
   */
  private async setCurrentAmounts(payoutRequests: PayoutRequest[]): Promise<void> {
    const waiting = payoutRequests.filter(({ payoutRequestStatus }) => (
      !payoutRequestStatus.some(({ state }) => FINAL_STATES.includes(state))
    ));
    const ids = [...new Set(waiting.map(({ requestedBy }) => requestedBy.id))];
    const [balances] = await new BalanceService(this.manager).getBalances({ ids, includeDeleted: true });
    const amounts = new Map(balances.map(({ id, amount }) => [id, dinero(amount)]));
    for (const payoutRequest of waiting) payoutRequest.amount = amounts.get(payoutRequest.requestedBy.id);
  }

  /**
   * The amount of a request that waits for a decision is the current balance.
   * @returns the payout request entity or undefined if not found
   */
  public async getSinglePayoutRequest(id: number): Promise<PayoutRequest | undefined> {
    const payoutRequest = await this.manager.findOne(PayoutRequest, PayoutRequestService.getOptions({ id }));

    if (payoutRequest == null) return undefined;

    await this.setCurrentAmounts([payoutRequest]);
    return payoutRequest;
  }

  /**
   * Whether a payout request of the user waits for a decision. While it does, nothing may make the
   * account active or start a payment to it, so call this with the user locked before you do.
   * @param requestedById - The requester.
   * @param closeAccount - Only look for requests that do, or do not, close the account. Any request
   * if omitted.
   */
  public async hasOpenPayoutRequest(requestedById: number, closeAccount?: boolean): Promise<boolean> {
    return this.manager.exists(PayoutRequest, PayoutRequestService.getOptions({
      requestedById, status: [PayoutRequestState.CREATED], closeAccount,
    }));
  }

  /**
   * Checks whether the user can get a payout request now, apart from open Stripe payments. The
   * errors are in the order of the checks: a wrong request comes before what the current state blocks.
   * @returns the user and the balance that would be paid out.
   * @throws NotFoundError when the user does not exist.
   * @throws InvalidInputError when the user's type cannot request payouts.
   * @throws CloseAccountNotAllowedError when the request closes the account, but the actor is
   * someone else or the user does not still have to accept the current terms of service.
   * @throws OpenPayoutRequestError when the user already has a request waiting for a decision,
   * whoever created it.
   * @throws InsufficientBalanceError when the user's balance is zero or less.
   */
  private async assertCanRequest(
    { forId, closeAccount }: PayoutRequestRequest, actor: User,
  ): Promise<{ requestedBy: User, amount: DineroObject }> {
    const requestedBy = await this.manager.findOne(User, UserService.getOptions({ id: forId }));
    if (!requestedBy) throw new NotFoundError(`User with ID ${forId} does not exist`);
    if (!PayoutRequestUserTypes.includes(requestedBy.type)) {
      throw new InvalidInputError(`Users of type ${requestedBy.type} cannot request a payout.`);
    }
    // Read from the database, because the status in the token of the actor can be out of date.
    if (closeAccount && (actor.id !== forId || await new TermsOfServiceService(this.manager)
      .getUserTosStatus(requestedBy) !== TermsOfServiceStatus.NOT_ACCEPTED)) {
      throw new CloseAccountNotAllowedError(forId);
    }
    if (await this.hasOpenPayoutRequest(forId)) throw new OpenPayoutRequestError(forId);
    const { amount } = await new BalanceService(this.manager).getBalance(forId);
    if (amount.amount <= 0) throw new InsufficientBalanceError(forId);
    return { requestedBy, amount };
  }

  /**
   * Change only `active` of a user and record it. Call it with the user locked, and only when the
   * value differs.
   */
  private async setActive(userId: number, active: boolean, actor: AuditActor): Promise<void> {
    await this.manager.update(User, userId, { active });
    await new AuditService(this.manager).log(actor, {
      action: AuditAction.USER_UPDATE,
      entityType: AuditEntityType.USER,
      entityId: userId,
      changes: { active: { before: !active, after: active } },
    });
  }

  /**
   * Create a new payout request for the full balance and make the requester inactive, together
   * with the CREATED status and the audit entries, in one transaction. The requester is locked
   * first, so concurrent requests cannot both pass the checks.
   *
   * Unpaid deposits and payment links of the requester are cancelled at Stripe before that
   * transaction, so do not call this inside another one.
   * @param payoutRequestRequest - The requester (`forId`), the bank account to pay out to, and
   * whether an approval also closes the account
   * @param actor - The user creating the request, recorded in the audit log
   * @returns the created payout request entity
   * @throws NotFoundError when the requester does not exist.
   * @throws InvalidInputError when the requester's user type cannot request payouts.
   * @throws CloseAccountNotAllowedError when the request closes the account, but the actor is not
   * the requester or the requester does not still have to accept the current terms of service.
   * @throws OpenPayoutRequestError when the requester already has a request waiting for a decision,
   * whoever created it.
   * @throws InsufficientBalanceError when the requester's balance is zero or less.
   * @throws OpenDepositsError when a deposit or payment link to the requester is processing or paid,
   * or was started during this call.
   */
  public async createPayoutRequest(
    payoutRequestRequest: PayoutRequestRequest, actor: User,
  ): Promise<PayoutRequest> {
    const { forId } = payoutRequestRequest;
    // Cancelling a payment at Stripe cannot be undone, so first check what else can refuse the
    // request. The transaction checks it again, with the user locked.
    await this.assertCanRequest(payoutRequestRequest, actor);
    const resolvedIntentIds = await new UserService(this.manager).resolveOpenDeposits(forId);

    return runInTransactionWithLockedUsers(this.manager, [forId], async (m) => {
      const service = new PayoutRequestService(m);
      const { requestedBy, amount } = await service.assertCanRequest(payoutRequestRequest, actor);
      await new UserService(m).assertNoOpenDeposits(forId, resolvedIntentIds);

      const payoutRequest = await m.save(PayoutRequest, Object.assign(new PayoutRequest(), {
        requestedBy,
        amount: dinero(amount),
        bankAccountNumber: payoutRequestRequest.bankAccountNumber,
        bankAccountName: payoutRequestRequest.bankAccountName,
        requesterWasActive: requestedBy.active,
        closeAccount: payoutRequestRequest.closeAccount ?? false,
      }));
      await m.save(PayoutRequestStatus, Object.assign(new PayoutRequestStatus(), {
        state: PayoutRequestState.CREATED,
        payoutRequest,
        changedBy: actor,
      }));
      await new AuditService(m).log(actor, {
        action: AuditAction.PAYOUT_REQUEST_CREATE,
        entityType: AuditEntityType.PAYOUT_REQUEST,
        entityId: payoutRequest.id,
        changes: { forId, amount, closeAccount: payoutRequest.closeAccount },
      });
      if (requestedBy.active) await service.setActive(forId, false, actor);

      return service.getSinglePayoutRequest(payoutRequest.id);
    });
  }

  /**
   * Verify that the status of the payout request with given id can be changed to the given state
   * @throws NotFoundError if the payout request does not exist
   * @throws InvalidStateTransitionError if the payout request cannot move to the given state
   */
  public async canUpdateStatus(id: number, state: PayoutRequestState) {
    const payoutRequest = await this.getSinglePayoutRequest(id);
    if (!payoutRequest) throw new NotFoundError(`PayoutRequest with ID ${id} does not exist`);
    PayoutRequestService.assertCanMoveTo(state, payoutRequest.payoutRequestStatus);
  }

  /**
   * @param state - The requested state
   * @param history - Every status the payout request has had
   * @throws InvalidStateTransitionError if the payout request cannot move to the given state
   */
  private static assertCanMoveTo(state: PayoutRequestState, history: PayoutRequestStatus[]): void {
    if (!Object.values(PayoutRequestState).includes(state)) {
      throw new InvalidStateTransitionError(`unknown status: ${state}.`);
    }

    const pastStates = history.map((s) => s.state as PayoutRequestState);
    if (pastStates.includes(state)) throw new InvalidStateTransitionError(`status ${state} already exists.`);

    const finalState = FINAL_STATES.find((s) => pastStates.includes(s));
    if (FINAL_STATES.includes(state) && finalState) {
      throw new InvalidStateTransitionError(`status ${finalState} already exists.`);
    }
  }

  /**
   * Checks whether the full balance of the requester can be paid out.
   * @param requestedBy - The requester
   * @param balance - The current balance of the requester
   * @param seenAmount - The amount that the approver saw
   * @throws ConflictError when the requester is deleted.
   * @throws InsufficientBalanceError when the balance is zero or less.
   * @throws PayoutAmountChangedError when the balance is not the amount that the approver saw.
   */
  private static assertCanPayOut(
    requestedBy: User, balance: dinero.Dinero, seenAmount: DineroObject | undefined,
  ): void {
    // A closed account can still be credited, for example by a late deposit, so its balance
    // does not stop the payout.
    if (requestedBy.deleted) throw new ConflictError(`User ${requestedBy.id} is deleted.`);
    if (balance.getAmount() <= 0) throw new InsufficientBalanceError(requestedBy.id);
    if (!seenAmount || !dinero(seenAmount).equalsTo(balance)) throw new PayoutAmountChangedError(requestedBy.id);
  }

  /**
   * Checks whether the payout request can move to the given state now, apart from open Stripe payments.
   * @param id - Database id of the payout request
   * @param state - The requested state
   * @param seenAmount - The amount that the approver saw, needed only to approve
   * @returns the payout request. The amount of a waiting request is the current balance.
   */
  private async assertCanUpdateStatus(
    id: number, state: PayoutRequestState, seenAmount: DineroObject | undefined,
  ): Promise<PayoutRequest> {
    const payoutRequest = await this.getSinglePayoutRequest(id);
    if (!payoutRequest) throw new NotFoundError(`PayoutRequest with ID ${id} does not exist`);
    // Check the transition before the balance: approving debits the requester, so a
    // repeated approval would otherwise be reported as an insufficient balance.
    PayoutRequestService.assertCanMoveTo(state, payoutRequest.payoutRequestStatus);
    if (state === PayoutRequestState.APPROVED) {
      PayoutRequestService.assertCanPayOut(payoutRequest.requestedBy, payoutRequest.amount, seenAmount);
    }
    return payoutRequest;
  }

  /**
   * Change the status of the payout request. The new status, on approval the payout
   * transfer, and the audit entry are written in one transaction, so an approved request
   * always has its transfer. An approval pays out the full balance, and every final state stores
   * the balance of that moment as the amount of the request. Denying and cancelling make the
   * requester active again if the request made them inactive. The requester is locked, so
   * concurrent approvals cannot both spend the same balance, and the transition is checked
   * inside that transaction, with the request row locked where the database supports it, so
   * concurrent updates cannot both pass the check. The requester is emailed about an approval or
   * denial after the commit.
   *
   * Approving a request with `closeAccount` also closes the account of the requester in that
   * transaction. Before it, their unpaid deposits and payment links are cancelled at Stripe, so do
   * not approve such a request inside another transaction.
   * @param id - Database id of the payout request
   * @param state - State to change payout request to
   * @param actor - Who performs the update: a user is recorded on the new status and in the audit log,
   * a system actor only in the audit log
   * @param seenAmount - The amount that the approver saw, needed only to approve
   * @param closesAccount - Whether the caller is closing the account, so it must stay inactive
   * @returns the updated payout request entity
   * @throws NotFoundError when the payout request does not exist.
   * @throws InvalidStateTransitionError when the request cannot move to the given state.
   * @throws ConflictError when approving a request of a deleted user.
   * @throws InsufficientBalanceError when approving while the requester's balance is zero or less.
   * @throws PayoutAmountChangedError when approving while the balance is not `seenAmount`.
   * @throws OpenDepositsError when approving closes the account while a deposit or payment link to
   * the requester is processing or paid, or was started during this call.
   */
  public async updateStatus(
    id: number, state: PayoutRequestState, actor: AuditActor, seenAmount?: DineroObject, closesAccount = false,
  ): Promise<PayoutRequest> {
    const existing = await this.manager.findOne(PayoutRequest, { where: { id }, relations: { requestedBy: true } });
    if (existing == null) throw new NotFoundError(`PayoutRequest with ID ${id} does not exist`);

    const closesOnApproval = state === PayoutRequestState.APPROVED && existing.closeAccount;
    let resolvedIntentIds: number[] = [];
    if (closesOnApproval) {
      // Cancelling a payment at Stripe cannot be undone, so first check what else can refuse the
      // approval. The transaction checks it again, with the user locked.
      await this.assertCanUpdateStatus(id, state, seenAmount);
      resolvedIntentIds = await new UserService(this.manager).resolveOpenDeposits(existing.requestedBy.id);
    }

    return runInTransactionWithLockedUsers(this.manager, [existing.requestedBy.id], async (m) => {
      if (!Config.get().database.isSqlite) {
        await m.createQueryBuilder(PayoutRequest, 'pr').setLock('pessimistic_write')
          .where('pr.id = :id', { id }).getOne();
      }

      const payoutRequest = await m.findOne(PayoutRequest, {
        where: { id },
        relations: {
          requestedBy: true,
        },
      });

      if (payoutRequest == null) throw new NotFoundError(`PayoutRequest with ID ${id} does not exist`);

      const service = new PayoutRequestService(m);
      // Loaded apart from the payout request, because saving that together with this history
      // would unlink the new status. For a waiting request the amount is the current balance.
      const { payoutRequestStatus: history, amount: balance } = await service
        .assertCanUpdateStatus(id, state, seenAmount);
      const storedAmount = payoutRequest.amount;

      const changedBy = typeof actor === 'string' ? null : actor;
      await m.save(PayoutRequestStatus, Object.assign(new PayoutRequestStatus(), {
        payoutRequest,
        state,
        changedBy,
      }));

      if (state === PayoutRequestState.APPROVED) {
        payoutRequest.transfer = await new TransferService(m).createTransfer({
          amount: balance.toObject(),
          description: 'Payout Request',
          fromId: payoutRequest.requestedBy.id,
          toId: undefined,
        });
        payoutRequest.approvedBy = changedBy;
      }
      if (FINAL_STATES.includes(state)) {
        payoutRequest.amount = balance;
        await m.save(PayoutRequest, payoutRequest);
      }

      await new AuditService(m).log(actor, {
        action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS,
        entityType: AuditEntityType.PAYOUT_REQUEST,
        entityId: id,
        changes: AuditService.diff(
          { state: getLatestStatus(history)?.state, amount: storedAmount.toObject() },
          { state, amount: payoutRequest.amount.toObject() },
        ),
      });

      const { requestedBy, requesterWasActive } = payoutRequest;
      if ((state === PayoutRequestState.DENIED || state === PayoutRequestState.CANCELLED)
        && requesterWasActive && !requestedBy.active && !requestedBy.deleted && !closesAccount) {
        await service.setActive(requestedBy.id, true, actor);
      }
      if (closesOnApproval) {
        // Only now that APPROVED is saved: closing an account cancels its requests that still wait.
        await new UserService(m).closeUser(requestedBy.id, actor, true, resolvedIntentIds);
        await new AuditService(m).log(actor, {
          action: AuditAction.USER_DELETE,
          entityType: AuditEntityType.USER,
          entityId: requestedBy.id,
          changes: { type: UserType[requestedBy.type] },
        });
      }
      const updated = await service.getSinglePayoutRequest(payoutRequest.id);
      await service.notifyRequester(updated, state);
      return updated;
    });
  }

  /**
   * Email the requester that their request was approved or denied, once that is committed. The
   * other states send nothing. A failed email is logged and does not undo the status change.
   * Inactive and deleted requesters are emailed too, but one without an email address is skipped.
   */
  private async notifyRequester(
    { requestedBy, amount, closeAccount }: PayoutRequest, state: PayoutRequestState,
  ): Promise<void> {
    if (!requestedBy.email?.trim()) return;

    if (state === PayoutRequestState.APPROVED) {
      await afterCommit(this.manager, () => Notifier.getInstance().notify({
        type: NotificationTypes.PayoutRequestApproved,
        userId: requestedBy.id,
        params: new PayoutRequestApprovedOptions(amount, closeAccount),
      }));
    } else if (state === PayoutRequestState.DENIED) {
      await afterCommit(this.manager, () => Notifier.getInstance().notify({
        type: NotificationTypes.PayoutRequestDenied,
        userId: requestedBy.id,
        params: new PayoutRequestDeniedOptions(),
      }));
    }
  }

  /**
   * Cancel every payout request of a user that is still waiting for a decision, each with its
   * own audit entry. Call it in the transaction that deletes the user, with the user locked, so
   * no request can be created or approved in the meantime. The account stays inactive.
   * @param requestedById - The user whose requests to cancel.
   * @param actor - Who closes the account: a user is recorded on the statuses and in the audit log,
   * a system actor only in the audit log.
   */
  public async cancelOpenPayoutRequests(requestedById: number, actor: AuditActor): Promise<void> {
    const [open] = await this.getPayoutRequests({ requestedById, status: [PayoutRequestState.CREATED] });
    for (const { id } of open) {
      await this.updateStatus(id, PayoutRequestState.CANCELLED, actor, undefined, true);
    }
  }

  private static stateSubQuery(): string {
    return latestStatusSubQuery(PayoutRequestStatus, 'payoutRequestId', '`PayoutRequest`.`id`');
  }

  public static getOptions(params: PayoutRequestFilters): FindManyOptions<PayoutRequest> {
    const filterMapping: FilterMapping = {
      id: 'id',
      closeAccount: 'closeAccount',
    };

    const relations: FindOptionsRelations<PayoutRequest> = {
      requestedBy: true,
      approvedBy: true,
      payoutRequestStatus: { changedBy: true },
    };

    const where: FindOptionsWhere<PayoutRequest> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      createdAt: QueryFilter.createFilterWhereDate(params.fromDate, params.tillDate),
      ...(params.status ? {
        payoutRequestStatus: {
          // Only match the latest status of each payout request.
          id: Raw((raw) => `${raw} = (${this.stateSubQuery()})`),
          state: In(params.status),
        },
      } : {}),
      ...(params.requestedById ? { requestedBy: { id: In([params.requestedById].flat()) } } : {}),
      ...(params.approvedById ? { approvedBy: { id: In([params.approvedById].flat()) } } : {}),
    };

    return { where, relations };
  }
}
