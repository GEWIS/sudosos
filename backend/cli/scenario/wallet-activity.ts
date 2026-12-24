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
import User, { UserType } from '../../src/entity/user/user';
import OrganMembership from '../../src/entity/organ/organ-membership';
import Transfer from '../../src/entity/transactions/transfer';
import Transaction from '../../src/entity/transactions/transaction';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import VatGroup from '../../src/entity/vat-group';
import ProductCategory from '../../src/entity/product/product-category';
import Invoice from '../../src/entity/invoices/invoice';
import PayoutRequest from '../../src/entity/transactions/payout/payout-request';
import StripeDeposit from '../../src/entity/stripe/stripe-deposit';
import { StripePaymentIntentState } from '../../src/entity/stripe/stripe-payment-intent-status';
import { PayoutRequestState } from '../../src/entity/transactions/payout/payout-request-status';
import { TransactionRequest } from '../../src/controller/request/transaction-request';
import { DineroObject } from '../../src/controller/response/dinero-object';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import AuthenticationService from '../../src/service/authentication-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransferService from '../../src/service/transfer-service';
import BalanceService from '../../src/service/balance-service';
import TransactionService from '../../src/service/transaction-service';
import ProductService from '../../src/service/product-service';
import ContainerService from '../../src/service/container-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import StripeService from '../../src/service/stripe-service';
import StripeWebhookService from '../../src/service/stripe-webhook-service';
import TerminalPaymentService from '../../src/service/terminal-payment-service';
import PaymentRequestService from '../../src/service/payment-request-service';
import InvoiceService from '../../src/service/invoice-service';
import PayoutRequestService from '../../src/service/payout-request-service';
import DebtorService from '../../src/service/debtor-service';
import InactiveAdministrativeCostService from '../../src/service/inactive-administrative-cost-service';
import { emitJson, findScenarioActor, findUserByEmail, getUserBalanceCents, parseIntOption, patchUser, setCreatedAt, withBackend } from './core';

export const READER_ID = 'tmr_scenario';
const POINT_OF_SALE = 'Scenario Bar';
const MINUTE = 60_000;

type Kind =
  | 'purchase' | 'purchaseForYou' | 'topUp' | 'paymentRequest' | 'cardPayment' | 'invoice' | 'invoiceCredit'
  | 'payout' | 'fine' | 'finesWaived' | 'inactivityFee' | 'transferIn' | 'transferOut' | 'manualCredit' | 'manualDebit';

/** One created entry, signed from the account's view. */
interface Entry {
  key: string;
  kind: Kind;
  cents: number;
  createdAt: string;
}

type Item = 'Cola' | 'Crisps';

interface Catalogue {
  pos: PointOfSaleRevision;
  /** Seller names in container order. */
  sellers: string[];
}

/** The real Stripe SDK would call Stripe. Hand out synthetic intents, as `pnpm verify` does for the backend. */
export function stubStripeHardwareAndIntents(): void {
  const sampleStripe = new Stripe('sk_test_ledger');
  const readers = Object.getPrototypeOf(sampleStripe.terminal.readers);
  readers.list = async () => ({ data: [{ id: READER_ID, label: 'Scenario reader', last_seen_at: Date.now() }] });
  readers.processPaymentIntent = async () => ({ id: READER_ID });

  let sequence = 0;
  const sdk = Stripe as unknown as { resources: { PaymentIntents: { prototype: Record<string, unknown> } } };
  sdk.resources.PaymentIntents.prototype.create = async ({ amount, currency, metadata }: Record<string, unknown>) => {
    const id = `pi_ledger_${Date.now()}_${++sequence}`;
    return { id, amount, currency, metadata, client_secret: `${id}_secret_ledger` };
  };
}

async function arrangeUser(
  manager: EntityManager, email: string, firstName: string, lastName: string, type: UserType,
): Promise<User> {
  const existing = await findUserByEmail(manager, email);
  if (existing) return existing;
  const actor = await findScenarioActor(manager);
  const created = await new UserService().createUser({ firstName, lastName, email, type, ofAge: true, canGoIntoDebt: true }, actor);
  const user = await patchUser(manager, created.id, { active: true }, actor);
  if (user.tosRequired) {
    const version = await TermsOfServiceService.getCurrentVersion();
    const result = await new UserService().acceptToS(user.id, { version, extensiveDataProcessing: true });
    if (result !== AcceptTosResult.SUCCESS) throw new Error(`Could not accept the terms for ${email}`);
  }
  return user;
}

