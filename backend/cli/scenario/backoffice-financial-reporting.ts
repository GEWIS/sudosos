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
import PaymentRequest from '../../src/entity/payment-request/payment-request';
import ProductCategory from '../../src/entity/product/product-category';
import StripeDeposit from '../../src/entity/stripe/stripe-deposit';
import { StripePaymentIntentState } from '../../src/entity/stripe/stripe-payment-intent-status';
import PayoutRequest from '../../src/entity/transactions/payout/payout-request';
import { PayoutRequestState } from '../../src/entity/transactions/payout/payout-request-status';
import Transaction from '../../src/entity/transactions/transaction';
import Transfer from '../../src/entity/transactions/transfer';
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import ServerSettingsStore from '../../src/server-settings/server-settings-store';
import BalanceService from '../../src/service/balance-service';
import ContainerService from '../../src/service/container-service';
import DebtorService from '../../src/service/debtor-service';
import InvoiceService from '../../src/service/invoice-service';
import PaymentRequestService from '../../src/service/payment-request-service';
import PayoutRequestService from '../../src/service/payout-request-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import ProductService from '../../src/service/product-service';
import SellerPayoutService from '../../src/service/seller-payout-service';
import StripeService from '../../src/service/stripe-service';
import StripeWebhookService from '../../src/service/stripe-webhook-service';
import TerminalPaymentService from '../../src/service/terminal-payment-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransactionService from '../../src/service/transaction-service';
import TransferService from '../../src/service/transfer-service';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import WriteOffService from '../../src/service/write-off-service';
import {
  emitJson,
  findScenarioActor,
  getUserBalanceCents,
  parseIntOption,
  setCreatedAt,
  withBackend,
} from './core';
import { READER_ID, stubStripeHardwareAndIntents } from './wallet-activity';

const HALF_EURO = 50;
const OCTOBER_START = new Date('2024-10-01T00:00:00+02:00');
const NOVEMBER_START = new Date('2024-11-01T00:00:00+01:00');
const ORGANS = ['BAC', 'Cie'] as const;
type OrganName = (typeof ORGANS)[number];

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Financial reporting fixtures require NODE_ENV=test');
  }
}

/** Builds the October 2024 ledger of `specs/backoffice/financial-reporting.md`. */
class OctoberLedger {
  private readonly accounts = new Map<string, User>();

  private readonly tills = new Map<OrganName, { posId: number; containerId: number; productId: number }>();

  constructor(private readonly manager: EntityManager, private readonly admin: User) {}

  async account(firstName: string, type = UserType.LOCAL_USER): Promise<User> {
    const existing = this.accounts.get(firstName)
      ?? (type === UserType.ORGAN
        ? await this.manager.findOne(User, { where: { firstName, type, deleted: false } })
        : null);
    if (existing) {
      this.accounts.set(firstName, existing);
      return existing;
    }
    const users = new UserService(this.manager);
    const created = await users.createUser({
      firstName,
      lastName: type === UserType.ORGAN ? '' : 'October',
      email: `october-${firstName.toLowerCase()}@sudosos.test`,
      type,
      ofAge: true,
      canGoIntoDebt: type !== UserType.ORGAN,
    }, this.admin);
    await users.patchUser(created!.id, { active: true }, this.admin);
    const user = (await users.getSingleUser(created!.id)) ?? created!;
    if (user.tosRequired) {
      const version = await TermsOfServiceService.getCurrentVersion();
      const result = await users.acceptToS(user.id, { version, extensiveDataProcessing: true });
      if (result !== AcceptTosResult.SUCCESS) throw new Error(`Could not accept the terms for ${firstName}`);
    }
    this.accounts.set(firstName, user);
    return user;
  }

