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
 * Candidate c: a narrow money ledger plus monthly per-user checkpoints.
 *
 * - `balance_entry` holds one signed row per party per event: buyer debit per transaction,
 *   seller credit per (transaction, seller), transfer debit and transfer credit. It is clustered
 *   on (userId, createdAt, kind, srcId), so one user's balance at any instant is a single
 *   primary-key range SUM.
 * - `balance_checkpoint` holds, per complete month boundary B and per user with any entry
 *   <= B, the exact sum and the max transaction / transfer id of that user's entries <= B.
 *   A balance at T is checkpoint(max complete B <= T) + entries in (B, T].
 * - Database triggers on transaction, sub_transaction, sub_transaction_row and transfer keep
 *   the ledger exact by recomputing the touched transaction / transfer from the source rows.
 *   A change at or before an existing boundary marks the user in `balance_checkpoint_dirty`;
 *   reads skip a dirty user's checkpoint (summing the raw ledger instead) until it is rebuilt.
 *
 * See NOTES.md in this directory for the design and the write-path requirements.
 */
import { DataSource, EntityManager, QueryRunner } from 'typeorm';
import BalanceService, { GetBalanceParameters, UpdateBalanceParameters } from '../../../../src/service/balance-service';
import BalanceResponse from '../../../../src/controller/response/balance-response';
import { PaginationParameters, defaultPagination } from '../../../../src/helpers/pagination';
import { UserType } from '../../../../src/entity/user/user';
import DineroTransformer from '../../../../src/entity/transformer/dinero-transformer';
import { toMySQLString } from '../../../../src/helpers/timestamps';
import Config from '../../../../src/config';

const LEDGER_VERSION = '3';
const MIN_TS = '0001-01-01 00:00:00';
const MAX_TS = '9999-12-31 23:59:59.999999';
const LOCK_NAME = 'sudosos_balance_checkpoint';
/** A month boundary is only materialised once it is this far in the past. */
const BOUNDARY_GRACE_MS = 60 * 60 * 1000;

type Query = (sql: string, params?: any[]) => Promise<any>;

interface Dialect {
  sqlite: boolean;
  /** Render a datetime expression as a 'YYYY-MM-DD HH:MM:SS[.ffffff]' string. */
  str: (expr: string) => string;
  insertIgnore: string;
}

function dialectFor(sqlite: boolean): Dialect {
  return {
    sqlite,
    str: (expr) => (sqlite ? expr : `CAST(${expr} AS CHAR)`),
    insertIgnore: sqlite ? 'INSERT OR IGNORE' : 'INSERT IGNORE',
  };
}

const ENTRY_ID_COLUMNS = 'CASE WHEN e.kind < 2 THEN e.srcId END AS ltx, CASE WHEN e.kind >= 2 THEN e.srcId END AS ltf';

// ---------------------------------------------------------------------------------------------
// DDL, triggers and backfill
// ---------------------------------------------------------------------------------------------

function ddl(d: Dialect): string[] {
  if (d.sqlite) {
    return [
      'CREATE TABLE IF NOT EXISTS balance_entry (userId integer NOT NULL, createdAt datetime NOT NULL, '
        + 'kind integer NOT NULL, srcId integer NOT NULL, amount bigint NOT NULL, '
        + 'PRIMARY KEY (userId, createdAt, kind, srcId)) WITHOUT ROWID',
      'CREATE INDEX IF NOT EXISTS IDX_balance_entry_time ON balance_entry (createdAt, amount)',
      'CREATE INDEX IF NOT EXISTS IDX_balance_entry_src ON balance_entry (srcId, kind)',
      'CREATE TABLE IF NOT EXISTS balance_checkpoint_boundary (at datetime NOT NULL PRIMARY KEY, complete integer NOT NULL DEFAULT 0)',
      'CREATE TABLE IF NOT EXISTS balance_checkpoint (at datetime NOT NULL, userId integer NOT NULL, amount bigint NOT NULL, '
        + 'lastTransactionId integer NULL, lastTransferId integer NULL, PRIMARY KEY (at, userId)) WITHOUT ROWID',
      'CREATE TABLE IF NOT EXISTS balance_checkpoint_dirty (userId integer NOT NULL PRIMARY KEY, minAt datetime NOT NULL, ver integer NOT NULL)',
      'CREATE TABLE IF NOT EXISTS balance_ledger_meta (name varchar(32) NOT NULL PRIMARY KEY, value varchar(64) NOT NULL)',
    ];
  }
  return [
    'CREATE TABLE IF NOT EXISTS balance_entry (userId int NOT NULL, createdAt datetime(6) NOT NULL, '
      + 'kind tinyint NOT NULL, srcId int NOT NULL, amount bigint NOT NULL, '
      + 'PRIMARY KEY (userId, createdAt, kind, srcId), KEY IDX_balance_entry_time (createdAt, amount), '
      + 'KEY IDX_balance_entry_src (srcId, kind)) ENGINE=InnoDB',
    'CREATE TABLE IF NOT EXISTS balance_checkpoint_boundary (at datetime(6) NOT NULL PRIMARY KEY, complete tinyint NOT NULL DEFAULT 0) ENGINE=InnoDB',
    'CREATE TABLE IF NOT EXISTS balance_checkpoint (at datetime(6) NOT NULL, userId int NOT NULL, amount bigint NOT NULL, '
      + 'lastTransactionId int NULL, lastTransferId int NULL, PRIMARY KEY (at, userId)) ENGINE=InnoDB',
    'CREATE TABLE IF NOT EXISTS balance_checkpoint_dirty (userId int NOT NULL PRIMARY KEY, minAt datetime(6) NOT NULL, ver int NOT NULL) ENGINE=InnoDB',
    'CREATE TABLE IF NOT EXISTS balance_ledger_meta (name varchar(32) NOT NULL PRIMARY KEY, value varchar(64) NOT NULL) ENGINE=InnoDB',
  ];
}

