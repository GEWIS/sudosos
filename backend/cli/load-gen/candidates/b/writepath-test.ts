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
 * Write-path test for candidate b. MUTATES the database it runs against (own database only!).
 *
 *   source cli/load-gen/env.sh; export TYPEORM_DATABASE=cand_b
 *   TZ=UTC pnpm exec ts-node cli/load-gen/candidates/b/writepath-test.ts
 *
 * After every mutation the candidate (head cache + checkpoints + live tail) is compared with a
 * brute-force recomputation (plain GROUP BY over the ledger, no cache) for "now" and for a set of
 * historic instants (ties, one millisecond before ties, back-dated rows, ...).
 */
import 'reflect-metadata';
import dinero, { Currency } from 'dinero.js';
import Database, { AppDataSource } from '../../../../src/database/database';
import Config from '../../../../src/config';
import ServerSettingsStore from '../../../../src/server-settings/server-settings-store';
import Svc, { prepare } from './index';

process.env.TZ = 'UTC';

const q = (sql: string): Promise<any> => AppDataSource.query(sql);
const fmt = (d: Date) => d.toISOString().replace('T', ' ').replace('Z', '');
let failures = 0;
let checks = 0;

interface Brute { amount: Map<number, number>; lastTx: Map<number, number>; lastTr: Map<number, number> }

async function brute(t?: string): Promise<Brute> {
  const w = (col: string) => (t ? `WHERE ${col} <= '${t}'` : '');
  const amount = new Map<number, number>();
  const lastTx = new Map<number, number>();
  const lastTr = new Map<number, number>();
  const add = (m: Map<number, number>, k: number | null, v: number) => { if (k != null) m.set(k, (m.get(k) ?? 0) + v); };
  const mx = (m: Map<number, number>, k: number | null, v: number) => { if (k != null) m.set(k, Math.max(m.get(k) ?? -1, v)); };
  const rows = 'JOIN sub_transaction st ON st.transactionId = t.id JOIN sub_transaction_row str ON str.subTransactionId = st.id '
    + 'JOIN product_revision pr ON pr.productId = str.productProductId AND pr.revision = str.productRevision';
  for (const r of await q(`SELECT t.fromId id, SUM(str.amount * pr.priceInclVat) v, MAX(t.id) m FROM \`transaction\` t ${rows} ${w('t.createdAt')} GROUP BY t.fromId`)) {
    add(amount, r.id, -Number(r.v)); mx(lastTx, r.id, Number(r.m));
  }
  for (const r of await q(`SELECT st.toId id, SUM(str.amount * pr.priceInclVat) v, MAX(t.id) m FROM \`transaction\` t ${rows} ${w('t.createdAt')} GROUP BY st.toId`)) {
    add(amount, r.id, Number(r.v)); mx(lastTx, r.id, Number(r.m));
  }
  for (const r of await q(`SELECT fromId id, SUM(amountInclVat) v, MAX(id) m FROM transfer ${w('createdAt')} GROUP BY fromId`)) {
    add(amount, r.id, -Number(r.v)); mx(lastTr, r.id, Number(r.m));
  }
  for (const r of await q(`SELECT toId id, SUM(amountInclVat) v, MAX(id) m FROM transfer ${w('createdAt')} GROUP BY toId`)) {
    add(amount, r.id, Number(r.v)); mx(lastTr, r.id, Number(r.m));
  }
  return { amount, lastTx, lastTr };
}

async function check(svc: Svc, label: string, instants: (string | undefined)[]) {
  const users = await q("SELECT id FROM user WHERE type <> 'POINT_OF_SALE'");
  for (const t of instants) {
    const b = await brute(t);
    const date = t ? new Date(`${t.replace(' ', 'T')}Z`) : undefined;
    const [all] = await svc.getBalances({ date, allowDeleted: true });
    let bad = 0;
    const seen = new Set<number>();
    for (const r of all) {
      seen.add(r.id);
      const exp = b.amount.get(r.id) ?? 0;
      checks += 1;
      if (r.amount.amount !== exp
        || r.lastTransactionId !== (b.lastTx.get(r.id) ?? -1)
        || r.lastTransferId !== (b.lastTr.get(r.id) ?? -1)) {
        bad += 1;
        if (bad <= 3) console.error(`  MISMATCH ${label} @${t ?? 'now'} user ${r.id}: got ${r.amount.amount}/${r.lastTransactionId}/${r.lastTransferId} expected ${exp}/${b.lastTx.get(r.id) ?? -1}/${b.lastTr.get(r.id) ?? -1}`);
      }
    }
    if (seen.size !== users.length) { bad += 1; console.error(`  MISSING users ${label}: ${seen.size} vs ${users.length}`); }
    // a sample of single-user reads (they take the ids path)
    for (const u of users.filter((_: any, i: number) => i % 97 === 0)) {
      const one = await svc.getBalance(u.id, date);
      checks += 1;
      if (one.amount.amount !== (b.amount.get(u.id) ?? 0)) { bad += 1; console.error(`  MISMATCH single ${label} @${t ?? 'now'} user ${u.id}`); }
    }
    failures += bad;
    console.log(`${bad === 0 ? 'ok  ' : 'FAIL'} ${label} @ ${t ?? 'now'}`);
  }
}

