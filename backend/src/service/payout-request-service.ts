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
 * This is the module page of the payout-service.
 *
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
import User from '../entity/user/user';
import TransferService from './transfer-service';
import { RequestWithToken } from '../middleware/token-middleware';
import { asDate } from '../helpers/validators';
import { parseUserToBaseResponse } from '../helpers/revision-to-response';
import WithManager from '../database/with-manager';
import { AppDataSource } from '../database/app-data-source';
import Config from '../config';
import { InsufficientBalanceError, InvalidInputError, InvalidStateTransitionError, NotFoundError } from '../errors';
import BalanceService from './balance-service';
import UserService from './user-service';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';

export interface PayoutRequestFilters {
  id?: number | number[],
  requestedById?: number | number[],
  approvedById?: number | number[],
  fromDate?: Date,
  tillDate?: Date,
  status?: PayoutRequestState[],
}

export function parseGetPayoutRequestsFilters(req: RequestWithToken): PayoutRequestFilters {
  const statuses = Object.values(PayoutRequestState);
  let parsedStatus;
  if (req.query.status != null) {
    if (!Array.isArray(req.query.status)) {
      parsedStatus = [req.query.status];
    } else {
      parsedStatus = req.query.status;
    }
    parsedStatus.forEach((status) => {
      if (!statuses.includes(status as PayoutRequestState)) throw new InvalidInputError('status is not of type PayoutRequestState');
    });
    parsedStatus = parsedStatus as PayoutRequestState[];
  } else {
    parsedStatus = undefined;
  }

  return {
    requestedById: QueryFilter.extractUndefinedNumberOrArray(req.query.requestedById),
    approvedById: QueryFilter.extractUndefinedNumberOrArray(req.query.approvedById),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
    status: parsedStatus,
  };
}

export default class PayoutRequestService extends WithManager {
  /**
   * The state of the latest status, ordered like {@link stateSubQuery}, since createdAt alone can tie.
   */
  public static latestState(req: PayoutRequest): PayoutRequestState | undefined {
    if (!req.payoutRequestStatus?.length) return undefined;
    return req.payoutRequestStatus.reduce((latest, current) => {
      const timeDiff = current.createdAt.getTime() - latest.createdAt.getTime();
      if (timeDiff > 0 || (timeDiff === 0 && current.id > latest.id)) {
        return current;
      }
      return latest;
    }).state;
  }

  public static asBasePayoutRequestResponse(req: PayoutRequest): BasePayoutRequestResponse {
    const status = PayoutRequestService.latestState(req);
    return {
      id: req.id,
      createdAt: req.createdAt.toISOString(),
      updatedAt: req.updatedAt.toISOString(),
      amount: req.amount.toObject(),
      requestedBy: parseUserToBaseResponse(req.requestedBy, true),
      approvedBy: req.approvedBy == null ? undefined : parseUserToBaseResponse(req.approvedBy, true),
      status,
      pdf: req.pdf ? req.pdf.downloadName : undefined,
    };
  }

  public static asPayoutRequestResponse(req: PayoutRequest): PayoutRequestResponse {
    return {
      ...this.asBasePayoutRequestResponse(req),
      bankAccountNumber: req.bankAccountNumber,
      bankAccountName: req.bankAccountName,
      approvedBy: req.approvedBy == null ? undefined : {
        id: req.approvedBy.id,
        createdAt: req.approvedBy.createdAt.toISOString(),
        updatedAt: req.approvedBy.updatedAt.toISOString(),
        firstName: req.approvedBy.firstName,
        lastName: req.approvedBy.lastName,
      },
      statuses: req.payoutRequestStatus.map((status): PayoutRequestStatusResponse => ({
        id: status.id,
        createdAt: status.createdAt.toISOString(),
        updatedAt: status.updatedAt.toISOString(),
        state: status.state,
      })),
    };
  }


  /**
   * Get all payout requests with the given filters
   * @param filters
   * @param pagination
   * @returns {[PayoutRequest[], number]} payout requests and total count
   */
  public async getPayoutRequests(
    filters: PayoutRequestFilters, pagination: PaginationParameters = {},
  ): Promise<[PayoutRequest[], number]> {
    const { take, skip } = pagination;

    return this.manager.findAndCount(PayoutRequest, {
      ...(await PayoutRequestService.getOptions(filters)),
      take,
      skip,
    });
  }

  /**
   * Get single payout request
   * @param id
   * @returns {PayoutRequest | undefined} the payout request entity or undefined if not found
   */
  public async getSinglePayoutRequest(id: number): Promise<PayoutRequest | undefined> {
    const payoutRequest = await this.manager.findOne(PayoutRequest, await PayoutRequestService.getOptions({ id }));

    if (payoutRequest == null) return undefined;

    return payoutRequest;
  }

