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
 * Write-path check for candidate c. Mutates the database with raw SQL (inserts with tied and
 * backdated timestamps, updates, direct and cascaded deletes), then compares getBalances at many
 * instants against a brute-force recomputation from the source tables: first with checkpoint
 * upkeep disabled (dirty fallback path), then after upkeep. Also runs both drift checks.
 *
 * Usage (DESTRUCTIVE, own db only):
 *   source cli/load-gen/env.sh; export TYPEORM_DATABASE=cand_c
 *   TZ=UTC pnpm exec ts-node cli/load-gen/candidates/c/writepath-check.ts
 */
import 'reflect-metadata';
import dinero, { Currency } from 'dinero.js';
import Database, { AppDataSource } from '../../../../src/database/database';
import Config from '../../../../src/config';
import ServerSettingsStore from '../../../../src/server-settings/server-settings-store';
import { toMySQLString } from '../../../../src/helpers/timestamps';
import LedgerBalanceService, { prepare } from './index';

process.env.TZ = 'UTC';

const BRUTE = 'SELECT u.id AS id, COALESCE(SUM(x.amt), 0) AS amount, MAX(x.tx) AS ltx, MAX(x.tf) AS ltf FROM `user` u LEFT JOIN ( '
  + 'SELECT t.fromId AS uid, -(r.amount * pr.priceInclVat) AS amt, t.id AS tx, NULL AS tf FROM `transaction` t '
  + 'JOIN sub_transaction st ON st.transactionId = t.id JOIN sub_transaction_row r ON r.subTransactionId = st.id '
  + 'JOIN product_revision pr ON pr.productId = r.productProductId AND pr.revision = r.productRevision WHERE t.createdAt <= ? '
  + 'UNION ALL SELECT st.toId, r.amount * pr.priceInclVat, t.id, NULL FROM sub_transaction st JOIN `transaction` t ON t.id = st.transactionId '
  + 'JOIN sub_transaction_row r ON r.subTransactionId = st.id '
  + 'JOIN product_revision pr ON pr.productId = r.productProductId AND pr.revision = r.productRevision WHERE t.createdAt <= ? '
  + 'UNION ALL SELECT fromId, -amountInclVat, NULL, id FROM transfer WHERE fromId IS NOT NULL AND createdAt <= ? '
  + 'UNION ALL SELECT toId, amountInclVat, NULL, id FROM transfer WHERE toId IS NOT NULL AND createdAt <= ? '
  + ") x ON x.uid = u.id WHERE u.type <> 'POINT_OF_SALE' GROUP BY u.id";