async function cloneTx(src: number, fromId: number, createdAt: string): Promise<number> {
  const res = await q(`INSERT INTO \`transaction\` (createdAt, updatedAt, version, fromId, createdById, pointOfSalePointOfSaleId, pointOfSaleRevision) `
    + `SELECT '${createdAt}', NOW(6), 1, ${fromId}, createdById, pointOfSalePointOfSaleId, pointOfSaleRevision FROM \`transaction\` WHERE id = ${src}`);
  const tid = Number(res.insertId);
  for (const st of await q(`SELECT * FROM sub_transaction WHERE transactionId = ${src}`)) {
    const r2 = await q(`INSERT INTO sub_transaction (createdAt, updatedAt, version, toId, containerContainerId, containerRevision, transactionId) `
      + `VALUES ('${createdAt}', NOW(6), 1, ${st.toId}, ${st.containerContainerId}, ${st.containerRevision}, ${tid})`);
    await q('INSERT INTO sub_transaction_row (createdAt, updatedAt, version, amount, productProductId, productRevision, subTransactionId) '
      + `SELECT '${createdAt}', NOW(6), 1, amount + 1, productProductId, productRevision, ${Number(r2.insertId)} FROM sub_transaction_row WHERE subTransactionId = ${st.id}`);
  }
  return tid;
}

async function addTransfer(fromId: number | null, toId: number | null, amount: number, createdAt: string) {
  await q('INSERT INTO transfer (createdAt, updatedAt, version, fromId, toId, amountInclVat, description) '
    + `VALUES ('${createdAt}', NOW(6), 1, ${fromId ?? 'NULL'}, ${toId ?? 'NULL'}, ${amount}, 'wp-test')`);
}