/** A point of sale with two sellers, each with one container and one product. */
async function arrangeCatalogue(manager: EntityManager): Promise<Catalogue> {
  const load = () => manager.findOne(PointOfSaleRevision, {
    where: { name: POINT_OF_SALE },
    order: { revision: 'DESC' },
    relations: {
      pointOfSale: { user: true, owner: true },
      containers: { container: { owner: true }, products: { product: true } },
    },
  });
  let pos = await load();
  if (!pos) {
    const [vat] = await manager.find(VatGroup, { take: 1 });
    const [category] = await manager.find(ProductCategory, { take: 1 });
    const containers: number[] = [];
    for (const [first, item, cents] of [['Drinks', 'Cola', 150], ['Snacks', 'Crisps', 90]] as const) {
      const email = `${first.toLowerCase()}@example.test`;
      const organ = await arrangeUser(manager, email, first, 'Committee', UserType.ORGAN);
      const product = await new ProductService().createProduct({
        ownerId: organ.id, name: item, priceInclVat: dinero({ amount: cents }).toObject(),
        vat: vat.id, category: category.id, alcoholPercentage: 0,
      }, organ);
      const container = await new ContainerService().createContainer({
        ownerId: organ.id, name: `${first} shelf`, public: true, products: [product.productId],
      }, organ);
      containers.push(container.containerId);
    }
    const owner = await findUserByEmail(manager, 'drinks@example.test');
    await new PointOfSaleService().createPointOfSale({
      ownerId: owner.id, name: POINT_OF_SALE, containers, useAuthentication: false,
    }, owner);
    pos = await load();
  }
  pos.containers.sort((a, b) => a.container.id - b.container.id);
  return { pos, sellers: pos.containers.map((c) => User.fullName(c.container.owner)) };
}

function purchaseRequest(
  { pos }: Catalogue, from: number, createdBy: number, lines: [Item, number][],
): TransactionRequest {
  const sum = (amounts: { totalPriceInclVat: DineroObject }[]) => amounts
    .reduce((total, a) => total.add(dinero(a.totalPriceInclVat)), dinero({ amount: 0 }));
  const subTransactions = pos.containers.flatMap((container) => {
    const rows = lines.flatMap(([item, amount]) => container.products
      .filter((p) => p.name === item)
      .map((p) => ({
        product: { id: p.product.id, revision: p.revision }, amount,
        totalPriceInclVat: p.priceInclVat.multiply(amount).toObject(),
      })));
    if (rows.length === 0) return [];
    return [{
      to: container.container.owner.id,
      container: { id: container.container.id, revision: container.revision },
      totalPriceInclVat: sum(rows).toObject(),
      subTransactionRows: rows,
    }];
  });
  return {
    from, createdBy, totalPriceInclVat: sum(subTransactions).toObject(),
    pointOfSale: { id: pos.pointOfSale.id, revision: pos.revision },
    subTransactions,
  };
}

/** Collects entries and creates them through the services that make each kind in production. */
class History {
  readonly entries: Entry[] = [];
  private readonly records: { entity: Transfer | Transaction; entry: Entry; explicit: boolean }[] = [];

  constructor(
    private readonly manager: EntityManager,
    private readonly account: User,
    private readonly admin: User,
    private readonly other: User,
    private readonly catalogue: Catalogue,
    private readonly now: Date = new Date(),
    private readonly pinned = false,
  ) {}

  private add(kind: Kind, entity: Transfer | Transaction, cents: number, explicit = false): Entry {
    const prefix = entity instanceof Transaction ? 'transaction' : 'transfer';
    const entry = { key: `${prefix}-${entity.id}`, kind, cents, createdAt: entity.createdAt.toISOString() };
    this.entries.push(entry);
    this.records.push({ entity, entry, explicit });
    return entry;
  }

  async pinUnpinned(endAt: Date = this.now): Promise<void> {
    if (!this.pinned) return;
    const unpinned = this.records.filter((record) => !record.explicit);
    const total = unpinned.length;
    for (let i = 0; i < total; i++) {
      const { entity, entry } = unpinned[i];
      const stamped = new Date(endAt.getTime() - (total - 1 - i) * MINUTE);
      const target = entity instanceof Transaction ? Transaction : Transfer;
      await setCreatedAt(this.manager, target, entity.id, stamped);
      entry.createdAt = stamped.toISOString();
    }
  }

  private transfers() {
    return new TransferService(this.manager);
  }

  async purchase(lines: [Item, number][], createdBy = this.account.id): Promise<Transaction> {
    const service = new TransactionService(this.manager);
    const req = purchaseRequest(this.catalogue, this.account.id, createdBy, lines);
    const { valid, context } = await service.verifyTransaction(req);
    if (!valid || !context) throw new Error('Invalid scenario purchase');
    const transaction = await service.createTransaction(req, context);
    this.add(createdBy === this.account.id ? 'purchase' : 'purchaseForYou', transaction, -req.totalPriceInclVat.amount);
    return transaction;
  }

