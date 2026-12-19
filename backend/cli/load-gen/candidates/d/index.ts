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
 * Candidate d: time-bucketed balance checkpoints.
 *
 * `balance_period` holds, per user and per closed calendar period, the net balance change and the
 * highest transaction / transfer id that moved it. Periods form a nested chain of grains (default
 * month + day): every closed day has a row, and every month that is fully closed has a row too.
 * A balance at T is the sum of
 *   - month rows with periodStart < cut(month),
 *   - day rows with cut(month) <= periodStart < cut(day),
 *   - a live ledger scan of events with cut(day) <= createdAt [<= T],
 * where cut(g) = min(floor_g(T), floor_g(closedUntil)). Periods partition events by
 * `periodStart <= createdAt < periodEnd`, so every event is counted exactly once, whatever
 * timestamp ties exist.
 *
 * All period arithmetic is done on the naive DATETIME strings the database stores (treated as UTC
 * calendar components in JS), so no time zone or DST conversion ever happens on stored values.
 *
 * See NOTES.md for the full design, the write path and the invalidation rules.
 */
import { DataSource, EntityManager } from 'typeorm';
import BalanceService, { GetBalanceParameters, UpdateBalanceParameters } from '../../../../src/service/balance-service';
import BalanceResponse from '../../../../src/controller/response/balance-response';
import DineroTransformer from '../../../../src/entity/transformer/dinero-transformer';
import { defaultPagination, PaginationParameters } from '../../../../src/helpers/pagination';
import { toMySQLString } from '../../../../src/helpers/timestamps';
import { UserType } from '../../../../src/entity/user/user';
import Config from '../../../../src/config';

type Grain = 'month' | 'week' | 'day';

const GRAIN_CODE: Record<Grain, string> = { month: 'M', week: 'W', day: 'D' };

/**
 * Grains, coarse to fine. Each grain must be a union of periods of the next finer grain
 * (month > day and week > day are valid chains; month > week is not).
 */
function configuredGrains(): Grain[] {
  const raw = (process.env.BP_GRAINS ?? 'month,day').split(',').map((g) => g.trim()) as Grain[];
  raw.forEach((g) => {
    if (!GRAIN_CODE[g]) throw new Error(`Unknown balance period grain '${g}'`);
  });
  for (let i = 0; i + 1 < raw.length; i += 1) {
    if (raw[i + 1] !== 'day') throw new Error(`Grain '${raw[i]}' must be followed by 'day'`);
  }
  return raw;
}

/** A period is only closed this long after it ended, so in-flight inserts have committed. */
const CLOSE_LAG_MS = 60 * 60 * 1000;

const NEVER = '0000-01-01 00:00:00';

function pad(i: number, n = 2): string {
  return String(i).padStart(n, '0');
}

/** Format UTC calendar components of `d` as a naive 'YYYY-MM-DD HH:MM:SS' string. */
function fmtNaive(d: Date): string {
  return `${pad(d.getUTCFullYear(), 4)}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())} `
    + `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())}`;
}

/** Parse the date part of a naive datetime string as UTC midnight. */
function parseNaiveDay(s: string): Date {
  return new Date(Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))));
}

/** Start of the period of `grain` containing the naive datetime `s`. */
export function floorNaive(grain: Grain, s: string): string {
  if (grain === 'day') return `${s.slice(0, 10)} 00:00:00`;
  if (grain === 'month') return `${s.slice(0, 7)}-01 00:00:00`;
  const d = parseNaiveDay(s);
  d.setUTCDate(d.getUTCDate() - ((d.getUTCDay() + 6) % 7));
  return fmtNaive(d);
}

function addMonthNaive(s: string): string {
  const d = parseNaiveDay(s);
  d.setUTCMonth(d.getUTCMonth() + 1, 1);
  return fmtNaive(d);
}

/** Start of the period of `grain` following the one that starts at `s`. */
function nextNaive(grain: Grain, s: string): string {
  if (grain === 'month') return addMonthNaive(s);
  const d = parseNaiveDay(s);
  d.setUTCDate(d.getUTCDate() + (grain === 'week' ? 7 : 1));
  return fmtNaive(d);
}

/** Smallest `grain` boundary >= s. */
function ceilNaive(grain: Grain, s: string): string {
  const f = floorNaive(grain, s);
  return f === s ? f : nextNaive(grain, f);
}

