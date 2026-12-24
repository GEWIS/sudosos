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
import type { EntityManager } from 'typeorm';
import Config from '../../src/config';
import type { TransactionRequest } from '../../src/controller/request/transaction-request';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import Fine from '../../src/entity/fine/fine';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import ProductCategory from '../../src/entity/product/product-category';
import Transaction from '../../src/entity/transactions/transaction';
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import Wrapped from '../../src/entity/wrapped';
import ContainerService from '../../src/service/container-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import ProductService from '../../src/service/product-service';
import TransactionService from '../../src/service/transaction-service';
import UserService from '../../src/service/user-service';
import WrappedService from '../../src/service/wrapped-service';
import { emitJson, findScenarioActor, findUserByEmail, parseIntOption, setCreatedAt, withBackend } from './core';

const PRODUCTS = [
  { name: 'Beer', cents: 100, alcoholPercentage: 5 },
  { name: 'Cola', cents: 150, alcoholPercentage: 0 },
  { name: 'Crisps', cents: 90, alcoholPercentage: 0 },
  { name: 'Toastie', cents: 240, alcoholPercentage: 0 },
] as const;

interface Sale {
  /** Name of the organ that owns the bar. */
  organ: string;
  buyer: string;
  /** Defaults to the buyer: someone who rings up their own purchase. */
  seller?: string;
  at: string;
  items: { product: string; amount: number }[];
}

function requireTest(): void {
  if (!Config.get().app.isTest) throw new Error('Wrapped fixtures require NODE_ENV=test');
}

async function requireUser(manager: EntityManager, email: string): Promise<User> {
  const user = await findUserByEmail(manager, email);
  if (!user) throw new Error(`User not found (${email}).`);
  return user;
}

async function requireOrgan(manager: EntityManager, name: string, actor: User): Promise<User> {
  const existing = await manager.findOne(User, { where: { firstName: name, type: UserType.ORGAN, deleted: false } });
  if (existing) return existing;
  const service = new UserService(manager);
  const created = await service.createUser({
    firstName: name, lastName: '', email: `${name.toLowerCase()}@organ.test`, type: UserType.ORGAN, ofAge: true, canGoIntoDebt: false,
  }, actor);
  return service.updateUser(created.id, { active: true }, actor);
}

function loadBar(manager: EntityManager, name: string): Promise<PointOfSaleRevision | null> {
  return manager.findOne(PointOfSaleRevision, {
    where: { name },
    order: { revision: 'DESC' },
    relations: {
      pointOfSale: { user: true, owner: true },
      containers: { container: { owner: true }, products: { product: true } },
    },
  });
}

/** The bar of an organ: a point of sale without authentication, where someone rings up sales for others. */
async function requireBar(manager: EntityManager, organ: User): Promise<PointOfSaleRevision> {
  const name = `${organ.firstName} bar`;
  const existing = await loadBar(manager, name);
  if (existing) return existing;
  const [vat] = await manager.find(VatGroup, { take: 1 });
  const [category] = await manager.find(ProductCategory, { take: 1 });
  const products: number[] = [];
  for (const { name: productName, cents, alcoholPercentage } of PRODUCTS) {
    const product = await new ProductService(manager).createProduct({
      ownerId: organ.id, name: productName, priceInclVat: dinero({ amount: cents }).toObject(),
      vat: vat.id, category: category.id, alcoholPercentage,
    }, organ);
    products.push(product.productId);
  }
  const container = await new ContainerService(manager).createContainer({
    ownerId: organ.id, name: `${name} shelf`, public: true, products,
  }, organ);
  await new PointOfSaleService(manager).createPointOfSale({
    ownerId: organ.id, name, containers: [container.containerId], useAuthentication: false,
  }, organ);
  return loadBar(manager, name);
}

function saleRequest(bar: PointOfSaleRevision, buyer: User, seller: User, items: Sale['items']): TransactionRequest {
  const [container] = bar.containers;
  const rows = items.map(({ product: name, amount }) => {
    const product = container.products.find((candidate) => candidate.name === name);
    if (!product) throw new Error(`Unknown product "${name}". Expected one of: ${PRODUCTS.map((p) => p.name).join(', ')}.`);
    return {
      product: { id: product.productId, revision: product.revision },
      amount,
      totalPriceInclVat: product.priceInclVat.multiply(amount).toObject(),
    };
  });
  const total = rows.reduce((sum, row) => sum.add(dinero(row.totalPriceInclVat)), dinero({ amount: 0 })).toObject();
  return {
    from: buyer.id,
    createdBy: seller.id,
    totalPriceInclVat: total,
    pointOfSale: { id: bar.pointOfSale.id, revision: bar.revision },
    subTransactions: [{
      to: container.container.owner.id,
      container: { id: container.container.id, revision: container.revision },
      totalPriceInclVat: total,
      subTransactionRows: rows,
    }],
  };
}