const DROP_TABLES = ['balance_entry', 'balance_checkpoint', 'balance_checkpoint_boundary', 'balance_checkpoint_dirty'];

/** Mark every user owning an entry of `kinds` for source `id` at or before the newest boundary. */
function markDirty(d: Dialect, kinds: string, id: string): string {
  const select = 'INSERT INTO balance_checkpoint_dirty (userId, minAt, ver) '
    + 'SELECT userId, MIN(createdAt), 1 FROM balance_entry '
    + `WHERE srcId = ${id} AND kind IN (${kinds}) `
    + 'AND createdAt <= (SELECT MAX(at) FROM balance_checkpoint_boundary) GROUP BY userId ';
  return d.sqlite
    ? `${select}ON CONFLICT(userId) DO UPDATE SET minAt = MIN(minAt, excluded.minAt), ver = ver + 1`
    : `${select}ON DUPLICATE KEY UPDATE minAt = LEAST(minAt, VALUES(minAt)), ver = ver + 1`;
}

const TX_ROWS = 'FROM `transaction` t '
  + 'INNER JOIN sub_transaction st ON st.transactionId = t.id '
  + 'INNER JOIN sub_transaction_row r ON r.subTransactionId = st.id '
  + 'INNER JOIN product_revision pr ON pr.productId = r.productProductId AND pr.revision = r.productRevision ';

/** Statements that make the ledger entries of transaction `id` equal to its source rows. */
function syncTransaction(d: Dialect, id: string): string[] {
  return [
    markDirty(d, '0, 1', id),
    `DELETE FROM balance_entry WHERE srcId = ${id} AND kind IN (0, 1)`,
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + `SELECT t.fromId, t.createdAt, 0, t.id, -SUM(r.amount * pr.priceInclVat) ${TX_ROWS}`
      + `WHERE t.id = ${id} GROUP BY t.id, t.fromId, t.createdAt`,
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + `SELECT st.toId, t.createdAt, 1, t.id, SUM(r.amount * pr.priceInclVat) ${TX_ROWS}`
      + `WHERE t.id = ${id} GROUP BY t.id, t.createdAt, st.toId`,
    markDirty(d, '0, 1', id),
  ];
}

/** Statements that make the ledger entries of transfer `id` equal to its source row. */
function syncTransfer(d: Dialect, id: string): string[] {
  return [
    markDirty(d, '2, 3', id),
    `DELETE FROM balance_entry WHERE srcId = ${id} AND kind IN (2, 3)`,
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + `SELECT fromId, createdAt, 2, id, -amountInclVat FROM transfer WHERE id = ${id} AND fromId IS NOT NULL`,
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + `SELECT toId, createdAt, 3, id, amountInclVat FROM transfer WHERE id = ${id} AND toId IS NOT NULL`,
    markDirty(d, '2, 3', id),
  ];
}

interface TriggerDef {
  name: string;
  timing: 'INSERT' | 'UPDATE' | 'DELETE';
  table: string;
  /** Only run when this holds (UPDATE triggers). Written with `<>`; NULL-safe columns use `{ne:a,b}`. */
  when?: string;
  body: string[];
}

