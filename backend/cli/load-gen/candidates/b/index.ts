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
 * Candidate "b": an always-warm head cache plus periodic checkpoints.
 * See NOTES.md in this directory for the design and its correctness argument.
 *
 * Vocabulary used below:
 *  - head cache: table `balance`. Row = (userId, amount, cursorTransactionId, cursorTransferId)
 *    where amount is the sum of ALL of the user's events with transaction.id <= cursorTransactionId
 *    and transfer.id <= cursorTransferId (no time condition). A cursor of -1 means "invalid".
 *  - checkpoint: table `balance_snapshot` (+ `balance_snapshot_meta`). A checkpoint (A, cx, cy)
 *    holds, per user, the sum of the events with createdAt <= A AND id <= cx (transfers: cy).
 */

import { DataSource, EntityManager, QueryRunner } from 'typeorm';
import BalanceService, { GetBalanceParameters, UpdateBalanceParameters } from '../../../../src/service/balance-service';
import BalanceResponse from '../../../../src/controller/response/balance-response';
import DineroTransformer from '../../../../src/entity/transformer/dinero-transformer';
import { toMySQLString } from '../../../../src/helpers/timestamps';
import { defaultPagination, PaginationParameters } from '../../../../src/helpers/pagination';
import { UserType } from '../../../../src/entity/user/user';
import Config from '../../../../src/config';

const POS = UserType.POINT_OF_SALE;
const FMT = '%Y-%m-%d %H:%i:%s.%f';
const LOCK = 'sudosos_balance_refresh';
const TS_RE = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d{1,6})?$/;

interface Cursor { tx: number; tr: number }
interface Meta { a: string; cx: number; cy: number; anchor: number }

/** Description of a set of ledger events; tx/tr are SQL predicates over aliases t / tr. */
interface EventSpec {
  tx: string;
  tr: string;
  /** Only events of these users (cannot be combined with `perUser`). */
  ids?: number[];
  /** Join `balance` and only take events beyond the per-user cursor (optionally capped). */
  perUser?: { cap?: Cursor; ids?: number[]; lb: Cursor };
  /** The predicates are a createdAt window: force the createdAt indexes. */
  window?: boolean;
}

function lit(ts: string): string {
  if (!TS_RE.test(ts)) throw new Error(`Invalid timestamp ${ts}`);
  return `'${ts}'`;
}

function list(ids: number[]): string {
  if (ids.length === 0) return 'NULL';
  return ids.map((i) => {
    const n = Number(i);
    if (!Number.isInteger(n)) throw new Error(`Invalid id ${i}`);
    return n;
  }).join(',');
}

export default class CachedBalanceService extends BalanceService {
  /** Create a checkpoint every this many new transactions + transfers. */
  public static SNAPSHOT_EVERY = 25000;

  /** Rows younger than this are not absorbed in the caches (in-flight inserts may still commit). */
  public static GRACE_SECONDS = 10;

  private static idxCache: { tx: string; tr: string } | undefined;

  public constructor(manager?: EntityManager) {
    super(manager);
  }

  private get sqlite(): boolean {
    return Config.get().database.isSqlite;
  }

  private q<T = any>(sql: string): Promise<T> {
    return this.manager.query(sql);
  }

  // ---------------------------------------------------------------------------------------------
  // SQL building blocks
  // ---------------------------------------------------------------------------------------------

  private async timeIndexes(): Promise<{ tx: string; tr: string }> {
    if (CachedBalanceService.idxCache) return CachedBalanceService.idxCache;
    const find = async (table: string) => {
      const rows = await this.q(`SHOW INDEX FROM \`${table}\` WHERE Column_name = 'createdAt' AND Seq_in_index = 1`);
      return rows[0]?.Key_name as string;
    };
    CachedBalanceService.idxCache = { tx: await find('transaction'), tr: await find('transfer') };
    return CachedBalanceService.idxCache;
  }

