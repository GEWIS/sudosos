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
 * This is the module page of the helpers/lock-users.
 *
 * @module helpers
 */

import { EntityManager, EntityTarget, ObjectLiteral } from 'typeorm';
import { AppDataSource } from '../database/app-data-source';
import User from '../entity/user/user';
import Config from '../config';
import { withSqliteTransactionLock } from './database';

/**
 * Take a write lock on the given rows for the rest of the open transaction.
 *
 * Rows are locked one at a time in ascending id order, so two callers that lock
 * overlapping rows cannot deadlock. Call this before any other read in the
 * transaction: on MariaDB the REPEATABLE READ snapshot starts at the first plain
 * read, so reads made after the lock see what earlier lock holders committed.
 *
 * SQLite has no row locks; wrap the transaction in {@link withSqliteTransactionLock}
 * (as {@link runWithLockedUsers} does) to serialise it there instead.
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

/**
 * @param manager - The manager of the open transaction.
 * @param userIds - The users to lock.
 */
export async function lockUsers(manager: EntityManager, userIds: (number | undefined)[]): Promise<void> {
  await lockRows(manager, User, userIds);
}

/**
 * Run work in a new database transaction that first locks the given users' rows.
 * Use it for check-then-write money paths, such as checking a balance before
 * charging it, so concurrent requests for the same user run one after another.
 *
 * Never call it from inside another transaction: on SQLite it waits for every
 * earlier transaction started through {@link withSqliteTransactionLock}.
 * @param userIds - The users whose rows to lock.
 * @param work - The work to run with the transaction's manager.
 */
export async function runWithLockedUsers<T>(
  userIds: (number | undefined)[],
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  return withSqliteTransactionLock(() => AppDataSource.manager.transaction(async (manager) => {
    await lockUsers(manager, userIds);
    return work(manager);
  }));
}

/**
 * Like {@link runWithLockedUsers}, but joins the caller's transaction when
 * `manager` belongs to one: the users are then locked inside it.
 * @param manager - The manager of the caller's transaction, if any.
 * @param userIds - The users whose rows to lock.
 * @param work - The work to run with the transaction's manager.
 */
export async function runInTransactionWithLockedUsers<T>(
  manager: EntityManager | undefined,
  userIds: (number | undefined)[],
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  if (!manager?.queryRunner?.isTransactionActive) return runWithLockedUsers(userIds, work);
  await lockUsers(manager, userIds);
  return work(manager);
}
