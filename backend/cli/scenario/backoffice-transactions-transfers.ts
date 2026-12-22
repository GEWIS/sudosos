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
import Stripe from 'stripe';
import type { EntityManager } from 'typeorm';
import Config from '../../src/config';
import AuditLogEntry, { AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import ProductCategory from '../../src/entity/product/product-category';
import VatGroup from '../../src/entity/vat-group';
import User, { UserType } from '../../src/entity/user/user';
import Transaction from '../../src/entity/transactions/transaction';
import Transfer from '../../src/entity/transactions/transfer';
import StripeDeposit from '../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../src/entity/stripe/stripe-payment-intent';
import { StripePaymentIntentState } from '../../src/entity/stripe/stripe-payment-intent-status';
import TerminalPayment from '../../src/entity/transactions/terminal/terminal-payment';
import { PayoutRequestState } from '../../src/entity/transactions/payout/payout-request-status';
import PayoutRequest from '../../src/entity/transactions/payout/payout-request';
import { TransactionRequest } from '../../src/controller/request/transaction-request';
import { DineroObject } from '../../src/controller/response/dinero-object';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransferService from '../../src/service/transfer-service';
import TransactionService from '../../src/service/transaction-service';
import ProductService from '../../src/service/product-service';
import ContainerService from '../../src/service/container-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import StripeService from '../../src/service/stripe-service';
import StripeWebhookService from '../../src/service/stripe-webhook-service';
import InvoiceService from '../../src/service/invoice-service';
import SellerPayoutService from '../../src/service/seller-payout-service';
import PayoutRequestService from '../../src/service/payout-request-service';
import DebtorService from '../../src/service/debtor-service';
import BalanceService from '../../src/service/balance-service';
import {
  emitJson,
  findUserByEmail,
  getUserBalanceCents,
  parseIntOption,
  setCreatedAt,
  withBackend,
} from './core';

const BAR_NAME = 'Bar';
const TILL_PRODUCTS = {
  Cola: { organ: 'BAC', price: 100, container: 'Drinks' },
  Beer: { organ: 'BAC', price: 200, container: 'Drinks' },
  Crisps: { organ: 'Cie', price: 80, container: 'Snacks' },
} as const;

type BarProductName = keyof typeof TILL_PRODUCTS;

interface BarCatalogue {
  revision: PointOfSaleRevision;
  products: Map<string, PointOfSaleRevision['containers'][number]['products'][number]>;
  containers: Map<string, PointOfSaleRevision['containers'][number]>;
}

interface SaleInput {
  buyerEmail?: string;
  buyerId?: number;
  cashierEmail?: string;
  cashierId?: number;
  at?: string;
  items: Array<{ product: string; amount: number }>;
}

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Backoffice transactions-transfers fixtures require NODE_ENV=test');
  }
}

function stubStripeDeposits(): void {
  let sequence = 0;
  const stripe = new Stripe('sk_test_transactions');
  const sdk = Stripe as unknown as {
    resources: { PaymentIntents: { prototype: Record<string, unknown> } };
  };
  sdk.resources.PaymentIntents.prototype.create = async ({
    amount,
    currency,
    metadata,
  }: Record<string, unknown>) => {
    const id = `pi_transactions_${Date.now()}_${++sequence}`;
    return { id, amount, currency, metadata, client_secret: `${id}_secret_transactions` };
  };
  void stripe;
}

async function findAdmin(manager: EntityManager): Promise<User> {
  const admin = (await findUserByEmail(manager, 'admin@sudosos.nl'))
    ?? (await manager.findOne(User, {
      where: { type: UserType.LOCAL_ADMIN, deleted: false },
    }));
  if (!admin) throw new Error('No admin user found; run reset first.');
  return admin;
}

async function ensureActiveWithTos(manager: EntityManager, user: User): Promise<User> {
  let current = user;
  if (!current.active) {
    current = (await new UserService(manager).updateUser(current.id, { active: true }, await findAdmin(manager))) ?? current;
  }
  if (current.tosRequired) {
    const accepted = await new TermsOfServiceService(manager).haveUsersAcceptedCurrent([current]);
    if (!accepted) {
      const version = await TermsOfServiceService.getCurrentVersion();
      const result = await new UserService(manager).acceptToS(current.id, {
        version,
        extensiveDataProcessing: true,
      });
      if (result !== AcceptTosResult.SUCCESS && result !== AcceptTosResult.ALREADY_ACCEPTED) {
        throw new Error(`Failed to accept ToS for user ${current.id}: ${result}`);
      }
    }
  }
  return current;
}