  /**
   * SQL returning (userId, amount, mt, mr): the signed sum of the described events per user, the
   * highest transaction id and the highest transfer id that contributed.
   */
  private eventsSql(s: EventSpec, idx: { tx: string; tr: string }): string {
    const rows = 'JOIN sub_transaction_row str ON str.subTransactionId = st.id '
      + 'JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision';
    const value = 'str.amount * pr.priceInclVat';
    const tHint = s.window ? ` FORCE INDEX (\`${idx.tx}\`)` : '';
    const trHint = s.window ? ` FORCE INDEX (\`${idx.tr}\`)` : '';
    const parts: string[] = [];

    if (!s.perUser && !s.ids) {
      // Everyone: one pass over the rows grouped per (buyer, seller) pair, then fanned out.
      parts.push('SELECT IF(k.s = 0, p.f, p.o) AS userId, SUM(IF(k.s = 0, -p.v, p.v)) AS amount, '
        + 'MAX(p.mt) AS mt, NULL AS mr '
        + 'FROM (SELECT t.fromId AS f, st.toId AS o, SUM(' + value + ') AS v, MAX(t.id) AS mt '
        + `FROM \`transaction\` t${tHint} JOIN sub_transaction st ON st.transactionId = t.id ${rows} `
        + `WHERE ${s.tx} GROUP BY t.fromId, st.toId) p `
        + 'JOIN (SELECT 0 AS s UNION ALL SELECT 1) k GROUP BY userId');
      parts.push('SELECT tr.fromId AS userId, -SUM(tr.amountInclVat) AS amount, NULL AS mt, MAX(tr.id) AS mr '
        + `FROM transfer tr${trHint} WHERE tr.fromId IS NOT NULL AND ${s.tr} GROUP BY tr.fromId`);
      parts.push('SELECT tr.toId AS userId, SUM(tr.amountInclVat) AS amount, NULL AS mt, MAX(tr.id) AS mr '
        + `FROM transfer tr${trHint} WHERE tr.toId IS NOT NULL AND ${s.tr} GROUP BY tr.toId`);
      return parts.join(' UNION ALL ');
    }

    const pu = s.perUser;
    // lb = lowest cursor in scope: a constant range bound so the planner scans only the id tail.
    const capTx = (col: string) => ` AND ${col} > ${pu?.lb.tx}${pu?.cap ? ` AND ${col} <= ${pu.cap.tx}` : ''}`;
    const capTr = (col: string) => ` AND ${col} > ${pu?.lb.tr}${pu?.cap ? ` AND ${col} <= ${pu.cap.tr}` : ''}`;
    const ids = pu ? pu.ids : s.ids;
    const idsB = (col: string) => (ids ? ` AND ${col} IN (${list(ids)})` : '');

    if (pu) {
      parts.push('SELECT t.fromId AS userId, -SUM(' + value + ') AS amount, MAX(t.id) AS mt, NULL AS mr '
        + 'FROM balance bc JOIN `transaction` t ON t.fromId = bc.userId AND bc.cursorTransactionId >= 0 '
        + `AND t.id > bc.cursorTransactionId${capTx('t.id')} `
        + `JOIN sub_transaction st ON st.transactionId = t.id ${rows} `
        + `WHERE ${s.tx}${idsB('bc.userId')} GROUP BY t.fromId`);
      parts.push('SELECT st.toId AS userId, SUM(' + value + ') AS amount, MAX(t.id) AS mt, NULL AS mr '
        + 'FROM balance bc JOIN sub_transaction st ON st.toId = bc.userId AND bc.cursorTransactionId >= 0 '
        + `AND st.transactionId > bc.cursorTransactionId${capTx('st.transactionId')} `
        + `JOIN \`transaction\` t ON t.id = st.transactionId ${rows} `
        + `WHERE ${s.tx}${idsB('bc.userId')} GROUP BY st.toId`);
      parts.push('SELECT tr.fromId AS userId, -SUM(tr.amountInclVat) AS amount, NULL AS mt, MAX(tr.id) AS mr '
        + 'FROM balance bc JOIN transfer tr ON tr.fromId = bc.userId AND bc.cursorTransferId >= 0 '
        + `AND tr.id > bc.cursorTransferId${capTr('tr.id')} `
        + `WHERE ${s.tr}${idsB('bc.userId')} GROUP BY tr.fromId`);
      parts.push('SELECT tr.toId AS userId, SUM(tr.amountInclVat) AS amount, NULL AS mt, MAX(tr.id) AS mr '
        + 'FROM balance bc JOIN transfer tr ON tr.toId = bc.userId AND bc.cursorTransferId >= 0 '
        + `AND tr.id > bc.cursorTransferId${capTr('tr.id')} `
        + `WHERE ${s.tr}${idsB('bc.userId')} GROUP BY tr.toId`);
      return parts.join(' UNION ALL ');
    }

    parts.push('SELECT t.fromId AS userId, -SUM(' + value + ') AS amount, MAX(t.id) AS mt, NULL AS mr '
      + `FROM \`transaction\` t${tHint} JOIN sub_transaction st ON st.transactionId = t.id ${rows} `
      + `WHERE ${s.tx}${idsB('t.fromId')} GROUP BY t.fromId`);
    parts.push('SELECT st.toId AS userId, SUM(' + value + ') AS amount, MAX(t.id) AS mt, NULL AS mr '
      + `FROM \`transaction\` t${tHint} JOIN sub_transaction st ON st.transactionId = t.id ${rows} `
      + `WHERE ${s.tx}${idsB('st.toId')} GROUP BY st.toId`);
    parts.push('SELECT tr.fromId AS userId, -SUM(tr.amountInclVat) AS amount, NULL AS mt, MAX(tr.id) AS mr '
      + `FROM transfer tr${trHint} WHERE ${s.tr}${idsB('tr.fromId')} GROUP BY tr.fromId`);
    parts.push('SELECT tr.toId AS userId, SUM(tr.amountInclVat) AS amount, NULL AS mt, MAX(tr.id) AS mr '
      + `FROM transfer tr${trHint} WHERE ${s.tr}${idsB('tr.toId')} GROUP BY tr.toId`);
    return parts.join(' UNION ALL ');
  }

  /** UNION of several event sets, summed per user. Columns: userId, amount (int), mt, mr. */
  private async combine(specs: EventSpec[]): Promise<string> {
    const idx = specs.some((s) => s.window) ? await this.timeIndexes() : { tx: '', tr: '' };
    // Specs without ids that are combined with spec with ids are not supported on purpose.
    const parts = specs.map((s) => this.eventsSql(s, idx));
    return 'SELECT y.userId AS userId, CAST(SUM(y.amount) AS SIGNED) AS amount, MAX(y.mt) AS mt, MAX(y.mr) AS mr '
      + `FROM (${parts.join(' UNION ALL ')}) y WHERE y.userId IS NOT NULL GROUP BY y.userId`;
  }

  // ---------------------------------------------------------------------------------------------
  // Watermarks, checkpoints
  // ---------------------------------------------------------------------------------------------

  /**
   * Highest transaction / transfer id that is old enough to be considered stable. Everything with
   * a lower id has committed (unless a writer holds a transaction open for longer than the grace
   * period). Reads never depend on this: they add the live tail beyond the cursor.
   */
  private async safeWatermark(q: (sql: string) => Promise<any>, grace: number): Promise<Cursor> {
    const pick = async (table: string) => {
      const rows = await q(`SELECT id FROM \`${table}\` WHERE updatedAt <= NOW(6) - INTERVAL ${Number(grace)} SECOND `
        + 'ORDER BY id DESC LIMIT 1');
      return rows.length ? Number(rows[0].id) : 0;
    };
    return { tx: await pick('transaction'), tr: await pick('transfer') };
  }

