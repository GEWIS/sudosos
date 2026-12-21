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
 * This is the module page of the write-off-service.
 *
 * @module write-offs
 */

import WriteOff from '../entity/transactions/write-off';
import { parseUserToBaseResponse } from '../helpers/revision-to-response';
import TransferService from './transfer-service';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { ConfigurationError, ConflictError } from '../errors';
import {
  BaseWriteOffResponse,
  WriteOffResponse,
} from '../controller/response/write-off-response';
import QueryFilter, { FilterMapping } from '../helpers/query-filter';
import {
  FindManyOptions,
  FindOptionsRelations,
  FindOptionsWhere,
} from 'typeorm';
import ContainerRevision from '../entity/container/container-revision';
import { PaginationParameters } from '../helpers/pagination';
import User from '../entity/user/user';
import BalanceService from './balance-service';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import UserService from './user-service';
import { RequestWithToken } from '../middleware/token-middleware';
import { asDate, asNumber } from '../helpers/validators';
import VatGroup from '../entity/vat-group';
import ServerSettingsStore from '../server-settings/server-settings-store';
import Transfer from '../entity/transactions/transfer';
import { ISettings } from '../entity/server-setting';
import WithManager from '../database/with-manager';
import { runInTransactionWithLockedUsers } from '../helpers/lock-users';

export interface WriteOffFilterParameters {
  /**
   * Filter based on to user.
   */
  toId?: number;
  /**
   * Filter based on write-off id.
   */
  writeOffId?: number;
  /**
   * Filter based on the from date.
   */
  fromDate?: Date;
  /**
   * Filter based on the till date.
   */
  tillDate?: Date;
}

export function parseWriteOffFilterParameters(req: RequestWithToken): WriteOffFilterParameters {
  return {
    writeOffId: asNumber(req.query.writeOffId),
    toId: asNumber(req.query.toId),
    fromDate: asDate(req.query.fromDate),
    tillDate: asDate(req.query.tillDate),
  };
}
export default class WriteOffService extends WithManager {
  /**
   * Parses a write-off object to a BaseWriteOffResponse
   * @param writeOff
   */
  public static asBaseWriteOffResponse(writeOff: WriteOff): BaseWriteOffResponse {
    return {
      id: writeOff.id,
      createdAt: writeOff.createdAt.toISOString(),
      updatedAt: writeOff.updatedAt.toISOString(),
      to: parseUserToBaseResponse(writeOff.to, false),
      amount: writeOff.amount.toObject(),
    };
  }

  /**
   * Parses a write-off object to a WriteOffResponse
   * @param writeOff
   */
  public static asWriteOffResponse(writeOff: WriteOff): WriteOffResponse {
    return {
      ...WriteOffService.asBaseWriteOffResponse(writeOff),
      transfer: writeOff.transfer ? TransferService.asTransferResponse(writeOff.transfer) : undefined,
    };
  }

  /**
   * Returns all write-offs with options.
   * @param filters - The filtering parameters.
   * @param pagination - The pagination options.
   * @returns {Promise<[WriteOff[], number]>} - all write-offs and total count
   */
  public async getWriteOffs(filters: WriteOffFilterParameters = {}, pagination: PaginationParameters = {}): Promise<[WriteOff[], number]> {
    const { take, skip } = pagination;

    const options = WriteOffService.getOptions(filters);
    return this.manager.findAndCount(WriteOff, { ...options, take, skip });
  }

  /**
   * Returns a single write-off with its transfer and VAT group.
   * @param writeOffId - The write-off to return.
   */
  public async getSingleWriteOff(writeOffId: number): Promise<WriteOff | undefined> {
    return this.manager.findOne(WriteOff, WriteOffService.getOptions({ writeOffId }));
  }

  private async getHighVATGroup(): Promise<VatGroup> {
    const id = ServerSettingsStore.getInstance().getSetting('highVatGroupId') as ISettings['highVatGroupId'];
    const vatGroup = await this.manager.findOne(VatGroup, { where: { id, deleted: false } });
    if (vatGroup) return vatGroup;
    else throw new ConfigurationError('High vat group not found or deleted');
  }

  /**
   * Creates a write-off for the given user
   * @param user - The user to create the write-off for
   */
  private async createWriteOff(user: User): Promise<WriteOff> {
    const balance = await new BalanceService(this.manager).getBalance(user.id);
    if (balance.amount.amount >= 0) {
      throw new ConflictError('User has balance, cannot create write off');
    }

    const amount = DineroTransformer.Instance.from(balance.amount.amount * -1);

    const writeOff = Object.assign(new WriteOff(), {
      to: user,
      amount,
    });

    await this.manager.save(writeOff);
    const transfer = await (new TransferService(this.manager)).createTransfer({
      amount: amount.toObject(),
      toId: user.id,
      description: 'Write off',
      fromId: null,
    });

    const highVatGroup = await this.getHighVATGroup();
    writeOff.transfer = transfer;
    transfer.writeOff = writeOff;
    transfer.vat = highVatGroup;

    await this.manager.getRepository(Transfer).save(transfer);
    await this.manager.getRepository(WriteOff).save(writeOff);
    return writeOff;
  }

  /**
   * Creates a write-off for the given user and closes the account, in one database transaction
   * that locks the user, together with the audit entry for it.
   * Open Stripe deposits are resolved before starting the write transaction so Stripe network
   * I/O does not hold a database lock and payable deposits abort before creating a write-off.
   * If any step fails, nothing is saved.
   * @param user - The user to create the write-off for
   * @param actor - The user creating the write-off, recorded in the audit log
   * @param resolvedDepositIds - Open deposits already resolved outside a transaction via {@link UserService.resolveOpenDeposits}
   * @throws OpenDepositsError if a deposit to the user is processing or paid.
   * @throws ConflictError if the user's balance is not negative.
   */
  public async createWriteOffAndCloseUser(
    user: User, actor: User, resolvedDepositIds?: number[],
  ): Promise<WriteOff> {
    const resolved = resolvedDepositIds ?? await new UserService(this.manager).resolveOpenDeposits(user.id);

    return runInTransactionWithLockedUsers(this.manager, [user.id], async (manager) => {
      const writeOff = await new WriteOffService(manager).createWriteOff(user);
      await new UserService(manager).closeUser(user.id, true, resolved);
      await new AuditService(manager).log(actor, {
        action: AuditAction.WRITE_OFF_CREATE,
        entityType: AuditEntityType.WRITE_OFF,
        entityId: writeOff.id,
        changes: { toId: user.id, amount: writeOff.amount.toObject() },
      });
      return writeOff;
    });
  }

  /**
   * Function that returns FindManyOptions based on the given parameters
   * @param params
   */
  public static getOptions(params: WriteOffFilterParameters): FindManyOptions<WriteOff> {
    const filterMapping: FilterMapping = {
      toId: 'to.id',
      writeOffId: 'id',
    };

    const relations: FindOptionsRelations<WriteOff> = {
      to: true,
      transfer: {
        vat: true,
      },
    };

    let where: FindOptionsWhere<ContainerRevision> = {
      ...QueryFilter.createFilterWhereClause(filterMapping, params),
      createdAt: QueryFilter.createFilterWhereDate(params.fromDate, params.tillDate),
    };

    const options: FindManyOptions<WriteOff> = {
      where,
      order: { createdAt: 'DESC' },
      relations,
    };

    return { ...options, relations };
  }

}
