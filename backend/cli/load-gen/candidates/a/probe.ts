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
 * Developer probe for candidate a: per-query timings of one service call, and a write-path test
 * that inserts new events (ties, backdated) after the cache is built and checks every user against
 * a brute-force recomputation.
 *
 * Usage: TZ=UTC ts-node cli/load-gen/candidates/a/probe.ts time|writes
 */
import 'reflect-metadata';
import dinero, { Currency } from 'dinero.js';
import Database, { AppDataSource } from '../../../../src/database/database';
import Config from '../../../../src/config';
import ServerSettingsStore from '../../../../src/server-settings/server-settings-store';
import BalanceServiceA, { prepare } from './index';

process.env.TZ = 'UTC';

const BRUTE = 'SELECT u.id AS id, '
  + '(SELECT COALESCE(SUM(str.amount * pr.priceInclVat), 0) FROM `transaction` t JOIN sub_transaction st ON st.transactionId = t.id '
  + 'JOIN sub_transaction_row str ON str.subTransactionId = st.id JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision '
  + 'WHERE st.toId = u.id AND t.createdAt <= ?) '
  + '- (SELECT COALESCE(SUM(str.amount * pr.priceInclVat), 0) FROM `transaction` t JOIN sub_transaction st ON st.transactionId = t.id '
  + 'JOIN sub_transaction_row str ON str.subTransactionId = st.id JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision '
  + 'WHERE t.fromId = u.id AND t.createdAt <= ?) '
  + '+ (SELECT COALESCE(SUM(amountInclVat), 0) FROM transfer WHERE toId = u.id AND createdAt <= ?) '
  + '- (SELECT COALESCE(SUM(amountInclVat), 0) FROM transfer WHERE fromId = u.id AND createdAt <= ?) AS amount '
  + "FROM `user` u WHERE u.type <> 'POINT_OF_SALE'";

async function timed(label: string, svc: any, fn: () => Promise<any>) {
  const log: string[] = [];
  const orig = svc.q.bind(svc);
  svc.q = async (sql: string, p: any[] = []) => {
    const t0 = Date.now();
    const r = await orig(sql, p);
    log.push(`    ${Date.now() - t0}ms ${r.length} rows: ${sql.slice(0, 90)}`);
    if (process.env.PROBE_DUMP && sql.startsWith(process.env.PROBE_DUMP)) {
      // eslint-disable-next-line no-console
      console.log(`DUMP ${JSON.stringify({ sql, p })}`);
    }
    return r;
  };
  const t0 = Date.now();
  await fn();
  svc.q = orig;
  // eslint-disable-next-line no-console
  console.log(`${label}: ${Date.now() - t0}ms\n${log.join('\n')}`);
}

async function brute(date: string): Promise<Map<number, number>> {
  const rows = await AppDataSource.query(BRUTE, [date, date, date, date]);
  return new Map(rows.map((r: any) => [Number(r.id), Number(r.amount)]));
}

const touched = new Set<number>();

async function check(svc: BalanceServiceA, label: string, date?: Date) {
  const iso = (date ?? new Date(Date.now() + 3600e3)).toISOString().replace('T', ' ').replace('Z', '');
  const expected = await brute(iso);
  const [got] = await svc.getBalances({ date, allowDeleted: true });
  let bad = 0;
  got.forEach((b) => { if (expected.get(b.id) !== b.amount.amount) bad += 1; });
  if (got.length !== expected.size) bad += 1;
  // Scoped path: a few single users, including the ones the write test touches.
  for (const id of [...expected.keys()].filter((i, n) => n % 97 === 0 || touched.has(i))) {
    const one = await svc.getBalance(id, date);
    if (one && one.amount.amount !== expected.get(id)) bad += 1;
  }
  // eslint-disable-next-line no-console
  console.log(`${label}: ${got.length} users, ${bad} mismatches`);
  return bad;
}