  /**
   * Create a new payout request together with its CREATED status and the audit entry,
   * in one transaction. The requester is locked first, so concurrent requests cannot
   * both pass the balance check.
   * @param payoutRequestRequest
   * @param actor - The user creating the request, recorded in the audit log
   * @returns {PayoutRequest} the created payout request entity
   * @throws NotFoundError when the requester does not exist.
   * @throws InsufficientBalanceError when the requester's balance is below the amount.
   */
  public async createPayoutRequest(
    payoutRequestRequest: PayoutRequestRequest, actor: User,
  ): Promise<PayoutRequest> {
    const { forId } = payoutRequestRequest;
    return runInTransactionWithLockedUsers(this.manager, [forId], async (m) => {
      const requestedBy = await m.findOne(User, UserService.getOptions({ id: forId }));
      if (!requestedBy) throw new NotFoundError(`User with ID ${forId} does not exist`);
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
   * @param id
   * @param state
   * @throws {InvalidStateTransitionError} if the payout request cannot move to the given state
   */
  public async canUpdateStatus(id: number, state: PayoutRequestState) {
    const payoutRequest = await this.getSinglePayoutRequest(id);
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
   * @param id ID of payout request
   * @param state State to change payout request to
   * @param user User who performs the update, recorded in the audit log
   * @returns {PayoutRequest} the updated payout request entity
   * @throws NotFoundError when the payout request does not exist.
   * @throws InsufficientBalanceError when approving more than the requester's balance.
   * @throws InvalidStateTransitionError when the request cannot move to the given state.
   */
  public async updateStatus(
    id: number, state: PayoutRequestState, user: User,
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

      if (state === PayoutRequestState.APPROVED) {
        const balance = await new BalanceService(m).getBalance(payoutRequest.requestedBy.id);
        if (balance.amount.amount < payoutRequest.amount.getAmount()) {
          throw new InsufficientBalanceError(payoutRequest.requestedBy.id);
        }
      }

      const service = new PayoutRequestService(m);
      await service.canUpdateStatus(id, state);
      const previousState = PayoutRequestService.latestState(await service.getSinglePayoutRequest(id));

      await m.save(PayoutRequestStatus, Object.assign(new PayoutRequestStatus(), {
        payoutRequest,
        state,
      }));

      if (state === PayoutRequestState.APPROVED) {
        payoutRequest.transfer = await new TransferService(m).createTransfer({
          amount: payoutRequest.amount.toObject(),
          description: 'Payout Request',
          fromId: payoutRequest.requestedBy.id,
          toId: undefined,
        });
        payoutRequest.approvedBy = user;
        await m.save(PayoutRequest, payoutRequest);
      }

      await new AuditService(m).log(user, {
        action: AuditAction.PAYOUT_REQUEST_UPDATE_STATUS,
        entityType: AuditEntityType.PAYOUT_REQUEST,
        entityId: id,
        changes: AuditService.diff({ state: previousState }, { state }),
      });
      return service.getSinglePayoutRequest(payoutRequest.id);
    });
  }

  /**
   * The id of the latest status of a payout request, since createdAt alone
   * can tie (MariaDB stores it with second precision).
   */
  public static stateSubQuery(): string {
    return AppDataSource.manager
      .createQueryBuilder(PayoutRequestStatus, 'latestStatus')
      .select('latestStatus.id')
      .where('latestStatus.payoutRequestId = `PayoutRequest`.`id`')
      .orderBy('latestStatus.createdAt', 'DESC')
      .addOrderBy('latestStatus.id', 'DESC')
      .limit(1)
      .getSql();
  }

  public static async getOptions(params: PayoutRequestFilters): Promise<FindManyOptions<PayoutRequest>> {
    const filterMapping: FilterMapping = {
      id: 'id',
    };

    const relations: FindOptionsRelations<PayoutRequest> = {
      requestedBy: true,
      approvedBy: true,
      payoutRequestStatus: true,
    };

    let whereClause: FindOptionsWhere<PayoutRequest> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      createdAt: QueryFilter.createFilterWhereDate(params.fromDate, params.tillDate),
    };

    let stateFilter: FindOptionsWhere<PayoutRequest> = { };
    if (params.status) {
      stateFilter.payoutRequestStatus = {
        // Get the latest status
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

    const options: FindManyOptions<PayoutRequest> = {
      where,
      order: { updatedAt: 'DESC' },
    };

    return { ...options, relations };
  }
}