function triggers(d: Dialect): TriggerDef[] {
  const ne = (a: string, b: string) => (d.sqlite ? `${a} IS NOT ${b}` : `NOT (${a} <=> ${b})`);
  const txOfRow = (ref: 'NEW' | 'OLD') => `(SELECT transactionId FROM sub_transaction WHERE id = ${ref}.subTransactionId)`;
  return [
    { name: 'trg_balance_str_ai', timing: 'INSERT', table: 'sub_transaction_row', body: syncTransaction(d, txOfRow('NEW')) },
    { name: 'trg_balance_str_ad', timing: 'DELETE', table: 'sub_transaction_row', body: syncTransaction(d, txOfRow('OLD')) },
    {
      name: 'trg_balance_str_au',
      timing: 'UPDATE',
      table: 'sub_transaction_row',
      when: 'OLD.amount <> NEW.amount OR OLD.productProductId <> NEW.productProductId '
        + 'OR OLD.productRevision <> NEW.productRevision OR OLD.subTransactionId <> NEW.subTransactionId',
      body: [...syncTransaction(d, txOfRow('OLD')), ...syncTransaction(d, txOfRow('NEW'))],
    },
    { name: 'trg_balance_st_ad', timing: 'DELETE', table: 'sub_transaction', body: syncTransaction(d, 'OLD.transactionId') },
    {
      name: 'trg_balance_st_au',
      timing: 'UPDATE',
      table: 'sub_transaction',
      when: 'OLD.toId <> NEW.toId OR OLD.transactionId <> NEW.transactionId',
      body: [...syncTransaction(d, 'OLD.transactionId'), ...syncTransaction(d, 'NEW.transactionId')],
    },
    { name: 'trg_balance_t_ad', timing: 'DELETE', table: 'transaction', body: syncTransaction(d, 'OLD.id') },
    {
      name: 'trg_balance_t_au',
      timing: 'UPDATE',
      table: 'transaction',
      when: 'OLD.fromId <> NEW.fromId OR OLD.createdAt <> NEW.createdAt OR OLD.id <> NEW.id',
      body: [...syncTransaction(d, 'OLD.id'), ...syncTransaction(d, 'NEW.id')],
    },
    { name: 'trg_balance_tf_ai', timing: 'INSERT', table: 'transfer', body: syncTransfer(d, 'NEW.id') },
    { name: 'trg_balance_tf_ad', timing: 'DELETE', table: 'transfer', body: syncTransfer(d, 'OLD.id') },
    {
      name: 'trg_balance_tf_au',
      timing: 'UPDATE',
      table: 'transfer',
      when: `${ne('OLD.fromId', 'NEW.fromId')} OR ${ne('OLD.toId', 'NEW.toId')} `
        + 'OR OLD.amountInclVat <> NEW.amountInclVat OR OLD.createdAt <> NEW.createdAt OR OLD.id <> NEW.id',
      body: [...syncTransfer(d, 'OLD.id'), ...syncTransfer(d, 'NEW.id')],
    },
  ];
}

function createTriggerSql(d: Dialect, t: TriggerDef): string {
  const stmts = t.body.map((s) => `${s};`).join(' ');
  if (d.sqlite) {
    return `CREATE TRIGGER ${t.name} AFTER ${t.timing} ON \`${t.table}\` FOR EACH ROW `
      + `${t.when ? `WHEN (${t.when}) ` : ''}BEGIN ${stmts} END`;
  }
  const inner = t.when ? `IF ${t.when} THEN ${stmts} END IF;` : stmts;
  return `CREATE TRIGGER ${t.name} AFTER ${t.timing} ON \`${t.table}\` FOR EACH ROW BEGIN ${inner} END`;
}

/** Bulk statements that fill an empty ledger from the source tables (the migration). */
function backfillSql(): string[] {
  return [
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + 'SELECT t.fromId, t.createdAt, 0, t.id, -s.total FROM ( '
      + 'SELECT st.transactionId AS tid, SUM(r.amount * pr.priceInclVat) AS total FROM sub_transaction st '
      + 'INNER JOIN sub_transaction_row r ON r.subTransactionId = st.id '
      + 'INNER JOIN product_revision pr ON pr.productId = r.productProductId AND pr.revision = r.productRevision '
      + 'GROUP BY st.transactionId) s INNER JOIN `transaction` t ON t.id = s.tid',
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + `SELECT st.toId, t.createdAt, 1, t.id, SUM(r.amount * pr.priceInclVat) ${TX_ROWS}`
      + 'GROUP BY t.id, t.createdAt, st.toId',
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + 'SELECT fromId, createdAt, 2, id, -amountInclVat FROM transfer WHERE fromId IS NOT NULL',
    'INSERT INTO balance_entry (userId, createdAt, kind, srcId, amount) '
      + 'SELECT toId, createdAt, 3, id, amountInclVat FROM transfer WHERE toId IS NOT NULL',
  ];
}

