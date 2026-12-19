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
 * Builds and reads the `balance_period` table.
 *
 * The table holds exactly the ledger events with `createdAt < closedUntil` and an id up to the
 * watermarks in `balance_period_state`. A read adds the events after `closedUntil` and the
 * backdated events above the watermarks from the ledger, so it is exact however old the table
 * is, and it never writes.
 *
 * Period boundaries are the naive datetime strings the database stores, so no time zone or DST
 * conversion touches them.
 *
 * @module balance
 */

import { EntityManager, QueryFailedError } from 'typeorm';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import { toMySQLString } from '../helpers/timestamps';
import Config from '../config';

type Grain = 'M' | 'D';

interface Sql {
  sql: string;
  params: (string | number)[];
}

interface Watermarks {
  builtRowId: number;
  builtTransferId: number;
}

interface LedgerRange {
  /** Inclusive lower bound on `createdAt`. */
  from: string;
  /** Exclusive upper bound on `createdAt`. */
  before?: string;
  /** Inclusive upper bound on `createdAt`. */
  until?: string;
  ids?: number[];
  /** Only events up to (`built`) or above (`late`) the watermarks. */
  watermark?: 'built' | 'late';
}

const BEFORE_LEDGER = '0000-01-01 00:00:00';

/** A day closes this long after it ended, so that inserts still in flight have committed. */
const CLOSE_LAG_MS = 60 * 60 * 1000;

const ROW_VALUE = 'str.amount * pr.priceInclVat';
const TRANSACTION_ROWS = 'FROM `transaction` t '
  + 'INNER JOIN sub_transaction st ON st.transactionId = t.id '
  + 'INNER JOIN sub_transaction_row str ON str.subTransactionId = st.id '
  + 'INNER JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision';

function floor(grain: Grain, datetime: string): string {
  return grain === 'M' ? `${datetime.slice(0, 7)}-01 00:00:00` : `${datetime.slice(0, 10)} 00:00:00`;
}

function floorSql(grain: Grain, column: string): string {
  const format = grain === 'M' ? '%Y-%m-01 00:00:00' : '%Y-%m-%d 00:00:00';
  return Config.get().database.isSqlite ? `strftime('${format}', ${column})` : `DATE_FORMAT(${column}, '${format}')`;
}

function nextPeriod(grain: Grain, datetime: string): string {
  const date = new Date(`${floor(grain, datetime).replace(' ', 'T')}Z`);
  if (grain === 'M') date.setUTCMonth(date.getUTCMonth() + 1);
  else date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 19).replace('T', ' ');
}

function min(a: string, b: string): string {
  return a < b ? a : b;
}

function max(a: string, b: string): string {
  return a > b ? a : b;
}

// A balance query repeats this list in ten branches. Bind it as one value on SQLite
// so large batches of users stay below the limit of 32766 parameters per statement.
function userFilter(ids?: number[]) {
  const json = ids?.length > 1 && Config.get().database.isSqlite;
  const list = json ? 'SELECT value FROM json_each(?)' : ids?.map(() => '?').join(',');
  return {
    where: (column: string) => ids ? `${column} IN (${list}) AND ` : '',
    params: json ? [JSON.stringify(ids)] : ids ?? [],
  };
}