  async openTills(): Promise<void> {
    const [vat] = await this.manager.find(VatGroup, { where: { deleted: false }, take: 1 });
    const [category] = await this.manager.find(ProductCategory, { take: 1 });
    for (const name of ORGANS) {
      const organ = await this.account(name, UserType.ORGAN);
      const product = await new ProductService(this.manager).createProduct({
        ownerId: organ.id,
        name: `${name} token`,
        priceInclVat: dinero({ amount: HALF_EURO }).toObject(),
        vat: vat.id,
        category: category.id,
        alcoholPercentage: 0,
      }, organ);
      const container = await new ContainerService(this.manager).createContainer({
        ownerId: organ.id, name: `${name} tokens`, public: true, products: [product!.productId],
      }, organ);
      const pos = await new PointOfSaleService(this.manager).createPointOfSale({
        ownerId: organ.id, name: `${name} October`, containers: [container!.containerId], useAuthentication: false,
      }, organ);
      this.tills.set(name, {
        posId: pos!.pointOfSaleId, containerId: container!.containerId, productId: product!.productId,
      });
    }
  }

  private async sale(seller: OrganName, buyerId: number, cents: number, allowPointOfSaleBuyer = false) {
    const till = this.tills.get(seller)!;
    const total = dinero({ amount: cents }).toObject();
    const request = {
      from: buyerId,
      createdBy: buyerId,
      totalPriceInclVat: total,
      pointOfSale: { id: till.posId, revision: 1 },
      subTransactions: [{
        to: this.accounts.get(seller)!.id,
        container: { id: till.containerId, revision: 1 },
        totalPriceInclVat: total,
        subTransactionRows: [{
          product: { id: till.productId, revision: 1 }, amount: cents / HALF_EURO, totalPriceInclVat: total,
        }],
      }],
    };
    const { valid, context, reason } = await new TransactionService(this.manager).verifyTransaction(
      request, false, undefined, undefined, { skipPosAuthorization: true, allowPointOfSaleBuyer },
    );
    if (!valid || !context) throw new Error(`Invalid sale of ${cents} cents (${reason ?? 'unknown'}).`);
    return { request, context };
  }

  async purchase(buyer: string, seller: OrganName, cents: number, at: string): Promise<Transaction> {
    const { request, context } = await this.sale(seller, (await this.account(buyer)).id, cents);
    const transaction = await new TransactionService(this.manager).createTransaction(request, context);
    await setCreatedAt(this.manager, Transaction, transaction.id, new Date(at));
    return transaction;
  }

  private date(transfer: Transfer, at: string | Date): Promise<void> {
    return setCreatedAt(this.manager, Transfer, transfer.id, new Date(at));
  }

  async topUp(name: string, cents: number, at: string): Promise<void> {
    const { deposit } = await new StripeService(this.manager)
      .createStripeDeposit(await this.account(name), dinero({ amount: cents }));
    await new StripeWebhookService(this.manager)
      .createNewPaymentIntentStatus(deposit.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);
    const { transfer } = await this.manager.findOneOrFail(StripeDeposit, {
      where: { id: deposit.id }, relations: { transfer: true },
    });
    await this.date(transfer!, at);
  }

  async guestCardSale(seller: OrganName, cents: number, at: string): Promise<void> {
    const pos = await new PointOfSaleService(this.manager)
      .getPointsOfSale({ pointOfSaleId: this.tills.get(seller)!.posId });
    const guest = pos[0][0].pointOfSale.user;
    const { request, context } = await this.sale(seller, guest.id, cents, true);
    const service = new TerminalPaymentService(this.manager);
    const payment = await service.createTerminalPayment({ transaction: request }, context, guest);
    await service.startTerminalPayment(payment.id, { stripeTerminalId: READER_ID }, guest);
    await new StripeWebhookService(this.manager)
      .createNewPaymentIntentStatus(payment.stripePaymentIntent.id, StripePaymentIntentState.SUCCEEDED);
    const paid = await service.getTerminalPayment(payment.id);
    await setCreatedAt(this.manager, Transaction, paid!.finalTransaction!.id, new Date(at));
    await this.date(paid!.transfer!, at);
  }