function minStr(a: string, b: string): string {
  return a < b ? a : b;
}

interface PeriodState {
  grains: string;
  closedUntil: string;
  builtRowId: number;
  builtTransferId: number;
}

interface Dialect {
  sqlite: boolean;
  /** SQL expression: start of the `grain` period containing the datetime expression `x`. */
  floor(grain: Grain, x: string): string;
  /** SQL expression formatting datetime expression `x` as 'YYYY-MM-DD HH:MM:SS'. */
  fmt(x: string): string;
}

function dialect(): Dialect {
  const sqlite = Config.get().database.isSqlite;
  if (sqlite) {
    return {
      sqlite,
      floor: (g, x) => {
        if (g === 'day') return `strftime('%Y-%m-%d 00:00:00', ${x})`;
        if (g === 'month') return `strftime('%Y-%m-01 00:00:00', ${x})`;
        return `strftime('%Y-%m-%d 00:00:00', ${x}, 'weekday 0', '-6 days')`;
      },
      fmt: (x) => `strftime('%Y-%m-%d %H:%M:%S', ${x})`,
    };
  }
  return {
    sqlite,
    floor: (g, x) => {
      if (g === 'day') return `DATE_FORMAT(${x}, '%Y-%m-%d 00:00:00')`;
      if (g === 'month') return `DATE_FORMAT(${x}, '%Y-%m-01 00:00:00')`;
      return `DATE_FORMAT(${x} - INTERVAL WEEKDAY(${x}) DAY, '%Y-%m-%d 00:00:00')`;
    },
    fmt: (x) => `DATE_FORMAT(${x}, '%Y-%m-%d %H:%i:%s')`,
  };
}

function inList(ids: number[]): string {
  return new Array(ids.length).fill('?').join(',');
}

/** Ledger value of one sub_transaction_row, from the seller's (toId) point of view. */
const ROW_VALUE = 'str.amount * pr.priceInclVat';
const TX_JOINS = 'FROM `transaction` t '
  + 'INNER JOIN sub_transaction st ON st.transactionId = t.id '
  + 'INNER JOIN sub_transaction_row str ON str.subTransactionId = st.id '
  + 'INNER JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision ';

/**
 * Ledger events with lo <= createdAt < hi (hi undefined: no upper bound; hiInclusive: <= hi),
 * as rows (userId, [ps,] net, txId, tfId). When `grain` is given the rows are grouped per
 * (user, period start `ps`); otherwise per user. When `ids` is given only those users are returned.
 */
function ledgerSql(d: Dialect, params: any[], lo: string, hi: string | undefined, hiInclusive: boolean,
  ids: number[] | undefined, grain?: Grain): string {
  const range = (col: string) => {
    let r = `${col} >= ? `;
    params.push(lo);
    if (hi !== undefined) {
      r += `AND ${col} ${hiInclusive ? '<=' : '<'} ? `;
      params.push(hi);
    }
    return r;
  };
  const ps = (col: string) => (grain ? `${d.floor(grain, col)}` : 'NULL');
  const groupPs = grain ? ', ps' : '';
  const branches: string[] = [];

  if (ids === undefined) {
    // One pass over the rows: aggregate per (buyer, seller[, period]) and unpivot to both sides.
    let inner = `SELECT t.fromId AS fromId, st.toId AS toId, ${ps('t.createdAt')} AS ps, `
      + `SUM(${ROW_VALUE}) AS v, MAX(t.id) AS tx ${TX_JOINS} WHERE ${range('t.createdAt')}`;
    inner += `GROUP BY t.fromId, st.toId${groupPs}`;
    branches.push('SELECT CASE WHEN k.k = 0 THEN a.fromId ELSE a.toId END AS userId, a.ps AS ps, '
      + 'CASE WHEN k.k = 0 THEN -a.v ELSE a.v END AS net, a.tx AS txId, NULL AS tfId '
      + `FROM (${inner}) a CROSS JOIN (SELECT 0 AS k UNION ALL SELECT 1 AS k) k`);
  } else {
    let buyer = `SELECT t.fromId AS userId, ${ps('t.createdAt')} AS ps, -SUM(${ROW_VALUE}) AS net, `
      + `MAX(t.id) AS txId, NULL AS tfId ${TX_JOINS} WHERE t.fromId IN (${inList(ids)}) AND `;
    params.push(...ids);
    buyer += `${range('t.createdAt')}GROUP BY t.fromId${groupPs}`;
    branches.push(buyer);
    let seller = `SELECT st.toId AS userId, ${ps('t.createdAt')} AS ps, SUM(${ROW_VALUE}) AS net, `
      + `MAX(t.id) AS txId, NULL AS tfId ${TX_JOINS} WHERE st.toId IN (${inList(ids)}) AND `;
    params.push(...ids);
    seller += `${range('t.createdAt')}GROUP BY st.toId${groupPs}`;
    branches.push(seller);
  }

  (['fromId', 'toId'] as const).forEach((side) => {
    let q = `SELECT tr.${side} AS userId, ${ps('tr.createdAt')} AS ps, `
      + `${side === 'fromId' ? '-' : ''}SUM(tr.amountInclVat) AS net, NULL AS txId, MAX(tr.id) AS tfId `
      + `FROM transfer tr WHERE tr.${side} IS NOT NULL AND `;
    if (ids !== undefined) {
      q += `tr.${side} IN (${inList(ids)}) AND `;
      params.push(...ids);
    }
    q += `${range('tr.createdAt')}GROUP BY tr.${side}${groupPs}`;
    branches.push(q);
  });

  return branches.join(' UNION ALL ');
}

