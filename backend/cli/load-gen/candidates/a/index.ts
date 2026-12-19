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
 * Candidate "a": query rewrite + covering indexes only. No new tables, no new columns.
 *
 * - Ledger scans aggregate once per (buyer, seller) pair instead of per UNION branch, and are
 *   split over transaction id ranges that run on separate pool connections.
 * - The existing `balance` table stays the cache, with id cursors instead of timestamp cursors
 *   (see NOTES.md for the exact invariant). Rows with `version = 2` follow that invariant.
 * - Historic balances are `now - events after T` or `events up to T`, whichever touches fewer rows.
 *
 * See NOTES.md for the design, correctness argument and write-path requirements.
 */
import { DataSource } from 'typeorm';
import BalanceService, {
  BalanceOrderColumn,
  GetBalanceParameters,
  UpdateBalanceParameters,
} from '../../../../src/service/balance-service';
import BalanceResponse, {
  TotalBalanceResponse,
  UserTypeTotalBalanceResponse,
} from '../../../../src/controller/response/balance-response';
import DineroTransformer from '../../../../src/entity/transformer/dinero-transformer';
import { defaultPagination, PaginationParameters } from '../../../../src/helpers/pagination';
import { toMySQLString } from '../../../../src/helpers/timestamps';
import { UserType } from '../../../../src/entity/user/user';
import Config from '../../../../src/config';

/** `balance.version` value that marks a row written under the id-cursor invariant. */
const CACHE_VERSION = 2;
/** Events younger than this (DB clock) are never folded into a cache row; see NOTES.md. */
const SETTLE_SECONDS = 60;
/** Number of concurrent id-range chunks for full ledger scans. */
const SCAN_PARALLELISM = 4;
/** Above this many uncached users a full ledger scan is cheaper than per-user index scans. */
const PER_USER_SCAN_LIMIT = 100;
const INT_MAX = 2147483647;

/** Covering indexes. Each one is listed in NOTES.md as the migration this candidate needs. */
export const INDEXES: { table: string, name: string, columns: string[] }[] = [
  { table: 'sub_transaction_row', name: 'IDX_balance_str_cover', columns: ['subTransactionId', 'productProductId', 'productRevision', 'amount'] },
  { table: 'sub_transaction', name: 'IDX_balance_st_tx_to', columns: ['transactionId', 'toId'] },
  { table: 'sub_transaction', name: 'IDX_balance_st_to_tx', columns: ['toId', 'transactionId'] },
  { table: 'transaction', name: 'IDX_balance_t_from_id_created', columns: ['fromId', 'id', 'createdAt'] },
  { table: 'transaction', name: 'IDX_balance_t_created_from', columns: ['createdAt', 'fromId'] },
  { table: 'transfer', name: 'IDX_balance_tf_from', columns: ['fromId', 'id', 'createdAt', 'amountInclVat'] },
  { table: 'transfer', name: 'IDX_balance_tf_to', columns: ['toId', 'id', 'createdAt', 'amountInclVat'] },
];

const quote = (name: string) => `\`${name}\``;

/**
 * Idempotent DDL: create the covering indexes and drop cache rows that were written under the
 * old timestamp-cursor semantics (they are not interpretable under the id-cursor invariant).
 */
export async function prepare(dataSource: DataSource): Promise<void> {
  const isSqlite = Config.get().database.isSqlite;
  for (const idx of INDEXES) {
    const cols = idx.columns.map(quote).join(', ');
    if (isSqlite) {
      await dataSource.query(`CREATE INDEX IF NOT EXISTS ${quote(idx.name)} ON ${quote(idx.table)} (${cols})`);
      continue;
    }
    const existing = await dataSource.query(
      'SELECT 1 FROM information_schema.statistics WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ? LIMIT 1',
      [idx.table, idx.name],
    );
    if (existing.length === 0) {
      await dataSource.query(`CREATE INDEX ${quote(idx.name)} ON ${quote(idx.table)} (${cols})`);
    }
  }
  await dataSource.query('DELETE FROM balance WHERE version <> ?', [CACHE_VERSION]);
}

/** Per-user accumulator. Ids are -1 when the user has no event of that kind. */
interface Acc {
  amount: number;
  /** Sum of events with createdAt < settle cutoff (only filled by repair scans). */
  settled: number;
  lastTransactionId: number;
  lastTransferId: number;
}

/**
 * Condition on the event timestamp (`transaction.createdAt` for rows, `transfer.createdAt`),
 * optionally bounded to events with ids at most `maxTx` / `maxTf`.
 */
