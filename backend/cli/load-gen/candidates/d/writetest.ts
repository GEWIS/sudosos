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
 * Write-path test for candidate d. DESTRUCTIVE: inserts/deletes ledger rows in the target DB.
 * After every mutation, getBalances / getBalance are diffed against a brute-force SQL
 * recomputation of the spec at several instants.
 *
 * Usage: TZ=UTC pnpm exec ts-node cli/load-gen/candidates/d/writetest.ts
 */
import 'reflect-metadata';
import dinero, { Currency } from 'dinero.js';
import Database, { AppDataSource } from '../../../../src/database/database';
import Config from '../../../../src/config';
import ServerSettingsStore from '../../../../src/server-settings/server-settings-store';
import PeriodBalanceService, { prepare } from './index';

process.env.TZ = 'UTC';

const q = (sql: string, p: any[] = []) => AppDataSource.query(sql, p);

async function bruteForce(t?: string): Promise<Map<number, number>> {
  const c = (col: string) => (t ? `AND ${col} <= '${t}'` : '');
  const rows = await q('SELECT u.id AS id, COALESCE(SUM(x.v), 0) AS v FROM `user` u LEFT JOIN ('
    + 'SELECT t.fromId AS uid, -(str.amount * pr.priceInclVat) AS v FROM `transaction` t '
    + 'JOIN sub_transaction st ON st.transactionId = t.id JOIN sub_transaction_row str ON str.subTransactionId = st.id '
    + `JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision WHERE 1 ${c('t.createdAt')} `
    + 'UNION ALL SELECT st.toId, str.amount * pr.priceInclVat FROM `transaction` t '
    + 'JOIN sub_transaction st ON st.transactionId = t.id JOIN sub_transaction_row str ON str.subTransactionId = st.id '
    + `JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision WHERE 1 ${c('t.createdAt')} `
    + `UNION ALL SELECT fromId, -amountInclVat FROM transfer WHERE fromId IS NOT NULL ${c('createdAt')} `
    + `UNION ALL SELECT toId, amountInclVat FROM transfer WHERE toId IS NOT NULL ${c('createdAt')}`
    + ") x ON x.uid = u.id WHERE u.type <> 'POINT_OF_SALE' GROUP BY u.id");
  return new Map(rows.map((r: any) => [Number(r.id), Number(r.v)]));
}

let failures = 0;

async function check(label: string, service: PeriodBalanceService, instants: (string | undefined)[], users: number[]) {
  for (const t of instants) {
    const date = t ? new Date(`${t.replace(' ', 'T')}Z`) : undefined;
    const expected = await bruteForce(t);
    const [got] = await service.getBalances({ date, allowDeleted: true });
    let bad = got.length === expected.size ? 0 : 1;
    got.forEach((b) => {
      if (expected.get(b.id) !== b.amount.amount) bad += 1;
    });
    for (const u of users) {
      const one = await service.getBalance(u, date);
      if (one.amount.amount !== expected.get(u)) bad += 1;
    }
    if (bad) failures += 1;
    // eslint-disable-next-line no-console
    console.log(`${bad ? 'FAIL' : 'ok  '} ${label} @ ${t ?? 'now'}: ${bad} mismatches over ${expected.size} users`);
  }
}

async function insertTx(fromId: number, toId: number, createdAt: string, amount: number): Promise<number> {
  const [pos] = await q('SELECT pointOfSalePointOfSaleId AS p, pointOfSaleRevision AS r FROM `transaction` '
    + 'WHERE pointOfSalePointOfSaleId IS NOT NULL LIMIT 1');
  const [ct] = await q('SELECT containerContainerId AS c, containerRevision AS r FROM sub_transaction LIMIT 1');
  const [pr] = await q('SELECT productId AS p, revision AS r FROM product_revision WHERE priceInclVat > 0 LIMIT 1');
  const tx = await q('INSERT INTO `transaction` (createdAt, updatedAt, version, fromId, createdById, pointOfSalePointOfSaleId, pointOfSaleRevision) '
    + 'VALUES (?, ?, 1, ?, ?, ?, ?)', [createdAt, createdAt, fromId, fromId, pos.p, pos.r]);
  const st = await q('INSERT INTO sub_transaction (createdAt, updatedAt, version, toId, containerContainerId, containerRevision, transactionId) '
    + 'VALUES (?, ?, 1, ?, ?, ?, ?)', [createdAt, createdAt, toId, ct.c, ct.r, tx.insertId]);
  await q('INSERT INTO sub_transaction_row (createdAt, updatedAt, version, amount, productProductId, productRevision, subTransactionId) '
    + 'VALUES (NOW(6), NOW(6), 1, ?, ?, ?, ?)', [amount, pr.p, pr.r, st.insertId]);
  return tx.insertId;
}

async function insertTransfer(fromId: number | null, toId: number | null, createdAt: string, amount: number) {
  await q('INSERT INTO transfer (createdAt, updatedAt, version, fromId, toId, amountInclVat, description) '
    + "VALUES (?, ?, 1, ?, ?, ?, 'writetest')", [createdAt, createdAt, fromId, toId, amount]);
}