  private async metas(q: (sql: string) => Promise<any>): Promise<Meta[]> {
    const rows = await q(`SELECT DATE_FORMAT(asOf, '${FMT}') AS a, cursorTransactionId AS cx, `
      + 'cursorTransferId AS cy, anchor FROM balance_snapshot_meta ORDER BY asOf');
    return rows.map((r: any) => ({ a: r.a, cx: Number(r.cx), cy: Number(r.cy), anchor: Number(r.anchor) }));
  }

  private async maxCreatedAt(q: (sql: string) => Promise<any>): Promise<string | undefined> {
    const rows = await q(`SELECT DATE_FORMAT(GREATEST(COALESCE((SELECT MAX(createdAt) FROM \`transaction\`), '1000-01-01'), `
      + `COALESCE((SELECT MAX(createdAt) FROM transfer), '1000-01-01')), '${FMT}') AS m`);
    const m = rows[0]?.m as string;
    return m && !m.startsWith('1000-01-01') ? m : undefined;
  }

  /**
   * Add a checkpoint `next`, derived from checkpoint `prev` (or from nothing).
   * New content = prev + {prev.a < createdAt <= next.a, id <= next.cursor}
   *                    + {createdAt <= prev.a, prev.cursor < id <= next.cursor}.
   * @param ids only compute rows for these users (repair of invalidated users).
   */
  private async snapshotStep(
    q: (sql: string) => Promise<any>, prev: Meta | null, next: { a: string; cx: number; cy: number }, ids?: number[],
  ) {
    const specs: EventSpec[] = [];
    if (!prev) {
      specs.push({
        tx: `t.createdAt <= ${lit(next.a)} AND t.id <= ${next.cx}`,
        tr: `tr.createdAt <= ${lit(next.a)} AND tr.id <= ${next.cy}`,
        ids,
        window: true,
      });
    } else {
      specs.push({
        tx: `t.createdAt > ${lit(prev.a)} AND t.createdAt <= ${lit(next.a)} AND t.id <= ${next.cx}`,
        tr: `tr.createdAt > ${lit(prev.a)} AND tr.createdAt <= ${lit(next.a)} AND tr.id <= ${next.cy}`,
        ids,
        window: true,
      });
      if (next.cx > prev.cx || next.cy > prev.cy) {
        specs.push({
          tx: `t.createdAt <= ${lit(prev.a)} AND t.id > ${prev.cx} AND t.id <= ${next.cx}`,
          tr: `tr.createdAt <= ${lit(prev.a)} AND tr.id > ${prev.cy} AND tr.id <= ${next.cy}`,
          ids,
        });
      }
    }
    const d = await this.combine(specs);
    const base = prev ? `LEFT JOIN balance_snapshot s ON s.asOf = ${lit(prev.a)} AND s.userId = u.id ` : '';
    const sAmount = prev ? 'COALESCE(s.amount, 0) + ' : '';
    const sTx = prev ? 'COALESCE(s.lastTransactionId, -1)' : '-1';
    const sTr = prev ? 'COALESCE(s.lastTransferId, -1)' : '-1';
    await q('INSERT INTO balance_snapshot (asOf, userId, amount, lastTransactionId, lastTransferId) '
      + `SELECT ${lit(next.a)}, u.id, ${sAmount}COALESCE(d.amount, 0), `
      + `NULLIF(GREATEST(${sTx}, COALESCE(d.mt, -1)), -1), NULLIF(GREATEST(${sTr}, COALESCE(d.mr, -1)), -1) `
      + `FROM user u ${base}LEFT JOIN (${d}) d ON d.userId = u.id `
      + `WHERE u.type <> '${POS}'${ids ? ` AND u.id IN (${list(ids)})` : ''}`);
  }

  private async insertMeta(q: (sql: string) => Promise<any>, m: Meta) {
    await q('INSERT INTO balance_snapshot_meta (asOf, cursorTransactionId, cursorTransferId, anchor) '
      + `VALUES (${lit(m.a)}, ${m.cx}, ${m.cy}, ${m.anchor}) `
      + 'ON DUPLICATE KEY UPDATE cursorTransactionId = VALUES(cursorTransactionId), '
      + 'cursorTransferId = VALUES(cursorTransferId), anchor = VALUES(anchor)');
  }

  /** Build the checkpoint chain from scratch: one pass over the ledger in K createdAt windows. */
  private async buildInitialSnapshots(q: (sql: string) => Promise<any>, w: Cursor) {
    const last = await this.maxCreatedAt(q);
    if (!last || w.tx + w.tr === 0) return;
    const [{ lo }] = await q('SELECT COALESCE(MIN(id), 0) AS lo FROM `transaction`');
    const k = Math.max(1, Math.min(400, Math.ceil((w.tx + w.tr) / CachedBalanceService.SNAPSHOT_EVERY)));
    const times: string[] = [];
    for (let i = 1; i < k; i += 1) {
      const id = Math.ceil(Number(lo) + ((w.tx - Number(lo)) * i) / k);
      // eslint-disable-next-line no-await-in-loop
      const rows = await q(`SELECT DATE_FORMAT(createdAt, '${FMT}') AS a FROM \`transaction\` WHERE id >= ${id} ORDER BY id LIMIT 1`);
      const a = rows[0]?.a as string | undefined;
      if (a && a < last && (times.length === 0 || a > times[times.length - 1])) times.push(a);
    }
    times.push(last);
    let prev: Meta | null = null;
    for (const a of times) {
      const next = { a, cx: w.tx, cy: w.tr, anchor: w.tx + w.tr };
      // eslint-disable-next-line no-await-in-loop
      await this.snapshotStep(q, prev, next);
      // eslint-disable-next-line no-await-in-loop
      await this.insertMeta(q, next);
      prev = next;
    }
  }