// ---------------------------------------------------------------------------------------------
// Checkpoint maintenance
// ---------------------------------------------------------------------------------------------

function monthStart(s: string): string {
  return `${s.slice(0, 7)}-01 00:00:00`;
}

function nextMonth(s: string): string {
  let y = Number(s.slice(0, 4));
  let m = Number(s.slice(5, 7)) + 1;
  if (m > 12) { m = 1; y += 1; }
  return `${String(y).padStart(4, '0')}-${String(m).padStart(2, '0')}-01 00:00:00`;
}

/** Fill (or refill) the checkpoint rows of boundary `at` for all users from the previous boundary. */
async function fillBoundary(q: Query, d: Dialect, prev: string, at: string) {
  await q(`${d.insertIgnore} INTO balance_checkpoint_boundary (at, complete) VALUES (?, 0)`, [at]);
  await q('REPLACE INTO balance_checkpoint (at, userId, amount, lastTransactionId, lastTransferId) '
    + 'SELECT ?, m.userId, SUM(m.amount), MAX(m.ltx), MAX(m.ltf) FROM ( '
    + 'SELECT c.userId, c.amount, c.lastTransactionId AS ltx, c.lastTransferId AS ltf FROM balance_checkpoint c WHERE c.at = ? '
    + `UNION ALL SELECT e.userId, e.amount, ${ENTRY_ID_COLUMNS} FROM balance_entry e WHERE e.createdAt > ? AND e.createdAt <= ? `
    + ') m GROUP BY m.userId', [at, prev, prev, at]);
  await q('UPDATE balance_checkpoint_boundary SET complete = 1 WHERE at = ?', [at]);
}

/** Recompute one user's checkpoints at every boundary >= minAt. */
async function rebuildUser(q: Query, d: Dialect, userId: number, minAt: string) {
  const rows: { at: string }[] = await q(`SELECT ${d.str('at')} AS at FROM balance_checkpoint_boundary ORDER BY at`);
  let prev = MIN_TS;
  for (const { at } of rows) {
    if (at < minAt) { prev = at; continue; }
    // eslint-disable-next-line no-await-in-loop
    await q('REPLACE INTO balance_checkpoint (at, userId, amount, lastTransactionId, lastTransferId) '
      + 'SELECT ?, ?, COALESCE(SUM(m.amount), 0), MAX(m.ltx), MAX(m.ltf) FROM ( '
      + 'SELECT c.amount, c.lastTransactionId AS ltx, c.lastTransferId AS ltf FROM balance_checkpoint c WHERE c.at = ? AND c.userId = ? '
      + `UNION ALL SELECT e.amount, ${ENTRY_ID_COLUMNS} FROM balance_entry e `
      + 'WHERE e.userId = ? AND e.createdAt > ? AND e.createdAt <= ? ) m',
    [at, userId, prev, userId, userId, prev, at]);
    prev = at;
  }
}

/**
 * Materialise missing month boundaries and rebuild dirty users. Never needed for correctness
 * (reads fall back to the raw ledger), only for speed. Serialised with a named lock on MariaDB.
 */