/** `wallet/wrapped`: dated bar sales, the nightly computation, and what is stored for someone. */
export function register(program: Command): void {
  program
    .command('arrange-wrapped-sales')
    .description('Ring up dated sales at the bars of organs through TransactionService')
    .requiredOption('--sales <json>', 'JSON array of {organ, buyer, seller?, at, items: [{product, amount}]}, users by email')
    .action(async (opts: { sales: string }) => {
      requireTest();
      const sales = JSON.parse(opts.sales) as Sale[];
      emitJson(await withBackend(async ({ manager }) => {
        const actor = await findScenarioActor(manager);
        const service = new TransactionService(manager);
        const transactionIds: number[] = [];
        for (const { organ: organName, buyer: buyerEmail, seller: sellerEmail = buyerEmail, at, items } of sales) {
          const createdAt = new Date(at);
          if (Number.isNaN(createdAt.getTime())) throw new Error(`Invalid sale timestamp: ${at}`);
          const bar = await requireBar(manager, await requireOrgan(manager, organName, actor));
          const request = saleRequest(bar, await requireUser(manager, buyerEmail), await requireUser(manager, sellerEmail), items);
          const { valid, context, reason } = await service.verifyTransaction(
            request, false, actor, undefined, { skipPosAuthorization: true },
          );
          if (!valid || !context) throw new Error(`Invalid sale at ${at} (${reason ?? 'unknown reason'}).`);
          const transaction = await service.createTransaction(request, context);
          await setCreatedAt(manager, Transaction, transaction.id, createdAt);
          transactionIds.push(transaction.id);
        }
        return { ok: true, transactionIds };
      }));
    });

  program
    .command('date-fines')
    .description('Move every fine of a user to a moment, so it counts for the Wrapped of that year')
    .requiredOption('--email <email>', 'User email')
    .requiredOption('--at <iso>', 'The moment')
    .action(async (opts: { email: string; at: string }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        const user = await requireUser(manager, opts.email);
        const fines = await manager.find(Fine, { where: { userFineGroup: { userId: user.id } } });
        for (const fine of fines) await setCreatedAt(manager, Fine, fine.id, new Date(opts.at));
        return { ok: true, fines: fines.length };
      }));
    });

  program
    .command('wrapped-account')
    .description('Change whether an account is active or allows data use, through UserService as an admin edit would')
    .requiredOption('--email <email>', 'User email')
    .option('--active', 'Activate the account')
    .option('--no-active', 'Deactivate the account')
    .option('--data-use', 'Allow data use')
    .option('--no-data-use', 'Withdraw data use, which deletes every Wrapped')
    .action(async (opts: { email: string; active?: boolean; dataUse?: boolean }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        const user = await requireUser(manager, opts.email);
        const updated = await new UserService(manager).updateUser(user.id, {
          ...(opts.active !== undefined ? { active: opts.active } : {}),
          ...(opts.dataUse !== undefined ? { extensiveDataProcessing: opts.dataUse } : {}),
        }, await findScenarioActor(manager));
        return { ok: true, active: updated.active, extensiveDataProcessing: updated.extensiveDataProcessing };
      }));
    });

  program
    .command('compute-wrapped')
    .description('Make or refresh the Wrapped of every eligible account, as the nightly run in December does')
    .option('--year <year>', 'Another year than the current Wrapped year')
    .action(async (opts: { year?: string }) => {
      requireTest();
      const year = opts.year === undefined ? undefined : parseIntOption(opts.year, '--year');
      emitJson(await withBackend(async ({ manager }) => {
        await new WrappedService(manager).updateWrapped({ year });
        return { ok: true, count: await manager.count(Wrapped, { where: { year: year ?? WrappedService.currentYear() } }) };
      }));
    });

  program
    .command('inspect-wrapped')
    .description('Show every Wrapped stored for a user, and how often one was made on the spot')
    .requiredOption('--email <email>', 'User email')
    .action(async (opts: { email: string }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        const user = await requireUser(manager, opts.email);
        const rows = await manager.find(Wrapped, { where: { userId: user.id }, order: { year: 'ASC' }, relations: { organs: true } });
        return {
          ok: true,
          wrapped: rows.map((row) => ({
            year: row.year,
            transactionCount: row.transactionCount,
            totalSpentCents: row.totalSpent.getAmount(),
            fineCount: row.fineCount,
            organs: row.organs.length,
          })),
          madeOnTheSpot: await manager.count(AuditLogEntry, {
            where: { action: AuditAction.USER_COMPUTE_WRAPPED, entityType: AuditEntityType.USER, entityId: String(user.id) },
          }),
        };
      }));
    });
}
