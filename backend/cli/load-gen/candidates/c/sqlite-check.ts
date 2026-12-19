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
 * SQLite smoke test for candidate c: seeds an in-memory SQLite database with the unit-test
 * seeders, runs prepare() (backfill, triggers, checkpoints), compares against the cold-cache
 * baseline BalanceService, then mutates through services and raw SQL and compares again.
 *
 * Usage:
 *   NODE_ENV=test TYPEORM_CONNECTION=better-sqlite3 TYPEORM_DATABASE=':memory:' TYPEORM_SYNCHRONIZE=true \
 *     pnpm exec ts-node cli/load-gen/candidates/c/sqlite-check.ts
 */
import 'reflect-metadata';
import dinero, { Currency } from 'dinero.js';
import Database, { AppDataSource } from '../../../../src/database/database';
import Config from '../../../../src/config';
import BalanceService from '../../../../src/service/balance-service';
import TransactionService from '../../../../src/service/transaction-service';
import TransferService from '../../../../src/service/transfer-service';
import seedDatabase from '../../../../test/seed/all';
import LedgerBalanceService, { prepare } from './index';

async function main() {
  const config = Config.get();
  dinero.defaultCurrency = config.currency.code as Currency;
  dinero.defaultPrecision = config.currency.precision;
  await Database.initialize();
  const { transactions } = await seedDatabase(new Date('2024-01-01T00:00:00Z'), new Date('2026-09-01T00:00:00Z'));
  await AppDataSource.query('DELETE FROM balance');
  await prepare(AppDataSource);

  const base = new BalanceService();
  const cand = new LedgerBalanceService();
  const dates: (Date | undefined)[] = [undefined];
  const raw = await AppDataSource.query('SELECT createdAt FROM `transaction` UNION SELECT createdAt FROM transfer');
  raw.filter((_: any, i: number) => i % Math.ceil(raw.length / 25) === 0).forEach((r: any) => {
    const t = new Date(`${r.createdAt}Z`);
    dates.push(new Date(t.getTime() - 1), t);
  });

  let mismatches = 0;
  let comparisons = 0;
  const check = async (label: string) => {
    for (const date of dates) {
      // eslint-disable-next-line no-await-in-loop
      const [[exp], [got]] = await Promise.all([
        base.getBalances({ date, allowDeleted: true }), cand.getBalances({ date, allowDeleted: true })]);
      const byId = new Map(got.map((b) => [b.id, b]));
      exp.forEach((e) => {
        comparisons += 1;
        const g = byId.get(e.id);
        if (!g || g.amount.amount !== e.amount.amount || g.lastTransactionId !== e.lastTransactionId
          || g.lastTransferId !== e.lastTransferId) {
          mismatches += 1;
          if (mismatches < 10) console.error(label, date?.toISOString(), e.id, e.amount.amount, g?.amount.amount, e.lastTransactionId, g?.lastTransactionId, e.lastTransferId, g?.lastTransferId);
        }
      });
      if (exp.length !== got.length) { mismatches += 1; console.error(label, 'row count', exp.length, got.length); }
    }
    console.error(`${label}: ${comparisons} comparisons, ${mismatches} mismatches so far`);
  };

  console.error(await AppDataSource.query('SELECT kind, COUNT(*) AS n, SUM(amount) AS s FROM balance_entry GROUP BY kind'));
  console.error(await AppDataSource.query('SELECT COUNT(*) AS n FROM balance_checkpoint'));
  await check('after backfill');

  // Mutations through the services (TypeORM cascades) and raw SQL.
  const txService = new TransactionService();
  await txService.deleteTransaction(transactions[3].id);
  await txService.deleteTransaction(transactions[10].id);
  const [tf] = await AppDataSource.query('SELECT fromId, toId FROM transfer WHERE toId IS NOT NULL LIMIT 1');
  const backdated = new Date(raw[Math.floor(raw.length / 3)].createdAt + 'Z');
  await new TransferService().createTransfer({
    amount: { amount: 777, currency: 'EUR', precision: 2 }, description: 'backdated', fromId: tf.fromId, toId: tf.toId,
    vatId: undefined, createdAt: backdated.toISOString(),
  } as any);
  dates.push(backdated, new Date(backdated.getTime() - 1));
  await AppDataSource.query('INSERT INTO sub_transaction_row (createdAt, updatedAt, version, amount, productProductId, productRevision, subTransactionId) '
    + 'SELECT createdAt, updatedAt, 1, 5, productProductId, productRevision, subTransactionId FROM sub_transaction_row ORDER BY id LIMIT 1');
  await AppDataSource.query('UPDATE sub_transaction_row SET amount = amount + 3 WHERE id = (SELECT id FROM sub_transaction_row ORDER BY id LIMIT 1 OFFSET 20)');
  await AppDataSource.query('DELETE FROM sub_transaction WHERE id = (SELECT id FROM sub_transaction ORDER BY id LIMIT 1 OFFSET 30)');
  await AppDataSource.query('DELETE FROM transfer WHERE id = (SELECT t.id FROM transfer t WHERE NOT EXISTS '
    + '(SELECT 1 FROM fine f WHERE f.transferId = t.id) ORDER BY t.id LIMIT 1 OFFSET 5)').catch((e) => console.error('transfer delete skipped', e.message));
  await AppDataSource.query('DELETE FROM balance');
  const [{ n }] = await AppDataSource.query('SELECT COUNT(*) AS n FROM balance_checkpoint_dirty');
  console.error(`dirty users after mutations: ${n}`);

  cand.autoUpkeep = false;
  await check('dirty fallback');
  await cand.upkeep();
  await check('after upkeep');
  const ledgerDrift = await cand.checkLedgerDrift(0, 0);
  const cpDrift = await cand.checkCheckpointDrift();
  console.error(`ledger drift rows: ${ledgerDrift.length}, checkpoint drift rows: ${cpDrift.length}`);
  await AppDataSource.destroy();
  process.exit(mismatches === 0 && ledgerDrift.length === 0 && cpDrift.length === 0 ? 0 : 1);
}

main().catch((e) => { console.error(e); process.exit(1); });