async function maintain(q: Query, d: Dialect, now: Date = new Date()) {
  const [state] = await q('SELECT (SELECT COUNT(*) FROM balance_checkpoint_dirty) AS nDirty, '
    + '(SELECT COUNT(*) FROM balance_checkpoint_boundary WHERE complete = 0) AS nIncomplete, '
    + `(SELECT ${d.str('MAX(at)')} FROM balance_checkpoint_boundary) AS maxAt`);
  const cutoff = toMySQLString(new Date(now.getTime() - BOUNDARY_GRACE_MS));
  const latestDue = monthStart(cutoff);
  const needBoundary = Number(state.nIncomplete) > 0 || state.maxAt == null || state.maxAt < latestDue;
  if (Number(state.nDirty) === 0 && !needBoundary) return;

  if (!d.sqlite) {
    const [{ l }] = await q('SELECT GET_LOCK(?, 0) AS l', [LOCK_NAME]);
    if (Number(l) !== 1) return;
  }
  try {
    // 1. Boundaries: refill incomplete ones, then append the missing months up to latestDue.
    const boundaries: { at: string; complete: number }[] = await q(
      `SELECT ${d.str('at')} AS at, complete FROM balance_checkpoint_boundary ORDER BY at`);
    let prev = MIN_TS;
    for (const b of boundaries) {
      // eslint-disable-next-line no-await-in-loop
      if (Number(b.complete) !== 1) await fillBoundary(q, d, prev, b.at);
      prev = b.at;
    }
    let next: string | null;
    if (prev === MIN_TS) {
      const [{ lo }] = await q(`SELECT ${d.str('MIN(createdAt)')} AS lo FROM balance_entry`);
      next = lo == null ? null : nextMonth(lo);
    } else {
      next = nextMonth(prev);
    }
    while (next != null && next <= latestDue) {
      // eslint-disable-next-line no-await-in-loop
      await fillBoundary(q, d, prev, next);
      prev = next;
      next = nextMonth(next);
    }

    // 2. Dirty users.
    const dirty: { userId: number; minAt: string; ver: number }[] = await q(
      `SELECT userId, ${d.str('minAt')} AS minAt, ver FROM balance_checkpoint_dirty`);
    for (const u of dirty) {
      // eslint-disable-next-line no-await-in-loop
      await rebuildUser(q, d, u.userId, u.minAt);
      // eslint-disable-next-line no-await-in-loop
      await q('DELETE FROM balance_checkpoint_dirty WHERE userId = ? AND ver = ?', [u.userId, u.ver]);
    }
  } finally {
    if (!d.sqlite) await q('SELECT RELEASE_LOCK(?)', [LOCK_NAME]);
  }
}

async function withSingleConnection<T>(manager: EntityManager, fn: (q: Query) => Promise<T>): Promise<T> {
  if (manager.queryRunner) return fn((sql, p) => manager.query(sql, p));
  const qr: QueryRunner = manager.connection.createQueryRunner();
  await qr.connect();
  try {
    return await fn((sql, p) => qr.query(sql, p));
  } finally {
    await qr.release();
  }
}

/**
 * Idempotent migration: tables, triggers, ledger backfill and checkpoints. Re-runs from scratch
 * when LEDGER_VERSION changes.
 */
export async function prepare(dataSource: DataSource): Promise<void> {
  const d = dialectFor(dataSource.options.type === 'better-sqlite3');
  await withSingleConnection(dataSource.manager, async (q) => {
    const log = (msg: string) => console.error(`[cand-c] ${msg}`); // eslint-disable-line no-console
    await q(ddl(d)[d.sqlite ? 6 : 4]);
    const meta = await q('SELECT value FROM balance_ledger_meta WHERE name = ?', ['version']);
    const t = async (label: string, fn: () => Promise<any>) => {
      const t0 = Date.now();
      await fn();
      log(`${label}: ${Date.now() - t0} ms`);
    };
    if (meta[0]?.value !== LEDGER_VERSION) {
      for (const name of DROP_TABLES) await q(`DROP TABLE IF EXISTS ${name}`); // eslint-disable-line no-await-in-loop
      for (const s of ddl(d)) await q(s); // eslint-disable-line no-await-in-loop
      // Triggers first, so writes during the backfill already land in the ledger.
      for (const trg of triggers(d)) {
        await q(`DROP TRIGGER IF EXISTS ${trg.name}`); // eslint-disable-line no-await-in-loop
        await q(createTriggerSql(d, trg)); // eslint-disable-line no-await-in-loop
      }
      const [b0, b1, tf0, tf1] = backfillSql();
      await t('backfill buyer entries', () => q(b0));
      await t('backfill seller entries', () => q(b1));
      await t('backfill transfer entries', async () => { await q(tf0); await q(tf1); });
      if (!d.sqlite) await t('analyze', () => q('ANALYZE TABLE balance_entry'));
      await t('checkpoints', () => maintain(q, d));
      await q('REPLACE INTO balance_ledger_meta (name, value) VALUES (?, ?)', ['version', LEDGER_VERSION]);
    } else {
      await maintain(q, d);
    }
  });
}

// ---------------------------------------------------------------------------------------------
// Drift checks
// ---------------------------------------------------------------------------------------------