/** Balance changes in the ledger as rows (userId, day, net, transactionId, transferId). */
function ledgerSql({ from, before, until, ids, watermark }: LedgerRange): Sql {
  const users = userFilter(ids);
  const range = (table: string, rowId: string, builtId: string) => `${table}.createdAt >= ?`
    + (before ? ` AND ${table}.createdAt < ?` : '')
    + (until ? ` AND ${table}.createdAt <= ?` : '')
    + (watermark ? ` AND ${rowId} ${watermark === 'built' ? '<=' : '>'} (SELECT ${builtId} FROM balance_period_state WHERE id = 1)` : '');
  const transactionRange = range('t', 'str.id', 'builtRowId');
  const transferRange = range('tr', 'tr.id', 'builtTransferId');
  const day = floorSql('D', 't.createdAt');

  const transactionSide = (user: string, sign: string) => `SELECT ${user} AS userId, ${day} AS day, `
    + `${sign}SUM(${ROW_VALUE}) AS net, MAX(t.id) AS transactionId, NULL AS transferId ${TRANSACTION_ROWS} `
    + `WHERE ${users.where(user)}${transactionRange} GROUP BY ${user}, day`;
  // Without a user filter, one pass over the rows serves both the buyers and the sellers.
  const bothSides = 'SELECT CASE WHEN side.seller = 1 THEN a.toId ELSE a.fromId END AS userId, a.day AS day, '
    + 'CASE WHEN side.seller = 1 THEN a.net ELSE -a.net END AS net, a.transactionId AS transactionId, NULL AS transferId '
    + `FROM (SELECT t.fromId AS fromId, st.toId AS toId, ${day} AS day, SUM(${ROW_VALUE}) AS net, MAX(t.id) AS transactionId `
    + `${TRANSACTION_ROWS} WHERE ${transactionRange} GROUP BY t.fromId, st.toId, day) a `
    + 'CROSS JOIN (SELECT 0 AS seller UNION ALL SELECT 1) side';
  const transferSide = (user: string, sign: string) => `SELECT ${user} AS userId, ${floorSql('D', 'tr.createdAt')} AS day, `
    + `${sign}SUM(tr.amountInclVat) AS net, NULL AS transactionId, MAX(tr.id) AS transferId FROM transfer tr `
    + `WHERE ${users.where(user)}${user} IS NOT NULL AND ${transferRange} GROUP BY ${user}, day`;

  const branches = [
    ...(ids ? [transactionSide('t.fromId', '-'), transactionSide('st.toId', '')] : [bothSides]),
    transferSide('tr.fromId', '-'),
    transferSide('tr.toId', ''),
  ];
  const branchParams = [...users.params, from, ...(before ? [before] : []), ...(until ? [until] : [])];
  return { sql: branches.join(' UNION ALL '), params: branches.flatMap(() => branchParams) };
}

export default class BalancePeriodService extends WithManager {
  /**
   * Query for the balance of every user with ledger events, as rows
   * (userId, amount, lastTransactionId, lastTransferId).
   * @param date - only count events up to and including this date.
   * @param ids - only these users.
   */
  public async getBalancesSql(date?: Date, ids?: number[]): Promise<Sql> {
    if (ids?.length === 0) {
      return {
        sql: 'SELECT 0 AS userId, 0 AS amount, NULL AS lastTransactionId, NULL AS lastTransferId WHERE 1 = 0',
        params: [],
      };
    }
    const until = date && toMySQLString(date);
    const closedUntil = await this.getClosedUntil(this.manager) ?? BEFORE_LEDGER;
    const end = until ? min(until, closedUntil) : closedUntil;
    const month = floor('M', end);
    const day = floor('D', end);

    const users = userFilter(ids);
    const periods = (grain: Grain, from: string, before: string): Sql => ({
      sql: 'SELECT userId, net, lastTransactionId AS transactionId, lastTransferId AS transferId FROM balance_period '
        + `WHERE ${users.where('userId')}grain = ? AND periodStart >= ? AND periodStart < ?`,
      params: [...users.params, grain, from, before],
    });
    const ledger = (range: LedgerRange): Sql => {
      const { sql, params } = ledgerSql({ ...range, ids });
      return { sql: `SELECT userId, net, transactionId, transferId FROM (${sql}) ledger`, params };
    };
    const parts = [
      periods('M', BEFORE_LEDGER, month),
      periods('D', month, day),
      ledger({ from: BEFORE_LEDGER, before: day, watermark: 'late' }),
      ledger({ from: day, until }),
    ];
    return {
      sql: 'SELECT userId, SUM(net) AS amount, MAX(transactionId) AS lastTransactionId, MAX(transferId) AS lastTransferId '
        + `FROM (${parts.map((p) => p.sql).join(' UNION ALL ')}) parts GROUP BY userId`,
      params: parts.flatMap((p) => p.params),
    };
  }

  /** Close the days that have ended and add the backdated events to the periods they belong to. */
  public async update(): Promise<void> {
    const limits = await this.watermarks();
    await runInSerialTransaction(this.manager, (manager) => this.build(manager, limits));
  }

  /** Rebuild all periods from the ledger. */
  public async rebuildAll(): Promise<void> {
    const limits = await this.watermarks();
    await runInSerialTransaction(this.manager, (manager) => this.buildAll(manager, limits));
  }

