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

import { QueryFailedError } from 'typeorm';
import Config from '../config';

export const PERSISTENT_TEST_DATABASES = new Set(['mysql', 'mariadb']);

let sqliteTransactionTail: Promise<void> = Promise.resolve();

/**
 * Run a top-level database transaction after any earlier one passed here has
 * finished, when the database is SQLite.
 *
 * TypeORM serves every SQLite transaction on one shared connection. A
 * transaction that starts while another is open becomes a savepoint of it:
 * its commit only releases the savepoint, and a later rollback of the outer
 * transaction undoes its writes too. Other databases give each transaction
 * its own connection and run the work directly.
 *
 * Never call this from inside a transaction that also went through it: the
 * inner call would wait for the outer one and never start.
 * @param work - Starts and finishes the transaction.
 */
export async function withSqliteTransactionLock<T>(work: () => Promise<T>): Promise<T> {
  if (!Config.get().database.isSqlite) return work();

  const previous = sqliteTransactionTail;
  let release!: () => void;
  sqliteTransactionTail = new Promise<void>((resolve) => { release = resolve; });

  await previous;
  try {
    return await work();
  } finally {
    release();
  }
}

/**
 * Make every transaction on a SQLite connection take the write lock when it starts.
 *
 * TypeORM starts transactions with a plain `BEGIN`, which takes the write lock only at the first
 * write. If another process wrote after the transaction's first read, SQLite then fails with
 * "database is locked" right away and ignores the busy timeout. With `BEGIN IMMEDIATE` the
 * transaction waits for its turn instead.
 *
 * Pass this as `prepareDatabase` to the `better-sqlite3` data source.
 */
export function beginSqliteTransactionsImmediately(
  connection: { prepare: (query: string) => unknown },
): void {
  const prepare = connection.prepare.bind(connection);
  connection.prepare = (query) => prepare(query === 'BEGIN TRANSACTION' ? 'BEGIN IMMEDIATE TRANSACTION' : query);
}

/**
 * Whether a write failed because it would duplicate a unique index, on MariaDB or SQLite.
 */
export function isUniqueViolation(error: unknown): boolean {
  if (!(error instanceof QueryFailedError)) return false;
  const { driverError } = error;
  return typeof driverError === 'object' && driverError !== null && 'code' in driverError
    && (driverError.code === 'ER_DUP_ENTRY' || driverError.code === 'SQLITE_CONSTRAINT_UNIQUE');
}
