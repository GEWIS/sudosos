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
 * This is the module page of the transaction-subscriber.
 *
 * @module internal/subscribers/transaction-subscriber
 */

import {
  EntityManager,
  EntitySubscriberInterface,
  EventSubscriber,
  InsertEvent,
  QueryRunner,
  TransactionCommitEvent,
  TransactionRollbackEvent,
} from 'typeorm';
import Transaction from '../entity/transactions/transaction';
import User, { NotifyDebtUserTypes } from '../entity/user/user';
import BalanceService from '../service/balance-service';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import { NotificationTypes } from '../notifications/notification-types';
import Notifier, { UserDebtNotificationOptions } from '../notifications';
import { getConfiguredLogger } from '../helpers/logging';
import TransactionService from '../service/transaction-service';
import UserService from '../service/user-service';
import { TransactionResponse } from '../controller/response/transaction-response';
import { TransactionNotificationOptions } from '../notifications/notification-options';
import Config from '../config';
import { NoNotificationChannelError } from '../errors';

/**
 * TypeORM tracks savepoint nesting on every query runner, but leaves it out of the interface.
 */
function transactionDepth(queryRunner: QueryRunner): number {
  return (queryRunner as unknown as { transactionDepth: number }).transactionDepth;
}

@EventSubscriber()
export default class TransactionSubscriber implements EntitySubscriberInterface {
  listenTo(): Function | string {
    return Transaction;
  }

  /**
   * Inserted transactions per query runner, with the transaction depth they were
   * inserted at, waiting for the outermost database transaction to commit.
   */
  private readonly pending = new WeakMap<QueryRunner, { id: number, depth: number }[]>();

  async afterInsert(event: InsertEvent<Transaction>): Promise<void> {
    if (Config.get().app.isTest) return;

    // Child entities (like TmpTransaction) also trigger this subscriber, but shouldn't
    if (event.metadata.discriminatorValue !== 'Transaction') return;

    const { queryRunner } = event;
    if (!queryRunner?.isTransactionActive) {
      await this.notify(event.manager, event.entity.id);
      return;
    }
    // Notify only once the purchase is committed, so a rollback sends no receipt.
    const pending = this.pending.get(queryRunner) ?? [];
    pending.push({ id: event.entity.id, depth: transactionDepth(queryRunner) });
    this.pending.set(queryRunner, pending);
  }

  async afterTransactionCommit(event: TransactionCommitEvent): Promise<void> {
    const { queryRunner } = event;
    if (queryRunner.isTransactionActive) return;
    const pending = this.pending.get(queryRunner);
    if (!pending) return;
    this.pending.delete(queryRunner);
    for (const { id } of pending) {
      await this.notify(event.connection.manager, id);
    }
  }

  afterTransactionRollback(event: TransactionRollbackEvent): void {
    const { queryRunner } = event;
    const pending = this.pending.get(queryRunner);
    if (!pending) return;
    // A rollback to a savepoint only undoes the inserts made inside that savepoint.
    const depth = transactionDepth(queryRunner);
    const kept = queryRunner.isTransactionActive ? pending.filter((p) => p.depth <= depth) : [];
    if (kept.length > 0) this.pending.set(queryRunner, kept);
    else this.pending.delete(queryRunner);
  }

  private async notify(manager: EntityManager, transactionId: number): Promise<void> {
    try {
      await this.sendNotifications(manager, transactionId);
    } catch (e) {
      getConfiguredLogger('TransactionSubscriber').error('transaction_subscriber.notify_failed', e);
    }
  }

  private async sendNotifications(manager: EntityManager, transactionId: number): Promise<void> {
    const entity = await manager.findOne(Transaction, {
      where: { id: transactionId },
      relations: TransactionService.getRelations(),
      // Revisions referenced by the transaction may have been soft-deleted since.
      withDeleted: true,
    });
    if (!entity) return;

    const user = await manager.findOne(User, UserService.getOptions({
      id: entity.from.id, allowDeleted: true, allowPos: true,
    }));
    if (!user) {
      getConfiguredLogger('TransactionSubscriber').error('transaction_subscriber.user_not_found', { transactionId: entity.id });
      return;
    }

    const balance = await new BalanceService(manager).getBalance(user.id);
    // POINT_OF_SALE users are excluded from balance reporting, so anonymous
    // terminal payments have no balance here. Nothing to notify about.
    if (!balance?.amount) return;

    // Notifications run after commit, so the balance already includes this transaction.
    const currentBalance = balance.amount.amount;

    // A terminal payment links its final transaction only after insert, so it cannot be paid by terminal yet.
    const transaction = await new TransactionService(manager).asTransactionResponse(entity, undefined, undefined, false);
    if (transaction) {
      await this.sendReceipt(user, transaction, currentBalance);
    }

    if (currentBalance >= 0) return;
    // User is now in debt

    const balanceBefore = await new BalanceService(manager).getBalance(
      user.id,
      new Date(entity.createdAt.getTime() - 1),
    );

    if (balanceBefore?.amount == null || balanceBefore.amount.amount < 0) return;
    // User was not in debt before this new transaction

    if (!NotifyDebtUserTypes.includes(user.type)) return;

    // User should be notified of debt
    try {
      await Notifier.getInstance().notify({
        type: NotificationTypes.UserDebtNotification,
        userId: user.id,
        params: new UserDebtNotificationOptions(
          '',
          DineroTransformer.Instance.from(currentBalance),
        ),
      });
    } catch (e) {
      getConfiguredLogger('TransactionSubscriber').error('transaction_subscriber.debt_notification_failed', e);
    }
  }

  private async sendReceipt(user: User, transaction: TransactionResponse, balance: number) {
    try {
      const type = TransactionSubscriber.checkOwnTransaction(transaction)
        ? NotificationTypes.TransactionNotificationSelf
        : NotificationTypes.TransactionNotificationChargedByOther;

      await Notifier.getInstance().notify({
        type,
        userId: user.id,
        params: new TransactionNotificationOptions(
          transaction,
          DineroTransformer.Instance.from(balance),
        ),
      });
    } catch (e) {
      // Expected when the user has no notification channel enabled.
      if (e instanceof NoNotificationChannelError) {
        return;
      }
      getConfiguredLogger('TransactionSubscriber').error('transaction_subscriber.receipt_failed', e);
    }
  }


  private static checkOwnTransaction(transaction: TransactionResponse): boolean {
    return  transaction.from.id === transaction.createdBy.id;
  }
}