  async topUp(cents: number): Promise<void> {
    const { deposit } = await new StripeService(this.manager)
      .createStripeDeposit(this.account, dinero({ amount: cents }));
    await new StripeWebhookService(this.manager)
      .createNewPaymentIntentStatus(deposit.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);
    const { transfer } = await this.manager.findOneOrFail(StripeDeposit, {
      where: { id: deposit.id }, relations: { transfer: true },
    });
    if (!transfer) throw new Error('The deposit did not settle');
    this.add('topUp', transfer, cents);
  }

  async manual(cents: number, description: string, at?: Date): Promise<void> {
    const credit = cents > 0;
    const transfer = await this.transfers().createTransfer({
      fromId: credit ? undefined : this.account.id, toId: credit ? this.account.id : undefined,
      amount: dinero({ amount: Math.abs(cents) }).toObject(), description, createdAt: at?.toISOString(),
    });
    this.add(credit ? 'manualCredit' : 'manualDebit', transfer, cents, Boolean(at));
  }

  /** A purchase at the till paid by card: the purchase and the card credit (`TerminalPaymentService` settle path). */
  async cardPayment(lines: [Item, number][]): Promise<void> {
    const service = new TerminalPaymentService(this.manager);
    const transaction = purchaseRequest(this.catalogue, this.account.id, this.catalogue.pos.pointOfSale.user.id, lines);
    // New terminal payments are guest-only, so build the transaction context directly to seed a historical member card payment.
    const { valid, context } = await new TransactionService(this.manager).verifyTransaction(
      transaction, false, undefined, undefined, { skipPosAuthorization: true },
    );
    if (!valid || !context) throw new Error('Invalid scenario card payment');
    const created = await service.createTerminalPayment({ transaction }, context, this.admin);
    await service.startTerminalPayment(created.id, { stripeTerminalId: READER_ID }, this.admin);
    await new StripeWebhookService(this.manager)
      .createNewPaymentIntentStatus(created.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);
    const paid = await service.getTerminalPayment(created.id);
    if (!paid?.finalTransaction || !paid.transfer) throw new Error('The card payment did not settle');
    const cents = transaction.totalPriceInclVat.amount;
    this.add('purchase', paid.finalTransaction, -cents);
    this.add('cardPayment', paid.transfer, cents);
  }

  async paymentRequest(cents: number, description: string): Promise<void> {
    const service = new PaymentRequestService(this.manager);
    const request = await service.createPaymentRequest({
      for: this.account, createdBy: this.admin, amount: dinero({ amount: cents }),
      expiresAt: new Date(Date.now() + 24 * 60 * MINUTE), description,
    });
    const paid = await service.markFulfilledExternally(request, 'Paid in cash at the bar', this.admin);
    const credit = await this.manager.findOneByOrFail(Transfer, { paymentRequest: { id: paid.id } });
    this.add('paymentRequest', credit, cents);
  }

  /** An invoice for one purchase, then deleted: the invoice credit and its reversal. */
  async invoice(transaction: Transaction, cents: number, reference: string): Promise<void> {
    const service = new InvoiceService(this.manager);
    const created = await service.createInvoice({
      forId: this.account.id, byId: this.admin.id, transactionIDs: [transaction.id],
      amount: dinero({ amount: cents }).toObject(), reference, description: 'Scenario invoice',
      addressee: User.fullName(this.account), street: 'Scenario street 1', postalCode: '5600 MB',
      city: 'Eindhoven', country: 'NL', date: this.now.toISOString(),
    }, this.admin);
    await service.deleteInvoice(created.id, this.admin);
    const invoice = await this.manager.findOneOrFail(Invoice, {
      where: { id: created.id }, relations: { transfer: true, creditTransfer: true },
    });
    this.add('invoice', invoice.transfer, cents);
    this.add('invoiceCredit', invoice.creditTransfer, -cents);
  }

  /** Pay out the full balance. That leaves the account inactive, so an admin makes it active again. */
  async payout(): Promise<void> {
    const service = new PayoutRequestService();
    const request = await service.createPayoutRequest({
      bankAccountNumber: 'NL00TEST0000000000', bankAccountName: User.fullName(this.account), forId: this.account.id,
    }, this.account);
    await service.updateStatus(request.id, PayoutRequestState.APPROVED, this.admin, request.amount.toObject());
    const { transfer } = await this.manager.findOneOrFail(PayoutRequest, {
      where: { id: request.id }, relations: { transfer: true },
    });
    this.add('payout', transfer, -transfer.amountInclVat.getAmount());
    await patchUser(this.manager, this.account.id, { active: true }, this.admin);
  }