async function main() {
  const config = Config.get();
  await Database.initialize();
  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;

  await prepare(AppDataSource);
  const service = new PeriodBalanceService();

  const [heavy] = await q('SELECT fromId AS id FROM `transaction` GROUP BY fromId ORDER BY COUNT(*) DESC LIMIT 1');
  const [seller] = await q('SELECT toId AS id FROM sub_transaction GROUP BY toId ORDER BY COUNT(*) DESC LIMIT 1');
  const [tie] = await q("SELECT DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f') AS c, fromId AS u FROM `transaction` "
    + "WHERE createdAt < '2025-06-01' AND MICROSECOND(createdAt) % 1000 = 0 ORDER BY createdAt DESC LIMIT 1");
  const H = Number(heavy.id);
  const S = Number(seller.id);
  const users = [H, S, Number(tie.u)];
  const tieTs = tie.c.slice(0, 23);
  const nowTs = new Date().toISOString().replace('T', ' ').slice(0, 19);
  const instants = [undefined, '2024-03-15 12:00:00', '2024-03-01 00:00:00', '2024-03-31 23:59:59.999',
    tieTs, '2026-10-01 00:00:00', '2025-01-01 00:00:00'];

  await check('baseline', service, instants, users);

  await insertTx(H, S, '2024-03-15 12:00:00', 3);
  await insertTransfer(null, H, '2024-03-15 12:00:00', 1234);
  await check('backdated tx + transfer in closed month', service, instants, users);

  await insertTx(Number(tie.u), S, tieTs, 2);
  await insertTransfer(Number(tie.u), null, tieTs, 77);
  await check('insert at an existing event timestamp', service, instants, users);

  await insertTx(H, S, '2026-10-01 00:00:00', 1);
  await insertTransfer(H, S, '2026-10-01 00:00:00', 5);
  await check('insert at ledger max timestamp (day row, no month row)', service, instants, users);

  await insertTx(H, S, nowTs, 4);
  await insertTransfer(S, H, nowTs, 9);
  await check('insert in the open (live) window', service, [...instants, nowTs], users);

  await insertTx(H, S, '2024-03-01 00:00:00', 1);
  await insertTx(S, H, '2024-02-29 23:59:59.999', 1);
  await check('inserts on a month boundary', service, instants, users);

  // A row added to an existing old sub_transaction (only the row watermark sees it).
  const [oldSt] = await q("SELECT st.id AS id, st.toId AS toId FROM sub_transaction st JOIN `transaction` t ON t.id = st.transactionId WHERE t.createdAt < '2024-01-01' LIMIT 1");
  const [pr] = await q('SELECT productId AS p, revision AS r FROM product_revision WHERE priceInclVat > 0 LIMIT 1');
  await q('INSERT INTO sub_transaction_row (createdAt, updatedAt, version, amount, productProductId, productRevision, subTransactionId) '
    + 'VALUES (NOW(6), NOW(6), 1, 5, ?, ?, ?)', [pr.p, pr.r, oldSt.id]);
  await check('row added to an old sub_transaction', service, instants, users);

  // Hard delete of an old transaction, followed by the service-level invalidation call.
  const [del] = await q("SELECT t.id AS id, t.fromId AS f FROM `transaction` t WHERE t.fromId = ? AND t.createdAt < '2024-01-01' LIMIT 1", [H]);
  const sellers = (await q('SELECT DISTINCT toId AS id FROM sub_transaction WHERE transactionId = ?', [del.id])).map((r: any) => Number(r.id));
  await q('DELETE FROM `transaction` WHERE id = ?', [del.id]);
  const t0 = Date.now();
  await service.clearBalanceCache([H, ...sellers]);
  // eslint-disable-next-line no-console
  console.log(`clearBalanceCache([heavy, ${sellers.length} sellers]) took ${Date.now() - t0} ms`);
  await check('delete old tx + clearBalanceCache(ids)', service, instants, users);

  // Same, with the deleted transaction's createdAt passed along (only its periods are rebuilt).
  const [del2] = await q("SELECT t.id AS id, t.createdAt AS c FROM `transaction` t WHERE t.fromId = ? AND t.createdAt < '2025-01-01' "
    + 'ORDER BY t.id DESC LIMIT 1', [H]);
  const sellers2 = (await q('SELECT DISTINCT toId AS id FROM sub_transaction WHERE transactionId = ?', [del2.id])).map((r: any) => Number(r.id));
  await q('DELETE FROM `transaction` WHERE id = ?', [del2.id]);
  const t1 = Date.now();
  await service.clearBalanceCache([H, ...sellers2], del2.c);
  // eslint-disable-next-line no-console
  console.log(`clearBalanceCache([heavy, ${sellers2.length} sellers], createdAt) took ${Date.now() - t1} ms`);
  await check('delete old tx + clearBalanceCache(ids, createdAt)', service, instants, users);

  // Pretend nobody read for three weeks: closedUntil lags and must be advanced on read.
  await q("UPDATE balance_period_state SET closedUntil = '2026-09-28 00:00:00'");
  await q("DELETE FROM balance_period WHERE (grain = 'D' AND periodStart >= '2026-09-28') "
    + "OR (grain = 'M' AND periodStart >= '2026-09-01')");
  await check('advance closedUntil on read', service, instants, users);

  await AppDataSource.destroy();
  // eslint-disable-next-line no-console
  console.log(failures ? `${failures} FAILED checks` : 'all checks passed');
  process.exit(failures ? 1 : 0);
}

main().catch((e) => {
  // eslint-disable-next-line no-console
  console.error(e);
  process.exit(1);
});