async function ensureIndex(m: EntityManager, d: Dialect, table: string, name: string, cols: string): Promise<void> {
  if (d.sqlite) {
    await m.query(`CREATE INDEX IF NOT EXISTS ${name} ON ${table} (${cols})`);
    return;
  }
  const [row] = await m.query('SELECT COUNT(*) AS c FROM information_schema.statistics '
    + 'WHERE table_schema = DATABASE() AND table_name = ? AND index_name = ?', [table, name]);
  if (Number(row.c) === 0) await m.query(`CREATE INDEX ${name} ON \`${table}\` (${cols})`);
}

async function createSchema(m: EntityManager): Promise<void> {
  const d = dialect();
  if (d.sqlite) {
    await m.query('CREATE TABLE IF NOT EXISTS balance_period (grain varchar(1) NOT NULL, userId integer NOT NULL, '
      + 'periodStart varchar(19) NOT NULL, net bigint NOT NULL, lastTransactionId integer NULL, '
      + 'lastTransferId integer NULL, PRIMARY KEY (userId, grain, periodStart))');
    await m.query('CREATE TABLE IF NOT EXISTS balance_period_state (id integer PRIMARY KEY, grains varchar(32) NOT NULL, '
      + 'closedUntil varchar(19) NOT NULL, builtRowId integer NOT NULL, builtTransferId integer NOT NULL)');
  } else {
    await m.query('CREATE TABLE IF NOT EXISTS balance_period (grain char(1) NOT NULL, userId int NOT NULL, '
      + 'periodStart datetime NOT NULL, net bigint NOT NULL, lastTransactionId int NULL, lastTransferId int NULL, '
      + 'PRIMARY KEY (userId, grain, periodStart)) ENGINE=InnoDB');
    await m.query('CREATE TABLE IF NOT EXISTS balance_period_state (id int NOT NULL PRIMARY KEY, grains varchar(32) NOT NULL, '
      + 'closedUntil varchar(19) NOT NULL, builtRowId int NOT NULL, builtTransferId int NOT NULL) ENGINE=InnoDB');
  }
  // Covering index: all-users reads range-scan one grain without touching the clustered rows.
  await ensureIndex(m, d, 'balance_period', 'IDX_bp_grain_start',
    'grain, periodStart, userId, net, lastTransactionId, lastTransferId');
  // Live-window and per-user repair scans.
  await ensureIndex(m, d, 'transaction', 'IDX_bp_tx_from_created', 'fromId, createdAt');
  await ensureIndex(m, d, 'transfer', 'IDX_bp_tf_from_created', 'fromId, createdAt');
  await ensureIndex(m, d, 'transfer', 'IDX_bp_tf_to_created', 'toId, createdAt');
}

export default class PeriodBalanceService extends BalanceService {
  private readonly grains = configuredGrains();

  private get finest(): Grain {
    return this.grains[this.grains.length - 1];
  }

  private get grainKey(): string {
    return this.grains.join(',');
  }

  /** Period start (naive) up to which everything may be closed right now. */
  private closeTarget(): string {
    return floorNaive(this.finest, toMySQLString(new Date(Date.now() - CLOSE_LAG_MS)));
  }