  async paymentRequest(name: string, cents: number, at: string, paidBy: 'stripe' | 'hand'): Promise<void> {
    const service = new PaymentRequestService(this.manager);
    const request: PaymentRequest = await service.createPaymentRequest({
      for: await this.account(name),
      createdBy: this.admin,
      amount: dinero({ amount: cents }),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      description: 'October request',
    });
    if (paidBy === 'hand') {
      await service.markFulfilledExternally(request, 'Bank transfer', this.admin);
    } else {
      await new TransferService(this.manager).createTransfer({
        amount: request.amount.toObject(), toId: request.for.id, fromId: undefined, description: `pi_scenario_${request.id}`,
      }, request);
      await service.markPaid(request);
    }
    await this.date(await this.manager.findOneByOrFail(Transfer, { paymentRequest: { id: request.id } }), at);
  }

  async invoice(transaction: Transaction, name: string, cents: number, at: string): Promise<void> {
    const recipient = await this.account(name);
    const invoice = await new InvoiceService(this.manager).createInvoice({
      forId: recipient.id,
      byId: this.admin.id,
      transactionIDs: [transaction.id],
      amount: dinero({ amount: cents }).toObject(),
      reference: 'October invoice',
      description: 'October purchases',
      addressee: User.fullName(recipient),
      street: 'Scenario street 1',
      postalCode: '5600 MB',
      city: 'Eindhoven',
      country: 'NL',
      date: new Date(at).toISOString(),
    }, this.admin);
    await this.date(invoice.transfer, at);
  }

  async fineAndWaive(name: string, waivedCents: number, at: string): Promise<void> {
    const debtors = new DebtorService(this.manager);
    const user = await this.account(name);
    const { fines } = await debtors.handOutFines({ referenceDate: new Date(), userIds: [user.id] }, this.admin);
    await this.date(fines[0].transfer, at);
    const group = await debtors.waiveFines(user.id, { amount: dinero({ amount: waivedCents }).toObject() }, this.admin);
    await this.date(await this.manager.findOneByOrFail(Transfer, { waivedFines: { id: group.id } }), at);
  }

  async writeOff(name: string, at: string): Promise<void> {
    const writeOff = await new WriteOffService(this.manager)
      .createWriteOffAndCloseUser(await this.account(name), this.admin);
    await this.date(writeOff.transfer!, at);
  }

  async payOut(name: string, at: string): Promise<void> {
    const user = await this.account(name);
    const service = new PayoutRequestService(this.manager);
    const request = await service.createPayoutRequest({
      bankAccountNumber: 'NL00TEST0000000000',
      bankAccountName: User.fullName(user),
      forId: user.id,
    }, user);
    await service.updateStatus(request.id, PayoutRequestState.APPROVED, this.admin, request.amount.toObject());
    const { transfer } = await this.manager.findOneOrFail(PayoutRequest, {
      where: { id: request.id }, relations: { transfer: true },
    });
    await this.date(transfer!, at);
  }

  async creditAndReverse(name: string, cents: number, at: string): Promise<void> {
    const service = new TransferService(this.manager);
    const credit = await service.postTransfer({
      toId: (await this.account(name)).id,
      fromId: undefined,
      amount: dinero({ amount: cents }).toObject(),
      description: 'Typed by mistake',
    }, this.admin);
    await this.date(credit, at);
    await this.date(await service.deleteTransfer(credit.id, this.admin), at);
  }

  async settle(seller: OrganName): Promise<number> {
    const payout = await new SellerPayoutService(this.manager).createSellerPayout({
      requestedById: this.accounts.get(seller)!.id,
      reference: `${seller} October 2024`,
      startDate: OCTOBER_START,
      endDate: NOVEMBER_START,
    }, this.admin);
    return payout.id;
  }

  async reverseSettlement(payoutId: number, at: string): Promise<void> {
    await new SellerPayoutService(this.manager).deleteSellerPayout(payoutId, this.admin);
    const { transfer } = (await new SellerPayoutService(this.manager)
      .getSellerPayouts({ sellerPayoutId: payoutId }))[0][0];
    await this.date(await this.manager.findOneByOrFail(Transfer, { reversesId: transfer.id }), at);
  }

  async close(name: string): Promise<void> {
    await new UserService(this.manager).closeUser((await this.account(name)).id, this.admin, true);
  }