  /** Bring checkpoint m up to the cursor w by adding the events that arrived since (late/back-dated ones). */
  private async rebase(q: (sql: string) => Promise<any>, m: Meta, w: Cursor) {
    const d = await this.combine([{
      tx: `t.createdAt <= ${lit(m.a)} AND t.id > ${m.cx} AND t.id <= ${w.tx}`,
      tr: `tr.createdAt <= ${lit(m.a)} AND tr.id > ${m.cy} AND tr.id <= ${w.tr}`,
    }]);
    await q('CREATE TEMPORARY TABLE IF NOT EXISTS balance_refresh_delta '
      + '(userId INT NOT NULL PRIMARY KEY, amount BIGINT NOT NULL, mt INT NULL, mr INT NULL)');
    await q('DELETE FROM balance_refresh_delta');
    await q(`INSERT INTO balance_refresh_delta ${d}`);
    await q('INSERT INTO balance_snapshot (asOf, userId, amount, lastTransactionId, lastTransferId) '
      + `SELECT ${lit(m.a)}, userId, amount, mt, mr FROM balance_refresh_delta `
      + 'ON DUPLICATE KEY UPDATE amount = balance_snapshot.amount + VALUES(amount), '
      + 'lastTransactionId = NULLIF(GREATEST(COALESCE(balance_snapshot.lastTransactionId, -1), COALESCE(VALUES(lastTransactionId), -1)), -1), '
      + 'lastTransferId = NULLIF(GREATEST(COALESCE(balance_snapshot.lastTransferId, -1), COALESCE(VALUES(lastTransferId), -1)), -1)');
    await q(`UPDATE balance_snapshot_meta SET cursorTransactionId = ${w.tx}, cursorTransferId = ${w.tr} WHERE asOf = ${lit(m.a)}`);
  }

  /** Recompute the checkpoint rows of users whose history was edited or deleted. */
  private async repairDirty(q: (sql: string) => Promise<any>, metas: Meta[]) {
    const dirty: number[] = (await q('SELECT userId FROM balance_dirty')).map((r: any) => Number(r.userId));
    if (dirty.length === 0) return;
    const nowStr = (await q(`SELECT DATE_FORMAT(NOW(6), '${FMT}') AS n`))[0].n as string;
    for (let i = 0; i < dirty.length; i += 500) {
      const chunk = dirty.slice(i, i + 500);
      // eslint-disable-next-line no-await-in-loop
      await q(`DELETE FROM balance_snapshot WHERE userId IN (${list(chunk)})`);
      let prev: Meta | null = null;
      for (const m of metas) {
        // eslint-disable-next-line no-await-in-loop
        await this.snapshotStep(q, prev, m, chunk);
        prev = m;
      }
      // eslint-disable-next-line no-await-in-loop
      await q(`DELETE FROM balance_dirty WHERE userId IN (${list(chunk)}) AND markedAt <= ${lit(nowStr)}`);
    }
  }

  // ---------------------------------------------------------------------------------------------
  // Head cache refresh
  // ---------------------------------------------------------------------------------------------

  /** Lowest valid head cursor in scope (the constant lower bound of the id tail). */
  private async minCursor(q: (sql: string) => Promise<any>, ids?: number[]): Promise<Cursor> {
    const rows = await q('SELECT MIN(cursorTransactionId) AS a, MIN(cursorTransferId) AS b FROM balance '
      + `WHERE cursorTransactionId >= 0 AND cursorTransferId >= 0${ids ? ` AND userId IN (${list(ids)})` : ''}`);
    return { tx: Number(rows[0]?.a ?? 0), tr: Number(rows[0]?.b ?? 0) };
  }

