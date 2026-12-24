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
import User, { PayoutRequestUserTypes } from '../entity/user/user';
import TransferService from './transfer-service';
import WithManager from '../database/with-manager';
import Config from '../config';
import {
  ConflictError, InsufficientBalanceError, InvalidInputError, InvalidStateTransitionError, NotFoundError,
  OpenPayoutRequestError, PayoutAmountChangedError,
} from '../errors';
import BalanceService from './balance-service';
import UserService from './user-service';
import AuditService, { AuditActor } from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';
import { getLatestStatus, latestStatusSubQuery } from '../helpers/latest-status';

export interface PayoutRequestFilters {
  id?: number | number[],
  requestedById?: number | number[],
  approvedById?: number | number[],
  fromDate?: Date,
  tillDate?: Date,
  status?: PayoutRequestState[],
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
   * Create a new payout request for the full balance, together with its CREATED status and the
   * audit entry, in one transaction. The requester is locked first, so concurrent requests cannot
   * both pass the checks.
   * @param payoutRequestRequest - The requester (`forId`) and the bank account to pay out to
   * @param actor - The user creating the request, recorded in the audit log
   * @returns the created payout request entity
   * @throws NotFoundError when the requester does not exist.
   * @throws InvalidInputError when the requester's user type cannot request payouts.
   * @throws OpenPayoutRequestError when the requester already has a request waiting for a decision,
   * whoever created it.
   * @throws InsufficientBalanceError when the requester's balance is zero or less.
   */
  public async createPayoutRequest(
    payoutRequestRequest: PayoutRequestRequest, actor: User,
  ): Promise<PayoutRequest> {
    const { forId } = payoutRequestRequest;
    return runInTransactionWithLockedUsers(this.manager, [forId], async (m) => {
      const requestedBy = await m.findOne(User, UserService.getOptions({ id: forId }));
      if (!requestedBy) throw new NotFoundError(`User with ID ${forId} does not exist`);
      if (!PayoutRequestUserTypes.includes(requestedBy.type)) {
        throw new InvalidInputError(`Users of type ${requestedBy.type} cannot request a payout.`);
      }
      const hasOpenRequest = await m.exists(PayoutRequest, PayoutRequestService.getOptions({
        requestedById: forId, status: [PayoutRequestState.CREATED],
      }));
      if (hasOpenRequest) throw new OpenPayoutRequestError(forId);
      const { amount } = await new BalanceService(m).getBalance(forId);
      if (amount.amount <= 0) throw new InsufficientBalanceError(forId);

      const payoutRequest = await m.save(PayoutRequest, Object.assign(new PayoutRequest(), {
        requestedBy,
        amount: dinero(amount),
        bankAccountNumber: payoutRequestRequest.bankAccountNumber,
        bankAccountName: payoutRequestRequest.bankAccountName,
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
        changes: { forId, amount },
      });

      return new PayoutRequestService(m).getSinglePayoutRequest(payoutRequest.id);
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
   * @param requestedBy - The requester, with their row locked
   * @param balance - The balance of the requester, read inside that lock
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
   * Change the status of the payout request. The new status, on approval the payout
   * transfer, and the audit entry are written in one transaction, so an approved request
   * always has its transfer. An approval pays out the full balance, and every final state stores
   * the balance of that moment as the amount of the request. The requester is locked, so
   * concurrent approvals cannot both spend the same balance, and the transition is checked
   * inside that transaction, with the request row locked where the database supports it, so
   * concurrent updates cannot both pass the check.
   * @param id - Database id of the payout request
   * @param state - State to change payout request to
   * @param actor - Who performs the update: a user is recorded on the new status and in the audit log,
   * a system actor only in the audit log
   * @param seenAmount - The amount that the approver saw, needed only to approve
   * @returns the updated payout request entity
   * @throws NotFoundError when the payout request does not exist.
   * @throws InvalidStateTransitionError when the request cannot move to the given state.
   * @throws ConflictError when approving a request of a deleted user.
   * @throws InsufficientBalanceError when approving while the requester's balance is zero or less.
   * @throws PayoutAmountChangedError when approving while the balance is not `seenAmount`.
   */
  public async updateStatus(
    id: number, state: PayoutRequestState, actor: AuditActor, seenAmount?: DineroObject,
  ): Promise<PayoutRequest> {
    const existing = await this.manager.findOne(PayoutRequest, { where: { id }, relations: { requestedBy: true } });
    if (existing == null) throw new NotFoundError(`PayoutRequest with ID ${id} does not exist`);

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

      // Check the transition before the balance: approving debits the requester, so a
      // repeated approval would otherwise be reported as an insufficient balance.
      const service = new PayoutRequestService(m);
      // Loaded apart from the payout request, because saving that together with this history
      // would unlink the new status. For a waiting request the amount is the current balance.
      const { payoutRequestStatus: history, amount: balance } = await service.getSinglePayoutRequest(id);
      PayoutRequestService.assertCanMoveTo(state, history);
      if (state === PayoutRequestState.APPROVED) {
        PayoutRequestService.assertCanPayOut(payoutRequest.requestedBy, balance, seenAmount);
      }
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
      return service.getSinglePayoutRequest(payoutRequest.id);
    });
  }

  /**
   * Cancel every payout request of a user that is still waiting for a decision, each with its
   * own audit entry. Call it in the transaction that deletes the user, with the user locked, so
   * no request can be created or approved in the meantime.
   * @param requestedById - The user whose requests to cancel.
   * @param actor - Who closes the account: a user is recorded on the statuses and in the audit log,
   * a system actor only in the audit log.
   */
  public async cancelOpenPayoutRequests(requestedById: number, actor: AuditActor): Promise<void> {
    const [open] = await this.getPayoutRequests({ requestedById, status: [PayoutRequestState.CREATED] });
    for (const { id } of open) {
      await this.updateStatus(id, PayoutRequestState.CANCELLED, actor);
    }
  }

  private static stateSubQuery(): string {
    return latestStatusSubQuery(PayoutRequestStatus, 'payoutRequestId', '`PayoutRequest`.`id`');
  }

  public static getOptions(params: PayoutRequestFilters): FindManyOptions<PayoutRequest> {
    const filterMapping: FilterMapping = {
      id: 'id',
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