  async inactivityFee(): Promise<void> {
    const cost = await new InactiveAdministrativeCostService(this.manager)
      .createInactiveAdministrativeCost({ forId: this.account.id }, this.admin);
    if (cost.amount.getAmount() <= 0) throw new Error('Expected a positive balance for the inactivity fee');
    this.add('inactivityFee', cost.transfer, -cost.amount.getAmount());
  }

  /** Go to -20.00, hand out a fine on that balance and waive it in full. */
  async fineAndWaiver(): Promise<void> {
    const balance = await getUserBalanceCents(this.manager, this.account.id);
    await this.manual(-(balance + 2000), 'Scenario debt');
    await this.pinUnpinned(new Date(this.now.getTime() - 2 * MINUTE));
    const debtors = new DebtorService(this.manager);
    const { fines } = await debtors.handOutFines({ referenceDate: new Date(), userIds: [this.account.id] }, this.admin);
    const [fine] = fines;
    if (!fine || fine.amount.getAmount() <= 0) throw new Error('Expected a fine');
    this.add('fine', fine.transfer, -fine.amount.getAmount());
    const group = await debtors.waiveFines(this.account.id, { amount: fine.amount.toObject() }, this.admin);
    const waivedTransfer = group.waivedTransfers?.[group.waivedTransfers.length - 1];
    if (!waivedTransfer) throw new Error('Expected a waiver transfer');
    this.add('finesWaived', waivedTransfer, fine.amount.getAmount());
  }

  async between(cents: number, description: string): Promise<void> {
    const incoming = cents > 0;
    const transfer = await this.transfers().createTransfer({
      fromId: incoming ? this.other.id : this.account.id, toId: incoming ? this.account.id : this.other.id,
      amount: dinero({ amount: Math.abs(cents) }).toObject(), description,
    });
    this.add(incoming ? 'transferIn' : 'transferOut', transfer, cents);
  }

  /** One entry of every kind a member can reach. */
  async everyKind(): Promise<void> {
    await this.topUp(2000);
    await this.payout();
    await this.manual(10000, 'Opening correction');
    const purchase = await this.purchase([['Cola', 1]]);
    await this.purchase([['Crisps', 1]], this.other.id);
    await this.cardPayment([['Cola', 3]]);
    await this.paymentRequest(1250, 'Borrel ticket');
    await this.invoice(purchase, 150, 'SCN-INV-1');
    await this.inactivityFee();
    await this.between(300, 'Thanks for the drinks');
    await this.between(-200, 'Your share of the pizza');
    await this.fineAndWaiver();
  }

  /** `count` corrections of 1.00, 2.00, ... one minute apart, oldest first, the newest a minute ago. */
  async corrections(count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      await this.manual((i + 1) * 100, `Correction ${i + 1}`, new Date(this.now.getTime() - (count - i) * MINUTE));
    }
  }

  /**
   * `count` purchases and top-ups, alternating from a purchase, oldest first. Their services stamp
   * `createdAt` (one-second precision) themselves, so each waits for the next second unless pinned.
   */
  async mixed(count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      if (!this.pinned) {
        await new Promise((resolve) => setTimeout(resolve, 1000 - (Date.now() % 1000) + 5));
      }
      if (i % 2 === 0) await this.purchase([['Cola', i / 2 + 1]]);
      else await this.topUp(1000 + i * 100);
    }
  }

  /** One correction in each of the last `months` months, oldest first. */
  async months(months: number): Promise<void> {
    const now = this.now;
    for (let back = months - 1; back >= 0; back--) {
      const at = back === 0
        ? new Date(Math.max(now.getTime() - MINUTE, new Date(now.getFullYear(), now.getMonth(), 1).getTime()))
        : new Date(now.getFullYear(), now.getMonth() - back, 15, 12);
      await this.manual((months - back) * 100, `Month ${months - back}`, at);
    }
  }
}