  private async refreshHead(q: (sql: string) => Promise<any>, ids: number[] | undefined, w: Cursor) {
    const uScope = ids ? ` AND u.id IN (${list(ids)})` : '';
    const bScope = ids ? ` AND b.userId IN (${list(ids)})` : '';

    await q('INSERT IGNORE INTO balance (createdAt, updatedAt, version, userId, amount, cursorTransactionId, cursorTransferId) '
      + `SELECT NOW(6), NOW(6), 1, u.id, 0, -1, -1 FROM user u WHERE u.type <> '${POS}'${uScope}`);

    await q('CREATE TEMPORARY TABLE IF NOT EXISTS balance_refresh_delta '
      + '(userId INT NOT NULL PRIMARY KEY, amount BIGINT NOT NULL, mt INT NULL, mr INT NULL)');

    // (1) rows that are missing or invalid: rebuild from the newest checkpoint (or from scratch).
    const invalid: number[] = (await q('SELECT b.userId FROM balance b WHERE (b.cursorTransactionId < 0 OR b.cursorTransferId < 0)'
      + `${bScope}`)).map((r: any) => Number(r.userId));
    if (invalid.length > 0) {
      const metas = await this.metas(q);
      const latest = metas.length ? metas[metas.length - 1] : null;
      const dirtyRows: number[] = (await q(`SELECT userId FROM balance_dirty WHERE userId IN (${list(invalid)})`))
        .map((r: any) => Number(r.userId));
      const dirtySet = new Set(dirtyRows);
      const groups: { ids: number[]; snap: Meta | null }[] = [];
      const fromSnap = latest ? invalid.filter((i) => !dirtySet.has(i)) : [];
      const fromZero = latest ? dirtyRows : invalid;
      if (fromSnap.length) groups.push({ ids: fromSnap, snap: latest });
      if (fromZero.length) groups.push({ ids: fromZero, snap: null });
      for (const g of groups) {
        const small = g.ids.length <= 400;
        const specs: EventSpec[] = g.snap ? [
          {
            tx: `t.createdAt > ${lit(g.snap.a)} AND t.id <= ${w.tx}`,
            tr: `tr.createdAt > ${lit(g.snap.a)} AND tr.id <= ${w.tr}`,
            ids: small ? g.ids : undefined,
            window: true,
          },
          {
            tx: `t.createdAt <= ${lit(g.snap.a)} AND t.id > ${g.snap.cx} AND t.id <= ${w.tx}`,
            tr: `tr.createdAt <= ${lit(g.snap.a)} AND tr.id > ${g.snap.cy} AND tr.id <= ${w.tr}`,
            ids: small ? g.ids : undefined,
          },
        ] : [{
          tx: `t.id <= ${w.tx}`, tr: `tr.id <= ${w.tr}`, ids: small ? g.ids : undefined,
        }];
        // eslint-disable-next-line no-await-in-loop
        const d = await this.combine(specs);
        // eslint-disable-next-line no-await-in-loop
        await q('DELETE FROM balance_refresh_delta');
        // eslint-disable-next-line no-await-in-loop
        await q(`INSERT INTO balance_refresh_delta ${d}`);
        const sJoin = g.snap ? `LEFT JOIN balance_snapshot s ON s.asOf = ${lit(g.snap.a)} AND s.userId = b.userId ` : '';
        const sAmount = g.snap ? 'COALESCE(s.amount, 0) + ' : '';
        const sTx = g.snap ? 'COALESCE(s.lastTransactionId, -1)' : '-1';
        const sTr = g.snap ? 'COALESCE(s.lastTransferId, -1)' : '-1';
        // eslint-disable-next-line no-await-in-loop
        await q(`UPDATE balance b ${sJoin}LEFT JOIN balance_refresh_delta d ON d.userId = b.userId `
          + `SET b.amount = ${sAmount}COALESCE(d.amount, 0), `
          + `b.lastTransactionId = NULLIF(GREATEST(${sTx}, COALESCE(d.mt, -1)), -1), `
          + `b.lastTransferId = NULLIF(GREATEST(${sTr}, COALESCE(d.mr, -1)), -1), `
          + `b.cursorTransactionId = ${w.tx}, b.cursorTransferId = ${w.tr}, b.updatedAt = NOW(6) `
          + `WHERE b.userId IN (${list(g.ids)}) AND (b.cursorTransactionId < 0 OR b.cursorTransferId < 0)`);
      }
    }

    // (2) valid rows: add the events in (cursor, w] and move the cursor.
    const d = await this.combine([{
      tx: '1=1', tr: '1=1', perUser: { cap: w, ids, lb: await this.minCursor(q, ids) },
    }]);
    await q('DELETE FROM balance_refresh_delta');
    await q(`INSERT INTO balance_refresh_delta ${d}`);
    await q('UPDATE balance b JOIN balance_refresh_delta d ON d.userId = b.userId '
      + 'SET b.amount = b.amount + d.amount, '
      + 'b.lastTransactionId = NULLIF(GREATEST(COALESCE(b.lastTransactionId, -1), COALESCE(d.mt, -1)), -1), '
      + 'b.lastTransferId = NULLIF(GREATEST(COALESCE(b.lastTransferId, -1), COALESCE(d.mr, -1)), -1), '
      + `b.cursorTransactionId = ${w.tx}, b.cursorTransferId = ${w.tr}, b.updatedAt = NOW(6) `
      + 'WHERE b.cursorTransactionId >= 0 AND b.cursorTransferId >= 0 '
      + `AND (b.cursorTransactionId < ${w.tx} OR b.cursorTransferId < ${w.tr})${bScope}`);
    await q(`UPDATE balance b SET b.cursorTransactionId = ${w.tx}, b.cursorTransferId = ${w.tr} `
      + 'WHERE b.cursorTransactionId >= 0 AND b.cursorTransferId >= 0 '
      + `AND (b.cursorTransactionId < ${w.tx} OR b.cursorTransferId < ${w.tr})${bScope}`);
    await q('DROP TEMPORARY TABLE IF EXISTS balance_refresh_delta');
  }

  /** DDL: idempotent. Needs ALTER/CREATE/INDEX privileges (a real deployment would use a migration). */
  public async ensureSchema() {
    await this.q('ALTER TABLE balance ADD COLUMN IF NOT EXISTS cursorTransactionId INT NOT NULL DEFAULT -1, '
      + 'ADD COLUMN IF NOT EXISTS cursorTransferId INT NOT NULL DEFAULT -1');
    await this.q('CREATE TABLE IF NOT EXISTS balance_snapshot_meta ('
      + 'asOf DATETIME(6) NOT NULL PRIMARY KEY, cursorTransactionId INT NOT NULL, cursorTransferId INT NOT NULL, '
      + 'anchor INT NOT NULL) ENGINE=InnoDB');
    await this.q('CREATE TABLE IF NOT EXISTS balance_snapshot ('
      + 'asOf DATETIME(6) NOT NULL, userId INT NOT NULL, amount BIGINT NOT NULL, '
      + 'lastTransactionId INT NULL, lastTransferId INT NULL, PRIMARY KEY (asOf, userId)) ENGINE=InnoDB');
    await this.q('CREATE TABLE IF NOT EXISTS balance_dirty ('
      + 'userId INT NOT NULL PRIMARY KEY, markedAt DATETIME(6) NOT NULL) ENGINE=InnoDB');
    await this.q('CREATE INDEX IF NOT EXISTS IDX_sub_transaction_to_transaction ON sub_transaction (toId, transactionId)');
  }