async function findOrCreateOrgan(manager: EntityManager, name: string): Promise<User> {
  let organ = await manager.findOne(User, {
    where: { firstName: name, type: UserType.ORGAN, deleted: false },
  });
  if (!organ) {
    const admin = await findAdmin(manager);
    const slug = name.toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const created = await new UserService(manager).createUser({
      firstName: name,
      lastName: '',
      email: `${slug}@organ.test`,
      type: UserType.ORGAN,
      ofAge: true,
      canGoIntoDebt: false,
    }, admin);
    if (!created) throw new Error(`Failed to create organ "${name}".`);
    organ = (await new UserService(manager).updateUser(created.id, { active: true }, admin)) ?? created;
  } else if (!organ.active) {
    organ = (await new UserService(manager).updateUser(organ.id, { active: true }, await findAdmin(manager))) ?? organ;
  }
  return organ;
}

async function loadBar(manager: EntityManager, ownerId: number): Promise<BarCatalogue | null> {
  const revision = await manager.findOne(PointOfSaleRevision, {
    where: { name: BAR_NAME, pointOfSale: { owner: { id: ownerId } } },
    order: { revision: 'DESC', pointOfSaleId: 'DESC' },
    relations: {
      pointOfSale: { user: true, owner: true },
      containers: { container: { owner: true }, products: { product: true } },
    },
  });
  if (!revision || revision.pointOfSale.deletedAt != null) return null;
  const products = new Map<string, PointOfSaleRevision['containers'][number]['products'][number]>();
  const containers = new Map<string, PointOfSaleRevision['containers'][number]>();
  for (const container of revision.containers) {
    containers.set(container.name, container);
    for (const product of container.products) {
      products.set(product.name, product);
    }
  }
  return { revision, products, containers };
}

async function ensureBar(manager: EntityManager): Promise<BarCatalogue> {
  const organs = new Map<string, User>();
  for (const name of ['BAC', 'Cie']) {
    organs.set(name, await findOrCreateOrgan(manager, name));
  }
  const existing = await loadBar(manager, organs.get('BAC')!.id);
  if (existing) return existing;
  const [vat] = await manager.find(VatGroup, { take: 1 });
  const [category] = await manager.find(ProductCategory, { take: 1 });
  if (!vat || !category) throw new Error('No VatGroup or ProductCategory found; run reset first.');

  const containerProducts = new Map<string, number[]>();
  for (const [productName, definition] of Object.entries(TILL_PRODUCTS) as Array<
    [BarProductName, (typeof TILL_PRODUCTS)[BarProductName]]
  >) {
    const organ = organs.get(definition.organ)!;
    const product = await new ProductService(manager).createProduct({
      ownerId: organ.id,
      name: productName,
      priceInclVat: dinero({ amount: definition.price }).toObject(),
      vat: vat.id,
      category: category.id,
      alcoholPercentage: 0,
    }, organ);
    if (!product) throw new Error(`Failed to create product "${productName}".`);
    const ids = containerProducts.get(definition.container) ?? [];
    ids.push(product.productId);
    containerProducts.set(definition.container, ids);
  }

  const containerIds: number[] = [];
  for (const [containerName, productIds] of containerProducts) {
    const owner = containerName === 'Drinks' ? organs.get('BAC')! : organs.get('Cie')!;
    const container = await new ContainerService(manager).createContainer({
      ownerId: owner.id,
      name: containerName,
      public: true,
      products: productIds,
    }, owner);
    if (!container) throw new Error(`Failed to create container "${containerName}".`);
    containerIds.push(container.containerId);
  }

  const posOwner = organs.get('BAC')!;
  const pos = await new PointOfSaleService(manager).createPointOfSale({
    ownerId: posOwner.id,
    name: BAR_NAME,
    containers: containerIds,
    useAuthentication: false,
  }, posOwner);
  if (!pos) throw new Error(`Failed to create point of sale "${BAR_NAME}".`);

  const loaded = await loadBar(manager, posOwner.id);
  if (!loaded) throw new Error(`Failed to load point of sale "${BAR_NAME}".`);
  return loaded;
}

