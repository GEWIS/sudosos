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

import { DataSource } from 'typeorm';
import Transaction from '../../../src/entity/transactions/transaction';
import Transfer from '../../../src/entity/transactions/transfer';
import User, { UserType } from '../../../src/entity/user/user';
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SellerPayout from '../../../src/entity/transactions/payout/seller-payout';
import { expect } from 'chai';
import SellerPayoutService, { CreateSellerPayoutParams } from '../../../src/service/seller-payout-service';
import { ReportTotals } from '../../../src/service/report-service';
import { calculateBalance } from '../../helpers/balance';
import dinero from 'dinero.js';
import BalanceService from '../../../src/service/balance-service';
import { SellerPayoutSeeder, TransactionSeeder, TransferSeeder, UserSeeder } from '../../seed';
import SellerPayoutPdf from '../../../src/entity/file/seller-payout-pdf';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import AuditLogEntry, { AuditAction } from '../../../src/entity/audit/audit-log-entry';
import TransferService from '../../../src/service/transfer-service';
import { ConflictError } from '../../../src/errors';

describe('SellerPayoutService', () => {
  let ctx: {
    connection: DataSource;
    users: User[];
    transactions: Transaction[];
    subTransactions: SubTransaction[];
    transfers: Transfer[];
    sellerPayouts: SellerPayout[];
  };

  beforeAll(async () => {
    const connection = await database.initialize();
    const users = await new UserSeeder().seed();

    const { transactions, subTransactions } = await new TransactionSeeder().seed(users, undefined, new Date('2020-01-01'), new Date());
    const transfers = await new TransferSeeder().seed(users, new Date('2020-01-01'), new Date());
    const { sellerPayouts, transfers: sellerPayoutTransfers } = await new SellerPayoutSeeder()
      .seed(users, transactions, subTransactions, transfers);

    ctx = {
      connection,
      users,
      transactions,
      subTransactions,
      transfers: transfers.concat(sellerPayoutTransfers),
      sellerPayouts,
    };

    expect(sellerPayouts.length).to.be.at.least(2);
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  let template: SubTransaction | undefined;
  const loadTemplate = async (): Promise<SubTransaction> => {
    if (template) return template;
    const withRows = ctx.subTransactions.find((s) => s.subTransactionRows.length > 0);
    template = await ctx.connection.manager.findOneOrFail(SubTransaction, {
      where: { id: withRows.id },
      relations: { transaction: { pointOfSale: true }, container: true, subTransactionRows: { product: true } },
    });
    return template;
  };

  const createParty = async (firstName: string): Promise<User> => ctx.connection.manager.save(User, Object.assign(new User(), {
    firstName,
    lastName: 'Test',
    type: UserType.ORGAN,
    active: true,
    deleted: false,
    tosRequired: false,
    extensiveDataProcessing: false,
  }));

  const createSale = async (createdAt: Date, from: User, sellers: User[]): Promise<Transaction> => {
    const base = await loadTemplate();
    return ctx.connection.manager.save(Transaction, Object.assign(new Transaction(), {
      createdAt,
      from,
      createdBy: from,
      pointOfSale: base.transaction.pointOfSale,
      subTransactions: sellers.map((to) => Object.assign(new SubTransaction(), {
        createdAt,
        to,
        container: base.container,
        subTransactionRows: [Object.assign(new SubTransactionRow(), {
          createdAt,
          product: base.subTransactionRows[0].product,
          amount: 1,
        })],
      })),
    }));
  };

  /** A payout over one sale, with a second sale in its window that is not paid out yet. */
  const createDriftedPayout = async (name: string): Promise<{ payout: SellerPayout, price: number }> => {
    const seller = await createParty(name);
    const buyer = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
    const price = (await loadTemplate()).subTransactionRows[0].product.priceInclVat.getAmount();
    await createSale(new Date('2015-01-10T12:00:00.000Z'), buyer, [seller]);
    const payout = await new SellerPayoutService().createSellerPayout({
      startDate: new Date('2015-01-01T00:00:00.000Z'),
      endDate: new Date('2015-02-01T00:00:00.000Z'),
      requestedById: seller.id,
      reference: 'DRIFT',
    }, ctx.users[0]);
    await createSale(new Date('2015-01-20T12:00:00.000Z'), buyer, [seller]);
    return { payout, price };
  };

  describe('#previewSellerPayout', () => {
    it('should split the sales per Dutch day into paid out and not paid out', async () => {
      const buyer = await createParty('Preview buyer');
      const seller = await createParty('Preview seller');
      const other = await createParty('Other seller');
      const price = (await loadTemplate()).subTransactionRows[0].product.priceInclVat.getAmount();

      // Just before and after midnight in Amsterdam, in winter time (+01:00).
      const paidSale = await createSale(new Date('2023-01-14T23:59:59+01:00'), buyer, [seller]);
      await SubTransaction.update({ transaction: { id: paidSale.id } }, { sellerPayoutId: ctx.sellerPayouts[0].id });
      await createSale(new Date('2023-01-15T00:00:00+01:00'), buyer, [seller, other]);
      // One transaction with two sales of this seller, hours later on the same day.
      await createSale(new Date('2023-01-15T22:30:00+01:00'), buyer, [seller, seller]);
      // Just after midnight in summer time (+02:00), when it is still the day before in winter time.
      await createSale(new Date('2023-07-02T00:30:00+02:00'), buyer, [seller]);
      // Outside the window: the end is exclusive.
      const endDate = new Date('2023-07-03T00:00:00+02:00');
      await createSale(endDate, buyer, [seller]);

      const { report, days } = await new SellerPayoutService().previewSellerPayout({
        requestedById: seller.id, startDate: new Date('2023-01-14T00:00:00+01:00'), endDate,
      });

      const actual = days.map(({ date, paid, unpaid }) => ({
        date,
        paid: [paid.transactionCount, paid.totalInclVat.getAmount()],
        unpaid: [unpaid.transactionCount, unpaid.totalInclVat.getAmount()],
      }));
      expect(actual).to.deep.equal([
        { date: '2023-01-14', paid: [1, price], unpaid: [0, 0] },
        { date: '2023-01-15', paid: [0, 0], unpaid: [2, 3 * price] },
        { date: '2023-07-02', paid: [0, 0], unpaid: [1, price] },
      ]);
      expect(report.totalInclVat.getAmount()).to.equal(5 * price);
      expect(report.transactionCount).to.equal(4);
    });
    it('should return no days when the seller has no sales in the window', async () => {
      const seller = await createParty('Seller without sales');
      const { report, days } = await new SellerPayoutService().previewSellerPayout({
        requestedById: seller.id, startDate: new Date('2023-01-01'), endDate: new Date('2023-02-01'),
      });
      expect(days).to.deep.equal([]);
      expect(report.totalInclVat.getAmount()).to.equal(0);
    });
  });

  describe('#getSellerPayouts', () => {
    it('should return all sellerPayouts', async () => {
      const service = new SellerPayoutService();
      const [sellerPayouts, count] = await service.getSellerPayouts({});

      expect(sellerPayouts).to.be.lengthOf(count);
      const ids = sellerPayouts.map((s) => s.id);
      expect(ids).to.deep.equalInAnyOrder(ctx.sellerPayouts.map((s) => s.id));
    });
    it('should return seller payouts by filtered by id', async () => {
      const sellerPayout = ctx.sellerPayouts[0];

      const service = new SellerPayoutService();
      const [sellerPayouts] = await service.getSellerPayouts({
        sellerPayoutId: sellerPayout.id,
      });

      expect(sellerPayouts).to.be.lengthOf(1);
      expect(sellerPayouts[0].id).to.equal(sellerPayout.id);
    });
    it('should return seller payouts filtered by user', async () => {
      const service = new SellerPayoutService();
      const [sellerPayouts] = await service.getSellerPayouts({
        requestedById: ctx.sellerPayouts[0].requestedBy.id,
      });

      expect(sellerPayouts).to.be.lengthOf(1);
      expect(sellerPayouts[0].requestedBy.id).to.equal(ctx.sellerPayouts[0].requestedBy.id);
    });
    it('should combine the reference and reversed filters with the date range', async () => {
      const { id, startDate, endDate, reference } = ctx.sellerPayouts[0];
      await SellerPayout.update(id, { reference: 'Borrel 100% week_40' });
      const search = async (text: string, reversed?: boolean) => {
        const [sellerPayouts] = await new SellerPayoutService().getSellerPayouts({
          reference: text, reversed, fromDate: startDate, tillDate: endDate,
        });
        return sellerPayouts.map((s) => s.id);
      };

      expect(await search('100% week_')).to.deep.equal([id]);
      expect(await search('100% week_', false)).to.deep.equal([id]);
      expect(await search('100% week_', true)).to.be.empty;
      // `%` and `_` are plain text, not wildcards.
      expect(await search('Borrel%week')).to.be.empty;
      expect(await search('week__0')).to.be.empty;

      await SellerPayout.update(id, { reference });
    });
    describe('fromDate filter', () => {
      it('should not return "completely before"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const fromDate = new Date(sellerPayout.endDate.getTime() + 1000);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.not.include(sellerPayout.id);
      });
      it('should return "startDate before, endDate after"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        // Strictly between startDate and endDate.
        let fromDate = new Date(sellerPayout.endDate.getTime() - 1000);
        expect(fromDate).to.be.greaterThan(sellerPayout.startDate);

        const service = new SellerPayoutService();
        let [sellerPayouts] = await service.getSellerPayouts({
          fromDate,
        });
        let ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);

        // A fromDate equal to endDate excludes the payout.
        fromDate = new Date(sellerPayout.endDate.getTime());
        [sellerPayouts] = await service.getSellerPayouts({
          fromDate,
        });
        ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.not.include(sellerPayout.id);
      });
      it('should return "completely after"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const fromDate = new Date(sellerPayout.startDate.getTime() - 1000);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);
      });
    });
    describe('tillDate filter', () => {
      it('should not return "completely before"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const tillDate = new Date(sellerPayout.endDate.getTime() + 1000);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);
      });
      it('should return "startDate before, endDate after"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        // Strictly between startDate and endDate.
        let tillDate = new Date(sellerPayout.endDate.getTime() - 1000);
        expect(tillDate).to.be.greaterThan(sellerPayout.startDate);

        const service = new SellerPayoutService();
        let [sellerPayouts] = await service.getSellerPayouts({
          tillDate,
        });
        let ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);

        // A tillDate equal to startDate excludes the payout.
        tillDate = new Date(sellerPayout.startDate.getTime());
        [sellerPayouts] = await service.getSellerPayouts({
          tillDate,
        });
        ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.not.include(sellerPayout.id);
      });
      it('should not return "completely after"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const tillDate = new Date(sellerPayout.startDate.getTime() - 1000);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.not.include(sellerPayout.id);
      });
    });
    describe('fromDate & tillDate filter', () => {
      it('should not return "completely before"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const fromDate = new Date(sellerPayout.endDate.getTime() + 1000);
        const tillDate = new Date(fromDate.getTime() + 60000);
        expect(sellerPayout.endDate).to.be.lessThan(fromDate);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate, tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.not.include(sellerPayout.id);
      });
      it('should not return "completely after"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const tillDate = new Date(sellerPayout.startDate.getTime() - 1000);
        const fromDate = new Date(tillDate.getTime() - 60000);
        expect(sellerPayout.startDate).to.be.greaterThan(tillDate);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate, tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.not.include(sellerPayout.id);
      });
      it('should return "endDate contained"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const fromDate = new Date(sellerPayout.endDate.getTime() - 2000);
        const tillDate = new Date(sellerPayout.endDate.getTime() + 2000);
        expect(sellerPayout.startDate).to.be.lessThan(fromDate);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate, tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);
      });
      it('should return "startDate contained"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const fromDate = new Date(sellerPayout.startDate.getTime() - 2000);
        const tillDate = new Date(sellerPayout.startDate.getTime() + 2000);
        expect(sellerPayout.endDate).to.be.greaterThan(tillDate);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate, tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);
      });
      it('should return "SellerPayout within range"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const fromDate = new Date(sellerPayout.startDate.getTime() - 20000);
        const tillDate = new Date(sellerPayout.endDate.getTime() + 20000);
        expect(fromDate).to.be.lessThan(tillDate);
        expect(fromDate).to.be.lessThan(sellerPayout.startDate);
        expect(sellerPayout.endDate).to.be.lessThan(tillDate);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate, tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);
      });
      it('should return "Range within SellerPayout"', async () => {
        const sellerPayout = ctx.sellerPayouts[0];
        const fromDate = new Date(sellerPayout.startDate.getTime() + 20000);
        const tillDate = new Date(sellerPayout.endDate.getTime() - 20000);
        expect(fromDate).to.be.lessThan(tillDate);
        expect(sellerPayout.startDate).to.be.lessThan(fromDate);
        expect(tillDate).to.be.lessThan(sellerPayout.endDate);

        const service = new SellerPayoutService();
        const [sellerPayouts] = await service.getSellerPayouts({
          fromDate, tillDate,
        });
        const ids = sellerPayouts.map((s) => s.id);
        expect(ids).to.include(sellerPayout.id);
      });
    });
  });

  describe('#createSellerPayout', async () => {
    it('should create a seller payout', async () => {
      const organ = ctx.users.find((u) => u.type === UserType.ORGAN
        && calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfers).amount.getAmount() > 0);
      expect(organ).to.not.be.undefined;

      const service = new SellerPayoutService();
      const params: CreateSellerPayoutParams = {
        startDate: new Date(0),
        endDate: new Date(),
        requestedById: organ.id,
        reference: 'TEST',
      };
      const sellerPayout = await service.createSellerPayout(params, ctx.users[0]);
      // The stored dates can differ by about 200 ms, so whole seconds are compared.
      const expectedStartDate = Math.floor(params.startDate.getTime() / 1000);
      const expectedEndDate = Math.floor(params.endDate.getTime() / 1000);
      const actualStartDate = Math.floor(sellerPayout.startDate.getTime() / 1000);
      const actualEndDate = Math.floor(sellerPayout.endDate.getTime() / 1000);

      expect(actualStartDate).to.equal(expectedStartDate);
      expect(actualEndDate).to.equal(expectedEndDate);
      expect(sellerPayout.reference).to.equal(params.reference);
      expect(sellerPayout.requestedBy.id).to.equal(params.requestedById);
      expect(sellerPayout.transfer).to.not.be.undefined;
      expect(sellerPayout.transfer.fromId).to.equal(params.requestedById);
      expect(sellerPayout.transfer.toId).to.be.null;
      const transferCreationDate = Math.floor(sellerPayout.transfer.createdAt.getTime() / 1000);
      expect(transferCreationDate).to.equal(actualEndDate);

      const incomingTransactions = ctx.subTransactions.filter((s) => s.to.id === params.requestedById);
      const rows = incomingTransactions.map((s) => s.subTransactionRows).flat();
      const totalValue = rows.reduce((total, r) => total.add(r.product.priceInclVat.multiply(r.amount)), dinero({ amount: 0 }));

      expect(sellerPayout.amount.getAmount()).to.equal(totalValue.getAmount());
      expect(sellerPayout.amount.getAmount()).to.equal(sellerPayout.transfer.amountInclVat.getAmount());

      await new SellerPayoutService().deleteSellerPayout(sellerPayout.id, ctx.users[0]);
    });
    it('should link exactly the sales in the payout window of the seller', async () => {
      const startDate = new Date('2030-01-01T00:00:00.000Z');
      const endDate = new Date('2030-02-01T00:00:00.000Z');
      const seller = await createParty('WindowSeller');
      const otherSeller = await createParty('OtherSeller');
      const buyer = ctx.users.find((u) => u.type === UserType.LOCAL_USER);

      const startTransaction = await createSale(startDate, buyer, [seller, otherSeller]);
      const endTransaction = await createSale(endDate, buyer, [seller]);
      const startSales = await ctx.connection.manager.find(SubTransaction, {
        where: { transaction: { id: startTransaction.id } },
        relations: { to: true },
      });
      const endSales = await ctx.connection.manager.find(SubTransaction, {
        where: { transaction: { id: endTransaction.id } },
        relations: { to: true },
      });
      const linkedSale = startSales.find((s) => s.to.id === seller.id);
      const otherSale = startSales.find((s) => s.to.id === otherSeller.id);
      const endSale = endSales.find((s) => s.to.id === seller.id);
      expect(linkedSale).to.not.be.undefined;
      expect(otherSale).to.not.be.undefined;
      expect(endSale).to.not.be.undefined;

      const payout = await new SellerPayoutService().createSellerPayout({
        startDate,
        endDate,
        requestedById: seller.id,
        reference: 'WINDOW',
      }, ctx.users[0]);

      const linked = await ctx.connection.manager.find(SubTransaction, { where: { sellerPayoutId: payout.id } });
      expect(linked.map((s) => s.id)).to.deep.equal([linkedSale.id]);
      expect((await ctx.connection.manager.findOneOrFail(SubTransaction, { where: { id: otherSale.id } })).sellerPayoutId).to.be.null;
      expect((await ctx.connection.manager.findOneOrFail(SubTransaction, { where: { id: endSale.id } })).sellerPayoutId).to.be.null;
    });
    it('should refuse a seller that is not an organ', async () => {
      const seller = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      await createSale(new Date('2016-01-15T12:00:00.000Z'), seller, [seller]);
      await expect(new SellerPayoutService().createSellerPayout({
        startDate: new Date('2016-01-01'), endDate: new Date('2016-02-01'), requestedById: seller.id, reference: 'TEST',
      }, ctx.users[0])).to.be.rejected.and.eventually.have.property('code', 'INVALID_USER_TYPE');
    });
    it('should allow an organ that is not active', async () => {
      const seller = await createParty('InactiveSeller');
      await User.update(seller.id, { active: false });
      await createSale(new Date('2016-01-15T12:00:00.000Z'), ctx.users[0], [seller]);
      const payout = await new SellerPayoutService().createSellerPayout({
        startDate: new Date('2016-01-01'), endDate: new Date('2016-02-01'), requestedById: seller.id, reference: ' TEST ',
      }, ctx.users[0]);
      expect(payout.reference).to.equal('TEST');
      expect(payout.transfer.description).to.equal('Seller payout: TEST');
    });
    it('should refuse a window without sales and create nothing', async () => {
      const seller = await createParty('SellerWithoutSales');
      await expect(new SellerPayoutService().createSellerPayout({
        startDate: new Date('2016-01-01'), endDate: new Date('2016-02-01'), requestedById: seller.id, reference: 'TEST',
      }, ctx.users[0])).to.be.rejected.and.eventually.have.property('code', 'EMPTY_WINDOW');
      expect(await SellerPayout.count({ where: { requestedBy: { id: seller.id } } })).to.equal(0);
      expect(await Transfer.count({ where: { fromId: seller.id } })).to.equal(0);
    });
    it('should throw an error when user does not exist', async () => {
      const service = new SellerPayoutService();
      const params: CreateSellerPayoutParams = {
        startDate: new Date(0),
        endDate: new Date(),
        requestedById: ctx.users.length + 1000,
        reference: 'TEST',
      };
      await expect(service.createSellerPayout(params, ctx.users[0])).to.eventually.be
        .rejectedWith(`User with ID "${params.requestedById}" not found.`);
    });
  });

  describe('#updateSellerPayout', () => {
    it('should pay out the sales that were not paid out yet and keep the reference', async () => {
      const { payout, price } = await createDriftedPayout('ReconcileSeller');
      expect(payout.amount.getAmount()).to.equal(price);

      const updated = await new SellerPayoutService().updateSellerPayout(payout.id, {}, ctx.users[0]);

      expect(updated.amount.getAmount()).to.equal(2 * price);
      expect(updated.transfer.amountInclVat.getAmount()).to.equal(2 * price);
      expect(updated.reference).to.equal('DRIFT');
      expect(await SubTransaction.count({ where: { sellerPayoutId: payout.id } })).to.equal(2);
    });
    it('should change the reference of the payout and its transfer', async () => {
      const { payout } = await createDriftedPayout('ReferenceSeller');

      const updated = await new SellerPayoutService().updateSellerPayout(payout.id, { reference: ' NEW ' }, ctx.users[0]);

      expect(updated.reference).to.equal('NEW');
      expect(updated.transfer.description).to.equal('Seller payout: NEW');
    });
    it("should keep the seller's cached balance in step with the new amount", async () => {
      const { payout, price } = await createDriftedPayout('BalanceSeller');
      const sellerId = payout.requestedBy.id;
      await new BalanceService().updateBalances({ ids: [sellerId] });
      expect((await new BalanceService().getBalance(sellerId)).amount.amount).to.equal(price);

      await new SellerPayoutService().updateSellerPayout(payout.id, {}, ctx.users[0]);

      expect((await new BalanceService().getBalance(sellerId)).amount.amount).to.equal(0);
    });
    it('should not change the payout of a deleted seller', async () => {
      const { payout, price } = await createDriftedPayout('DeletedSeller');
      await User.update(payout.requestedBy.id, { deleted: true });

      await expect(new SellerPayoutService().updateSellerPayout(payout.id, { reference: 'NEW' }, ctx.users[0]))
        .to.be.rejected.and.eventually.have.property('code', 'USER_DELETED');

      const stored = await SellerPayout.findOneOrFail({ where: { id: payout.id }, relations: { transfer: true } });
      expect(stored.reference).to.equal('DRIFT');
      expect(stored.amount.getAmount()).to.equal(price);
      expect(stored.transfer.amountInclVat.getAmount()).to.equal(price);
    });
    it('should refuse to lower a payout to zero when it has no sales left', async () => {
      const { payout, price } = await createDriftedPayout('NoSalesLeftSeller');
      const other = await createParty('NewSeller');
      await SubTransaction.update({ to: { id: payout.requestedBy.id } }, { to: other, sellerPayoutId: null });

      await expect(new SellerPayoutService().updateSellerPayout(payout.id, {}, ctx.users[0]))
        .to.be.rejected.and.eventually.have.property('code', 'EMPTY_WINDOW');
      expect((await SellerPayout.findOneByOrFail({ id: payout.id })).amount.getAmount()).to.equal(price);
    });
    it('should raise the version of the seller payout', async () => {
      const payout = ctx.sellerPayouts[0];
      const before = (await SellerPayout.findOneOrFail({ where: { id: payout.id } })).version;

      const updated = await new SellerPayoutService().updateSellerPayout(payout.id, {}, ctx.users[0]);

      expect(updated.version).to.equal(before + 1);
    });
    it('should throw if seller payout does not exist', async () => {
      const id = (await SellerPayout.count()) + 41;
      expect(await SellerPayout.findOne({ where: { id } })).to.be.null;
      const service = new SellerPayoutService();
      await expect(service.updateSellerPayout(id, {}, ctx.users[0]))
        .to.eventually.be.rejectedWith(`Payout with ID "${id}" not found.`);
    });
  });

  describe('#deleteSellerPayout', () => {
    it('should not reverse the payout of a deleted seller', async () => {
      const payout = ctx.sellerPayouts[0];
      await User.update(payout.requestedBy.id, { deleted: true });

      await expect(new SellerPayoutService().deleteSellerPayout(payout.id, ctx.users[0]))
        .to.be.rejected.and.eventually.have.property('code', 'USER_DELETED');
      expect(await Transfer.count({ where: { reversesId: payout.transfer.id } })).to.equal(0);

      await User.update(payout.requestedBy.id, { deleted: false });
    });
    it('should keep the payout and return the money to the seller', async () => {
      const payout = ctx.sellerPayouts[0];
      const sellerId = payout.requestedBy.id;
      await new BalanceService().updateBalances({ ids: [sellerId] });
      const balanceBefore = (await new BalanceService().getBalance(sellerId)).amount.amount;
      const { amountInclVat } = await Transfer.findOne({ where: { id: payout.transfer.id } });

      const service = new SellerPayoutService();
      await service.deleteSellerPayout(payout.id, ctx.users[0]);
      expect((await new BalanceService().getBalance(sellerId)).amount.amount)
        .to.equal(balanceBefore + amountInclVat.getAmount());

      const [[dbPayout]] = await service.getSellerPayouts({ sellerPayoutId: payout.id });
      expect(dbPayout.transfer.id).to.equal(payout.transfer.id);
      const { reversedBy } = dbPayout.transfer;
      expect(reversedBy.toId).to.equal(sellerId);
      expect(reversedBy.fromId).to.be.null;
      expect(reversedBy.amountInclVat.getAmount()).to.equal(amountInclVat.getAmount());

      const reversedAt = reversedBy.createdAt.toISOString();
      expect(SellerPayoutService.asSellerPayoutResponse(dbPayout).reversedAt).to.equal(reversedAt);
      const [[transfer]] = await new TransferService().getTransfers({ id: payout.transfer.id });
      expect(TransferService.asTransferResponse(transfer).sellerPayout.reversedAt).to.equal(reversedAt);
    });
    it('should return the money to a seller whose cached balance includes a payout dated in the future', async () => {
      const day = 86400000;
      const seller = await createParty('FutureWindowSeller');
      const buyer = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      await createSale(new Date(), buyer, [seller]);
      const balanceOf = async () => (await new BalanceService().getBalance(seller.id)).amount.amount;
      const earned = await balanceOf();
      expect(earned).to.be.greaterThan(0);

      // The transfer of the payout is dated at the end of the window, so after its reversal.
      const service = new SellerPayoutService();
      const payout = await service.createSellerPayout({
        startDate: new Date(Date.now() - day),
        endDate: new Date(Date.now() + day),
        requestedById: seller.id,
        reference: 'FUTURE',
      }, ctx.users[0]);
      await new BalanceService().updateBalances({ ids: [seller.id] });
      expect(await balanceOf()).to.equal(0);

      await service.deleteSellerPayout(payout.id, ctx.users[0]);

      expect(await balanceOf()).to.equal(earned);
    });
    it('should not change or reverse a reversed payout', async () => {
      const { id, transfer } = ctx.sellerPayouts[0];
      const service = new SellerPayoutService();

      await expect(service.updateSellerPayout(id, {}, ctx.users[0]))
        .to.be.rejectedWith(ConflictError);
      await expect(service.deleteSellerPayout(id, ctx.users[0])).to.be.rejectedWith(ConflictError);
      expect(await Transfer.count({ where: { reversesId: transfer.id } })).to.equal(1);
    });
    it('should allow paying out the window of a reversed payout again, but only once', async () => {
      const { startDate, endDate, requestedBy } = ctx.sellerPayouts[0];
      const service = new SellerPayoutService();
      const params: CreateSellerPayoutParams = { startDate, endDate, requestedById: requestedBy.id, reference: 'AGAIN' };

      const again = await service.createSellerPayout(params, ctx.users[0]);
      expect(SellerPayoutService.isReversed(again)).to.be.false;
      const [windowPayouts] = await service.getSellerPayouts({
        requestedById: requestedBy.id, fromDate: startDate, tillDate: endDate,
      });
      expect(windowPayouts.map((p) => p.id)).to.deep.equal([again.id, ctx.sellerPayouts[0].id]);
      await expect(service.createSellerPayout(params, ctx.users[0]))
        .to.be.rejectedWith(ConflictError, `SellerPayouts "${again.id}".`);
    });
    it('should reverse a payout once when two requests come in at the same time', async () => {
      const { id, transfer } = ctx.sellerPayouts[1];

      const results = await Promise.allSettled([1, 2].map(() => (
        new SellerPayoutService().deleteSellerPayout(id, ctx.users[0]))));

      const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
      expect(failures.map((r) => r.reason.message)).to.deep.equal(['Seller payout is reversed.']);
      expect(await Transfer.count({ where: { reversesId: transfer.id } })).to.equal(1);
    });
    it('should unlink the sales and keep the stored PDF of the payout', async () => {
      const startDate = new Date('2031-01-01T00:00:00.000Z');
      const endDate = new Date('2031-02-01T00:00:00.000Z');
      const seller = await createParty('DeleteSeller');
      const buyer = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      const transaction = await createSale(new Date('2031-01-15T00:00:00.000Z'), buyer, [seller]);
      const [sale] = await ctx.connection.manager.find(SubTransaction, { where: { transaction: { id: transaction.id } } });
      const payout = await new SellerPayoutService().createSellerPayout({
        startDate,
        endDate,
        requestedById: seller.id,
        reference: 'DELETE',
      }, ctx.users[0]);
      const pdf = await ctx.connection.manager.save(SellerPayoutPdf, Object.assign(new SellerPayoutPdf(), {
        downloadName: 'delete-payout.pdf',
        location: 'delete-payout.pdf',
        hash: 'hash',
        documentVersion: payout.version,
        createdBy: ctx.users[0],
        sellerPayout: payout,
      }));
      expect((await ctx.connection.manager.findOneOrFail(SubTransaction, { where: { id: sale.id } })).sellerPayoutId)
        .to.equal(payout.id);

      await new SellerPayoutService().deleteSellerPayout(payout.id, ctx.users[0]);

      expect((await ctx.connection.manager.findOneOrFail(SubTransaction, { where: { id: sale.id } })).sellerPayoutId)
        .to.be.null;
      const kept = await ctx.connection.manager.findOne(SellerPayoutPdf, {
        where: { id: pdf.id },
        relations: { sellerPayout: true },
      });
      expect(kept.sellerPayout.id).to.equal(payout.id);
      const { reversedBy } = (await new SellerPayoutService().getSellerPayouts({ sellerPayoutId: payout.id }))[0][0].transfer;
      const entry = await ctx.connection.manager.findOne(AuditLogEntry, {
        where: { action: AuditAction.SELLER_PAYOUT_DELETE, entityId: String(payout.id) },
      });
      expect(entry.changes).to.deep.equal({
        amount: payout.amount.toObject(),
        reference: 'DELETE',
        reversedById: reversedBy.id,
      });
    });
    it('should allow the same window to be paid out again after a delete with the new total', async () => {
      const startDate = new Date('2032-01-01T00:00:00.000Z');
      const endDate = new Date('2032-02-01T00:00:00.000Z');
      const seller = await createParty('RepaySeller');
      const buyer = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      const base = await loadTemplate();
      const price = base.subTransactionRows[0].product.priceInclVat.getAmount();
      const transaction = await createSale(new Date('2032-01-15T00:00:00.000Z'), buyer, [seller]);
      const [sale] = await ctx.connection.manager.find(SubTransaction, {
        where: { transaction: { id: transaction.id } },
      });
      const [row] = await ctx.connection.manager.find(SubTransactionRow, {
        where: { subTransaction: { id: sale.id } },
      });

      const service = new SellerPayoutService();
      const first = await service.createSellerPayout({
        startDate,
        endDate,
        requestedById: seller.id,
        reference: 'REPAY',
      }, ctx.users[0]);
      expect(first.amount.getAmount()).to.equal(price);

      await service.deleteSellerPayout(first.id, ctx.users[0]);
      await ctx.connection.manager.update(SubTransactionRow, { id: row.id }, { amount: 3 });

      const second = await service.createSellerPayout({
        startDate,
        endDate,
        requestedById: seller.id,
        reference: 'REPAY',
      }, ctx.users[0]);
      expect(second.amount.getAmount()).to.equal(price * 3);
      const linked = await ctx.connection.manager.find(SubTransaction, { where: { sellerPayoutId: second.id } });
      expect(linked.map((s) => s.id)).to.deep.equal([sale.id]);
    });
    it('should serialise delete against concurrent update without leaving linked sales or FK errors', async () => {
      const startDate = new Date('2033-01-01T00:00:00.000Z');
      const endDate = new Date('2033-02-01T00:00:00.000Z');
      const seller = await createParty('ConcurrentDeleteSeller');
      const buyer = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      const transaction = await createSale(new Date('2033-01-15T00:00:00.000Z'), buyer, [seller]);
      const [sale] = await ctx.connection.manager.find(SubTransaction, {
        where: { transaction: { id: transaction.id } },
      });

      const service = new SellerPayoutService();
      const payout = await service.createSellerPayout({
        startDate,
        endDate,
        requestedById: seller.id,
        reference: 'CONCURRENT',
      }, ctx.users[0]);

      const [delResult, updResult] = await Promise.allSettled([
        service.deleteSellerPayout(payout.id, ctx.users[0]),
        service.updateSellerPayout(payout.id, {}, ctx.users[0]),
      ]);

      expect(delResult.status).to.equal('fulfilled');
      if (updResult.status === 'rejected') {
        expect(updResult.reason).to.be.instanceOf(ConflictError);
      }
      const [[dbPayout]] = await service.getSellerPayouts({ sellerPayoutId: payout.id });
      expect(SellerPayoutService.isReversed(dbPayout)).to.be.true;
      expect((await ctx.connection.manager.findOneOrFail(SubTransaction, { where: { id: sale.id } })).sellerPayoutId)
        .to.be.null;
    });
    it('should throw if seller payout does not exist', async () => {
      const id = (await SellerPayout.count()) + 41;
      const service = new SellerPayoutService();
      expect(await SellerPayout.findOne({ where: { id } })).to.be.null;
      await expect(service.deleteSellerPayout(id, ctx.users[0])).to.eventually.be
        .rejectedWith(`Payout with ID "${id}" not found.`);
    });
  });

  describe('#getSellerPayoutReport', () => {
    it('should report the live window next to the linked sales, and refuse a reversed payout', async () => {
      const buyer = await createParty('Report buyer');
      const seller = await createParty('Report seller');
      const price = (await loadTemplate()).subTransactionRows[0].product.priceInclVat.getAmount();
      const service = new SellerPayoutService();
      const totals = ({ transactionCount, totalInclVat }: ReportTotals) => [transactionCount, totalInclVat.getAmount()];
      const params = {
        requestedById: seller.id,
        startDate: new Date('2023-03-01T00:00:00.000Z'),
        endDate: new Date('2023-04-01T00:00:00.000Z'),
        reference: 'REPORT',
      };

      await createSale(new Date('2023-03-10T00:00:00.000Z'), buyer, [seller]);
      const payout = await service.createSellerPayout(params, ctx.users[0]);
      const before = await service.getSellerPayoutReport(payout);
      expect(totals(before.report)).to.deep.equal([1, price]);
      expect(totals(before.linkedSales)).to.deep.equal([1, price]);
      expect(before.linkedSales.totalExclVat.getAmount()).to.equal(before.report.totalExclVat.getAmount());

      // A sale that ends up in the window after it was paid out.
      await createSale(new Date('2023-03-20T00:00:00.000Z'), buyer, [seller]);
      const drifted = await service.getSellerPayoutReport(payout);
      expect(totals(drifted.report)).to.deep.equal([2, 2 * price]);
      expect(totals(drifted.linkedSales)).to.deep.equal([1, price]);

      await service.deleteSellerPayout(payout.id, ctx.users[0]);
      const replacement = await service.createSellerPayout(params, ctx.users[0]);
      const [[reversed]] = await service.getSellerPayouts({ sellerPayoutId: payout.id });
      await expect(service.getSellerPayoutReport(reversed)).to.be.rejectedWith(ConflictError);
      expect(totals((await service.getSellerPayoutReport(replacement)).linkedSales)).to.deep.equal([2, 2 * price]);
    });
  });
});