  /**
   * The single set-based refresh. Without options it
   *  1. brings every checkpoint up to the stable watermark (late / back-dated rows),
   *  2. rebuilds the checkpoints of users whose history was edited (`balance_dirty`),
   *  3. adds a new checkpoint when SNAPSHOT_EVERY events have arrived,
   *  4. advances the head cache of every user to the watermark (and rebuilds missing rows from the
   *     newest checkpoint).
   * It only scans the events that arrived since the previous run. Safe to run concurrently with
   * writers and readers; refreshes are serialised with a database lock.
   */
  public async refreshBalances(opts: { ids?: number[]; headOnly?: boolean; graceSeconds?: number } = {}): Promise<void> {
    if (this.sqlite) {
      await super.updateBalances({ ids: opts.ids });
      return;
    }
    const grace = opts.graceSeconds ?? CachedBalanceService.GRACE_SECONDS;
    const qr: QueryRunner = this.manager.connection.createQueryRunner();
    await qr.connect();
    const q = (sql: string) => qr.query(sql);
    try {
      const got = await q(`SELECT GET_LOCK('${LOCK}', 900) AS ok`);
      if (Number(got[0].ok) !== 1) throw new Error('Could not acquire the balance refresh lock');
      try {
        let w = await this.safeWatermark(q, grace);
        let metas = await this.metas(q);
        const latestCx = metas.length ? metas[metas.length - 1].cx : 0;
        const latestCy = metas.length ? metas[metas.length - 1].cy : 0;
        w = { tx: Math.max(w.tx, latestCx), tr: Math.max(w.tr, latestCy) };

        if (!opts.ids && !opts.headOnly) {
          if (metas.length === 0) {
            await this.buildInitialSnapshots(q, w);
          } else {
            // Only snapshots with asOf >= the oldest createdAt among the new rows can have late rows;
            // all others just move their cursor (one UPDATE).
            const lagging = metas.filter((m) => m.cx < w.tx || m.cy < w.tr);
            if (lagging.length > 0) {
              const loTx = Math.min(...lagging.map((m) => m.cx));
              const loTr = Math.min(...lagging.map((m) => m.cy));
              const [tail] = await q(`SELECT DATE_FORMAT(LEAST(COALESCE((SELECT MIN(createdAt) FROM \`transaction\` WHERE id > ${loTx} AND id <= ${w.tx}), '9999-12-31'), `
                + `COALESCE((SELECT MIN(createdAt) FROM transfer WHERE id > ${loTr} AND id <= ${w.tr}), '9999-12-31')), '${FMT}') AS m`);
              const tailMin = tail.m as string;
              for (const m of lagging) {
                // eslint-disable-next-line no-await-in-loop
                if (m.a >= tailMin) await this.rebase(q, m, w);
                // eslint-disable-next-line no-await-in-loop
                else await q(`UPDATE balance_snapshot_meta SET cursorTransactionId = ${w.tx}, cursorTransferId = ${w.tr} WHERE asOf = ${lit(m.a)}`);
              }
            }
            metas = await this.metas(q);
            await this.repairDirty(q, metas);
            const last = metas[metas.length - 1];
            const maxA = await this.maxCreatedAt(q);
            if (maxA && maxA > last.a && w.tx + w.tr - last.anchor >= CachedBalanceService.SNAPSHOT_EVERY) {
              const next = { a: maxA, cx: w.tx, cy: w.tr, anchor: w.tx + w.tr };
              await this.snapshotStep(q, last, next);
              await this.insertMeta(q, next);
            }
          }
          await q('DROP TEMPORARY TABLE IF EXISTS balance_refresh_delta');
        }
        await this.refreshHead(q, opts.ids, w);
      } finally {
        await q(`SELECT RELEASE_LOCK('${LOCK}')`);
      }
    } finally {
      await qr.release();
    }
  }

  /** Same contract as the original: bring the caches up to date. */
  public async updateBalances(params: UpdateBalanceParameters): Promise<void> {
    await this.refreshBalances({ ids: params.ids });
  }

  /**
   * Invalidate the cache of users whose history was edited or deleted. The head rows are dropped
   * and the users are marked dirty: their checkpoints are ignored until the next refresh repairs
   * them. Adding new events never requires this.
   */
  public async clearBalanceCache(ids?: number | number[]) {
    if (this.sqlite) {
      await super.clearBalanceCache(ids);
      return;
    }
    if (ids === undefined) {
      await this.q('DELETE FROM balance');
      await this.q('DELETE FROM balance_snapshot');
      await this.q('DELETE FROM balance_snapshot_meta');
      await this.q('DELETE FROM balance_dirty');
      return;
    }
    const arr = Array.isArray(ids) ? ids : [ids];
    if (arr.length === 0) return;
    await this.q(`DELETE FROM balance WHERE userId IN (${list(arr)})`);
    await this.q('INSERT INTO balance_dirty (userId, markedAt) VALUES '
      + `${arr.map((i) => `(${Number(i)}, NOW(6))`).join(',')} ON DUPLICATE KEY UPDATE markedAt = NOW(6)`);
  }

  // ---------------------------------------------------------------------------------------------
  // Reads
  // ---------------------------------------------------------------------------------------------

  private static iso(raw: any): string | null {
    return raw ? new Date(raw).toISOString() : null;
  }