  /**
   * Rebuild all periods without opening a database transaction, for a migration: MariaDB commits
   * implicitly on DDL, after which a nested transaction has no savepoint to release.
   */
  public async buildAll(manager: EntityManager, limits?: Watermarks): Promise<void> {
    await this.getClosedUntil(manager, true);
    await manager.query('DELETE FROM balance_period');
    await manager.query('DELETE FROM balance_period_state');
    await this.build(manager, limits);
  }

  /**
   * Rebuild the periods of some users after transactions or transfers were changed or deleted.
   * @param ids - the users to rebuild.
   * @param at - `createdAt` of the changed event; without it, the whole history is rebuilt.
   */
  public async rebuild(ids: number[], at?: Date): Promise<void> {
    if (ids.length === 0) return;
    await runInSerialTransaction(this.manager, async (manager) => {
      const closedUntil = await this.getClosedUntil(manager, true);
      if (!closedUntil) return;
      const from = at ? floor('D', toMySQLString(at)) : BEFORE_LEDGER;
      const before = at ? min(nextPeriod('D', from), closedUntil) : closedUntil;
      await this.buildRange(manager, from, before, closedUntil, ids);
    });
  }

  private async getClosedUntil(manager: EntityManager, lock = false): Promise<string | undefined> {
    const forUpdate = lock && !Config.get().database.isSqlite ? ' FOR UPDATE' : '';
    const [state] = await manager.query(`SELECT closedUntil FROM balance_period_state WHERE id = 1${forUpdate}`);
    return state?.closedUntil;
  }

  /**
   * InnoDB assigns ids before commit. A plain MAX can skip a lower id forever if a later
   * insert commits first. Count the new rows under a shared lock so the database has to
   * visit every id. Release the range locks before the potentially long period rebuild.
   */
  private async watermarks(): Promise<Watermarks | undefined> {
    if (Config.get().database.isSqlite) return undefined;
    const [previous] = await this.manager.query('SELECT builtRowId, builtTransferId FROM balance_period_state WHERE id = 1');
    // A caller's existing snapshot may not see rows that a locking read would include.
    // Only advance the cutoffs when the build can start with a fresh snapshot.
    if (this.manager.queryRunner?.isTransactionActive) return previous ?? { builtRowId: 0, builtTransferId: 0 };

    return runInTransaction(this.manager, async (manager) => {
      const highest = async (table: 'sub_transaction_row' | 'transfer', since = 0): Promise<number> => {
        const lock = Config.get().database.connection === 'mariadb' ? 'LOCK IN SHARE MODE NOWAIT' : 'FOR SHARE NOWAIT';
        try {
          const [row] = await manager.query(
            `SELECT COUNT(*), MAX(id) AS highest FROM ${table} FORCE INDEX (PRIMARY) WHERE id > ? ${lock}`, [since],
          );
          return row.highest ?? since;
        } catch (error) {
          // A locked range stays on the live read path until the next refresh.
          if (error instanceof QueryFailedError && 'code' in error.driverError
            && ['ER_LOCK_WAIT_TIMEOUT', 'ER_LOCK_NOWAIT'].includes(String(error.driverError.code))) return since;
          throw error;
        }
      };
      const builtRowId = await highest('sub_transaction_row', previous?.builtRowId);
      const builtTransferId = await highest('transfer', previous?.builtTransferId);
      return { builtRowId, builtTransferId };
    });
  }

  private async build(manager: EntityManager, limits?: Watermarks): Promise<void> {
    const closedUntil = await this.getClosedUntil(manager, true);
    const target = max(closedUntil ?? BEFORE_LEDGER, floor('D', toMySQLString(new Date(Date.now() - CLOSE_LAG_MS))));
    // SQLite serializes writers and migrations run offline.
    const highest = limits ?? (await manager.query('SELECT (SELECT COALESCE(MAX(id), 0) FROM sub_transaction_row) AS builtRowId, '
      + '(SELECT COALESCE(MAX(id), 0) FROM transfer) AS builtTransferId'))[0];
    const late = closedUntil ? await this.getLateEvents(manager, closedUntil, highest) : [];

    if (!closedUntil) {
      await manager.query('INSERT INTO balance_period_state (id, closedUntil, builtRowId, builtTransferId) VALUES (1, ?, ?, ?)',
        [target, highest.builtRowId, highest.builtTransferId]);
    } else {
      // Another refresh may have finished between the short range scan and the state lock.
      const greatest = Config.get().database.isSqlite ? 'MAX' : 'GREATEST';
      await manager.query(`UPDATE balance_period_state SET closedUntil = ?, builtRowId = ${greatest}(builtRowId, ?), `
        + `builtTransferId = ${greatest}(builtTransferId, ?) WHERE id = 1`, [target, highest.builtRowId, highest.builtTransferId]);
    }

    if (late.length > 0) {
      const ids = new Set(late.flatMap((event) => [event.fromId, event.toId]).filter((id): id is number => id !== null));
      if (ids.size > 0) {
        const days = late.map((event) => event.day);
        await this.buildRange(manager, days.reduce(min), nextPeriod('D', days.reduce(max)), target, [...ids]);
      }
    }
    await this.buildRange(manager, closedUntil ?? BEFORE_LEDGER, target, target);
  }

