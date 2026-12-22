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
 * This is the module page of the with-manager.
 *
 * @module internal/database
 */

import { EntityManager } from 'typeorm';
import { Logger } from 'log4js';
import { AppDataSource } from './app-data-source';
import { applyConfiguredLogLevel } from '../helpers/logging';
import { withSqliteTransactionLock } from '../helpers/database';

/**
 * Run `work` in a database transaction.
 *
 * If `manager` already belongs to an active transaction, `work` joins it, so
 * nested service calls commit or roll back together with their caller.
 * Otherwise a new transaction is started.
 * @param manager - The manager of the caller's transaction, if any.
 * @param work - The work to run with the transactional manager.
 */
export function runInTransaction<T>(
  manager: EntityManager | undefined,
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  if (manager?.queryRunner?.isTransactionActive) return work(manager);
  return (manager ?? AppDataSource.manager).transaction(work);
}

/**
 * Like {@link runInTransaction}, but a new transaction is serialised with
 * {@link withSqliteTransactionLock}. Use it for work that relies on row locks,
 * which SQLite does not have.
 * @param manager - The manager of the caller's transaction, if any.
 * @param work - The work to run with the transactional manager.
 */
export function runInSerialTransaction<T>(
  manager: EntityManager | undefined,
  work: (manager: EntityManager) => Promise<T>,
): Promise<T> {
  if (manager?.queryRunner?.isTransactionActive) return work(manager);
  return withSqliteTransactionLock(() => (manager ?? AppDataSource.manager).transaction(work));
}

export default abstract class WithManager {
  protected manager: EntityManager;

  public constructor(manager?: EntityManager) {
    this.manager = manager ?? AppDataSource.manager;
  }

  protected configureLogger(logger: Logger): void {
    applyConfiguredLogLevel(logger);
  }
}