  private static async readState(m: EntityManager, lock: boolean): Promise<PeriodState | undefined> {
    const forUpdate = lock && !dialect().sqlite ? ' FOR UPDATE' : '';
    const rows = await m.query(`SELECT grains, closedUntil, builtRowId, builtTransferId FROM balance_period_state WHERE id = 1${forUpdate}`);
    if (rows.length === 0) return undefined;
    return {
      grains: rows[0].grains,
      closedUntil: rows[0].closedUntil,
      builtRowId: Number(rows[0].builtRowId),
      builtTransferId: Number(rows[0].builtTransferId),
    };
  }

  private static async maxIds(m: EntityManager): Promise<{ row: number, transfer: number }> {
    const [r] = await m.query('SELECT (SELECT COALESCE(MAX(id), 0) FROM sub_transaction_row) AS r, '
      + '(SELECT COALESCE(MAX(id), 0) FROM transfer) AS t');
    return { row: Number(r.r), transfer: Number(r.t) };
  }

  /**
   * Build finest-grain rows for lo <= createdAt < hi from the ledger (optionally for some users),
   * in chunks of one calendar month to bound temp-table size.
   */
  private async buildFinest(m: EntityManager, lo: string, hi: string, ids?: number[]): Promise<void> {
    const d = dialect();
    const code = GRAIN_CODE[this.finest];
    for (let a = lo; a < hi;) {
      // Chunk ends must be finest-grain boundaries, or a period would be split over two chunks.
      const month = floorNaive('month', a);
      let b = floorNaive(this.finest, addMonthNaive(month));
      if (b <= a) b = floorNaive(this.finest, addMonthNaive(addMonthNaive(month)));
      b = minStr(b, hi);
      const params: any[] = [code];
      const sql = 'INSERT INTO balance_period (grain, userId, periodStart, net, lastTransactionId, lastTransferId) '
        + 'SELECT ?, z.userId, z.ps, SUM(z.net), MAX(z.txId), MAX(z.tfId) FROM ('
        + `${ledgerSql(d, params, a, b, false, ids, this.finest)}) z GROUP BY z.userId, z.ps`;
      // eslint-disable-next-line no-await-in-loop
      await m.query(sql, params);
      a = b;
    }
  }

  /**
   * (Re)build coarse rows for every complete coarse period overlapping [from, until), i.e.
   * [floor(from), min(ceil(until), floor(closedUntil))), from the next finer grain's rows.
   */
  private async buildCoarse(m: EntityManager, from: string, until: string, closedUntil: string,
    ids?: number[]): Promise<void> {
    const d = dialect();
    for (let i = this.grains.length - 2; i >= 0; i -= 1) {
      const g = this.grains[i];
      const lo = floorNaive(g, from);
      const hi = minStr(ceilNaive(g, until), floorNaive(g, closedUntil));
      if (lo < hi) {
        const idFilter = ids ? ` AND userId IN (${inList(ids)})` : '';
        await m.query(`DELETE FROM balance_period WHERE grain = ? AND periodStart >= ? AND periodStart < ?${idFilter}`,
          [GRAIN_CODE[g], lo, hi, ...(ids ?? [])]);
        await m.query('INSERT INTO balance_period (grain, userId, periodStart, net, lastTransactionId, lastTransferId) '
          + `SELECT ?, userId, ${d.floor(g, 'periodStart')} AS ps, SUM(net), MAX(lastTransactionId), MAX(lastTransferId) `
          + `FROM balance_period WHERE grain = ? AND periodStart >= ? AND periodStart < ?${idFilter} `
          + `GROUP BY userId, ${d.floor(g, 'periodStart')}`,
        [GRAIN_CODE[g], GRAIN_CODE[this.grains[i + 1]], lo, hi, ...(ids ?? [])]);
      }
    }
  }

  /** Drop everything and rebuild all closed periods from the ledger. */
  private async fullBuild(m: EntityManager): Promise<void> {
    const d = dialect();
    const ids = await PeriodBalanceService.maxIds(m);
    const target = this.closeTarget();
    const [r] = await m.query(`SELECT ${d.fmt('(SELECT MIN(createdAt) FROM `transaction`)')} AS a, `
      + `${d.fmt('(SELECT MIN(createdAt) FROM transfer)')} AS b`);
    const firsts = [r.a, r.b].filter((x) => x != null) as string[];
    await m.query('DELETE FROM balance_period');
    if (firsts.length > 0) {
      const lo = floorNaive(this.finest, firsts.reduce(minStr));
      await this.buildFinest(m, lo, target);
      await this.buildCoarse(m, lo, target, target);
    }
    await m.query('DELETE FROM balance_period_state');
    await m.query('INSERT INTO balance_period_state (id, grains, closedUntil, builtRowId, builtTransferId) VALUES (1, ?, ?, ?, ?)',
      [this.grainKey, target, ids.row, ids.transfer]);
  }

