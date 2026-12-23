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

import type { Dinero } from 'dinero.js';
import WriteOff from '../entity/transactions/write-off';
import TransferService from './transfer-service';
import AuditService from './audit-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import { ConflictError, HighVatGroupNotConfiguredError, WriteOffNotAllowedError } from '../errors';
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
import User, { WriteOffUserTypes } from '../entity/user/user';
import NfcAuthenticator from '../entity/authenticator/nfc-authenticator';
import BalanceService from './balance-service';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import UserService from './user-service';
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
      to: UserService.asBaseUserResponse(writeOff.to, false),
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
    else throw new HighVatGroupNotConfiguredError();
  }

  /**
   * Returns the debt of the given user as a positive amount.
   * @param userId - The user to get the debt of
   * @throws ConflictError if the user's balance is not negative.
   */
  private async getDebt(userId: number): Promise<Dinero> {
    const balance = await new BalanceService(this.manager).getBalance(userId);
    if (balance.amount.amount >= 0) {
      throw new ConflictError('User has balance, cannot create write off');
    }
    return DineroTransformer.Instance.from(balance.amount.amount * -1);
  }

  /**
   * Creates a write-off for the given user
   * @param user - The user to create the write-off for
   */
  private async createWriteOff(user: User): Promise<WriteOff> {
    const amount = await this.getDebt(user.id);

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
   * Creates a write-off for the given user, closes the account and removes its NFC
   * authenticator, in one database transaction that locks the user, together with the audit
   * entry for it.
   * Open Stripe deposits are resolved before starting the write transaction so Stripe network
   * I/O does not hold a database lock and payable deposits abort before creating a write-off.
   * If any step fails, nothing is saved.
   * @param user - The user to create the write-off for
   * @param actor - The user creating the write-off, recorded in the audit log
   * @throws WriteOffNotAllowedError if the user is the actor, or not of a type in {@link WriteOffUserTypes}.
   * @throws ConflictError if the user's balance is not negative.
   * @throws HighVatGroupNotConfiguredError if the high VAT group is not set or deleted.
   * @throws OpenDepositsError if a deposit to the user is processing or paid.
   */
  public async createWriteOffAndCloseUser(user: User, actor: User): Promise<WriteOff> {
    if (user.id === actor.id) {
      throw new WriteOffNotAllowedError('CANNOT_WRITE_OFF_SELF', 'Cannot write off your own account.');
    }
    if (!WriteOffUserTypes.includes(user.type)) {
      throw new WriteOffNotAllowedError('INVALID_USER_TYPE', `Cannot write off a user of type ${user.type}.`);
    }
    // Cancelling a deposit at Stripe cannot be undone, so first check what else can refuse the
    // write-off. The transaction checks both again, with the user locked.
    await this.getDebt(user.id);
    await this.getHighVATGroup();

    const resolvedDepositIds = await new UserService(this.manager).resolveOpenDeposits(user.id);

    return runInTransactionWithLockedUsers(this.manager, [user.id], async (manager) => {
      const writeOff = await new WriteOffService(manager).createWriteOff(user);
      await new UserService(manager).closeUser(user.id, actor, true, resolvedDepositIds);
      await manager.delete(NfcAuthenticator, user.id);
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
      order: { createdAt: 'DESC', id: 'DESC' },
      relations,
    };

    return { ...options, relations };
  }

}