function sumAmounts(amounts: { totalPriceInclVat: DineroObject }[]): DineroObject {
  const total = amounts.reduce(
    (sum, entry) => sum.add(dinero(entry.totalPriceInclVat)),
    dinero({ amount: 0 }),
  );
  return total.toObject();
}

function purchaseRequestFor(
  catalogue: BarCatalogue,
  from: number,
  createdBy: number,
  items: Array<{ product: string; amount: number }>,
): TransactionRequest {
  const lines = items.map((item) => {
    const product = catalogue.products.get(item.product);
    if (!product) throw new Error(`Product "${item.product}" not found at "${BAR_NAME}".`);
    if (!Number.isInteger(item.amount) || item.amount <= 0) {
      throw new Error(`Invalid amount ${item.amount} for "${item.product}".`);
    }
    return { product, amount: item.amount };
  });
  const subTransactions = catalogue.revision.containers.flatMap((container) => {
    const rows = lines
      .filter((line) => line.product.productId === container.products.find(
        (candidate) => candidate.name === line.product.name,
      )?.productId)
      .map((line) => ({
        product: { id: line.product.productId, revision: line.product.revision },
        amount: line.amount,
        totalPriceInclVat: line.product.priceInclVat.multiply(line.amount).toObject(),
      }));
    if (rows.length === 0) return [];
    return [{
      to: container.container.owner.id,
      container: { id: container.container.id, revision: container.revision },
      totalPriceInclVat: sumAmounts(rows),
      subTransactionRows: rows,
    }];
  });
  if (subTransactions.length === 0) throw new Error('A sale needs at least one item.');
  return {
    from,
    createdBy,
    totalPriceInclVat: sumAmounts(subTransactions),
    pointOfSale: {
      id: catalogue.revision.pointOfSale.id,
      revision: catalogue.revision.revision,
    },
    subTransactions,
  };
}

async function resolveSaleUser(
  manager: EntityManager,
  email: string | undefined,
  id: number | undefined,
  label: string,
): Promise<User> {
  const user = id !== undefined
    ? await manager.findOne(User, { where: { id, deleted: false } })
    : await findUserByEmail(manager, email ?? '');
  if (!user) throw new Error(`${label} not found (${email ?? id}).`);
  return user;
}

async function createPurchase(
  manager: EntityManager,
  admin: User,
  catalogue: BarCatalogue,
  from: User,
  createdBy: User,
  items: Array<{ product: string; amount: number }>,
  at?: Date,
): Promise<Transaction> {
  const service = new TransactionService(manager);
  const request = purchaseRequestFor(catalogue, from.id, createdBy.id, items);
  const { valid, context, reason } = await service.verifyTransaction(
    request,
    false,
    admin,
    undefined,
    { skipPosAuthorization: true },
  );
  if (!valid || !context) throw new Error(`Failed to verify scenario purchase (${reason ?? 'invalid'}).`);
  const transaction = await service.createTransaction(request, context);
  if (at) await setCreatedAt(manager, Transaction, transaction.id, at);
  return transaction;
}

async function balanceOf(manager: EntityManager, userId: number): Promise<number> {
  return getUserBalanceCents(manager, userId);
}

async function auditEntriesFor(
  manager: EntityManager,
  entityType: AuditEntityType,
  entityId: number,
): Promise<Array<{ action: string; actorName: string; changes: unknown }>> {
  const entries = await manager.find(AuditLogEntry, {
    where: { entityType, entityId: String(entityId) },
    order: { id: 'ASC' },
  });
  return entries.map((entry) => ({
    action: entry.action,
    actorName: entry.actorName,
    changes: entry.changes ?? null,
  }));
}

function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1, 12, 0, 0, 0);
}

function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1, 12, 0, 0, 0);
}

function monthPin(monthStart: Date, dayOffset: number, minutes: number): Date {
  return new Date(
    monthStart.getFullYear(),
    monthStart.getMonth(),
    Math.min(28, 1 + dayOffset),
    12,
    minutes,
    0,
    0,
  );
}