interface TimeCond { op: '<=' | '>', date: string, maxTx?: number, maxTf?: number }

function condSql(alias: 't' | 'tf', cond?: TimeCond): [string, any[]] {
  if (!cond) return ['', []];
  const max = alias === 't' ? cond.maxTx : cond.maxTf;
  if (max === undefined) return [`AND ${alias}.createdAt ${cond.op} ? `, [cond.date]];
  return [`AND ${alias}.createdAt ${cond.op} ? AND ${alias}.id <= ? `, [cond.date, max]];
}

const SALE = 'str.amount * pr.priceInclVat';
const ROW_JOINS = 'INNER JOIN sub_transaction_row str ON str.subTransactionId = st.id '
  + 'INNER JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision ';

function newAcc(): Acc {
  return { amount: 0, settled: 0, lastTransactionId: -1, lastTransferId: -1 };
}

function get(map: Map<number, Acc>, id: number): Acc {
  let acc = map.get(id);
  if (!acc) {
    acc = newAcc();
    map.set(id, acc);
  }
  return acc;
}

function num(v: any): number {
  return v == null ? 0 : Number(v);
}

function placeholders(n: number): string {
  return new Array(n).fill('?').join(', ');
}

export default class BalanceServiceA extends BalanceService {
  private get isSqlite(): boolean {
    return Config.get().database.isSqlite;
  }

  private q(sql: string, params: any[] = []): Promise<any[]> {
    return this.manager.query(sql, params);
  }

  /** The settle cutoff as a DB-clock datetime string comparable with createdAt columns. */
  private async settleCutoff(): Promise<string> {
    const sql = this.isSqlite
      ? `SELECT strftime('%Y-%m-%d %H:%M:%f', 'now', '-${SETTLE_SECONDS} seconds') AS c`
      : `SELECT DATE_FORMAT(NOW(6) - INTERVAL ${SETTLE_SECONDS} SECOND, '%Y-%m-%d %H:%i:%s.%f') AS c`;
    return (await this.q(sql))[0].c;
  }

  private static applyRows(map: Map<number, Acc>, rows: any[]) {
    rows.forEach((r) => {
      const acc = get(map, Number(r.u));
      acc.amount += num(r.v);
      acc.settled += num(r.vc);
      if (r.m != null) {
        const m = Number(r.m);
        if (Number(r.k) === 0) acc.lastTransactionId = Math.max(acc.lastTransactionId, m);
        else acc.lastTransferId = Math.max(acc.lastTransferId, m);
      }
    });
  }

