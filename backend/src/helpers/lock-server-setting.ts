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
 * This is the module page of the helpers/lock-server-setting.
 *
 * @module helpers
 */

import { EntityManager } from 'typeorm';
import Config from '../config';
import { ConfigurationError } from '../errors';
import ServerSetting, { ISettings } from '../entity/server-setting';
import { runInSerialTransaction } from '../database/with-manager';

/**
 * Take a write lock on the setting with the given key for the rest of the open transaction.
 *
 * Call this before any other read in the transaction: on MariaDB the REPEATABLE READ snapshot
 * starts at the first plain read, so reads made after the lock see what earlier lock holders
 * committed. SQLite has no row locks, so start the transaction with
 * {@link runInSerialTransaction} (as {@link runInTransactionWithLockedServerSetting} does) to
 * serialise it there instead.
 * @param manager - The manager of the open transaction.
 * @param key - The key of the setting to lock.
 * @throws ConfigurationError when the setting row does not exist.
 */
export async function lockServerSetting<K extends keyof ISettings>(
  manager: EntityManager, key: K,
): Promise<ServerSetting<K>> {
  const query = manager.createQueryBuilder(ServerSetting, 'setting')
    .where('setting.key = :key', { key });
  if (!Config.get().database.isSqlite) {
    query.setLock('pessimistic_write');
  }
  const setting = await query.getOne();
  if (!setting) {
    throw new ConfigurationError(`Server setting "${key}" is missing.`);
  }
  return setting as ServerSetting<K>;
}

/**
 * Joins the caller's transaction when `manager` belongs to one: the setting is then locked
 * inside it. Otherwise starts a serial transaction and locks the setting first.
 * @param manager - The manager of the caller's transaction, if any.
 * @param key - The key of the setting to lock.
 * @param work - The work to run with the transaction's manager and the locked setting.
 */
export async function runInTransactionWithLockedServerSetting<K extends keyof ISettings, T>(
  manager: EntityManager | undefined,
  key: K,
  work: (manager: EntityManager, setting: ServerSetting<K>) => Promise<T>,
): Promise<T> {
  return runInSerialTransaction(manager, async (m) => {
    const setting = await lockServerSetting(m, key);
    return work(m, setting);
  });
}