  private static toResponse(r: any, date: Date): BalanceResponse {
    const money = (v: any) => DineroTransformer.Instance.from(Number(v)).toObject();
    return {
      id: r.id,
      firstName: r.firstName,
      lastName: r.lastName,
      nickname: r.nickname,
      type: r.type,
      date: date.toISOString(),
      amount: money(r.amount),
      lastTransactionId: Number(r.lastTransactionId),
      lastTransactionDate: CachedBalanceService.iso(r.lastTransactionDate),
      lastTransferId: Number(r.lastTransferId),
      fine: r.fine ? money(r.fine) : null,
      fineSince: CachedBalanceService.iso(r.fineSince),
      fineWaived: r.fine && r.fineWaived ? money(r.fineWaived) : null,
      nrFines: Number(r.nrFines) ?? 0,
      memberId: r.memberId ?? null,
    };
  }

  /** Users in the scope without a valid head row -> repair them (cheap, set-based, from a checkpoint). */
  private async ensureHead(ids?: number[]) {
    const rows = await this.q('SELECT u.id FROM user u LEFT JOIN balance b ON b.userId = u.id '
      + `WHERE u.type <> '${POS}' AND (b.userId IS NULL OR b.cursorTransactionId < 0 OR b.cursorTransferId < 0)`
      + `${ids ? ` AND u.id IN (${list(ids)})` : ''}`);
    if (rows.length === 0) return;
    const missing = rows.map((r: any) => Number(r.id));
    await this.refreshBalances({ ids: missing.length <= 5000 ? missing : undefined, headOnly: true });
  }

  public async getBalances(
    params: GetBalanceParameters, pagination: PaginationParameters = {},
  ): Promise<[BalanceResponse[], number]> {
    if (this.sqlite) return super.getBalances(params, pagination);
    const {
      ids, date, minBalance, maxBalance, hasFine, minFine, maxFine, userTypes, orderDirection, orderBy, allowDeleted, inactive,
    } = params;
    if (ids?.length === 0) return [[], 0];

    // Decide: head cache (everything up to now) or checkpoint + window (historic).
    const d = date ? toMySQLString(date) : undefined;
    let historic = false;
    if (d !== undefined) {
      const maxA = await this.maxCreatedAt((s) => this.q(s));
      historic = maxA !== undefined && d < maxA;
      if (historic) {
        // Compare in SQL: the string compare above is only a pre-filter on identical formats.
        const [{ h }] = await this.q(`SELECT (CAST(${lit(d)} AS DATETIME(6)) >= CAST(${lit(maxA)} AS DATETIME(6))) AS h`);
        historic = Number(h) === 0;
      }
    }

    let sql = '';
    let rows: any[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      if (!historic) {
        // eslint-disable-next-line no-await-in-loop
        await this.ensureHead(ids);
      }
      // eslint-disable-next-line no-await-in-loop
      sql = historic ? await this.historicSql(d!, ids) : await this.headSql(ids);
      sql = this.wrap(sql, {
        minBalance, maxBalance, hasFine, minFine, maxFine, userTypes, orderDirection, orderBy, allowDeleted, inactive,
      }, ids);
      const take = pagination.skip || pagination.take ? pagination.take || defaultPagination() : pagination.take;
      let recordsQuery = sql;
      if (take) recordsQuery += `limit ${Number(take)} `;
      if (pagination.skip) recordsQuery += `offset ${Number(pagination.skip)} `;
      // eslint-disable-next-line no-await-in-loop
      rows = await this.q(recordsQuery);
      if (historic || !rows.some((r: any) => Number(r.cached) === 0)) break;
    }

    const take = pagination.skip || pagination.take ? pagination.take || defaultPagination() : pagination.take;
    const count = take || pagination.skip
      ? Number((await this.q(`SELECT COUNT(*) AS c FROM (${sql}) cnt`))[0].c)
      : rows.length;
    return [rows.map((r) => CachedBalanceService.toResponse(r, date ?? new Date())), count];
  }

  /** (userId, base amount, deltas) for "everything up to now": head cache + the live tail. */
  private async headSql(ids?: number[]): Promise<string> {
    const lb = await this.minCursor((s) => this.q(s), ids);
    const delta = await this.combine([{ tx: '1=1', tr: '1=1', perUser: { ids, lb } }]);
    return 'SELECT u.id AS id, u.firstName AS firstName, u.lastName AS lastName, u.nickname AS nickname, '
      + 'u.type AS type, u.deleted AS deleted, u.active AS active, '
      + 'COALESCE(b.amount, 0) + COALESCE(d.amount, 0) AS amount, '
      + 'GREATEST(COALESCE(b.lastTransactionId, -1), COALESCE(d.mt, -1)) AS lastTransactionId, '
      + 'GREATEST(COALESCE(b.lastTransferId, -1), COALESCE(d.mr, -1)) AS lastTransferId, '
      + '(b.userId IS NOT NULL AND b.cursorTransactionId >= 0 AND b.cursorTransferId >= 0) AS cached '
      + 'FROM user u LEFT JOIN balance b ON b.userId = u.id '
      + `LEFT JOIN (${delta}) d ON d.userId = u.id `;
  }