  /**
   * Rebuild the closed periods overlapping [from, until] (until omitted: up to closedUntil), for
   * all users or only `ids`. Use after a backdated insert, an update or a delete in closed history.
   */
  public async rebuildPeriods(from: Date | string, ids?: number[], until?: Date | string): Promise<void> {
    const naive = (x: Date | string) => (typeof x === 'string' ? x : toMySQLString(x));
    await this.manager.transaction(async (m) => {
      const state = await PeriodBalanceService.readState(m, true);
      if (!state || state.grains !== this.grainKey) {
        await this.fullBuild(m);
        return;
      }
      await this.repair(m, state, naive(from), ids, until === undefined ? undefined : naive(until));
    });
  }

  private async repair(m: EntityManager, state: PeriodState, from: string, ids?: number[], until?: string): Promise<void> {
    if (ids?.length === 0) return;
    const lo = floorNaive(this.finest, from < NEVER ? NEVER : from);
    // `until` is inclusive: the finest period containing it is rebuilt too.
    const hi = until === undefined ? state.closedUntil
      : minStr(nextNaive(this.finest, floorNaive(this.finest, until)), state.closedUntil);
    if (lo >= hi) return;
    const idFilter = ids ? ` AND userId IN (${inList(ids)})` : '';
    await m.query(`DELETE FROM balance_period WHERE grain = ? AND periodStart >= ? AND periodStart < ?${idFilter}`,
      [GRAIN_CODE[this.finest], lo, hi, ...(ids ?? [])]);
    await this.buildFinest(m, lo, hi, ids);
    await this.buildCoarse(m, lo, hi, state.closedUntil, ids);
  }

  /**
   * Make the period table exact for the ledger as it is now, and return closedUntil:
   *  1. close finished periods (advance closedUntil),
   *  2. detect sub_transaction_rows / transfers inserted since the last build whose (parent)
   *     createdAt lies before closedUntil (backdated inserts) and rebuild only the affected users
   *     from the earliest such timestamp.
   * Steps that write run in one DB transaction holding a lock on the state row.
   */
  private async ensureFresh(): Promise<string> {
    const state = await PeriodBalanceService.readState(this.manager, false).catch((): undefined => undefined);
    const target = this.closeTarget();
    if (state && state.grains === this.grainKey && state.closedUntil >= target) {
      const dirty = await this.findBackdated(this.manager, state);
      if (!dirty) return state.closedUntil;
    }
    if (!state) await createSchema(this.manager);
    return this.manager.transaction(async (m) => {
      let s = await PeriodBalanceService.readState(m, true);
      if (!s || s.grains !== this.grainKey) {
        await this.fullBuild(m);
        s = await PeriodBalanceService.readState(m, false);
      }
      const ids = await PeriodBalanceService.maxIds(m);
      const dirty = await this.findBackdated(m, s);
      if (dirty) await this.repair(m, s, dirty.from, dirty.ids);
      if (s.closedUntil < target) {
        await this.buildFinest(m, s.closedUntil, target);
        await this.buildCoarse(m, s.closedUntil, target, target);
        s.closedUntil = target;
      }
      await m.query('UPDATE balance_period_state SET closedUntil = ?, builtRowId = ?, builtTransferId = ? WHERE id = 1',
        [s.closedUntil, ids.row, ids.transfer]);
      return s.closedUntil;
    });
  }