async function ensureDebtWithPurchases(
  manager: EntityManager,
  admin: User,
  user: User,
  targetCents: number,
  at: Date,
): Promise<void> {
  const current = await balanceOf(manager, user.id);
  const difference = targetCents - current;
  if (difference >= 0) return;
  const needed = -difference;
  const catalogue = await ensureBar(manager);
  let remaining = needed;
  const items: Array<{ product: string; amount: number }> = [];
  for (const [name, price] of [
    ['Beer', TILL_PRODUCTS.Beer.price],
    ['Cola', TILL_PRODUCTS.Cola.price],
    ['Crisps', TILL_PRODUCTS.Crisps.price],
  ] as const) {
    const amount = Math.floor(remaining / price);
    if (amount > 0) {
      items.push({ product: name, amount });
      remaining -= amount * price;
    }
  }
  if (remaining !== 0) {
    throw new Error(`Cannot build exactly ${needed} cents of debt from the Bar products.`);
  }
  await createPurchase(manager, admin, catalogue, user, admin, items, at);
}

async function createDeposit(
  manager: EntityManager,
  user: User,
  cents: number,
): Promise<Transfer> {
  const { deposit } = await new StripeService(manager)
    .createStripeDeposit(user, dinero({ amount: cents }));
  await new StripeWebhookService(manager)
    .createNewPaymentIntentStatus(deposit.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);
  const loaded = await manager.findOneOrFail(StripeDeposit, {
    where: { id: deposit.id },
    relations: { transfer: true },
  });
  if (!loaded.transfer) throw new Error('Scenario deposit did not settle.');
  return loaded.transfer;
}

async function arrangePendingPayoutRequest(
  manager: EntityManager,
  user: User,
  cents: number,
  admin: User,
): Promise<Transfer> {
  const balance = await balanceOf(manager, user.id);
  if (balance < cents) {
    throw new Error(
      `User ${user.id} needs at least ${cents} cents for a payout request, has ${balance}.`,
    );
  }
  const request = await new PayoutRequestService(manager).createPayoutRequest({
    amount: dinero({ amount: cents }).toObject(),
    bankAccountNumber: 'NL00TEST0000000000',
    bankAccountName: User.fullName(user),
    forId: user.id,
  }, user);
  await new PayoutRequestService(manager).updateStatus(
    request.id,
    PayoutRequestState.APPROVED,
    admin,
  );
  const loaded = await manager.findOneOrFail(PayoutRequest, {
    where: { id: request.id },
    relations: { transfer: true },
  });
  if (!loaded.transfer) throw new Error('Scenario payout request did not create a transfer.');
  return loaded.transfer;
}

function parseSaleItems(value: unknown): Array<{ product: string; amount: number }> {
  if (!Array.isArray(value)) throw new Error('Sale items must be an array.');
  return value.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error('Sale item must be an object.');
    }
    const record = entry as Record<string, unknown>;
    const product = String(record.product ?? '');
    const amount = Number(record.amount);
    if (!product || !Number.isInteger(amount) || amount <= 0) {
      throw new Error(`Invalid sale item: ${JSON.stringify(entry)}`);
    }
    return { product, amount };
  });
}

function parseSales(value: string): SaleInput[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value) as unknown;
  } catch (error) {
    throw new Error(`--sales must be valid JSON: ${(error as Error).message}`);
  }
  if (!Array.isArray(parsed)) throw new Error('--sales must be a JSON array.');
  return parsed.map((entry) => {
    if (typeof entry !== 'object' || entry === null) {
      throw new Error('Each sale must be an object.');
    }
    const record = entry as Record<string, unknown>;
    const items = parseSaleItems(record.items);
    return {
      buyerEmail: typeof record.buyerEmail === 'string' ? record.buyerEmail : undefined,
      buyerId: typeof record.buyerId === 'number' ? record.buyerId : undefined,
      cashierEmail: typeof record.cashierEmail === 'string' ? record.cashierEmail : undefined,
      cashierId: typeof record.cashierId === 'number' ? record.cashierId : undefined,
      at: typeof record.at === 'string' ? record.at : undefined,
      items,
    };
  });
}