async function main() {
  const config = Config.get();
  await Database.initialize();
  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;
  console.log(`Write-path test on ${config.database.database}`);

  await prepare(AppDataSource);
  const svc = new Svc();
  (Svc as any).SNAPSHOT_EVERY = 10;

  const buyers: number[] = (await q('SELECT fromId id, COUNT(*) c FROM `transaction` GROUP BY fromId ORDER BY c DESC LIMIT 6')).map((r: any) => Number(r.id));
  const [lo, hi] = [(await q('SELECT MIN(createdAt) m FROM `transaction`'))[0].m, (await q('SELECT MAX(createdAt) m FROM `transaction`'))[0].m];
  const tieStamps = ['2024-05-20 07:00:45.810000', '2025-04-27 21:06:44.561000', '2026-01-10 07:33:23.025000'];
  const mid = fmt(new Date((new Date(lo).getTime() + new Date(hi).getTime()) / 2));
  const probe = (extra: string[] = []) => [undefined, ...tieStamps, ...tieStamps.map((s) => fmt(new Date(new Date(`${s.replace(' ', 'T')}Z`).getTime() - 1))), mid, '2023-01-01 00:00:00.000', ...extra];

  await check(svc, 'baseline', probe());

  // 1. new rows "now" (live tail, cache not yet refreshed)
  const nowStr = fmt(new Date());
  for (let i = 0; i < 20; i += 1) await cloneTx(100 + i * 1000, buyers[i % buyers.length], nowStr);
  await addTransfer(null, buyers[0], 5000, nowStr);
  await addTransfer(buyers[1], null, 700, nowStr);
  await addTransfer(buyers[2], buyers[3], 123, nowStr);
  await check(svc, 'after live inserts', probe([nowStr]));

  // 2. rows tied with existing timestamps and back-dated rows (late for every checkpoint)
  for (const s of tieStamps) {
    await cloneTx(5000, buyers[0], s);
    await cloneTx(6000, buyers[1], s);
    await addTransfer(null, buyers[4], 999, s);
    await addTransfer(buyers[0], buyers[5], 42, s);
  }
  await cloneTx(7000, buyers[2], '2022-10-02 00:00:00.000000');
  await cloneTx(8000, buyers[3], '2023-06-15 12:00:00.123000');
  await addTransfer(null, buyers[2], 31337, '2023-06-15 12:00:00.123000');
  await check(svc, 'after tie/back-dated inserts', probe(['2023-06-15 12:00:00.123', '2023-06-15 12:00:00.122']));

  // 3. refresh: rebase checkpoints, new checkpoint, head cache advance
  await svc.refreshBalances({ graceSeconds: 0 });
  const metas = await q('SELECT COUNT(*) c, MIN(cursorTransactionId) lo, MAX(cursorTransactionId) hi FROM balance_snapshot_meta');
  console.log('metas after refresh', JSON.stringify(metas[0]), 'max tx id', (await q('SELECT MAX(id) m FROM `transaction`'))[0].m);
  await check(svc, 'after refresh', probe([nowStr]));

  // 4. more inserts after the refresh, then refresh again with a grace period (cursor must stay behind young rows)
  for (let i = 0; i < 10; i += 1) await cloneTx(900 + i, buyers[i % 3], fmt(new Date()));
  await cloneTx(9000, buyers[0], '2024-05-20 07:00:45.810000');
  await svc.refreshBalances({ graceSeconds: 3600 });
  await check(svc, 'after refresh with grace (rows stay in the live tail)', probe());
  await svc.refreshBalances({ graceSeconds: 0 });
  await check(svc, 'after second refresh', probe());

  // 5. history edit: delete a transaction + clearBalanceCache(ids) -> dirty users
  const victim = Number((await q(`SELECT id FROM \`transaction\` WHERE fromId = ${buyers[1]} ORDER BY id LIMIT 1 OFFSET 300`))[0].id);
  const parties = (await q(`SELECT ${buyers[1]} id UNION SELECT toId FROM sub_transaction WHERE transactionId = ${victim}`)).map((r: any) => Number(r.id));
  await q(`DELETE FROM \`transaction\` WHERE id = ${victim}`);
  await svc.clearBalanceCache(parties);
  await check(svc, 'after delete + clearBalanceCache(ids) (dirty, before repair)', probe());
  await svc.refreshBalances({ graceSeconds: 0 });
  const dirtyLeft = (await q('SELECT COUNT(*) c FROM balance_dirty'))[0].c;
  console.log('dirty rows left after refresh:', dirtyLeft);
  await check(svc, 'after repair', probe());

  // 6. transfer delete
  const tvictim = Number((await q('SELECT id FROM transfer WHERE fromId IS NOT NULL AND toId IS NOT NULL ORDER BY id LIMIT 1 OFFSET 50'))[0].id);
  const tparties = (await q(`SELECT fromId id FROM transfer WHERE id = ${tvictim} UNION SELECT toId FROM transfer WHERE id = ${tvictim}`)).map((r: any) => Number(r.id));
  await q(`DELETE FROM transfer WHERE id = ${tvictim}`);
  await svc.clearBalanceCache(tparties);
  await check(svc, 'after transfer delete', probe());

  // 7. cold caches: raw wipe of the head cache, then full clear
  await q('DELETE FROM balance');
  await check(svc, 'after DELETE FROM balance (cold head)', probe());
  await svc.clearBalanceCache();
  await check(svc, 'after clearBalanceCache() (no checkpoints, no head)', [undefined, mid]);
  await svc.refreshBalances({ graceSeconds: 0 });
  await check(svc, 'after full rebuild', probe());

  // 8. filters on the head path still work
  const [neg] = await svc.getBalances({ maxBalance: dinero({ amount: -1 }), allowDeleted: true });
  const bAll = await brute();
  const expectNeg = [...bAll.amount.entries()].filter(([id, v]) => v <= -1 && !(id in {})).length;
  console.log(`maxBalance filter: ${neg.length} users (brute-force negative incl. POS/deleted: ${expectNeg})`);
  const [page, count] = await svc.getBalances({ allowDeleted: true }, { take: 10, skip: 5 });
  console.log(`pagination: ${page.length} rows, count ${count}`);

  console.log(`\n${checks} comparisons, ${failures} failures`);
  await AppDataSource.destroy();
  process.exit(failures > 0 ? 1 : 0);
}

main().catch((e) => { console.error(e); process.exit(1); });