  /**
   * Full ledger scan for all users, optionally restricted on event time. Transactions are
   * aggregated per (buyer, seller) pair in id-range chunks; transfers per side via the
   * covering (fromId|toId, createdAt, amountInclVat) indexes.
   */
  private async scanAll(cond?: TimeCond, cutoff?: string, split?: number): Promise<Map<number, Acc>> {
    const settledTx = cutoff ? `SUM(CASE WHEN t.createdAt < ? THEN ${SALE} ELSE 0 END)` : '0';
    const settledTf = cutoff ? 'SUM(CASE WHEN tf.createdAt < ? THEN tf.amountInclVat ELSE 0 END)' : '0';
    const [condTx, condTxParams] = condSql('t', cond);
    const [condTf, condTfParams] = condSql('tf', cond);

    const [range] = await this.q('SELECT MIN(id) AS lo, MAX(id) AS hi FROM `transaction`');
    const lo = num(range?.lo);
    const hi = Math.min(num(range?.hi), cond?.maxTx ?? Infinity);
    const chunks: [number, number][] = [];
    const parallel = this.manager.queryRunner || this.isSqlite ? 1 : SCAN_PARALLELISM;
    const addChunks = (from: number, to: number, n: number) => {
      if (to < from) return;
      const size = Math.ceil((to - from + 1) / n);
      for (let a = from; a <= to; a += size) chunks.push([a, Math.min(to, a + size - 1)]);
    };
    if (range?.lo != null && hi >= lo) {
      if (split === undefined || parallel === 1 || split <= lo || split > hi) {
        addChunks(lo, hi, parallel);
      } else if (cond?.op === '>') {
        // Nearly all matching rows have ids >= split; the rest is one cheap index-range chunk.
        addChunks(lo, split - 1, 1);
        addChunks(split, hi, parallel);
      } else {
        addChunks(lo, split - 1, parallel);
        addChunks(split, hi, 1);
      }
    }

    const txSql = `SELECT t.fromId AS f, st.toId AS s, SUM(${SALE}) AS v, ${settledTx} AS vc, MAX(t.id) AS m `
      + 'FROM `transaction` t '
      + 'INNER JOIN sub_transaction st ON st.transactionId = t.id '
      + ROW_JOINS
      + `WHERE t.id >= ? AND t.id <= ? ${condTx}`
      + 'GROUP BY t.fromId, st.toId';
    const tfSql = (side: 'fromId' | 'toId', sign: string) => `SELECT tf.${side} AS u, 1 AS k, `
      + `${sign}SUM(tf.amountInclVat) AS v, ${sign}${settledTf} AS vc, MAX(tf.id) AS m `
      + `FROM transfer tf WHERE tf.${side} IS NOT NULL ${condTf}GROUP BY tf.${side}`;
    const tfParams = [...(cutoff ? [cutoff] : []), ...condTfParams];

    const [txChunks, tfRows] = await Promise.all([
      Promise.all(chunks.map(([a, b]) => this.q(txSql, [
        ...(cutoff ? [cutoff] : []), a, b, ...condTxParams,
      ]))),
      this.q(`${tfSql('fromId', '-')} UNION ALL ${tfSql('toId', '')}`, [...tfParams, ...tfParams]),
    ]);

    const map = new Map<number, Acc>();
    txChunks.forEach((rows) => rows.forEach((r: any) => {
      const v = num(r.v);
      const vc = num(r.vc);
      const m = Number(r.m);
      const buyer = get(map, Number(r.f));
      buyer.amount -= v;
      buyer.settled -= vc;
      buyer.lastTransactionId = Math.max(buyer.lastTransactionId, m);
      const seller = get(map, Number(r.s));
      seller.amount += v;
      seller.settled += vc;
      seller.lastTransactionId = Math.max(seller.lastTransactionId, m);
    }));
    BalanceServiceA.applyRows(map, tfRows);
    return map;
  }

  /** Ledger scan for the given users through the per-user indexes. */
  private async scanUsers(ids: number[], cond?: TimeCond, cutoff?: string): Promise<Map<number, Acc>> {
    const map = new Map<number, Acc>();
    if (ids.length === 0) return map;
    const p = placeholders(ids.length);
    const settledTx = cutoff ? `SUM(CASE WHEN t.createdAt < ? THEN ${SALE} ELSE 0 END)` : '0';
    const settledTf = cutoff ? 'SUM(CASE WHEN tf.createdAt < ? THEN tf.amountInclVat ELSE 0 END)' : '0';
    const [condTx, condTxParams] = condSql('t', cond);
    const [condTf, condTfParams] = condSql('tf', cond);
    const params: any[] = [];
    const branch = (sql: string, condParams: any[]) => {
      if (cutoff) params.push(cutoff);
      params.push(...ids, ...condParams);
      return sql;
    };

    const sql = [
      branch(`SELECT t.fromId AS u, 0 AS k, -SUM(${SALE}) AS v, -${settledTx} AS vc, MAX(t.id) AS m `
        + 'FROM `transaction` t INNER JOIN sub_transaction st ON st.transactionId = t.id '
        + `${ROW_JOINS}WHERE t.fromId IN (${p}) ${condTx}GROUP BY t.fromId`, condTxParams),
      branch(`SELECT st.toId AS u, 0 AS k, SUM(${SALE}) AS v, ${settledTx} AS vc, MAX(t.id) AS m `
        + 'FROM sub_transaction st INNER JOIN `transaction` t ON t.id = st.transactionId '
        + `${ROW_JOINS}WHERE st.toId IN (${p}) ${condTx}GROUP BY st.toId`, condTxParams),
      branch(`SELECT tf.fromId AS u, 1 AS k, -SUM(tf.amountInclVat) AS v, -${settledTf} AS vc, MAX(tf.id) AS m `
        + `FROM transfer tf WHERE tf.fromId IN (${p}) ${condTf}GROUP BY tf.fromId`, condTfParams),
      branch(`SELECT tf.toId AS u, 1 AS k, SUM(tf.amountInclVat) AS v, ${settledTf} AS vc, MAX(tf.id) AS m `
        + `FROM transfer tf WHERE tf.toId IN (${p}) ${condTf}GROUP BY tf.toId`, condTfParams),
    ].join(' UNION ALL ');
    BalanceServiceA.applyRows(map, await this.q(sql, params));
    return map;
  }