  /** Events above the watermarks that belong to a closed day. */
  private async getLateEvents(manager: EntityManager, closedUntil: string, highest: Watermarks)
  : Promise<{ fromId: number | null, toId: number | null, day: string }[]> {
    return manager.query(`SELECT DISTINCT t.fromId AS fromId, st.toId AS toId, ${floorSql('D', 't.createdAt')} AS day ${TRANSACTION_ROWS} `
      + 'WHERE str.id > (SELECT builtRowId FROM balance_period_state WHERE id = 1) AND str.id <= ? AND t.createdAt < ? '
      + `UNION SELECT tr.fromId, tr.toId, ${floorSql('D', 'tr.createdAt')} FROM transfer tr `
      + 'WHERE tr.id > (SELECT builtTransferId FROM balance_period_state WHERE id = 1) AND tr.id <= ? AND tr.createdAt < ?',
    [highest.builtRowId, closedUntil, highest.builtTransferId, closedUntil]);
  }

  /** Replace the day rows in [from, before) and the rows of the closed months they belong to. */
  private async buildRange(manager: EntityManager, from: string, before: string, closedUntil: string, ids?: number[]): Promise<void> {
    if (from >= before) return;
    await this.deletePeriods(manager, 'D', from, before, ids);
    let firstDay = from;
    if (from === BEFORE_LEDGER) {
      const [first] = await manager.query(`SELECT ${floorSql('D', '(SELECT MIN(createdAt) FROM `transaction`)')} AS transactionDay, `
        + `${floorSql('D', '(SELECT MIN(createdAt) FROM transfer)')} AS transferDay`);
      firstDay = [first.transactionDay, first.transferDay].filter((day) => day !== null).reduce(min, before);
    }
    // One month per statement bounds the temporary tables of a full build.
    for (let start = firstDay; start < before; start = nextPeriod('M', start)) {
      const { sql, params } = ledgerSql({ from: start, before: min(nextPeriod('M', start), before), ids, watermark: 'built' });
      await manager.query('INSERT INTO balance_period (grain, userId, periodStart, net, lastTransactionId, lastTransferId) '
        + `SELECT 'D', userId, day, SUM(net), MAX(transactionId), MAX(transferId) FROM (${sql}) ledger GROUP BY userId, day`, params);
    }

    const firstMonth = floor('M', from);
    const lastMonthEnd = before === floor('M', before) ? before : nextPeriod('M', before);
    const monthsBefore = min(lastMonthEnd, floor('M', closedUntil));
    if (firstMonth < monthsBefore) {
      const users = userFilter(ids);
      await this.deletePeriods(manager, 'M', firstMonth, monthsBefore, ids);
      await manager.query('INSERT INTO balance_period (grain, userId, periodStart, net, lastTransactionId, lastTransferId) '
        + `SELECT 'M', userId, ${floorSql('M', 'periodStart')} AS month, SUM(net), MAX(lastTransactionId), MAX(lastTransferId) `
        + `FROM balance_period WHERE ${users.where('userId')}grain = 'D' AND periodStart >= ? AND periodStart < ? GROUP BY userId, month`,
      [...users.params, firstMonth, monthsBefore]);
    }
  }

  private async deletePeriods(manager: EntityManager, grain: Grain, from: string, before: string, ids?: number[]): Promise<void> {
    const users = userFilter(ids);
    await manager.query(`DELETE FROM balance_period WHERE ${users.where('userId')}grain = ? AND periodStart >= ? AND periodStart < ?`,
      [...users.params, grain, from, before]);
  }
}