export interface LedgerDrift {
  kind: number;
  srcId: number;
  userId: number;
  ledger: number | null;
  source: number | null;
}

// ---------------------------------------------------------------------------------------------
// Service
// ---------------------------------------------------------------------------------------------

export default class LedgerBalanceService extends BalanceService {
  private get dialect(): Dialect {
    return dialectFor(Config.get().database.isSqlite);
  }

  private q: Query = (sql, params) => this.manager.query(sql, params);

  /** Run checkpoint upkeep at the start of every read. Tests switch it off to read dirty state. */
  public autoUpkeep = true;

  private static sqlTime(rawDate: any): string | null {
    if (!rawDate) return null;
    return new Date(Config.get().database.isSqlite ? `${rawDate}Z` : rawDate).toISOString();
  }

  private static toResponse(raw: any, date: Date): BalanceResponse {
    return {
      id: raw.id,
      firstName: raw.firstName,
      lastName: raw.lastName,
      nickname: raw.nickname,
      type: raw.type,
      date: date.toISOString(),
      amount: DineroTransformer.Instance.from(raw.amount).toObject(),
      lastTransactionId: Number(raw.lastTransactionId),
      lastTransactionDate: LedgerBalanceService.sqlTime(raw.lastTransactionDate),
      lastTransferId: Number(raw.lastTransferId),
      fine: raw.fine ? DineroTransformer.Instance.from(raw.fine).toObject() : null,
      fineSince: LedgerBalanceService.sqlTime(raw.fineSince),
      fineWaived: raw.fine && raw.fineWaived ? DineroTransformer.Instance.from(raw.fineWaived).toObject() : null,
      nrFines: Number(raw.nrFines) ?? 0,
      memberId: raw.memberId ?? null,
    };
  }

  /** Best-effort checkpoint upkeep; reads are exact without it. */
  public async upkeep(): Promise<void> {
    await withSingleConnection(this.manager, (q) => maintain(q, this.dialect));
  }

  /**
   * Builds the per-user money subquery: (userId, amount, ltx, ltf) for every user with entries
   * <= `t`, using checkpoint `b` for users that are not dirty at `b`.
   */
  private static moneySql(b: string, t: string, ids: number[] | undefined, params: any[]): string {
    const inIds = (col: string) => {
      if (ids === undefined) return '';
      params.push(...ids);
      return `AND ${col} IN (${ids.map(() => '?').join(',')}) `;
    };
    let sql = 'SELECT m.userId, SUM(m.amount) AS amount, MAX(m.ltx) AS ltx, MAX(m.ltf) AS ltf FROM ( '
      + 'SELECT c.userId, c.amount, c.lastTransactionId AS ltx, c.lastTransferId AS ltf FROM balance_checkpoint c '
      + 'WHERE c.at = ? AND NOT EXISTS (SELECT 1 FROM balance_checkpoint_dirty x WHERE x.userId = c.userId AND x.minAt <= ?) ';
    params.push(b, b);
    sql += inIds('c.userId');
    sql += `UNION ALL SELECT e.userId, e.amount, ${ENTRY_ID_COLUMNS} FROM balance_entry e WHERE e.createdAt > ? AND e.createdAt <= ? `;
    params.push(b, t);
    sql += inIds('e.userId');
    sql += `UNION ALL SELECT e.userId, e.amount, ${ENTRY_ID_COLUMNS} FROM balance_checkpoint_dirty x `
      + 'INNER JOIN balance_entry e ON e.userId = x.userId AND e.createdAt <= ? WHERE x.minAt <= ? ';
    params.push(b, b);
    sql += inIds('x.userId');
    sql += ') m GROUP BY m.userId';
    return sql;
  }