  /**
   * Write cache rows for the given users from a repair scan (computed with `cutoff`).
   * amount = events with createdAt < cutoff, cursors = last visible event ids.
   * Returns the ids that could not be cached; a failed write never fails the read.
   */
  private async writeCache(map: Map<number, Acc>, ids: number[], cutoff: string): Promise<number[]> {
    const skipped: number[] = [];
    const rows: any[][] = [];
    ids.forEach((id) => {
      const acc = map.get(id) ?? newAcc();
      // balance.amount is int(11).
      if (Math.abs(acc.settled) > INT_MAX) {
        skipped.push(id);
        return;
      }
      rows.push([cutoff, cutoff, CACHE_VERSION, id, acc.settled,
        acc.lastTransactionId > 0 ? acc.lastTransactionId : null,
        acc.lastTransferId > 0 ? acc.lastTransferId : null]);
    });
    for (let i = 0; i < rows.length; i += 1000) {
      const batch = rows.slice(i, i + 1000);
      try {
        await this.q('REPLACE INTO balance (createdAt, updatedAt, version, userId, amount, lastTransactionId, lastTransferId) VALUES '
          + batch.map(() => '(?, ?, ?, ?, ?, ?, ?)').join(', '), batch.flat());
      } catch (e) {
        // E.g. a cursor transaction was deleted concurrently (FK violation).
        skipped.push(...batch.map((r) => r[3]));
      }
    }
    return skipped;
  }

  /**
   * Recompute the given users (or all, when `ids` is undefined) from the ledger and cache them.
   * Returns the fresh "now" balances of the users that could not be cached.
   */
  private async repair(ids: number[] | undefined, allUserIds: () => Promise<number[]>): Promise<Map<number, Acc>> {
    const cutoff = await this.settleCutoff();
    const map = ids === undefined || ids.length > PER_USER_SCAN_LIMIT
      ? await this.scanAll(undefined, cutoff)
      : await this.scanUsers(ids, undefined, cutoff);
    const skipped = await this.writeCache(map, ids ?? await allUserIds(), cutoff);
    return new Map(skipped.map((id) => [id, map.get(id) ?? newAcc()]));
  }

  /** SQL expression that renders a datetime column as a sortable string with full precision. */
  private fmt(expr: string): string {
    return this.isSqlite ? expr : `DATE_FORMAT(${expr}, '%Y-%m-%d %H:%i:%s.%f')`;
  }