  /** Checkpoint at or before `d` + window (A, d] + events that are in the id tail but older than A. */
  private async historicSql(d: string, ids?: number[]): Promise<string> {
    const rows = await this.q('SELECT DATE_FORMAT(asOf, \'' + FMT + '\') AS a, cursorTransactionId AS cx, '
      + `cursorTransferId AS cy FROM balance_snapshot_meta WHERE asOf <= CAST(${lit(d)} AS DATETIME(6)) `
      + 'ORDER BY asOf DESC LIMIT 1');
    const snap = rows[0] ? { a: rows[0].a as string, cx: Number(rows[0].cx), cy: Number(rows[0].cy) } : null;
    const dirty: number[] = snap
      ? (await this.q(`SELECT userId FROM balance_dirty${ids ? ` WHERE userId IN (${list(ids)})` : ''}`)).map((r: any) => Number(r.userId))
      : [];

    const specs: EventSpec[] = [];
    if (snap) {
      specs.push({
        tx: `t.createdAt > ${lit(snap.a)} AND t.createdAt <= ${lit(d)}`,
        tr: `tr.createdAt > ${lit(snap.a)} AND tr.createdAt <= ${lit(d)}`,
        ids,
        window: true,
      });
      specs.push({
        tx: `t.id > ${snap.cx} AND t.createdAt <= ${lit(snap.a)}`,
        tr: `tr.id > ${snap.cy} AND tr.createdAt <= ${lit(snap.a)}`,
        ids,
      });
      if (dirty.length > 0) {
        // The checkpoint rows of these users are not trustworthy: recompute their share from the ledger.
        specs.push({
          tx: `t.id <= ${snap.cx} AND t.createdAt <= ${lit(snap.a)}`,
          tr: `tr.id <= ${snap.cy} AND tr.createdAt <= ${lit(snap.a)}`,
          ids: dirty,
        });
      }
    } else {
      specs.push({
        tx: `t.createdAt <= ${lit(d)}`, tr: `tr.createdAt <= ${lit(d)}`, ids, window: true,
      });
    }
    const delta = await this.combine(specs);
    const dirtyCond = dirty.length > 0 ? ` AND s.userId NOT IN (${list(dirty)})` : '';
    const base = snap ? `LEFT JOIN balance_snapshot s ON s.asOf = ${lit(snap.a)} AND s.userId = u.id${dirtyCond} ` : '';
    return 'SELECT u.id AS id, u.firstName AS firstName, u.lastName AS lastName, u.nickname AS nickname, '
      + 'u.type AS type, u.deleted AS deleted, u.active AS active, '
      + `${snap ? 'COALESCE(s.amount, 0) + ' : ''}COALESCE(d.amount, 0) AS amount, `
      + `GREATEST(${snap ? 'COALESCE(s.lastTransactionId, -1)' : '-1'}, COALESCE(d.mt, -1)) AS lastTransactionId, `
      + `GREATEST(${snap ? 'COALESCE(s.lastTransferId, -1)' : '-1'}, COALESCE(d.mr, -1)) AS lastTransferId, `
      + '1 AS cached '
      + `FROM user u ${base}LEFT JOIN (${delta}) d ON d.userId = u.id `;
  }

  /** User filters, fines, member id, ordering around the per-user amount query. */
  private wrap(inner: string, f: Partial<GetBalanceParameters>, ids?: number[]): string {
    let sql = 'SELECT ub.id AS id, ub.firstName AS firstName, ub.lastName AS lastName, ub.nickname AS nickname, '
      + 'ub.type AS type, ub.amount AS amount, ub.lastTransactionId AS lastTransactionId, '
      + 'ub.lastTransferId AS lastTransferId, ub.cached AS cached, lt.createdAt AS lastTransactionDate, '
      + 'f.fine AS fine, f.fineSince AS fineSince, f.fineWaived AS fineWaived, f.nrFines AS nrFines, '
      + 'mu.memberId AS memberId '
      + `FROM (${inner} WHERE u.type <> '${POS}'`;
    if (ids !== undefined) sql += ` AND u.id IN (${list(ids)})`;
    if (!f.allowDeleted) sql += ' AND u.deleted = 0';
    if (f.inactive) sql += ' AND u.active = 0';
    if (f.userTypes !== undefined) sql += ` AND u.type IN (${f.userTypes.map((t) => `'${t}'`).join(',')})`;
    sql += ') ub '
      + 'LEFT JOIN `transaction` lt ON lt.id = ub.lastTransactionId '
      + 'LEFT JOIN ( SELECT SUM(fine.amount) AS fine, MAX(user_fine_group.createdAt) AS fineSince, '
      + 'MAX(transfer.amountInclVat) AS fineWaived, COUNT(fine.id) AS nrFines, user.id AS id '
      + 'FROM fine INNER JOIN user_fine_group ON fine.userFineGroupId = user_fine_group.id '
      + 'INNER JOIN user ON user_fine_group.userId = user.id '
      + 'LEFT JOIN transfer ON user_fine_group.waivedTransferId = transfer.id '
      + `WHERE user.currentFinesId = user_fine_group.id${ids !== undefined ? ` AND user.id IN (${list(ids)})` : ''} `
      + 'GROUP BY user.id ) f ON f.id = ub.id '
      + 'LEFT JOIN member_user mu ON mu.userId = ub.id WHERE 1 = 1 ';
    if (f.minBalance !== undefined) sql += `AND ub.amount >= ${f.minBalance.getAmount()} `;
    if (f.maxBalance !== undefined) sql += `AND ub.amount <= ${f.maxBalance.getAmount()} `;
    if (f.hasFine === false) sql += 'AND f.fine IS NULL ';
    if (f.hasFine === true) sql += 'AND f.fine IS NOT NULL ';
    if (f.minFine !== undefined) sql += `AND f.fine >= ${f.minFine.getAmount()} `;
    if (f.maxFine !== undefined) sql += `AND f.fine <= ${f.maxFine.getAmount()} `;
    if (f.orderBy !== undefined) sql += `ORDER BY ${f.orderBy} ${f.orderDirection ?? ''} `;
    return sql;
  }
}

/** Idempotent DDL + initial checkpoint chain + head cache. Timed separately by the callers. */
export async function prepare(dataSource: DataSource): Promise<void> {
  if (Config.get().database.isSqlite) return;
  const svc = new CachedBalanceService(dataSource.manager);
  await svc.ensureSchema();
  await svc.refreshBalances({ graceSeconds: 0 });
}