async function writes(svc: BalanceServiceA) {
  const q = (s: string, p: any[] = []) => AppDataSource.query(s, p);
  await q('DELETE FROM balance');
  await svc.updateBalances({});
  let bad = await check(svc, 'after updateBalances');

  const [last] = await q('SELECT id, fromId, createdAt FROM `transaction` ORDER BY id DESC LIMIT 1');
  const [lastTf] = await q('SELECT id, createdAt FROM transfer ORDER BY id DESC LIMIT 1');
  const [{ c: txCount }] = await q('SELECT COUNT(*) AS c FROM `transaction`');
  const [mid] = await q(`SELECT id, fromId, createdAt FROM \`transaction\` ORDER BY id LIMIT 1 OFFSET ${Math.floor(Number(txCount) / 2)}`);
  const [st] = await q('SELECT st.toId, st.containerContainerId, st.containerRevision, str.productProductId, str.productRevision '
    + 'FROM sub_transaction st JOIN sub_transaction_row str ON str.subTransactionId = st.id JOIN product_revision pr '
    + 'ON pr.productId = str.productProductId AND pr.revision = str.productRevision WHERE pr.priceInclVat > 0 LIMIT 1');
  const fmt = (d: any) => (d instanceof Date ? d.toISOString().replace('T', ' ').replace('Z', '') : String(d));
  const insertTx = async (fromId: number, createdAt: string) => {
    const [{ t: tId }] = await q('SELECT MAX(id) + 1 AS t FROM `transaction`');
    const [{ s: sId }] = await q('SELECT MAX(id) + 1 AS s FROM sub_transaction');
    const r = { insertId: Number(tId) };
    const s = { insertId: Number(sId) };
    await q('INSERT INTO `transaction` (createdAt, updatedAt, version, id, fromId, createdById) VALUES (?, ?, 1, ?, ?, ?)',
      [createdAt, createdAt, r.insertId, fromId, fromId]);
    await q('INSERT INTO sub_transaction (createdAt, updatedAt, version, id, toId, containerContainerId, containerRevision, transactionId) VALUES (?, ?, 1, ?, ?, ?, ?, ?)',
      [createdAt, createdAt, s.insertId, st.toId, st.containerContainerId, st.containerRevision, r.insertId]);
    await q('INSERT INTO sub_transaction_row (createdAt, updatedAt, version, amount, productProductId, productRevision, subTransactionId) VALUES (?, ?, 1, 3, ?, ?, ?)',
      [createdAt, createdAt, st.productProductId, st.productRevision, s.insertId]);
  };
  const insertTf = (fromId: number | null, toId: number | null, amount: number, createdAt: string) => q(
    'INSERT INTO transfer (createdAt, updatedAt, version, fromId, toId, amountInclVat) VALUES (?, ?, 1, ?, ?, ?)',
    [createdAt, createdAt, fromId, toId, amount]);

  [last.fromId, mid.fromId, st.toId].forEach((id) => touched.add(Number(id)));
  // Tie with the latest event, backdated to the middle, and "now".
  await insertTx(last.fromId, fmt(last.createdAt));
  await insertTx(mid.fromId, fmt(mid.createdAt));
  await insertTx(st.toId, fmt(mid.createdAt));
  await insertTf(null, last.fromId, 1234, fmt(lastTf.createdAt));
  await insertTf(mid.fromId, null, 777, fmt(mid.createdAt));
  await q('INSERT INTO transfer (version, fromId, toId, amountInclVat) VALUES (1, ?, ?, 4321)', [last.fromId, mid.fromId]);
  bad += await check(svc, 'after inserts (now)');
  bad += await check(svc, 'after inserts (mid)', new Date(new Date(`${fmt(mid.createdAt)}Z`).getTime()));
  bad += await check(svc, 'after inserts (now - 1 day)', new Date(Date.now() - 86400e3));
  // Rebuild while the "now" transfer is inside the settle window: it must come from the window part.
  await svc.updateBalances({});
  bad += await check(svc, 'after rebuild with an unsettled event (now)');
  await q('INSERT INTO transfer (version, fromId, toId, amountInclVat) VALUES (1, NULL, ?, 999)', [last.fromId]);
  bad += await check(svc, 'after another insert (now)');
  await q('DELETE FROM balance WHERE userId = ?', [mid.fromId]);
  bad += await check(svc, 'after clearing one row (now)');
  bad += await check(svc, 'repeat (now)');
  // eslint-disable-next-line no-console
  console.log(`write-path total mismatches: ${bad}`);
}