  public async getBalances({
    ids, date, minBalance, maxBalance, hasFine, minFine, maxFine, userTypes, orderDirection, orderBy, allowDeleted, inactive,
  }: GetBalanceParameters, pagination: PaginationParameters = {}): Promise<[BalanceResponse[], number]> {
    if (ids?.length === 0) return [[], 0];
    if (this.autoUpkeep) await this.upkeep();

    const d = this.dialect;
    const t = date ? toMySQLString(date) : MAX_TS;
    const [{ b }] = await this.q(
      `SELECT ${d.str('MAX(at)')} AS b FROM balance_checkpoint_boundary WHERE complete = 1 AND at <= ?`, [t]);
    const boundary: string = b ?? MIN_TS;

    const params: any[] = [];
    const money = LedgerBalanceService.moneySql(boundary, t, ids, params);
    let inner = 'SELECT u.id AS id, u.firstName AS firstName, u.lastName AS lastName, u.nickname AS nickname, '
      + 'u.type AS type, u.deleted AS deleted, u.active AS active, '
      + 'COALESCE(m.amount, 0) AS amount, COALESCE(m.ltx, -1) AS lastTransactionId, COALESCE(m.ltf, -1) AS lastTransferId, '
      + 'lt.createdAt AS lastTransactionDate, f.fine AS fine, f.fineSince AS fineSince, f.fineWaived AS fineWaived, '
      + 'f.nrFines AS nrFines, mu.memberId AS memberId '
      + `FROM \`user\` u LEFT JOIN (${money}) m ON m.userId = u.id `
      + 'LEFT JOIN `transaction` lt ON lt.id = m.ltx '
      + 'LEFT JOIN ( '
      + 'SELECT sum(fine.amount) AS fine, max(user_fine_group.createdAt) AS fineSince, max(transfer.amountInclVat) AS fineWaived, '
      + 'count(fine.id) AS nrFines, user.id AS id FROM fine '
      + 'INNER JOIN `user_fine_group` ON fine.userFineGroupId = user_fine_group.id '
      + 'INNER JOIN `user` ON user_fine_group.userId = user.id '
      + 'LEFT JOIN `transfer` ON user_fine_group.waivedTransferId = transfer.id '
      + 'WHERE user.currentFinesId = user_fine_group.id GROUP BY user.id '
      + ') AS f ON f.id = u.id '
      + 'LEFT JOIN `member_user` mu ON mu.userId = u.id '
      + `WHERE u.type NOT IN ('${UserType.POINT_OF_SALE}') `;
    if (ids !== undefined) {
      inner += `AND u.id IN (${ids.map(() => '?').join(',')}) `;
      params.push(...ids);
    }

    let query = `SELECT * FROM (${inner}) r WHERE 1 = 1 `;
    if (minBalance !== undefined) query += `AND r.amount >= ${minBalance.getAmount()} `;
    if (maxBalance !== undefined) query += `AND r.amount <= ${maxBalance.getAmount()} `;
    if (hasFine === false) query += 'AND r.fine IS NULL ';
    if (hasFine === true) query += 'AND r.fine IS NOT NULL ';
    if (minFine !== undefined) query += `AND r.fine >= ${minFine.getAmount()} `;
    if (maxFine !== undefined) query += `AND r.fine <= ${maxFine.getAmount()} `;
    if (userTypes !== undefined) query += `AND r.type IN (${userTypes.map((ut) => `'${ut}'`).join(',')}) `;
    if (!allowDeleted) query += 'AND r.deleted = 0 ';
    if (inactive) query += 'AND r.active = 0 ';
    if (orderBy !== undefined) query += `ORDER BY r.${orderBy} ${orderDirection ?? ''} `;

    const take = pagination.skip || pagination.take ? pagination.take || defaultPagination() : pagination.take;
    const skip = pagination.skip;
    let recordsQuery = query;
    if (take) recordsQuery += `LIMIT ${take} `;
    if (skip) recordsQuery += `OFFSET ${skip} `;

    const balances = await this.q(recordsQuery, params);
    const count = take || skip
      ? Number((await this.q(`SELECT COUNT(*) AS c FROM (${query}) cnt`, params))[0].c)
      : balances.length;
    return [balances.map((raw: any) => LedgerBalanceService.toResponse(raw, date ?? new Date())), count];
  }

  /**
   * The ledger replaces the `balance` cache table. This materialises missing month checkpoints
   * and rebuilds dirty users; with `ids` it rebuilds those users' checkpoints from scratch.
   */
  public async updateBalances(params: UpdateBalanceParameters) {
    if (params.ids !== undefined) await this.clearBalanceCache(params.ids);
    await this.upkeep();
  }

  /**
   * Forget checkpoints: the given users (or everyone) read from the raw ledger until the next
   * upkeep rebuilds them. The ledger itself is trigger-maintained and is not touched.
   */
  public async clearBalanceCache(ids?: number | number[]) {
    const list = ids === undefined ? undefined : ([] as number[]).concat(ids);
    if (list?.length === 0) return;
    const d = this.dialect;
    const where = list ? `WHERE id IN (${list.map(() => '?').join(',')})` : '';
    const upsert = d.sqlite
      ? 'ON CONFLICT(userId) DO UPDATE SET minAt = excluded.minAt, ver = ver + 1'
      : 'ON DUPLICATE KEY UPDATE minAt = VALUES(minAt), ver = ver + 1';
    await this.q(`INSERT INTO balance_checkpoint_dirty (userId, minAt, ver) SELECT id, ?, 1 FROM \`user\` ${where} ${upsert}`,
      [MIN_TS, ...(list ?? [])]);
  }