  /**
   * "Now" balances of the cached users in scope: cached amount plus every event the row does not
   * cover, bounded to the id watermark (max ids) read in the first statement. User id -1 carries
   * that watermark.
   *
   * MariaDB cannot range-scan (userId, id > cursor) per joined row, so the first statement finds
   * the users with newer events through O(1) backward index probes, and the second statement
   * range-scans only those users with literal (user, cursor) pairs.
   */
  private async cachedBalances(ids: number[] | undefined): Promise<Map<number, Acc>> {
    const scopeSql = ids ? ` AND b.userId IN (${placeholders(ids.length)})` : '';
    const rows: any[] = await this.q('SELECT b.userId AS u, b.amount AS amount, b.lastTransactionId AS c1, b.lastTransferId AS c2, '
      + `${this.fmt('b.createdAt')} AS cut, `
      + '(SELECT t.id FROM `transaction` t WHERE t.fromId = b.userId ORDER BY t.id DESC LIMIT 1) AS mb, '
      + '(SELECT st.transactionId FROM sub_transaction st WHERE st.toId = b.userId ORDER BY st.transactionId DESC LIMIT 1) AS ms, '
      + '(SELECT tf.id FROM transfer tf WHERE tf.fromId = b.userId ORDER BY tf.id DESC LIMIT 1) AS mf, '
      + '(SELECT tf.id FROM transfer tf WHERE tf.toId = b.userId ORDER BY tf.id DESC LIMIT 1) AS mt '
      + `FROM balance b WHERE b.version = ${CACHE_VERSION}${scopeSql} `
      + 'UNION ALL SELECT -1, 0, (SELECT MAX(id) FROM `transaction`), (SELECT MAX(id) FROM transfer), '
      + `(SELECT ${this.fmt('MIN(b2.createdAt)')} FROM balance b2 WHERE b2.version = ${CACHE_VERSION}${scopeSql.replace('b.userId', 'b2.userId')}), `
      + 'NULL, NULL, NULL, NULL', [...(ids ?? []), ...(ids ?? [])]);

    const map = new Map<number, Acc>();
    const cursors = new Map<number, { tx: number, tf: number, cut: string }>();
    let wTx = -1;
    let wTf = -1;
    let minCut: string | null = null;
    const txTail: number[] = [];
    const tfTail: number[] = [];
    rows.forEach((r) => {
      const u = Number(r.u);
      if (u === -1) {
        wTx = r.c1 == null ? -1 : Number(r.c1);
        wTf = r.c2 == null ? -1 : Number(r.c2);
        minCut = r.cut;
        return;
      }
      const c1 = r.c1 == null ? 0 : Number(r.c1);
      const c2 = r.c2 == null ? 0 : Number(r.c2);
      cursors.set(u, { tx: c1, tf: c2, cut: r.cut });
      map.set(u, { amount: num(r.amount), settled: 0, lastTransactionId: c1 || -1, lastTransferId: c2 || -1 });
      if (num(r.mb) > c1 || num(r.ms) > c1) txTail.push(u);
      if (num(r.mf) > c2 || num(r.mt) > c2) tfTail.push(u);
    });
    map.set(-1, { amount: 0, settled: 0, lastTransactionId: wTx, lastTransferId: wTf });
    if (cursors.size === 0) return map;

    const statements: Promise<any[]>[] = [];
    const CHUNK = 500;
    for (let i = 0; i < txTail.length; i += CHUNK) {
      const chunk = txTail.slice(i, i + CHUNK);
      const buyer = chunk.map(() => '(t.fromId = ? AND t.id > ?)').join(' OR ');
      const seller = chunk.map(() => '(st.toId = ? AND st.transactionId > ?)').join(' OR ');
      const pairs = chunk.flatMap((u) => [u, cursors.get(u).tx]);
      statements.push(this.q(`SELECT t.fromId AS u, 0 AS k, -SUM(${SALE}) AS v, MAX(t.id) AS m FROM \`transaction\` t `
        + `INNER JOIN sub_transaction st ON st.transactionId = t.id ${ROW_JOINS}`
        + `WHERE (${buyer}) AND t.id <= ? GROUP BY t.fromId `
        + `UNION ALL SELECT st.toId AS u, 0 AS k, SUM(${SALE}) AS v, MAX(st.transactionId) AS m FROM sub_transaction st `
        + `${ROW_JOINS}WHERE (${seller}) AND st.transactionId <= ? GROUP BY st.toId`, [...pairs, wTx, ...pairs, wTx]));
    }
    for (let i = 0; i < tfTail.length; i += CHUNK) {
      const chunk = tfTail.slice(i, i + CHUNK);
      const from = chunk.map(() => '(tf.fromId = ? AND tf.id > ?)').join(' OR ');
      const to = chunk.map(() => '(tf.toId = ? AND tf.id > ?)').join(' OR ');
      const pairs = chunk.flatMap((u) => [u, cursors.get(u).tf]);
      statements.push(this.q('SELECT tf.fromId AS u, 1 AS k, -SUM(tf.amountInclVat) AS v, MAX(tf.id) AS m FROM transfer tf '
        + `WHERE (${from}) AND tf.id <= ? GROUP BY tf.fromId `
        + 'UNION ALL SELECT tf.toId AS u, 1 AS k, SUM(tf.amountInclVat) AS v, MAX(tf.id) AS m FROM transfer tf '
        + `WHERE (${to}) AND tf.id <= ? GROUP BY tf.toId`, [...pairs, wTf, ...pairs, wTf]));
    }
    const tails = await Promise.all(statements);
    tails.forEach((r) => BalanceServiceA.applyRows(map, r));

    // Events at or below a cursor that were still inside the settle window when the row was written.
    if (minCut != null) {
      const [txWindow, tfWindow] = await Promise.all([
        this.q(`SELECT t.id AS id, t.fromId AS f, st.toId AS s, SUM(${SALE}) AS v, ${this.fmt('t.createdAt')} AS c `
          + `FROM \`transaction\` t INNER JOIN sub_transaction st ON st.transactionId = t.id ${ROW_JOINS}`
          + 'WHERE t.createdAt >= ? AND t.id <= ? GROUP BY t.id, t.fromId, st.toId, t.createdAt', [minCut, wTx]),
        this.q(`SELECT tf.id AS id, tf.fromId AS f, tf.toId AS s, tf.amountInclVat AS v, ${this.fmt('tf.createdAt')} AS c `
          + 'FROM transfer tf WHERE tf.createdAt >= ? AND tf.id <= ?', [minCut, wTf]),
      ]);
      const apply = (r: any, user: any, sign: number, kind: 'tx' | 'tf') => {
        if (user == null) return;
        const cur = cursors.get(Number(user));
        if (!cur || !(r.c >= cur.cut) || Number(r.id) > cur[kind]) return;
        map.get(Number(user)).amount += sign * num(r.v);
      };
      txWindow.forEach((r) => { apply(r, r.f, -1, 'tx'); apply(r, r.s, 1, 'tx'); });
      tfWindow.forEach((r) => { apply(r, r.f, -1, 'tf'); apply(r, r.s, 1, 'tf'); });
    }
    return map;
  }