  /** Users touched by rows/transfers newer than the watermark but dated before closedUntil. */
  private async findBackdated(m: EntityManager, s: PeriodState): Promise<{ from: string, ids: number[] } | undefined> {
    const d = dialect();
    const rows = await m.query(`SELECT t.fromId AS a, st.toId AS b, ${d.fmt('t.createdAt')} AS c `
      + 'FROM sub_transaction_row str INNER JOIN sub_transaction st ON st.id = str.subTransactionId '
      + 'INNER JOIN `transaction` t ON t.id = st.transactionId WHERE str.id > ? AND t.createdAt < ? '
      + `UNION ALL SELECT tr.fromId AS a, tr.toId AS b, ${d.fmt('tr.createdAt')} AS c `
      + 'FROM transfer tr WHERE tr.id > ? AND tr.createdAt < ?',
    [s.builtRowId, s.closedUntil, s.builtTransferId, s.closedUntil]);
    if (rows.length === 0) return undefined;
    const ids = new Set<number>();
    let from = s.closedUntil;
    rows.forEach((r: any) => {
      if (r.a != null) ids.add(Number(r.a));
      if (r.b != null) ids.add(Number(r.b));
      from = minStr(from, r.c);
    });
    return { from, ids: [...ids] };
  }

  /**
   * Refresh the period table (close finished periods, repair backdated inserts). The legacy
   * `balance` table is not used by this implementation.
   */
  public async updateBalances(params: UpdateBalanceParameters): Promise<void> {
    await this.ensureFresh();
    if (params.ids?.length) await this.rebuildPeriods(NEVER, params.ids);
  }

  /**
   * Invalidate cached balances. With ids and `at` (the createdAt of the transaction/transfer that
   * was deleted or changed): rebuild only the periods containing `at` for those users. With ids
   * only: rebuild those users' whole history. Without ids: full rebuild.
   */
  public async clearBalanceCache(ids?: number | number[], at?: Date): Promise<void> {
    await super.clearBalanceCache(ids);
    if (ids === undefined) {
      await createSchema(this.manager);
      await this.manager.transaction(async (m) => {
        await PeriodBalanceService.readState(m, true);
        await this.fullBuild(m);
      });
      return;
    }
    const list = Array.isArray(ids) ? ids : [ids];
    if (list.length === 0) return;
    await this.ensureFresh();
    await this.rebuildPeriods(at ?? NEVER, list, at);
  }

  private static sqlTime(raw: any): string | null {
    if (!raw) return null;
    return new Date(Config.get().database.isSqlite ? `${raw}Z` : raw).toISOString();
  }

  private static toResponse(raw: any, date: Date): BalanceResponse {
    return {
      id: raw.id,
      firstName: raw.firstName,
      lastName: raw.lastName,
      nickname: raw.nickname,
      type: raw.type,
      date: date.toISOString(),
      amount: DineroTransformer.Instance.from(Number(raw.amount)).toObject(),
      lastTransactionId: Number(raw.lastTransactionId),
      lastTransactionDate: PeriodBalanceService.sqlTime(raw.lastTransactionDate),
      lastTransferId: Number(raw.lastTransferId),
      fine: raw.fine ? DineroTransformer.Instance.from(raw.fine).toObject() : null,
      fineSince: PeriodBalanceService.sqlTime(raw.fineSince),
      fineWaived: raw.fine && raw.fineWaived ? DineroTransformer.Instance.from(raw.fineWaived).toObject() : null,
      nrFines: Number(raw.nrFines) ?? 0,
      memberId: raw.memberId ?? null,
    };
  }

  /**
   * The per-user balance subquery (userId, amount, lastTransactionId, lastTransferId) at naive
   * time `t` (undefined = now, no upper bound), given closedUntil.
   */
  private balanceSql(params: any[], closedUntil: string, t: string | undefined, ids?: number[]): string {
    const d = dialect();
    const branches: string[] = [];
    const idFilter = (col: string) => {
      if (!ids) return '';
      params.push(...ids);
      return ` AND ${col} IN (${inList(ids)})`;
    };
    let lo = NEVER;
    this.grains.forEach((g) => {
      const cut = t === undefined ? floorNaive(g, closedUntil) : minStr(floorNaive(g, t), floorNaive(g, closedUntil));
      if (lo < cut) {
        params.push(GRAIN_CODE[g], lo, cut);
        branches.push('SELECT userId, net, lastTransactionId AS txId, lastTransferId AS tfId FROM balance_period '
          + `WHERE grain = ? AND periodStart >= ? AND periodStart < ?${idFilter('userId')}`);
      }
      lo = cut > lo ? cut : lo;
    });
    branches.push(ledgerSql(d, params, lo, t, true, ids));
    return `SELECT x.userId AS userId, SUM(x.net) AS amount, MAX(x.txId) AS lastTransactionId, MAX(x.tfId) AS lastTransferId FROM (${
      branches.map((b, i) => `SELECT userId, net, txId, tfId FROM (${b}) b${i}`).join(' UNION ALL ')
    }) x GROUP BY x.userId`;
  }