  async refreshBalances(): Promise<Record<string, number>> {
    const ids = [...this.accounts.values()].map(({ id }) => id);
    const balances = new BalanceService(this.manager);
    await balances.clearBalanceCache(ids);
    await balances.updateBalances({ ids });
    const cents: Record<string, number> = {};
    for (const [name, { id }] of this.accounts) cents[name] = await getUserBalanceCents(this.manager, id);
    return cents;
  }

  ids(): Record<string, number> {
    return Object.fromEntries([...this.accounts].map(([name, { id }]) => [name, id]));
  }
}

/** `backoffice/financial-reporting`: the October 2024 ledger and the high VAT group setting. */
export function register(program: Command): void {
  program
    .command('arrange-october')
    .description('Build the October 2024 ledger of the financial overview through the owning services')
    .option('--bram-leaves', 'Pay Bram out in November and close his account', false)
    .option('--bac-payout-twice', 'Reverse the BAC payout on 5 November and pay it out again over October', false)
    .action(async (opts: { bramLeaves: boolean; bacPayoutTwice: boolean }) => {
      requireTest();
      emitJson(await withBackend(async ({ manager }) => {
        stubStripeHardwareAndIntents();
        const ledger = new OctoberLedger(manager, await findScenarioActor(manager));
        await ledger.openTills();
        await ledger.account('Partner', UserType.INVOICE);

        await ledger.topUp('Anna', 5000, '2024-09-28T12:00:00+02:00');
        await ledger.topUp('Bram', 1500, '2024-09-30T12:00:00+02:00');
        await ledger.purchase('Anna', 'BAC', 1850, '2024-10-05T20:00:00+02:00');
        await ledger.purchase('Anna', 'Cie', 400, '2024-10-05T20:05:00+02:00');
        await ledger.purchase('Frank', 'BAC', 2500, '2024-10-05T20:10:00+02:00');
        await ledger.purchase('Gijs', 'BAC', 750, '2024-10-05T20:15:00+02:00');
        const invoiced = await ledger.purchase('Partner', 'BAC', 4000, '2024-10-05T20:20:00+02:00');
        await ledger.topUp('Anna', 3000, '2024-10-10T12:00:00+02:00');
        await ledger.guestCardSale('BAC', 600, '2024-10-15T12:00:00+02:00');
        await ledger.paymentRequest('Carla', 4275, '2024-10-20T12:00:00+02:00', 'stripe');
        await ledger.paymentRequest('Dirk', 1225, '2024-10-22T12:00:00+02:00', 'hand');
        await ledger.invoice(invoiced, 'Partner', 4000, '2024-10-23T12:00:00+02:00');
        await ledger.fineAndWaive('Frank', 300, '2024-10-24T12:00:00+02:00');
        await ledger.writeOff('Gijs', '2024-10-25T12:00:00+02:00');
        await ledger.payOut('Carla', '2024-10-26T12:00:00+02:00');
        await ledger.creditAndReverse('Hanna', 500, '2024-10-28T12:00:00+01:00');
        await ledger.topUp('Eva', 2000, '2024-10-31T12:00:00+01:00');
        const bacPayoutId = await ledger.settle('BAC');
        await ledger.settle('Cie');

        if (opts.bacPayoutTwice) {
          await ledger.reverseSettlement(bacPayoutId, '2024-11-05T12:00:00+01:00');
          await ledger.settle('BAC');
        }
        if (opts.bramLeaves) {
          await ledger.payOut('Bram', '2024-11-10T12:00:00+01:00');
          await ledger.close('Bram');
        }
        return { ok: true, users: ledger.ids(), balances: await ledger.refreshBalances() };
      }));
    });

  program
    .command('set-high-vat-group')
    .description('Choose the VAT group that write-offs and reports use')
    .requiredOption('--vat-group-id <id>', 'VAT group ID')
    .action(async (opts: { vatGroupId: string }) => {
      requireTest();
      const vatGroupId = parseIntOption(opts.vatGroupId, '--vat-group-id');
      emitJson(await withBackend(async () => {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', vatGroupId);
        return { ok: true, vatGroupId };
      }));
    });
}