  /** Last transaction / transfer id per user among events with createdAt <= date (-1 if none). */
  private async lastIdsAt(ids: number[], date: string): Promise<Map<number, [number, number]>> {
    const out = new Map<number, [number, number]>();
    for (let i = 0; i < ids.length; i += 1000) {
      const chunk = ids.slice(i, i + 1000);
      const rows = await this.q('SELECT u.id AS id, '
        + '(SELECT t.id FROM `transaction` t WHERE t.fromId = u.id AND t.createdAt <= ? ORDER BY t.id DESC LIMIT 1) AS a, '
        + '(SELECT st.transactionId FROM sub_transaction st INNER JOIN `transaction` t ON t.id = st.transactionId '
        + 'WHERE st.toId = u.id AND t.createdAt <= ? ORDER BY st.transactionId DESC LIMIT 1) AS b, '
        + '(SELECT tf.id FROM transfer tf WHERE tf.fromId = u.id AND tf.createdAt <= ? ORDER BY tf.id DESC LIMIT 1) AS c, '
        + '(SELECT tf.id FROM transfer tf WHERE tf.toId = u.id AND tf.createdAt <= ? ORDER BY tf.id DESC LIMIT 1) AS d '
        + `FROM \`user\` u WHERE u.id IN (${placeholders(chunk.length)})`, [date, date, date, date, ...chunk]);
      rows.forEach((r: any) => out.set(Number(r.id), [
        Math.max(r.a == null ? -1 : Number(r.a), r.b == null ? -1 : Number(r.b)),
        Math.max(r.c == null ? -1 : Number(r.c), r.d == null ? -1 : Number(r.d)),
      ]));
    }
    return out;
  }

  /**
   * Estimated fraction of the ledger with createdAt > date, from transaction id positions, and
   * the id of the first transaction after date (used to balance scan chunks).
   */
  private async fractionAfter(date: string): Promise<{ fraction: number, split?: number }> {
    const [r] = await this.q('SELECT (SELECT MIN(id) FROM `transaction`) AS lo, (SELECT MAX(id) FROM `transaction`) AS hi, '
      + '(SELECT id FROM `transaction` WHERE createdAt > ? ORDER BY createdAt LIMIT 1) AS a', [date]);
    if (r?.hi == null || r.a == null) return { fraction: 0 };
    return { fraction: (num(r.hi) - num(r.a) + 1) / (num(r.hi) - num(r.lo) + 1), split: num(r.a) };
  }

  /**
   * Balances for the users in scope (`ids` undefined = every user) at `date` (undefined = now).
   */
  private async computeBalances(
    ids: number[] | undefined, allUserIds: () => Promise<number[]>, date?: string, withLastIds = true,
  ): Promise<Map<number, Acc>> {
    const cachedRows = await this.q(`SELECT userId FROM balance WHERE version = ${CACHE_VERSION}`
      + (ids ? ` AND userId IN (${placeholders(ids.length)})` : ''), ids ?? []);
    const cached = new Set<number>(cachedRows.map((r: any) => Number(r.userId)));
    const scopeIds = ids ?? await allUserIds();
    const missing = scopeIds.filter((id) => !cached.has(id));

    let split: number | undefined;
    if (date !== undefined) {
      const after = await this.fractionAfter(date);
      split = after.split;
      // Cold users cost a full history scan before "now - after(T)" can be used.
      const coldShare = scopeIds.length === 0 ? 0 : missing.length / scopeIds.length;
      if (after.fraction + coldShare > 1 - after.fraction) {
        return ids === undefined || ids.length > PER_USER_SCAN_LIMIT
          ? this.scanAll({ op: '<=', date }, undefined, split)
          : this.scanUsers(ids, { op: '<=', date });
      }
    }

    let uncached = new Map<number, Acc>();
    if (missing.length > 0) {
      uncached = await this.repair(ids === undefined && missing.length > PER_USER_SCAN_LIMIT ? undefined : missing, allUserIds);
    }
    const result = await this.cachedBalances(ids);
    const watermark = result.get(-1);
    result.delete(-1);

    if (date === undefined) {
      // Users that could not be cached have no base row: use their freshly scanned value.
      uncached.forEach((acc, id) => result.set(id, acc));
      return result;
    }

    // balance(T) = now - (events after T), both over the same id watermark.
    const cond: TimeCond = { op: '>', date, maxTx: watermark.lastTransactionId, maxTf: watermark.lastTransferId };
    const later = ids === undefined || ids.length > PER_USER_SCAN_LIMIT
      ? await this.scanAll(cond, undefined, split)
      : await this.scanUsers(ids, cond);
    later.forEach((acc, id) => {
      get(result, id).amount -= acc.amount;
    });
    if (uncached.size > 0) {
      const direct = await this.scanUsers([...uncached.keys()], { op: '<=', date });
      uncached.forEach((_, id) => result.set(id, direct.get(id) ?? newAcc()));
    }
    if (!withLastIds) return result;
    // Only users with events after the date can have different last ids than now.
    const last = await this.lastIdsAt([...later.keys()].filter((id) => !uncached.has(id)), date);
    last.forEach(([tx, tf], id) => {
      const acc = get(result, id);
      acc.lastTransactionId = tx;
      acc.lastTransferId = tf;
    });
    return result;
  }