  public async getBalances({
    ids, date, minBalance, maxBalance, hasFine, minFine, maxFine, userTypes, orderDirection, orderBy, allowDeleted, inactive,
  }: GetBalanceParameters, pagination: PaginationParameters = {}): Promise<[BalanceResponse[], number]> {
    if (ids?.length === 0) return [[], 0];
    const closedUntil = await this.ensureFresh();
    const t = date ? toMySQLString(date) : undefined;

    const params: any[] = [];
    let inner = 'SELECT u.id AS id, u.firstName AS firstName, u.lastName AS lastName, u.nickname AS nickname, '
      + 'u.type AS type, COALESCE(b.amount, 0) AS amount, COALESCE(b.lastTransactionId, -1) AS lastTransactionId, '
      + 'COALESCE(b.lastTransferId, -1) AS lastTransferId, lt.createdAt AS lastTransactionDate, '
      + 'f.fine AS fine, f.fineSince AS fineSince, f.fineWaived AS fineWaived, f.nrFines AS nrFines, '
      + 'mu.memberId AS memberId '
      + `FROM \`user\` u LEFT JOIN (${this.balanceSql(params, closedUntil, t, ids)}) b ON b.userId = u.id `
      + 'LEFT JOIN `transaction` lt ON lt.id = b.lastTransactionId '
      + 'LEFT JOIN (SELECT SUM(fine.amount) AS fine, MAX(user_fine_group.createdAt) AS fineSince, '
      + 'MAX(transfer.amountInclVat) AS fineWaived, COUNT(fine.id) AS nrFines, `user`.id AS id FROM fine '
      + 'INNER JOIN user_fine_group ON fine.userFineGroupId = user_fine_group.id '
      + 'INNER JOIN `user` ON user_fine_group.userId = `user`.id '
      + 'LEFT JOIN transfer ON user_fine_group.waivedTransferId = transfer.id '
      + 'WHERE `user`.currentFinesId = user_fine_group.id GROUP BY `user`.id) f ON f.id = u.id '
      + 'LEFT JOIN member_user mu ON mu.userId = u.id '
      + `WHERE u.type NOT IN ('${UserType.POINT_OF_SALE}') `;
    if (ids) {
      inner += `AND u.id IN (${inList(ids)}) `;
      params.push(...ids);
    }
    if (userTypes !== undefined) inner += `AND u.type IN (${userTypes.map((ut) => `'${ut}'`).join(',')}) `;
    if (!allowDeleted) inner += 'AND u.deleted = 0 ';
    if (inactive) inner += 'AND u.active = 0 ';

    let query = `SELECT * FROM (${inner}) q WHERE 1 = 1 `;
    if (minBalance !== undefined) query += `AND q.amount >= ${minBalance.getAmount()} `;
    if (maxBalance !== undefined) query += `AND q.amount <= ${maxBalance.getAmount()} `;
    if (hasFine === false) query += 'AND q.fine IS NULL ';
    if (hasFine === true) query += 'AND q.fine IS NOT NULL ';
    if (minFine !== undefined) query += `AND q.fine >= ${minFine.getAmount()} `;
    if (maxFine !== undefined) query += `AND q.fine <= ${maxFine.getAmount()} `;
    if (orderBy !== undefined) query += `ORDER BY q.${orderBy} ${orderDirection ?? ''} `;

    const take = pagination.skip || pagination.take ? pagination.take || defaultPagination() : pagination.take;
    const skip = pagination.skip;
    let recordsQuery = query;
    if (take) recordsQuery += `LIMIT ${take} `;
    if (skip) recordsQuery += `OFFSET ${skip} `;

    const balances = await this.manager.query(recordsQuery, params);
    const count = take || skip
      ? Number((await this.manager.query(`SELECT COUNT(*) AS c FROM (${query}) cq`, params))[0].c)
      : balances.length;
    return [balances.map((b: any) => PeriodBalanceService.toResponse(b, date ?? new Date())), count];
  }
}

/** Idempotent: create tables/indexes and (re)build closed periods when missing or stale. */
export async function prepare(dataSource: DataSource): Promise<void> {
  await createSchema(dataSource.manager);
  await new PeriodBalanceService(dataSource.manager).updateBalances({});
}