async function main() {
  const config = Config.get();
  await Database.initialize();
  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;
  await prepare(AppDataSource);
  const svc = new BalanceServiceA();
  const mode = process.argv[2] ?? 'time';
  if (mode === 'writes') {
    await writes(svc);
  } else if (mode === 'smoke') {
    // Tiny synthetic ledger (FK checks off) so every statement shape runs, e.g. on SQLite.
    const q = (sql: string, p: any[] = []) => AppDataSource.query(sql, p);
    await q('PRAGMA foreign_keys = OFF');
    for (let u = 1; u <= 6; u += 1) {
      await q("INSERT INTO user (version, id, firstName, type) VALUES (1, ?, 'u', ?)", [u, u === 6 ? 'POINT_OF_SALE' : 'MEMBER']);
    }
    await q("INSERT INTO product_revision (version, name, priceInclVat, alcoholPercentage, productId, revision, vatId, categoryId) VALUES (1, 'p', 150, 0, 1, 1, 1, 1)");
    const ts = (i: number) => `2025-01-${String(1 + (i % 20)).padStart(2, '0')} 10:00:00.000`;
    for (let i = 1; i <= 40; i += 1) {
      await q('INSERT INTO `transaction` (createdAt, updatedAt, version, id, fromId, createdById) VALUES (?, ?, 1, ?, ?, ?)', [ts(i), ts(i), i, 1 + (i % 4), 1]);
      await q('INSERT INTO sub_transaction (createdAt, updatedAt, version, id, toId, containerContainerId, containerRevision, transactionId) VALUES (?, ?, 1, ?, 5, 1, 1, ?)', [ts(i), ts(i), i, i]);
      await q('INSERT INTO sub_transaction_row (createdAt, updatedAt, version, amount, productProductId, productRevision, subTransactionId) VALUES (?, ?, 1, ?, 1, 1, ?)', [ts(i), ts(i), 1 + (i % 3), i]);
      await q('INSERT INTO transfer (createdAt, updatedAt, version, fromId, toId, amountInclVat) VALUES (?, ?, 1, NULL, ?, 500)', [ts(i), ts(i), 1 + (i % 5)]);
    }
    await writes(svc);
    await svc.updateBalances({});
    await svc.getBalances({});
    await svc.getBalances({ date: new Date(Date.now() - 86400e3) });
    await svc.getBalance(1, new Date());
    await svc.calculateTotalBalances(new Date());
    // eslint-disable-next-line no-console
    console.log('smoke ok');
  } else {
    const [heavy] = await AppDataSource.query('SELECT fromId AS id, COUNT(*) c FROM `transaction` GROUP BY fromId ORDER BY c DESC LIMIT 1');
    const [seller] = await AppDataSource.query('SELECT toId AS id, COUNT(*) c FROM sub_transaction GROUP BY toId ORDER BY c DESC LIMIT 1');
    const [range] = await AppDataSource.query('SELECT MIN(createdAt) lo, MAX(createdAt) hi FROM `transaction`');
    const mid = new Date((new Date(range.lo).getTime() + new Date(range.hi).getTime()) / 2);
    if (mode === 'cold') await AppDataSource.query('DELETE FROM balance');
    await timed(`getBalance heavy ${heavy.id} (${heavy.c} tx)`, svc, () => svc.getBalance(heavy.id));
    await timed(`getBalance heavy @mid ${mid.toISOString()}`, svc, () => svc.getBalance(heavy.id, mid));
    await timed(`getBalance seller ${seller.id} (${seller.c} st)`, svc, () => svc.getBalance(seller.id));
    await timed('getBalance seller @mid', svc, () => svc.getBalance(seller.id, mid));
    await timed('getBalances all', svc, () => svc.getBalances({}));
    await timed('getBalances all @mid', svc, () => svc.getBalances({ date: mid }));
    await timed('calculateTotalBalances now', svc, () => svc.calculateTotalBalances(new Date()));
    await timed('updateBalances all', svc, () => svc.updateBalances({}));
  }
  await AppDataSource.destroy();
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