  private static sqlTimeToISO(rawDate: any): string | null {
    if (!rawDate) return null;
    const value = Config.get().database.isSqlite ? `${rawDate}Z` : rawDate;
    return new Date(value).toISOString();
  }

  public async updateBalances(params: UpdateBalanceParameters): Promise<void> {
    if (params.ids?.length === 0) return;
    const allUserIds = async () => (await this.q('SELECT id FROM `user`')).map((r: any) => Number(r.id));
    await this.repair(params.ids, allUserIds);
  }

  public async getBalances(params: GetBalanceParameters, pagination: PaginationParameters = {}): Promise<[BalanceResponse[], number]> {
    return this.balances(params, pagination, true);
  }

  public async calculateTotalBalances(date: Date, allowDeleted?: boolean): Promise<TotalBalanceResponse> {
    // Totals do not need the per-user last ids at `date`, which cost an index probe per user.
    const [all] = await this.balances({ date, allowDeleted }, {}, false);
    const total = (list: BalanceResponse[]) => DineroTransformer.Instance
      .from(list.reduce((sum, b) => sum + b.amount.amount, 0)).toObject();
    const pos = all.filter((b) => b.amount.amount >= 0);
    const neg = all.filter((b) => b.amount.amount < 0);
    return {
      date: date.toISOString(),
      totalPositive: total(pos),
      totalNegative: total(neg),
      userTypeBalances: Object.values(UserType).map((type): UserTypeTotalBalanceResponse => ({
        userType: type,
        totalPositive: total(pos.filter((b) => b.type === type)),
        totalNegative: total(neg.filter((b) => b.type === type)),
      })),
    };
  }