async function main() {
  const config = Config.get();
  await Database.initialize();
  const store = ServerSettingsStore.getInstance();
  if (!store.initialized) await store.initialize();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;
  await prepare(AppDataSource);

  const qr = AppDataSource.createQueryRunner();
  await qr.connect();
  const q = (sql: string, p?: any[]) => qr.query(sql, p);
  const one = async (sql: string, p?: any[]) => (await q(sql, p))[0];
  const ins = async (sql: string, p?: any[]) => (await q(sql, p)).insertId as number;

  const [heavy] = await q('SELECT fromId AS id FROM `transaction` GROUP BY fromId ORDER BY COUNT(*) DESC LIMIT 1');
  const idle = await one("SELECT u.id FROM `user` u WHERE u.type IN ('MEMBER','LOCAL_USER') "
    + 'AND NOT EXISTS (SELECT 1 FROM balance_entry e WHERE e.userId = u.id) LIMIT 1');
  const st2 = await q('SELECT toId, containerContainerId AS c, containerRevision AS r FROM sub_transaction GROUP BY toId LIMIT 2');
  const prods = await q('SELECT productId AS p, revision AS r FROM product_revision WHERE priceInclVat > 0 LIMIT 3');
  // An existing event at whole-millisecond precision, so a JS Date can hit it exactly.
  const tie = await one('SELECT ' + "DATE_FORMAT(createdAt, '%Y-%m-%d %H:%i:%s.%f') AS ts FROM `transaction` "
    + "WHERE MICROSECOND(createdAt) % 1000 = 0 AND createdAt < '2025-01-01' ORDER BY id DESC LIMIT 1");
  const instants: string[] = [tie.ts];

  const newTx = async (fromId: number, ts: string, sellers: any[], nRows: number) => {
    const t = await ins('INSERT INTO `transaction` (createdAt, updatedAt, version, fromId, createdById) VALUES (?, ?, 1, ?, ?)',
      [ts, ts, fromId, fromId]);
    for (const s of sellers) {
      // eslint-disable-next-line no-await-in-loop
      const st = await ins('INSERT INTO sub_transaction (createdAt, updatedAt, version, toId, containerContainerId, containerRevision, transactionId) '
        + 'VALUES (?, ?, 1, ?, ?, ?, ?)', [ts, ts, s.toId, s.c, s.r, t]);
      for (let i = 0; i < nRows; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await q('INSERT INTO sub_transaction_row (createdAt, updatedAt, version, amount, productProductId, productRevision, subTransactionId) '
          + 'VALUES (?, ?, 1, ?, ?, ?, ?)', [ts, ts, i + 2, prods[i % prods.length].p, prods[i % prods.length].r, st]);
      }
    }
    instants.push(ts);
    return t;
  };
  const newTransfer = async (fromId: number | null, toId: number | null, ts: string, amount: number) => {
    instants.push(ts);
    return ins('INSERT INTO transfer (createdAt, updatedAt, version, fromId, toId, amountInclVat) VALUES (?, ?, 1, ?, ?, ?)',
      [ts, ts, fromId, toId, amount]);
  };

  // A. tie with an existing event, heavy user, two sellers.
  await newTx(heavy.id, tie.ts, st2, 3);
  // B. backdated first-ever event of an idle user.
  await newTx(idle.id, '2023-02-10 10:00:00.000', st2.slice(0, 1), 2);
  // C. transfer tied with A (same instant, same user).
  await newTransfer(null, heavy.id, tie.ts, 1234);
  // D. backdated transfer exactly at a checkpoint boundary.
  const d = await newTransfer(heavy.id, null, '2024-03-01 00:00:00.000', 999);
  // E. present-day transfer to a seller (after every boundary).
  await newTransfer(null, st2[0].toId, toMySQLString(new Date(Date.now() - 1000)), 50);
  // F. update D's amount.
  await q('UPDATE transfer SET amountInclVat = 4321 WHERE id = ?', [d]);
  // G. delete an old transaction (cascades to sub_transaction and rows).
  const g = await one("SELECT id, createdAt FROM `transaction` WHERE fromId = ? AND createdAt < '2024-01-01' ORDER BY id LIMIT 1 OFFSET 5", [heavy.id]);
  await q('DELETE FROM `transaction` WHERE id = ?', [g.id]);
  // H. delete one row of an old transaction directly.
  const h = await one('SELECT r.id FROM sub_transaction_row r WHERE r.amount > 0 ORDER BY r.id LIMIT 1 OFFSET 1000');
  await q('DELETE FROM sub_transaction_row WHERE id = ?', [h.id]);
  // I. change a row amount of an old transaction.
  const i = await one('SELECT r.id FROM sub_transaction_row r ORDER BY r.id LIMIT 1 OFFSET 2000');
  await q('UPDATE sub_transaction_row SET amount = amount + 7 WHERE id = ?', [i.id]);
  // J. move an old transaction to another month.
  const j = await one('SELECT id FROM `transaction` ORDER BY id LIMIT 1 OFFSET 3000');
  await q("UPDATE `transaction` SET createdAt = '2025-07-15 12:00:00.000' WHERE id = ?", [j.id]);
  instants.push('2025-07-15 12:00:00.000');
  // K. delete an old transfer.
  const k = await one("SELECT id FROM transfer WHERE createdAt < '2024-01-01' ORDER BY id LIMIT 1 OFFSET 10");
  await q('DELETE FROM transfer WHERE id = ?', [k.id]);
  // L. delete one sub_transaction directly.
  const l = await one('SELECT transactionId, id FROM sub_transaction WHERE transactionId IN '
    + '(SELECT transactionId FROM sub_transaction GROUP BY transactionId HAVING COUNT(*) > 1) ORDER BY id LIMIT 1 OFFSET 500');
  await q('DELETE FROM sub_transaction WHERE id = ?', [l.id]);
  // M. delete every row of a transaction, leaving it without rows.
  const m = await one('SELECT id FROM `transaction` ORDER BY id LIMIT 1 OFFSET 4000');
  await q('DELETE r FROM sub_transaction_row r JOIN sub_transaction st ON st.id = r.subTransactionId WHERE st.transactionId = ?', [m.id]);

  const dirty = await q('SELECT COUNT(*) AS n FROM balance_checkpoint_dirty');
  console.error(`dirty users after mutations: ${dirty[0].n}`);

  const svc = new LedgerBalanceService();
  const dates: (Date | undefined)[] = [undefined];
  const boundaries = await q("SELECT DATE_FORMAT(at, '%Y-%m-%d %H:%i:%s.%f') AS at FROM balance_checkpoint_boundary "
    + "WHERE at IN ('2023-02-01', '2023-03-01', '2024-03-01', '2025-07-01', '2025-08-01') OR at = (SELECT MAX(at) FROM balance_checkpoint_boundary)");
  [...instants, ...boundaries.map((b: any) => b.at)].forEach((s) => {
    const base = new Date(`${s.replace(' ', 'T').slice(0, 23)}Z`);
    dates.push(new Date(base.getTime() - 1), base, new Date(base.getTime() + 1));
  });

  let mismatches = 0;
  let comparisons = 0;
  const check = async (label: string) => {
    for (const date of dates) {
      const t = date ? toMySQLString(date) : '9999-12-31 23:59:59.999999';
      // eslint-disable-next-line no-await-in-loop
      const expected = await q(BRUTE, [t, t, t, t]);
      // eslint-disable-next-line no-await-in-loop
      const [got] = await svc.getBalances({ date, allowDeleted: true });
      const byId = new Map(got.map((b) => [b.id, b]));
      for (const e of expected) {
        const g2 = byId.get(Number(e.id));
        comparisons += 1;
        const ok = g2 && g2.amount.amount === Number(e.amount)
          && g2.lastTransactionId === (e.ltx == null ? -1 : Number(e.ltx))
          && g2.lastTransferId === (e.ltf == null ? -1 : Number(e.ltf));
        if (!ok) {
          mismatches += 1;
          if (mismatches < 10) console.error(label, t, e, g2 && { a: g2.amount.amount, ltx: g2.lastTransactionId, ltf: g2.lastTransferId });
        }
      }
      if (got.length !== expected.length) {
        mismatches += 1;
        console.error(label, t, `row count ${got.length} vs ${expected.length}`);
      }
    }
    console.error(`${label}: ${comparisons} comparisons, ${mismatches} mismatches so far`);
  };

  svc.autoUpkeep = false;
  await check('dirty fallback');
  await svc.upkeep();
  const after = await q('SELECT COUNT(*) AS n FROM balance_checkpoint_dirty');
  console.error(`dirty users after upkeep: ${after[0].n}`);
  await check('after upkeep');
  const ledgerDrift = await svc.checkLedgerDrift(0, 0);
  const cpDrift = await svc.checkCheckpointDrift();
  console.error(`ledger drift rows: ${ledgerDrift.length}, checkpoint drift rows: ${cpDrift.length}`);

  await qr.release();
  await AppDataSource.destroy();
  process.exit(mismatches === 0 && ledgerDrift.length === 0 && cpDrift.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