  /**
   * Exact ledger-vs-source comparison for transactions with id >= sinceTransactionId and
   * transfers with id >= sinceTransferId. With recent ids this is a few index range scans;
   * with 0 it costs one backfill-sized scan (run it nightly or weekly).
   */
  public async checkLedgerDrift(sinceTransactionId = 0, sinceTransferId = 0): Promise<LedgerDrift[]> {
    const expected = '( '
      + 'SELECT 0 AS kind, t.id AS srcId, t.fromId AS userId, t.createdAt AS createdAt, -SUM(r.amount * pr.priceInclVat) AS amount '
      + `${TX_ROWS}WHERE t.id >= ? GROUP BY t.id, t.fromId, t.createdAt `
      + 'UNION ALL SELECT 1, t.id, st.toId, t.createdAt, SUM(r.amount * pr.priceInclVat) '
      + `${TX_ROWS}WHERE t.id >= ? GROUP BY t.id, t.createdAt, st.toId `
      + 'UNION ALL SELECT 2, id, fromId, createdAt, -amountInclVat FROM transfer WHERE id >= ? AND fromId IS NOT NULL '
      + 'UNION ALL SELECT 3, id, toId, createdAt, amountInclVat FROM transfer WHERE id >= ? AND toId IS NOT NULL '
      + ')';
    const actual = '(SELECT kind, srcId, userId, createdAt, amount FROM balance_entry '
      + 'WHERE (kind < 2 AND srcId >= ?) OR (kind >= 2 AND srcId >= ?))';
    const sql = `SELECT x.kind, x.srcId, x.userId, x.amount AS source, a.amount AS ledger FROM ${expected} x `
      + `LEFT JOIN ${actual} a ON a.kind = x.kind AND a.srcId = x.srcId AND a.userId = x.userId AND a.createdAt = x.createdAt `
      + 'WHERE a.amount IS NULL OR a.amount <> x.amount '
      + `UNION ALL SELECT a.kind, a.srcId, a.userId, NULL, a.amount FROM ${actual} a `
      + `LEFT JOIN ${expected} x ON a.kind = x.kind AND a.srcId = x.srcId AND a.userId = x.userId AND a.createdAt = x.createdAt `
      + 'WHERE x.srcId IS NULL';
    const s = [sinceTransactionId, sinceTransactionId, sinceTransferId, sinceTransferId];
    const rows = await this.q(sql, [...s, sinceTransactionId, sinceTransferId,
      sinceTransactionId, sinceTransferId, ...s]);
    return rows.map((r: any) => ({
      kind: Number(r.kind), srcId: Number(r.srcId), userId: Number(r.userId),
      ledger: r.ledger == null ? null : Number(r.ledger), source: r.source == null ? null : Number(r.source),
    }));
  }

  /**
   * Checkpoints at the newest complete boundary vs. the ledger, for users that are not dirty.
   * One index-only pass over the ledger.
   */
  public async checkCheckpointDrift(): Promise<{ userId: number; checkpoint: number | null; ledger: number | null }[]> {
    const d = this.dialect;
    const [{ b }] = await this.q(`SELECT ${d.str('MAX(at)')} AS b FROM balance_checkpoint_boundary WHERE complete = 1`);
    if (b == null) return [];
    const rows = await this.q('SELECT s.userId, s.amount AS ledger, c.amount AS checkpoint FROM ( '
      + 'SELECT userId, SUM(amount) AS amount FROM balance_entry WHERE createdAt <= ? GROUP BY userId) s '
      + 'LEFT JOIN balance_checkpoint c ON c.at = ? AND c.userId = s.userId '
      + 'WHERE (c.amount IS NULL OR c.amount <> s.amount) '
      + 'AND NOT EXISTS (SELECT 1 FROM balance_checkpoint_dirty x WHERE x.userId = s.userId AND x.minAt <= ?)', [b, b, b]);
    return rows.map((r: any) => ({
      userId: Number(r.userId),
      checkpoint: r.checkpoint == null ? null : Number(r.checkpoint),
      ledger: r.ledger == null ? null : Number(r.ledger),
    }));
  }
}