/** `wallet/activity`: history fixtures. */
export function register(program: Command): void {
  program
    .command('ledger-history')
    .description('Give an account history through the services that create each kind of entry')
    .requiredOption('--id <id>', 'The account')
    .option('--now <iso>', 'Pin all fixture timestamps relative to this ISO instant')
    .option('--count <n>', 'Corrections of 1.00, 2.00, ... one minute apart')
    .option('--mixed <n>', 'Purchases and top-ups, alternating, one second apart')
    .option('--kinds', 'One entry of every kind a member can reach')
    .option('--two-sellers', 'One purchase of 2 Cola and 1 Crisps from two sellers at one point of sale')
    .option('--for-you', 'One purchase another member entered for the account')
    .option('--months <n>', 'One correction in each of the last n months')
    .option('--foreign', 'Also credit another member, and print that transfer id')
    .option('--deleted', 'Also credit the account and delete it, and print that transfer id')
    .option('--deactivate', 'Leave the account inactive afterwards (purchases need an active buyer)')
    .action(async (opts: {
      id: string; now?: string; count?: string; mixed?: string; kinds?: boolean; twoSellers?: boolean; forYou?: boolean;
      months?: string; foreign?: boolean; deleted?: boolean; deactivate?: boolean;
    }) => {
      const id = parseIntOption(opts.id, '--id');
      const now = opts.now ? new Date(opts.now) : undefined;
      if (now && Number.isNaN(now.getTime())) throw new Error(`Invalid --now timestamp: ${opts.now}`);
      emitJson(await withBackend(async ({ manager }) => {
        if (!Config.get().app.isTest) throw new Error('Ledger history requires NODE_ENV=test');
        stubStripeHardwareAndIntents();
        const account = await manager.findOneByOrFail(User, { id });
        const admin = await findUserByEmail(manager, 'admin@sudosos.nl');
        const other = await arrangeUser(manager, 'robin.other@example.test', 'Robin', 'Other', UserType.MEMBER);
        const catalogue = await arrangeCatalogue(manager);
        const posOwner = catalogue.pos.pointOfSale.owner;
        const existingMemberships = await manager.find(OrganMembership, {
          where: { organ: { id: posOwner.id } },
          relations: { user: true },
        });
        const posMembers = existingMemberships.map((membership) => membership.user);
        if (!posMembers.some((member) => member.id === other.id)) {
          posMembers.push(other);
          await new AuthenticationService(manager).setMemberAuthenticator(posMembers, posOwner, admin);
        }
        const history = new History(manager, account, admin, other, catalogue, now, Boolean(now));

        if (opts.count) await history.corrections(parseIntOption(opts.count, '--count'));
        if (opts.mixed) await history.mixed(parseIntOption(opts.mixed, '--mixed'));
        if (opts.kinds) await history.everyKind();
        if (opts.twoSellers) await history.purchase([['Cola', 2], ['Crisps', 1]]);
        if (opts.forYou) await history.purchase([['Crisps', 1]], other.id);
        if (opts.months) await history.months(parseIntOption(opts.months, '--months'));
        await history.pinUnpinned();

        const transfers = new TransferService(manager);
        const foreignTransfer = opts.foreign ? (await transfers.createTransfer({
          fromId: undefined, toId: other.id, amount: dinero({ amount: 500 }).toObject(),
          description: 'Robin correction',
        })).id : undefined;
        let deletedTransfer: number | undefined;
        if (opts.deleted) {
          deletedTransfer = (await transfers.createTransfer({
            fromId: undefined, toId: id, amount: dinero({ amount: 700 }).toObject(), description: 'Mistaken correction',
          })).id;
          // Manual transfer deletion now reverses instead of removing the row (#577);
          // hard-delete this throwaway row so the scenario still produces a 404 id.
          await manager.delete(Transfer, deletedTransfer);
          await new BalanceService(manager).clearBalanceCache([id]);
        }
        if (opts.deactivate) await patchUser(manager, id, { active: false }, admin);

        return {
          ok: true,
          pointOfSale: POINT_OF_SALE,
          other: { id: other.id, name: User.fullName(other) },
          sellers: catalogue.sellers,
          entries: history.entries,
          foreignTransfer,
          deletedTransfer,
        };
      }));
    });

  program
    .command('ledger-delete')
    .description('Delete a purchase through TransactionService, as an admin would')
    .requiredOption('--transaction <id>', 'The purchase')
    .action(async (opts: { transaction: string }) => {
      const id = parseIntOption(opts.transaction, '--transaction');
      emitJson(await withBackend(async ({ manager }) => {
        if (!Config.get().app.isTest) throw new Error('Ledger history requires NODE_ENV=test');
        const admin = (await findUserByEmail(manager, 'admin@sudosos.nl'))
          ?? (await manager.findOne(User, {
            where: { type: UserType.LOCAL_ADMIN, deleted: false },
          }));
        if (!admin) throw new Error('No admin user found');
        const deleted = await new TransactionService(manager).deleteTransaction(id, admin);
        if (!deleted) throw new Error(`Transaction ${id} not found`);
        return { ok: true };
      }));
    });
}
