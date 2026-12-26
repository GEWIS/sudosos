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

import type { Command } from 'commander';
import dinero from 'dinero.js';
import Config from '../../src/config';
import User from '../../src/entity/user/user';
import Transfer from '../../src/entity/transactions/transfer';
import Transaction from '../../src/entity/transactions/transaction';
import UserService from '../../src/service/user-service';
import TransferService from '../../src/service/transfer-service';
import BalanceService from '../../src/service/balance-service';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import ProductService from '../../src/service/product-service';
import TransactionService from '../../src/service/transaction-service';
import { emitJson, parseIntOption, setCreatedAt, withBackend } from './core';

/** `wallet/balance-and-topup`: activity fixtures. */
export function register(program: Command): void {
  program
    .command('wallet-activity')
    .requiredOption('--id <id>')
    .option('--unrelated', 'Post an unrelated 2000-cent transfer without changing the cache')
    .option('--purchase', 'Buy one seeded item for 125 cents after the five credits')
    .option('--at <iso>', 'Pin created timestamps ending at this ISO instant')
    .action(async (opts: { id: string; purchase?: boolean; unrelated?: boolean; at?: string }) => {
      const id = parseIntOption(opts.id, '--id');
      const anchor = opts.at ? new Date(opts.at) : undefined;
      if (anchor && Number.isNaN(anchor.getTime())) throw new Error(`Invalid --at timestamp: ${opts.at}`);
      emitJson(await withBackend(async ({ manager }) => {
        if (!Config.get().app.isTest) throw new Error('Wallet activity requires NODE_ENV=test');
        const transfers = new TransferService(manager);
        if (opts.unrelated) {
          await transfers.createTransfer({
            fromId: undefined, toId: id, amount: dinero({ amount: 2000 }).toObject(), description: 'Unrelated credit',
          });
          return { ok: true };
        }
        if (!opts.purchase) {
          // S5c needs these credits to sort after a deposit that settled moments ago. createdAt has
          // one-second precision, so wait for the next second after the newest transfer.
          const newest = await manager.findOne(Transfer, { where: { toId: id }, order: { createdAt: 'DESC' } });
          const wait = newest ? Math.floor(newest.createdAt.getTime() / 1000) * 1000 + 1000 - Date.now() : 0;
          if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
        }
        const baseMs = anchor ? anchor.getTime() : Date.now();
        const stepMs = anchor ? 60_000 : 1000;
        for (let i = 0; i < 5; i++) {
          await transfers.createTransfer({
            fromId: undefined, toId: id, amount: dinero({ amount: 100 }).toObject(),
            createdAt: opts.purchase ? new Date(baseMs - (5 - i) * stepMs).toISOString() : undefined,
            description: `Credit ${i}`,
          });
        }
        if (!opts.purchase) return { ok: true };
        const loadTill = () => manager.find(PointOfSaleRevision, {
          relations: { pointOfSale: true, containers: { container: { owner: true }, products: { product: true, vat: true, category: true } } },
          order: { revision: 'DESC' },
        });
        const firstContainer = (await loadTill())[0].containers[0];
        const original = firstContainer.products[0];
        const product = await new ProductService().updateProduct({
          id: original.product.id, vat: original.vat.id, category: original.category.id,
          name: 'Scenario item', alcoholPercentage: 0, priceInclVat: dinero({ amount: 125 }).toObject(),
        }, firstContainer.container.owner);
        const [pos] = await loadTill();
        const container = pos.containers.find((c) => c.products.some((p) => p.product.id === original.product.id));
        const totalPriceInclVat = product.priceInclVat.toObject();
        const to = container.container.owner.id;
        const req = {
          from: id, createdBy: id, totalPriceInclVat,
          pointOfSale: { id: pos.pointOfSale.id, revision: pos.revision },
          subTransactions: [{
            to, totalPriceInclVat, container: { id: container.container.id, revision: container.revision },
            subTransactionRows: [{ product: { id: product.product.id, revision: product.revision }, amount: 1, totalPriceInclVat }],
          }],
        };
        const transactions = new TransactionService(manager);
        const { valid, context } = await transactions.verifyTransaction(req);
        if (!valid || !context) throw new Error('Invalid scenario purchase');
        const transaction = await transactions.createTransaction(req, context);
        const seller = await manager.findOneByOrFail(User, { id: to });
        const page = await new UserService().getUserFinancialMutations(seller, {}, { take: 5, skip: 0 });
        const sale = page.records.find((row) => row instanceof Transaction && row.id === transaction.id);
        if (!sale || !(sale instanceof Transaction)) throw new Error('Missing seller transaction');
        if (anchor) {
          await setCreatedAt(manager, Transaction, transaction.id, anchor);
        }
        return { seller: to, subtotal: TransactionService.asBaseTransactionResponse(sale).value.amount };
      }));
    });

  program
    .command('pin-activity-time')
    .description('Pin all transfer and transaction timestamps for a user to deterministic minute steps ending at --at')
    .requiredOption('--id <id>', 'User id')
    .requiredOption('--at <iso>', 'ISO timestamp for the newest entry')
    .action(async (opts: { id: string; at: string }) => {
      const id = parseIntOption(opts.id, '--id');
      const anchor = new Date(opts.at);
      if (Number.isNaN(anchor.getTime())) throw new Error(`Invalid --at timestamp: ${opts.at}`);
      emitJson(await withBackend(async ({ manager }) => {
        if (!Config.get().app.isTest) throw new Error('Pin activity time requires NODE_ENV=test');
        const transfers = await manager.find(Transfer, {
          where: [{ fromId: id }, { toId: id }],
          order: { createdAt: 'ASC', id: 'ASC' },
        });
        const transactions = await manager.find(Transaction, {
          where: { from: { id } },
          order: { createdAt: 'ASC', id: 'ASC' },
        });
        const rows = [
          ...transfers.map((entity) => ({ entity, target: Transfer })),
          ...transactions.map((entity) => ({ entity, target: Transaction })),
        ].sort((a, b) => (a.entity.createdAt.getTime() - b.entity.createdAt.getTime()) || (a.entity.id - b.entity.id));
        for (let i = 0; i < rows.length; i++) {
          const stamped = new Date(anchor.getTime() - (rows.length - 1 - i) * 60_000);
          await setCreatedAt(manager, rows[i].target, rows[i].entity.id, stamped);
        }
        // The rows may already be summed, and sellers and other counterparties moved along with the user.
        await new BalanceService(manager).clearBalanceCache();
        return { ok: true, count: rows.length };
      }));
    });
}
