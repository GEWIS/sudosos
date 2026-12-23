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
 * @module helpers
 */

import { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import User from '../entity/user/user';
import Config from '../config';
import { runInSerialTransaction } from '../database/with-manager';

/**
 * Take a write lock on the given rows for the rest of the open transaction.
 *
 * Rows are locked one at a time in ascending id order, so two callers that lock
 * overlapping rows cannot deadlock. Call this before any other read in the
 * transaction: on MariaDB the REPEATABLE READ snapshot starts at the first plain
 * read, so reads made after the lock see what earlier lock holders committed.
 *
 * SQLite has no row locks; start the transaction with
 * {@link internal/database!runInSerialTransaction | runInSerialTransaction}
 * (as {@link runInTransactionWithLockedUsers} does) to serialise it there instead.
 * @param manager - The manager of the open transaction.
 * @param entity - The entity whose rows to lock.
 * @param ids - The rows to lock. Duplicates and undefined ids are ignored.
 */
export async function lockRows(
  manager: EntityManager, entity: EntityTarget<ObjectLiteral>, ids: (number | undefined)[],
): Promise<void> {
  if (Config.get().database.isSqlite) return;
  const sorted = [...new Set(ids.filter((id): id is number => id != null))].sort((a, b) => a - b);
  for (const id of sorted) {
    await manager.createQueryBuilder(entity, 'locked')
      .setLock('pessimistic_write')
      .where('locked.id = :id', { id })
      .getOne();
  }
}

export async function lockUsers(manager: EntityManager, userIds: (number | undefined)[]): Promise<void> {
  await lockRows(manager, User, userIds);
}

/**
 * Run work in a transaction that first locks the given users' rows.
 * Use it for check-then-write money paths, such as checking a balance before
 * charging it, so concurrent requests for the same user run one after another.
 *
 * Joins the caller's transaction when `manager` belongs to one, and starts a new
 * one otherwise. Inside a transaction, always pass its manager: on SQLite a new
 * transaction waits for every earlier one started through
 * {@link internal/database!runInSerialTransaction | runInSerialTransaction}.
 * @param manager - The manager of the caller's transaction, if any.
 * @param userIds - The users whose rows to lock.
 * @param work - The work to run with the transaction's manager.
 */
export async function runInTransactionWithLockedUsers<T>(
  manager: EntityManager | undefined,
  userIds: (number | undefined)[],
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  return runInSerialTransaction(manager, async (m) => {
    await lockUsers(m, userIds);
    return work(m);
  });
}

/**
 * Run work in a new database transaction that first locks the given users' rows.
 * Use it for check-then-write money paths, such as checking a balance before
 * charging it, so concurrent requests for the same user run one after another.
 *
 * Never call it from inside another transaction: on SQLite it waits for every
 * earlier transaction started through
 * {@link internal/database!runInSerialTransaction | runInSerialTransaction}. Services
 * use {@link runInTransactionWithLockedUsers}, which joins the caller's transaction.
 * @param userIds - The users whose rows to lock.
 * @param work - The work to run with the transaction's manager.
 */
export async function runWithLockedUsers<T>(
  userIds: (number | undefined)[],
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  return runInTransactionWithLockedUsers(undefined, userIds, work);
}
