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
import QuickBuySpot from '../../src/entity/point-of-sale/quick-buy-spot';
import BalanceService from '../../src/service/balance-service';
import { emitJson, withBackend } from './core';
import {
  addBalance, arrangePastSale, arrangeTill, BUYERS, PRODUCTS, requireTest, type Person, type SaleTarget,
  type ScenarioProduct,
} from './pos-checkout';

const DOCK_PRODUCTS: ScenarioProduct[] = [
  ...PRODUCTS,
  { key: 'ipa', name: 'IPA', cents: 265, alcohol: 6, category: 'Beer' },
  { key: 'radler', name: 'Radler', cents: 120, alcohol: 2, category: 'Beer' },
  { key: 'fanta', name: 'Fanta', cents: 110, alcohol: 0, category: 'Soft Drinks' },
  { key: 'water', name: 'Water', cents: 90, alcohol: 0, category: 'Soft Drinks' },
  { key: 'chips', name: 'Chips', cents: 100, alcohol: 0, category: 'Snacks' },
  { key: 'nachos', name: 'Nachos', cents: 250, alcohol: 0, category: 'Snacks' },
];

const PEOPLE: Record<string, Person> = {
  ...BUYERS,
  mila: { ...BUYERS.mila, balanceCents: 5000 },
  nora: { ...BUYERS.nora, balanceCents: 260 },
  robin: { ...BUYERS.robin, balanceCents: 5000, allowsDataUse: false },
};

interface Purchases {
  buyerId: number;
  product: string;
  count: number;
}

const parseId = (value: string) => parseInt(value, 10);

/** `pos/quick-buy-dock`: a till with more than ten products, and who bought what there before. */
export function register(program: Command): void {
  program
    .command('arrange-quick-buy')
    .description('Create the point of sale, products and buyers of the quick-buy dock stories, after a reset')
    .option('--staffed', 'The staffed till "Borrel" instead of the self-service till "Bar"', false)
    .action(async (opts: { staffed: boolean }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        const { result } = await arrangeTill(manager, {
          name: opts.staffed ? 'Borrel' : 'Bar', selfService: !opts.staffed, people: PEOPLE, products: DOCK_PRODUCTS,
        });
        return result;
      }));
    });

  program
    .command('arrange-quick-buy-purchases')
    .description('Record purchases people made for themselves in the last days, without changing their balance or any dock')
    .requiredOption('--target <json>', 'The pos, container, ownerId and products of the till', JSON.parse)
    .requiredOption('--purchases <json>', 'A list of { buyerId, product, count }', JSON.parse)
    .option('--days-ago <days>', 'How long ago the purchases were', parseId, 1)
    .action(async (opts: { target: SaleTarget; purchases: Purchases[]; daysAgo: number }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        for (const { buyerId, product, count } of opts.purchases) {
          const buyer = { id: buyerId };
          await addBalance(manager, buyer, opts.target.products[product].priceCents * count);
          for (let index = 0; index < count; index += 1) {
            await arrangePastSale(manager, opts.target, buyer, buyer, {
              product, amount: 1, minutesAgo: opts.daysAgo * 24 * 60 + index,
            });
          }
        }
        const ids = [opts.target.ownerId, ...new Set(opts.purchases.map(({ buyerId }) => buyerId))];
        await new BalanceService(manager).updateBalances({ ids });
        return { ok: true };
      }));
    });

  program
    .command('inspect-quick-buy')
    .description('Print the saved docks of a point of sale')
    .requiredOption('--pos-id <id>', 'The point of sale', parseId)
    .action(async (opts: { posId: number }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        const spots = await manager.find(QuickBuySpot, {
          where: { pointOfSaleId: opts.posId, onDock: true }, order: { spot: 'ASC' },
        });
        return { ok: true, spots: spots.map(({ userId, productId, spot }) => ({ userId, productId, spot })) };
      }));
    });
}