  private async balances({
    ids, date, minBalance, maxBalance, hasFine, minFine, maxFine, userTypes, orderDirection, orderBy, allowDeleted, inactive,
  }: GetBalanceParameters, pagination: PaginationParameters, withLastIds: boolean): Promise<[BalanceResponse[], number]> {
    if (ids?.length === 0) return [[], 0];
    const d = date ? toMySQLString(date) : undefined;

    const params: any[] = [];
    let userSql = 'SELECT u.id AS id, u.firstName AS firstName, u.lastName AS lastName, u.nickname AS nickname, u.type AS type, '
      + 'f.fine AS fine, f.fineSince AS fineSince, f.fineWaived AS fineWaived, f.nrFines AS nrFines, mu.memberId AS memberId '
      + 'FROM `user` u '
      + 'LEFT JOIN ( '
      + 'SELECT sum(fine.amount) AS fine, max(user_fine_group.createdAt) AS fineSince, max(transfer.amountInclVat) AS fineWaived, count(fine.id) AS nrFines, `user`.id AS id '
      + 'FROM fine '
      + 'INNER JOIN user_fine_group ON fine.userFineGroupId = user_fine_group.id '
      + 'INNER JOIN `user` ON user_fine_group.userId = `user`.id '
      + 'LEFT JOIN transfer ON user_fine_group.waivedTransferId = transfer.id '
      + 'WHERE `user`.currentFinesId = user_fine_group.id '
      + 'GROUP BY `user`.id '
      + ') AS f ON f.id = u.id '
      + 'LEFT JOIN member_user mu ON mu.userId = u.id '
      + `WHERE u.type NOT IN ('${UserType.POINT_OF_SALE}') `;
    if (ids !== undefined) {
      userSql += `AND u.id IN (${placeholders(ids.length)}) `;
      params.push(...ids);
    }
    if (hasFine === false) userSql += 'AND f.fine IS NULL ';
    if (hasFine === true) userSql += 'AND f.fine IS NOT NULL ';
    if (minFine !== undefined) userSql += `AND f.fine >= ${minFine.getAmount()} `;
    if (maxFine !== undefined) userSql += `AND f.fine <= ${maxFine.getAmount()} `;
    if (userTypes !== undefined) userSql += `AND u.type IN (${userTypes.map((t) => `'${t}'`).join(',')}) `;
    if (!allowDeleted) userSql += 'AND u.deleted = 0 ';
    if (inactive) userSql += 'AND u.active = 0 ';
    const users: any[] = await this.q(userSql, params);
    if (users.length === 0) return [[], 0];

    const allUserIds = async () => (await this.q('SELECT id FROM `user`')).map((r: any) => Number(r.id));
    const scope = ids === undefined ? undefined : users.map((u) => Number(u.id));
    const balances = await this.computeBalances(scope, allUserIds, d, withLastIds);

    let rows = users.map((u) => {
      const acc = balances.get(Number(u.id)) ?? newAcc();
      return { ...u, amount: acc.amount, lastTransactionId: acc.lastTransactionId, lastTransferId: acc.lastTransferId };
    });
    if (minBalance !== undefined) rows = rows.filter((r) => r.amount >= minBalance.getAmount());
    if (maxBalance !== undefined) rows = rows.filter((r) => r.amount <= maxBalance.getAmount());

    if (orderBy !== undefined) {
      const key = (r: any): number | null => {
        switch (orderBy) {
          case BalanceOrderColumn.ID: return Number(r.id);
          case BalanceOrderColumn.AMOUNT: return r.amount;
          case BalanceOrderColumn.FINEAMOUNT: return r.fine == null ? null : Number(r.fine);
          case BalanceOrderColumn.FINESINCE: return r.fineSince == null ? null : new Date(r.fineSince).getTime();
          default: return null;
        }
      };
      const dir = String(orderDirection ?? 'ASC').toUpperCase() === 'DESC' ? -1 : 1;
      rows.sort((x, y) => {
        const a = key(x);
        const b = key(y);
        if (a === b) return Number(x.id) - Number(y.id);
        if (a === null) return -dir; // NULL sorts first ascending, as in MySQL and SQLite.
        if (b === null) return dir;
        return (a - b) * dir;
      });
    }

    const take = pagination.skip || pagination.take ? pagination.take || defaultPagination() : pagination.take;
    const skip = pagination.skip ?? 0;
    const count = rows.length;
    const page = take ? rows.slice(skip, skip + take) : rows.slice(skip);

    const txIds = [...new Set(page.map((r) => r.lastTransactionId).filter((id) => id > 0))];
    const txDates = new Map<number, any>();
    for (let i = 0; i < txIds.length; i += 1000) {
      const chunk = txIds.slice(i, i + 1000);
      (await this.q(`SELECT id, createdAt FROM \`transaction\` WHERE id IN (${placeholders(chunk.length)})`, chunk))
        .forEach((r: any) => txDates.set(Number(r.id), r.createdAt));
    }

    const responseDate = (date ?? new Date()).toISOString();
    return [page.map((r): BalanceResponse => ({
      id: Number(r.id),
      firstName: r.firstName,
      lastName: r.lastName,
      nickname: r.nickname,
      type: r.type,
      date: responseDate,
      amount: DineroTransformer.Instance.from(r.amount).toObject(),
      lastTransactionId: r.lastTransactionId,
      lastTransactionDate: BalanceServiceA.sqlTimeToISO(txDates.get(r.lastTransactionId)),
      lastTransferId: r.lastTransferId,
      fine: r.fine ? DineroTransformer.Instance.from(r.fine).toObject() : null,
      fineSince: BalanceServiceA.sqlTimeToISO(r.fineSince),
      fineWaived: r.fine && r.fineWaived ? DineroTransformer.Instance.from(r.fineWaived).toObject() : null,
      nrFines: Number(r.nrFines) ?? 0,
      memberId: r.memberId ?? null,
    })), take || skip ? count : page.length];
  }
}
