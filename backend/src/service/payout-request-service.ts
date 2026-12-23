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
import Dinero from 'dinero.js';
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
import User, { PayoutRequestUserTypes } from '../entity/user/user';
import TransferService from './transfer-service';
import WithManager from '../database/with-manager';
import Config from '../config';
import {
  ConflictError, InsufficientBalanceError, InvalidInputError, InvalidStateTransitionError, NotFoundError,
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

export default class PayoutRequestService extends WithManager {
  public static asBasePayoutRequestResponse(req: PayoutRequest): BasePayoutRequestResponse {
    const latestStatus = getLatestStatus(req.payoutRequestStatus);
    return {
      id: req.id,
      createdAt: req.createdAt.toISOString(),
      // Denying or cancelling only adds a status, so the request's own updatedAt stays behind.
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
   * column does not change when a request is denied or cancelled. Requests with an equal
   * time are ordered by id, so they keep their place across pages.
   * @returns payout requests and total count
   */
  public async getPayoutRequests(
    filters: PayoutRequestFilters, pagination: PaginationParameters = {},
  ): Promise<[PayoutRequest[], number]> {
    const { take, skip } = pagination;

    // The alias must be `PayoutRequest`, because stateSubQuery refers to it.
    return this.manager.createQueryBuilder(PayoutRequest, 'PayoutRequest')
      .setFindOptions({ ...PayoutRequestService.getOptions(filters), take, skip })
      .addSelect((qb) => qb
        .select('MAX(statusChange.createdAt)')
        .from(PayoutRequestStatus, 'statusChange')
        .where('statusChange.payoutRequestId = PayoutRequest.id'), 'lastStatusChangeAt')
      .orderBy('lastStatusChangeAt', 'DESC')
      .addOrderBy('PayoutRequest.id', 'DESC')
      .getManyAndCount();
  }

  /**
   * @returns the payout request entity or undefined if not found
   */
  public async getSinglePayoutRequest(id: number): Promise<PayoutRequest | undefined> {
    const payoutRequest = await this.manager.findOne(PayoutRequest, PayoutRequestService.getOptions({ id }));

    if (payoutRequest == null) return undefined;

    return payoutRequest;
  }

  /**
   * Create a new payout request together with its CREATED status and the audit entry,
   * in one transaction. The requester is locked first, so concurrent requests cannot
   * both pass the balance check.
   * @param payoutRequestRequest - The requester (`forId`), the amount and the bank account to pay out to
   * @param actor - The user creating the request, recorded in the audit log
   * @returns the created payout request entity
   * @throws NotFoundError when the requester does not exist.
   * @throws InvalidInputError when the requester's user type cannot request payouts.
   * @throws InsufficientBalanceError when the requester's balance is below the amount.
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
      const balance = await new BalanceService(m).getBalance(forId);
      if (balance.amount.amount < payoutRequestRequest.amount.amount) throw new InsufficientBalanceError(forId);

      const payoutRequest = await m.save(PayoutRequest, Object.assign(new PayoutRequest(), {
        requestedBy,
        amount: Dinero(payoutRequestRequest.amount),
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
        changes: { forId, amount: payoutRequestRequest.amount },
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
    const currentStates = payoutRequest.payoutRequestStatus.map((s) => s.state as PayoutRequestState);
    const allStatuses = Object.values(PayoutRequestState);

    if (!allStatuses.includes(state)) throw new InvalidStateTransitionError(`unknown status: ${state}.`);
    if (currentStates.includes(state)) throw new InvalidStateTransitionError(`status ${state} already exists.`);

    switch (state) {
      case PayoutRequestState.APPROVED:
        if (currentStates.includes(PayoutRequestState.DENIED)) {
          throw new InvalidStateTransitionError(`status ${PayoutRequestState.DENIED} already exists.`);
        }
        if (currentStates.includes(PayoutRequestState.CANCELLED)) {
          throw new InvalidStateTransitionError(`status ${PayoutRequestState.CANCELLED} already exists.`);
        }
        break;
      case PayoutRequestState.DENIED:
        if (currentStates.includes(PayoutRequestState.APPROVED)) {
          throw new InvalidStateTransitionError(`status ${PayoutRequestState.APPROVED} already exists.`);
        }
        if (currentStates.includes(PayoutRequestState.CANCELLED)) {
          throw new InvalidStateTransitionError(`status ${PayoutRequestState.CANCELLED} already exists.`);
        }
        break;
      case PayoutRequestState.CANCELLED:
        if (currentStates.includes(PayoutRequestState.APPROVED)) {
          throw new InvalidStateTransitionError(`status ${PayoutRequestState.APPROVED} already exists.`);
        }
        if (currentStates.includes(PayoutRequestState.DENIED)) {
          throw new InvalidStateTransitionError(`status ${PayoutRequestState.DENIED} already exists.`);
        }
        break;
      default:
    }
  }

  /**
   * Change the status of the payout request. The new status, on approval the payout
   * transfer, and the audit entry are written in one transaction, so an approved request
   * always has its transfer. The requester is locked, so concurrent approvals cannot both
   * spend the same balance, and the transition is checked inside that transaction, with
   * the request row locked where the database supports it, so concurrent updates cannot
   * both pass the check.
   * @param id - Database id of the payout request
   * @param state - State to change payout request to
   * @param actor - Who performs the update: a user is recorded on the new status and in the audit log,
   * a system actor only in the audit log
   * @returns the updated payout request entity
   * @throws NotFoundError when the payout request does not exist.
   * @throws InvalidStateTransitionError when the request cannot move to the given state.
   * @throws ConflictError when approving a request of a deleted user.
   * @throws InsufficientBalanceError when approving more than the requester's balance.
   */
  public async updateStatus(
    id: number, state: PayoutRequestState, actor: AuditActor,
  ): Promise<PayoutRequest> {
    const existing = await this.getSinglePayoutRequest(id);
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
      await service.canUpdateStatus(id, state);

      if (state === PayoutRequestState.APPROVED) {
        // A closed account can still be credited, for example by a late deposit, so its balance
        // does not stop the payout.
        if (payoutRequest.requestedBy.deleted) {
          throw new ConflictError(`User ${payoutRequest.requestedBy.id} is deleted.`);
        }
        const balance = await new BalanceService(m).getBalance(payoutRequest.requestedBy.id);
        if (balance.amount.amount < payoutRequest.amount.getAmount()) {
          throw new InsufficientBalanceError(payoutRequest.requestedBy.id);
        }
      }

      const previousState = getLatestStatus((await service.getSinglePayoutRequest(id)).payoutRequestStatus)?.state;

      const changedBy = typeof actor === 'string' ? null : actor;
      await m.save(PayoutRequestStatus, Object.assign(new PayoutRequestStatus(), {
        payoutRequest,
        state,
        changedBy,
      }));

      if (state === PayoutRequestState.APPROVED) {
        payoutRequest.transfer = await new TransferService(m).createTransfer({
          amount: payoutRequest.amount.toObject(),
          description: 'Payout Request',
          fromId: payoutRequest.requestedBy.id,
          toId: undefined,
        });
        payoutRequest.approvedBy = changedBy;
        await m.save(PayoutRequest, payoutRequest);
      }

      await new AuditService(m).log(actor, {
        action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS,
        entityType: AuditEntityType.PAYOUT_REQUEST,
        entityId: id,
        changes: AuditService.diff({ state: previousState }, { state }),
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

    let whereClause: FindOptionsWhere<PayoutRequest> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      createdAt: QueryFilter.createFilterWhereDate(params.fromDate, params.tillDate),
    };

    let stateFilter: FindOptionsWhere<PayoutRequest> = { };
    if (params.status) {
      stateFilter.payoutRequestStatus = {
        id: Raw((raw) => `${raw} = (${this.stateSubQuery()})`),
        // An empty list matches nothing; `IN ()` is not valid SQL.
        state: params.status.length > 0 ? In(params.status) : Raw(() => '1 = 0'),
      };
    }

    let userIdFilter: any = {};
    if (params.requestedById) {
      userIdFilter.requestedBy = { id: Array.isArray(params.requestedById) ? In(params.requestedById) : params.requestedById };
    }
    if (params.approvedById) {
      userIdFilter.approvedBy = { id: Array.isArray(params.approvedById) ? In(params.approvedById) : params.approvedById };
    }

    const where: FindOptionsWhere<PayoutRequest> = {
      ...whereClause,
      ...stateFilter,
      ...userIdFilter,
    };

    return { where, relations };
  }
}