export function register(program: Command): void {
  program
    .command('arrange-till-sales')
    .description('Create the Bar till and ring up purchases through TransactionService')
    .requiredOption('--sales <json>', 'JSON array of {buyerEmail|buyerId, cashierEmail|cashierId, at?, items}')
    .action(async (opts: { sales: string }) => {
      requireTest();
      const sales = parseSales(opts.sales);
      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const admin = await findAdmin(manager);
        const catalogue = await ensureBar(manager);
        const touched = new Set<number>();
        const createdSales: Array<{
          transactionId: number;
          buyerId: number;
          buyerEmail: string;
          totalCents: number;
          createdAt: string;
        }> = [];
        for (const sale of sales) {
          const buyer = await ensureActiveWithTos(
            manager,
            await resolveSaleUser(manager, sale.buyerEmail, sale.buyerId, 'Buyer'),
          );
          const cashier = await resolveSaleUser(
            manager,
            sale.cashierEmail ?? sale.buyerEmail,
            sale.cashierId ?? sale.buyerId,
            'Cashier',
          );
          const at = sale.at ? new Date(sale.at) : undefined;
          if (at && Number.isNaN(at.getTime())) throw new Error(`Invalid sale timestamp: ${sale.at}`);
          const transaction = await createPurchase(
            manager,
            admin,
            catalogue,
            buyer,
            cashier,
            sale.items,
            at,
          );
          touched.add(buyer.id);
          touched.add(cashier.id);
          for (const sub of transaction.subTransactions ?? []) {
            if (sub.to) touched.add(sub.to.id);
          }
          const totalCents = sale.items.reduce(
            (sum, item) =>
              sum + (catalogue.products.get(item.product)?.priceInclVat.getAmount() ?? 0) * item.amount,
            0,
          );
          createdSales.push({
            transactionId: transaction.id,
            buyerId: buyer.id,
            buyerEmail: buyer.email,
            totalCents,
            createdAt: transaction.createdAt.toISOString(),
          });
        }
        await new BalanceService(manager).clearBalanceCache([...touched]);
        const loaded = catalogue;
        return {
          ok: true,
          till: {
            pointOfSaleId: loaded.revision.pointOfSaleId,
            revision: loaded.revision.revision,
            products: [...loaded.products.values()].map((product) => ({
              productId: product.productId,
              name: product.name,
              priceCents: product.priceInclVat.getAmount(),
            })),
          },
          sales: createdSales,
        };
      });
      emitJson(result);
    });

  program
    .command('arrange-transaction-lock')
    .description('Lock a purchase in one of the ways the slice must explain to the UI')
    .requiredOption('--transaction-id <id>', 'Purchase ID')
    .option('--terminal', 'Mark the purchase as paid by card terminal')
    .option('--invoiced', 'Put the purchase rows on an invoice through InvoiceService')
    .option('--deleted-till', 'Soft-delete the purchase till')
    .option('--deleted-container', 'Soft-delete one of the purchase containers')
    .option('--seller-payout', 'Create a seller payout whose window contains the purchase')
    .option('--container-id <id>', 'Container to soft-delete')
    .option('--container-name <name>', 'Container name to soft-delete')
    .option('--seller-id <id>', 'Seller for the seller payout')
    .option('--start <iso>', 'Seller payout window start')
    .option('--end <iso>', 'Seller payout window end')
    .option('--reference <text>', 'Seller payout reference')
    .action(async (opts: {
      transactionId: string;
      terminal?: boolean;
      invoiced?: boolean;
      deletedTill?: boolean;
      deletedContainer?: boolean;
      sellerPayout?: boolean;
      containerId?: string;
      containerName?: string;
      sellerId?: string;
      start?: string;
      end?: string;
      reference?: string;
    }) => {
      requireTest();
      const transactionId = parseIntOption(opts.transactionId, '--transaction-id');
      const modes = [
        opts.terminal,
        opts.invoiced,
        opts.deletedTill,
        opts.deletedContainer,
        opts.sellerPayout,
      ].filter(Boolean).length;
      if (modes !== 1) throw new Error('Choose exactly one lock mode.');

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const admin = await findAdmin(manager);
        const transaction = await new TransactionService(manager).getSingleTransaction(transactionId);
        if (!transaction) throw new Error(`Transaction ${transactionId} not found.`);

        if (opts.terminal) {
          const total = transaction.subTransactions.flatMap((sub) => sub.subTransactionRows)
            .reduce(
              (sum, row) => sum + row.product.priceInclVat.getAmount() * row.amount,
              0,
            );
          const intent = await manager.save(StripePaymentIntent, {
            stripeId: `pi_scenario_terminal_${transactionId}_${Date.now()}`,
            amount: dinero({ amount: total }),
          });
          const terminalPayment = await manager.save(TerminalPayment, {
            stripePaymentIntent: intent,
            finalTransaction: transaction,
            createdBy: admin,
          });
          return { ok: true, transactionId, terminalPaymentId: terminalPayment.id };
        }

        if (opts.invoiced) {
          const total = transaction.subTransactions.flatMap((sub) => sub.subTransactionRows)
            .reduce(
              (sum, row) => sum + row.product.priceInclVat.getAmount() * row.amount,
              0,
            );
          const invoice = await new InvoiceService(manager).createInvoice({
            forId: transaction.from.id,
            byId: admin.id,
            transactionIDs: [transactionId],
            amount: dinero({ amount: total }).toObject(),
            reference: `SCN-INV-${transactionId}`,
            description: `Scenario invoice for transaction ${transactionId}`,
            addressee: User.fullName(transaction.from),
            street: 'Scenario street 1',
            postalCode: '5600 MB',
            city: 'Eindhoven',
            country: 'NL',
            date: new Date().toISOString(),
          }, admin);
          return { ok: true, transactionId, invoiceId: invoice.id };
        }

        if (opts.deletedTill) {
          const pointOfSaleId = transaction.pointOfSale?.pointOfSale?.id
            ?? transaction.pointOfSale?.pointOfSaleId;
          if (!pointOfSaleId) throw new Error('Transaction has no point of sale.');
          await new PointOfSaleService(manager).deletePointOfSale(pointOfSaleId, admin);
          return { ok: true, transactionId, pointOfSaleId };
        }

        if (opts.deletedContainer) {
          const wantedId = opts.containerId
            ? parseIntOption(opts.containerId, '--container-id')
            : undefined;
          const sub = transaction.subTransactions.find((candidate) => {
            if (wantedId !== undefined) return candidate.container.containerId === wantedId;
            if (opts.containerName) return candidate.container.name === opts.containerName;
            return true;
          });
          if (!sub) throw new Error('Container not found on transaction.');
          await new ContainerService(manager).deleteContainer(sub.container.containerId, admin);
          return {
            ok: true,
            transactionId,
            containerId: sub.container.containerId,
            containerName: sub.container.name,
          };
        }

        const sellerId = opts.sellerId
          ? parseIntOption(opts.sellerId, '--seller-id')
          : transaction.subTransactions[0]?.to.id;
        if (!sellerId) throw new Error('Transaction has no seller.');
        const purchaseTime = transaction.createdAt;
        const startDate = opts.start
          ? new Date(opts.start)
          : new Date(purchaseTime.getTime() - 60 * 60 * 1000);
        const endDate = opts.end
          ? new Date(opts.end)
          : new Date(purchaseTime.getTime() + 60 * 60 * 1000);
        if (Number.isNaN(startDate.getTime()) || Number.isNaN(endDate.getTime())) {
          throw new Error('Invalid seller payout window.');
        }
        const payout = await new SellerPayoutService(manager).createSellerPayout({
          requestedById: sellerId,
          reference: opts.reference ?? `SCN-SP-${transactionId}`,
          startDate,
          endDate,
        }, admin);
        return { ok: true, transactionId, sellerPayoutId: payout.id };
      });
      emitJson(result);
    });

  program
    .command('arrange-transfers')
    .description('Arrange transfers by kind through their owning services, optionally moved into months')
    .option('--kinds', 'Arrange the standard deposit, fine, waiver, payout request, manual and this-month deposit set', false)
    .requiredOption('--anna-email <email>', 'Account receiving the deposits and manual credit')
    .requiredOption('--bram-email <email>', 'Account receiving the fine and waiver')
    .requiredOption('--carla-email <email>', 'Account with the payout request and manual credit')
    .option('--last-month <YYYY-MM>', 'Month for the first set (defaults to last month)')
    .option('--this-month <YYYY-MM>', 'Month for the second deposit (defaults to this month)')
    .action(async (opts: {
      kinds?: boolean;
      annaEmail: string;
      bramEmail: string;
      carlaEmail: string;
      lastMonth?: string;
      thisMonth?: string;
    }) => {
      requireTest();
      if (!opts.kinds) throw new Error('Pass --kinds to arrange the transfer fixture.');
      const parseMonth = (value: string | undefined, offset: number): Date => {
        if (!value) {
          const now = new Date();
          return addMonths(startOfMonth(now), offset);
        }
        const match = /^(\d{4})-(\d{2})$/.exec(value);
        if (!match) throw new Error(`Invalid month "${value}".`);
        return new Date(Number(match[1]), Number(match[2]) - 1, 1, 12, 0, 0, 0);
      };
      const lastMonth = parseMonth(opts.lastMonth, -1);
      const thisMonth = parseMonth(opts.thisMonth, 0);

      const result = await withBackend(async (connection) => {
        const { manager } = connection;
        const admin = await findAdmin(manager);
        const anna = await findUserByEmail(manager, opts.annaEmail);
        const bram = await findUserByEmail(manager, opts.bramEmail);
        const carla = await findUserByEmail(manager, opts.carlaEmail);
        if (!anna) throw new Error(`User not found (${opts.annaEmail}).`);
        if (!bram) throw new Error(`User not found (${opts.bramEmail}).`);
        if (!carla) throw new Error(`User not found (${opts.carlaEmail}).`);
        stubStripeDeposits();
        const transferService = new TransferService(manager);
        const balanceService = new BalanceService(manager);

        const purchaseAt = monthPin(lastMonth, 5, 0);
        const lastMonthPin = monthPin(lastMonth, 12, 0);
        const thisMonthPin = monthPin(thisMonth, 10, 0);

        await balanceService.clearBalanceCache([anna.id, bram.id, carla.id]);
        await ensureDebtWithPurchases(manager, admin, bram, -2500, purchaseAt);

        const depositLast = await createDeposit(manager, anna, 2000);
        await setCreatedAt(manager, Transfer, depositLast.id, lastMonthPin);

        const handout = await new DebtorService(manager).handOutFines(
          { referenceDate: new Date(), userIds: [bram.id] },
          admin,
        );
        const fine = handout.fines[0];
        if (!fine || fine.amount.getAmount() !== 500) {
          throw new Error(`Expected a 500 cent fine, got ${fine ? fine.amount.getAmount() : 0}.`);
        }
        await setCreatedAt(manager, Transfer, fine.transfer.id, new Date(lastMonthPin.getTime() + 60_000));
        const waiver = await new DebtorService(manager).waiveFines(
          bram.id,
          { amount: dinero({ amount: 300 }).toObject() },
          admin,
        );
        const waiverTransfer = await manager.findOne(Transfer, {
          where: { waivedFines: { id: waiver.id } },
        });
        if (!waiverTransfer) throw new Error('Waiver transfer not found.');
        await setCreatedAt(manager, Transfer, waiverTransfer.id, new Date(lastMonthPin.getTime() + 120_000));

        const payoutTransfer = await arrangePendingPayoutRequest(manager, carla, 1000, admin);
        await setCreatedAt(manager, Transfer, payoutTransfer.id, new Date(lastMonthPin.getTime() + 180_000));

        const manual = await transferService.postTransfer({
          fromId: anna.id,
          toId: carla.id,
          amount: dinero({ amount: 400 }).toObject(),
          description: 'Shared cost',
        }, admin);
        await setCreatedAt(manager, Transfer, manual.id, new Date(lastMonthPin.getTime() + 240_000));

        const depositThis = await createDeposit(manager, anna, 750);
        await setCreatedAt(manager, Transfer, depositThis.id, thisMonthPin);

        await balanceService.clearBalanceCache([anna.id, bram.id, carla.id]);
        await balanceService.updateBalances({ ids: [anna.id, bram.id, carla.id] });

        return {
          ok: true,
          lastMonth: {
            depositTransferId: depositLast.id,
            fineTransferId: fine.transfer.id,
            waiverTransferId: waiverTransfer.id,
            payoutTransferId: payoutTransfer.id,
            manualTransferId: manual.id,
          },
          thisMonth: { depositTransferId: depositThis.id },
          balances: {
            anna: await balanceOf(manager, anna.id),
            bram: await balanceOf(manager, bram.id),
            carla: await balanceOf(manager, carla.id),
          },
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-transaction')
    .description('Inspect a purchase, its rows, affected balances and audit entries')
    .requiredOption('--id <id>', 'Transaction ID')
    .action(async (opts: { id: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');
      const result = await withBackend(async ({ manager }) => {
        const transaction = await new TransactionService(manager).getSingleTransaction(id);
        if (!transaction) {
          const balances: Array<{ userId: number; balanceCents: number }> = [];
          return {
            ok: true,
            exists: false,
            id,
            balances,
            audits: await auditEntriesFor(manager, AuditEntityType.TRANSACTION, id),
          };
        }
        const users = new Set<number>([transaction.from.id]);
        for (const sub of transaction.subTransactions) users.add(sub.to.id);
        const balances = await Promise.all(
          [...users].map(async (userId) => ({ userId, balanceCents: await balanceOf(manager, userId) })),
        );
        return {
          ok: true,
          exists: true,
          id,
          createdAt: transaction.createdAt.toISOString(),
          fromId: transaction.from.id,
          createdById: transaction.createdBy.id,
          pointOfSaleId: transaction.pointOfSale.pointOfSale.id,
          pointOfSaleRevision: transaction.pointOfSale.revision,
          rows: transaction.subTransactions.flatMap((sub) =>
            sub.subTransactionRows.map((row) => ({
              toId: sub.to.id,
              containerId: sub.container.containerId,
              productId: row.product.productId,
              revision: row.product.revision,
              amount: row.amount,
              priceCents: row.product.priceInclVat.getAmount(),
              invoiceId: row.invoiceId ?? null,
            })),
          ),
          balances,
          audits: await auditEntriesFor(manager, AuditEntityType.TRANSACTION, id),
        };
      });
      emitJson(result);
    });

  program
    .command('inspect-transfer')
    .description('Inspect a transfer, its links and both balances, and its audit entries')
    .requiredOption('--id <id>', 'Transfer ID')
    .action(async (opts: { id: string }) => {
      requireTest();
      const id = parseIntOption(opts.id, '--id');
      const result = await withBackend(async ({ manager }) => {
        const missingAudits = await auditEntriesFor(manager, AuditEntityType.TRANSFER, id);
        const transfer = await manager.findOne(Transfer, {
          where: { id },
          relations: {
            from: true,
            to: true,
            deposit: true,
            payoutRequest: true,
            sellerPayout: true,
            invoice: true,
            creditInvoice: true,
            fine: true,
            waivedFines: true,
            writeOff: true,
            inactiveAdministrativeCost: true,
            terminalPayment: true,
            paymentRequest: true,
          },
        });
        if (!transfer) {
          const balances: Array<{ userId: number; balanceCents: number }> = [];
          return {
            ok: true,
            exists: false,
            id,
            balances,
            audits: missingAudits,
          };
        }
        const balances = await Promise.all(
          [transfer.from?.id, transfer.to?.id]
            .filter((userId): userId is number => userId !== undefined)
            .map(async (userId) => ({ userId, balanceCents: await balanceOf(manager, userId) })),
        );
        return {
          ok: true,
          exists: true,
          id,
          description: transfer.description,
          amountCents: transfer.amountInclVat.getAmount(),
          fromId: transfer.from?.id ?? null,
          toId: transfer.to?.id ?? null,
          links: {
            deposit: Boolean(transfer.deposit),
            payoutRequest: Boolean(transfer.payoutRequest),
            sellerPayout: Boolean(transfer.sellerPayout),
            invoice: Boolean(transfer.invoice),
            creditInvoice: Boolean(transfer.creditInvoice),
            fine: Boolean(transfer.fine),
            waivedFines: Boolean(transfer.waivedFines),
            writeOff: Boolean(transfer.writeOff),
            inactiveAdministrativeCost: Boolean(transfer.inactiveAdministrativeCost),
            terminalPayment: Boolean(transfer.terminalPayment),
            paymentRequest: Boolean(transfer.paymentRequest),
          },
          balances,
          audits: missingAudits,
        };
      });
      emitJson(result);
    });
}

