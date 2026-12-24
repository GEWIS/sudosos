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

import dinero from 'dinero.js';
import { expect } from 'chai';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { DataSource, In, IsNull } from 'typeorm';
import { AppDataSource } from '../../../src/database/app-data-source';
import TransferRequest from '../../../src/controller/request/transfer-request';
import Database from '../../../src/database/database';
import Transfer, { TransferCategory } from '../../../src/entity/transactions/transfer';
import User, { UserType } from '../../../src/entity/user/user';
import Balance from '../../../src/entity/transactions/balance';
import BalanceService from '../../../src/service/balance-service';
import UserService from '../../../src/service/user-service';
import TransferService, { TRANSFER_DESCRIPTION_MAX_LENGTH } from '../../../src/service/transfer-service';
import Invoice from '../../../src/entity/invoices/invoice';
import Swagger from '../../../src/start/swagger';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import AuditLogEntry, { AuditAction } from '../../../src/entity/audit/audit-log-entry';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import VatGroup from '../../../src/entity/vat-group';
import {
  ContainerSeeder, DepositSeeder, FineSeeder, InvoiceSeeder, PayoutRequestSeeder,
  PointOfSaleSeeder,
  ProductSeeder,
  SellerPayoutSeeder,
  TerminalPaymentSeeder,
  TransactionSeeder, TransferSeeder,
  UserSeeder,
  VatGroupSeeder,
} from '../../seed';
import sinon from 'sinon';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import TerminalPayment, { TerminalPaymentState } from '../../../src/entity/transactions/terminal/terminal-payment';
import TerminalPaymentService from '../../../src/service/terminal-payment-service';
import InvoiceService from '../../../src/service/invoice-service';
import { InvoiceState } from '../../../src/entity/invoices/invoice-status';
import InvoicePdf from '../../../src/entity/file/invoice-pdf';
import PaymentRequestService from '../../../src/service/payment-request-service';
import SellerPayout from '../../../src/entity/transactions/payout/seller-payout';
import { stubStripeClient } from '../../helpers/stripe-helpers';

describe('TransferService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    users: User[],
    transfers: Transfer[],
    sellerPayouts: SellerPayout[],
    vatGroups: VatGroup[],
    pointOfSaleRevisions: PointOfSaleRevision[],
  };
  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const begin = new Date('1950-02-12T01:57:45.271Z');
    const end = new Date('2001-02-12T01:57:45.271Z');

    const users = await new UserSeeder().seed();
    const vatGroups = await new VatGroupSeeder().seed();
    const { productRevisions } = await new ProductSeeder().seed(users, undefined, vatGroups);
    const { containerRevisions } = await new ContainerSeeder().seed(users, productRevisions);
    const { pointOfSaleRevisions } = await new PointOfSaleSeeder().seed(users, containerRevisions);
    const transfers = await new TransferSeeder().seed(users, begin, end);
    const { transactions } = await new TransactionSeeder().seed(users, pointOfSaleRevisions, begin, end);
    const subTransactions = transactions.map((t) => t.subTransactions).flat();
    const { invoiceTransfers } = await new InvoiceSeeder().seed(users, transactions);
    const { payoutRequestTransfers } = await new PayoutRequestSeeder().seed(users);
    const { stripeDepositTransfers } = await new DepositSeeder().seed(users);
    const { sellerPayouts, transfers: sellerPayoutTransfers } = await new SellerPayoutSeeder()
      .seed(users, transactions, subTransactions, transfers);

    const transfers2 = transfers.concat(invoiceTransfers).concat(payoutRequestTransfers).concat(stripeDepositTransfers).concat(sellerPayoutTransfers);

    const { users: users2, fineTransfers } = await new FineSeeder().seed(users, transactions, transfers, true);

    // Sanity check: seeder must produce at least one seller payout
    if (sellerPayouts.length === 0) throw new Error('SellerPayoutSeeder produced no payouts — check seed data');

    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(express.json());

    ctx = {
      connection,
      app,
      specification,
      users: users2,
      sellerPayouts,
      vatGroups,
      pointOfSaleRevisions,
      transfers: transfers2.concat(fineTransfers),
    };
  });
  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });
  describe('getTransfers function', async (): Promise<void> => {
    it('should return all transfers', async () => {
      const [records] = await new TransferService().getTransfers();
      expect(records.length).to.equal(ctx.transfers.length);
      const ids = new Set(ctx.transfers.map((obj) => obj.id));
      records.forEach((element) => ids.delete(element.id));
      expect(ids.size).to.equal(0);
    });

    it('should return all transfers involving a single user', async () => {
      const user = ctx.users[0];
      const [records] = await new TransferService().getTransfers({}, {}, user);
      const actualTransfers = ctx.transfers
        .filter((t) => (t.from && t.from.id === user.id) || (t.to && t.to.id === user.id));
      expect(records.length).to.equal(actualTransfers.length);
      records.forEach((t) => expect(
        (t.from && t.from.id === user.id) || (t.to && t.to.id === user.id),
      ).to.be.true);
    });

    it('should return a single transfer if id is specified', async () => {
      const [records] = await new TransferService()
        .getTransfers({ id: ctx.transfers[0].id });
      expect(records.length).to.equal(1);
      expect(records[0].id).to.equal(ctx.transfers[0].id);
    });

    it('should return nothing if a wrong id is specified', async () => {
      const [records] = await new TransferService()
        .getTransfers({ id: ctx.transfers.length + 1 });
      expect(records).to.be.empty;
    });

    it('should return all transfer after a given date', async () => {
      const transfer = ctx.transfers[2];
      const fromDate = transfer.createdAt;

      const actualTransfers = ctx.transfers.filter((t) => t.createdAt.getTime() >= fromDate.getTime());
      // Sanity check
      expect(actualTransfers.length).to.be.at.most(ctx.transfers.length - 2);
      expect(actualTransfers.length).to.be.at.least(1);

      const [records] = await new TransferService().getTransfers({ fromDate });
      expect(records).to.be.lengthOf(actualTransfers.length);
      records.forEach((t) => {
        expect(t.createdAt).to.be.greaterThanOrEqual(fromDate);
      });
    });

    it('should return all transfer before a given date', async () => {
      const transfer = ctx.transfers[2];
      const tillDate = transfer.createdAt;

      const actualTransfers = ctx.transfers.filter((t) => t.createdAt.getTime() < tillDate.getTime());
      // Sanity check
      expect(actualTransfers.length).to.be.at.most(ctx.transfers.length - 2);
      expect(actualTransfers.length).to.be.at.least(1);

      const [records] = await new TransferService().getTransfers({ tillDate });
      expect(records).to.be.lengthOf(actualTransfers.length);
      records.forEach((t) => {
        expect(t.createdAt).to.be.lessThan(tillDate);
      });
    });

    it('should return all transfer between a two dates', async () => {
      const firstTransfer = ctx.transfers[2];
      const fromDate = firstTransfer.createdAt;
      const lastTransfer = ctx.transfers.filter((t) => t.createdAt.getTime() > fromDate.getTime())[2];
      const tillDate = lastTransfer.createdAt;

      const actualTransfers = ctx.transfers
        .filter((t) => t.createdAt.getTime() >= fromDate.getTime()
          && t.createdAt.getTime() < tillDate.getTime());
      // Sanity check
      expect(actualTransfers.length).to.be.at.most(ctx.transfers.length - 2);
      expect(actualTransfers.length).to.be.at.least(1);

      const [records] = await new TransferService().getTransfers({ fromDate, tillDate });
      expect(records).to.be.lengthOf(actualTransfers.length);
      records.forEach((t) => {
        expect(t.createdAt).to.be.greaterThanOrEqual(fromDate);
        expect(t.createdAt).to.be.lessThan(tillDate);
      });
    });

    it('should return corresponding invoice if transfer has any', async () => {
      const transfer = ctx.transfers.filter((t) => t.invoice != null)[0];
      expect(transfer).to.not.be.undefined;
      const [records] = await new TransferService()
        .getTransfers({ id: transfer.id });
      expect(records.length).to.equal(1);
      expect(records[0].invoice).to.not.be.null;
    });

    it('should return corresponding deposit if transfer has any', async () => {
      const transfer = ctx.transfers.filter((t) => t.deposit != null)[0];
      expect(transfer).to.not.be.undefined;
      const [records] = await new TransferService()
        .getTransfers({ id: transfer.id });
      expect(records.length).to.equal(1);
      expect(records[0].deposit).to.not.be.null;
    });

    it('should return corresponding payoutRequest if transfer has any', async () => {
      const transfer = ctx.transfers.filter((t) => t.payoutRequest != null)[0];
      expect(transfer).to.not.be.undefined;
      const [records] = await new TransferService()
        .getTransfers({ id: transfer.id });
      expect(records.length).to.equal(1);
      expect(records[0].payoutRequest).to.not.be.null;
    });

    it('should return corresponding sellerPayout if transfer has any', async () => {
      const sellerPayoutTransfer = ctx.sellerPayouts[0].transfer;
      expect(sellerPayoutTransfer).to.not.be.undefined;
      const [records] = await new TransferService()
        .getTransfers({ id: sellerPayoutTransfer.id });
      expect(records.length).to.equal(1);
      expect(records[0].sellerPayout).to.not.be.null;
      expect(records[0].sellerPayout.id).to.equal(ctx.sellerPayouts[0].id);
    });

    it('should return corresponding fine if transfer has any', async () => {
      const transfer = ctx.transfers.filter((t) => t.fine != null)[0];
      expect(transfer).to.not.be.undefined;
      const [records] = await new TransferService()
        .getTransfers({ id: transfer.id });
      expect(records.length).to.equal(1);
      expect(records[0].fine).to.not.be.null;
    });

    describe('category filter', async () => {
      it('should return only invoice transfers for INVOICE category', async () => {
        const expected = await Transfer.createQueryBuilder('transfer')
          .innerJoin('transfer.invoice', 'invoice')
          .getMany();
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.INVOICE });
        expect(count).to.equal(expected.length);
        const expectedIds = new Set(expected.map((t) => t.id));
        records.forEach((r) => expect(expectedIds.has(r.id)).to.be.true);
      });

      it('should return only deposit transfers for DEPOSIT category', async () => {
        const expected = await Transfer.createQueryBuilder('transfer')
          .innerJoin('transfer.deposit', 'deposit')
          .getMany();
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.DEPOSIT });
        expect(count).to.equal(expected.length);
        expect(count).to.be.greaterThan(0);
        records.forEach((r) => expect(r.deposit).to.not.be.null);
      });

      it('should return only payout request transfers for PAYOUT_REQUEST category', async () => {
        const expected = await Transfer.createQueryBuilder('transfer')
          .innerJoin('transfer.payoutRequest', 'payoutRequest')
          .getMany();
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.PAYOUT_REQUEST });
        expect(count).to.equal(expected.length);
        expect(count).to.be.greaterThan(0);
        records.forEach((r) => expect(r.payoutRequest).to.not.be.null);
      });

      it('should return only seller payout transfers for SELLER_PAYOUT category', async () => {
        const expected = await Transfer.createQueryBuilder('transfer')
          .innerJoin('transfer.sellerPayout', 'sellerPayout')
          .getMany();
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.SELLER_PAYOUT });
        expect(count).to.equal(expected.length);
        expect(count).to.be.greaterThan(0);
        records.forEach((r) => expect(r.sellerPayout).to.not.be.null);
      });

      it('should return only fine transfers for FINE category', async () => {
        const expected = await Transfer.createQueryBuilder('transfer')
          .innerJoin('transfer.fine', 'fine')
          .getMany();
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.FINE });
        expect(count).to.equal(expected.length);
        expect(count).to.be.greaterThan(0);
        records.forEach((r) => expect(r.fine).to.not.be.null);
      });

      it('should return only manual creation transfers for MANUAL_CREATION category', async () => {
        const expected = await Transfer.createQueryBuilder('transfer')
          .leftJoin('transfer.deposit', 'deposit')
          .leftJoin('transfer.payoutRequest', 'payoutRequest')
          .leftJoin('transfer.sellerPayout', 'sellerPayout')
          .leftJoin('transfer.invoice', 'invoice')
          .leftJoin('transfer.creditInvoice', 'creditInvoice')
          .leftJoin('transfer.fine', 'fine')
          .leftJoin('transfer.waivedFines', 'waivedFines')
          .leftJoin('transfer.writeOff', 'writeOff')
          .leftJoin('transfer.inactiveAdministrativeCost', 'inactiveAdministrativeCost')
          .where('deposit.id IS NULL')
          .andWhere('payoutRequest.id IS NULL')
          .andWhere('sellerPayout.id IS NULL')
          .andWhere('invoice.id IS NULL')
          .andWhere('creditInvoice.id IS NULL')
          .andWhere('fine.id IS NULL')
          .andWhere('waivedFines.id IS NULL')
          .andWhere('writeOff.id IS NULL')
          .andWhere('inactiveAdministrativeCost.id IS NULL')
          .andWhere('transfer.fromId IS NULL')
          .andWhere('transfer.reversesId IS NULL')
          .getMany();
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.MANUAL_CREATION });
        expect(count).to.equal(expected.length);
        expect(count).to.be.greaterThan(0);
        records.forEach((r) => {
          expect(r.invoice).to.be.null;
          expect(r.deposit).to.be.null;
          expect(r.from).to.be.null;
        });
      });

      it('should return only manual deletion transfers for MANUAL_DELETION category', async () => {
        const expected = await Transfer.createQueryBuilder('transfer')
          .leftJoin('transfer.deposit', 'deposit')
          .leftJoin('transfer.payoutRequest', 'payoutRequest')
          .leftJoin('transfer.sellerPayout', 'sellerPayout')
          .leftJoin('transfer.invoice', 'invoice')
          .leftJoin('transfer.creditInvoice', 'creditInvoice')
          .leftJoin('transfer.fine', 'fine')
          .leftJoin('transfer.waivedFines', 'waivedFines')
          .leftJoin('transfer.writeOff', 'writeOff')
          .leftJoin('transfer.inactiveAdministrativeCost', 'inactiveAdministrativeCost')
          .where('deposit.id IS NULL')
          .andWhere('payoutRequest.id IS NULL')
          .andWhere('sellerPayout.id IS NULL')
          .andWhere('invoice.id IS NULL')
          .andWhere('creditInvoice.id IS NULL')
          .andWhere('fine.id IS NULL')
          .andWhere('waivedFines.id IS NULL')
          .andWhere('writeOff.id IS NULL')
          .andWhere('inactiveAdministrativeCost.id IS NULL')
          .andWhere('transfer.toId IS NULL')
          .andWhere('transfer.reversesId IS NULL')
          .getMany();
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.MANUAL_DELETION });
        expect(count).to.equal(expected.length);
        expect(count).to.be.greaterThan(0);
        records.forEach((r) => {
          expect(r.invoice).to.be.null;
          expect(r.deposit).to.be.null;
          expect(r.to).to.be.null;
        });
      });

      it('should combine category filter with toId filter', async () => {
        const invoiceTransfers = await Transfer.createQueryBuilder('transfer')
          .innerJoin('transfer.invoice', 'invoice')
          .getMany();
        const toId = invoiceTransfers.find((t) => t.toId != null)?.toId;
        expect(toId).to.not.be.undefined;
        const expected = invoiceTransfers.filter((t) => t.toId === toId);
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.INVOICE, toId });
        expect(count).to.equal(expected.length);
        records.forEach((r) => {
          expect(r.invoice).to.not.be.null;
          expect(r.to?.id).to.equal(toId);
        });
      });

      it('should return empty list for category with no matching transfers', async () => {
        // Use INACTIVE_ADMINISTRATIVE_COST which seeder never creates
        const [records, count] = await new TransferService().getTransfers({ category: TransferCategory.INACTIVE_ADMINISTRATIVE_COST });
        expect(count).to.equal(0);
        expect(records).to.be.empty;
      });
    });

    it('should return corresponding waived fines if transfer has any', async () => {
      const user = ctx.users.find((u) => u.currentFines != null);
      const userFineGroup = user.currentFines;
      const amountInclVat = userFineGroup.fines.reduce((sum, f) => sum.add(f.amount), DineroTransformer.Instance.from(0));

      const t = await Transfer.save({
        toId: user.id,
        version: 1,
        description: '',
        amountInclVat,
        waivedFines: userFineGroup,
      } as Transfer);

      const [records] = await new TransferService()
        .getTransfers({ id: t.id });
      expect(records.length).to.equal(1);
      expect(records[0].waivedFines).to.not.be.null;
      expect(records[0].waivedFines.id).to.equal(userFineGroup.id);

      await Transfer.delete(t.id);
    });
  });
  describe('postTransfer function', () => {
    it('should be able to post a new transfer', async () => {
      const req: TransferRequest = {
        amount: {
          amount: 10,
          precision: dinero.defaultPrecision,
          currency: dinero.defaultCurrency,
        },
        description: 'cool',
        fromId: ctx.users[0].id,
        toId: undefined,
      };
      const resPost = await new TransferService().postTransfer(req, ctx.users[0]);
      expect(resPost).to.not.be.null;

      const [transfers] = await new TransferService().getTransfers();
      const records = transfers.map((t) => TransferService.asTransferResponse(t));
      const lastEntry = records.reduce((prev, curr) => (prev.id < curr.id ? curr : prev));
      expect(lastEntry.amountInclVat.amount).to.equal(req.amount.amount);
      expect(lastEntry.amountInclVat.currency).to.equal(req.amount.currency);
      expect(lastEntry.amountInclVat.precision).to.equal(req.amount.precision);
      expect(lastEntry.description).to.equal(req.description);
      expect(lastEntry.from.id).to.equal(req.fromId);
      expect(lastEntry.to).to.be.undefined;
    });
  });
  describe('verifyTransferRequest function', () => {
    const request = (overrides: Partial<TransferRequest> = {}): TransferRequest => ({
      amount: { amount: 100, precision: dinero.defaultPrecision, currency: dinero.defaultCurrency },
      description: 'verify',
      fromId: ctx.users[0].id,
      toId: ctx.users[1].id,
      ...overrides,
    });
    const verify = (req: TransferRequest) => new TransferService().verifyTransferRequest(req);
    const expectReason = async (req: TransferRequest, reason: string) => {
      expect(await verify(req)).to.deep.equal({ valid: false, reason });
    };

    it('should accept a transfer between two users and from or to the void', async () => {
      expect(await verify(request())).to.deep.equal({ valid: true });
      expect(await verify(request({ fromId: undefined }))).to.deep.equal({ valid: true });
      expect(await verify(request({ toId: undefined }))).to.deep.equal({ valid: true });
    });

    it('should reject a transfer without sender and receiver', async () => {
      await expectReason(request({ fromId: undefined, toId: undefined }), 'MISSING_PARTY');
    });

    it('should reject a transfer from a user to that same user', async () => {
      await expectReason(request({ toId: ctx.users[0].id }), 'SAME_PARTY');
    });

    it('should reject an unknown user on either side', async () => {
      await expectReason(request({ toId: 999999 }), 'USER_NOT_FOUND');
      await expectReason(request({ fromId: 999999 }), 'USER_NOT_FOUND');
    });

    it('should reject a deleted user', async () => {
      const deleted = await User.save({ firstName: 'Deleted', type: ctx.users[0].type, active: false, deleted: true });
      await expectReason(request({ toId: deleted.id }), 'USER_NOT_FOUND');
    });

    it('should reject point of sale and integration users on either side', async () => {
      for (const type of [UserType.POINT_OF_SALE, UserType.INTEGRATION]) {
        const user = await User.save({ firstName: `Transfer ${type}`, type, active: true });
        await expectReason(request({ toId: user.id }), 'USER_TYPE_NOT_ALLOWED');
        await expectReason(request({ fromId: user.id }), 'USER_TYPE_NOT_ALLOWED');
      }
    });

    it('should reject an amount that is not positive', async () => {
      for (const amount of [0, -100, 1.5]) {
        await expectReason(request({ amount: { ...request().amount, amount } }), 'INVALID_AMOUNT');
      }
    });

    it('should reject a missing or blank description', async () => {
      for (const description of [undefined, '', '   ']) {
        await expectReason(request({ description }), 'DESCRIPTION_REQUIRED');
      }
    });

    it('should reject a description longer than the column after trimming', async () => {
      const max = 'a'.repeat(TRANSFER_DESCRIPTION_MAX_LENGTH);
      expect(await verify(request({ description: ` ${max} ` }))).to.deep.equal({ valid: true });
      await expectReason(request({ description: `${max}a` }), 'DESCRIPTION_TOO_LONG');
    });

    it('should reject a deleted VAT group', async () => {
      const vat = await VatGroup.save({ name: 'Deleted VAT', percentage: 9, deleted: true, hidden: false });
      await expectReason(request({ vatId: vat.id }), 'VAT_GROUP_NOT_FOUND');
      await expect(new TransferService().createTransfer(request({ vatId: vat.id })))
        .to.eventually.be.rejectedWith('does not exist or is deleted');
    });

    it('should reject an invalid or future creation date', async () => {
      const future = new Date(Date.now() + 60 * 60 * 1000).toISOString();
      for (const createdAt of ['not a date', future]) {
        await expectReason(request({ createdAt }), 'INVALID_CREATED_AT');
      }
      const past = new Date(Date.now() - 60 * 60 * 1000).toISOString();
      expect(await verify(request({ createdAt: past }))).to.deep.equal({ valid: true });
    });
  });

  describe('postTransfer function: description', () => {
    it('should store the description trimmed', async () => {
      const transfer = await new TransferService().postTransfer({
        amount: { amount: 10, precision: dinero.defaultPrecision, currency: dinero.defaultCurrency },
        description: '  padded  ',
        fromId: ctx.users[0].id,
        toId: undefined,
      }, ctx.users[0]);
      expect(transfer.description).to.equal('padded');
    });
  });

  describe('createTransfer function: backdated', () => {
    it('should include a transfer backdated before the cached balance right away', async () => {
      const from = ctx.users[0];
      const to = ctx.users[1];
      await new BalanceService().updateBalances({ ids: [from.id, to.id] });
      const before = await Promise.all([from.id, to.id].map((id) => new BalanceService().getBalance(id)));

      await new TransferService().createTransfer({
        amount: { amount: 123, precision: dinero.defaultPrecision, currency: dinero.defaultCurrency },
        description: 'backdated',
        fromId: from.id,
        toId: to.id,
        createdAt: new Date('2000-01-01T00:00:00Z').toISOString(),
      });

      const [fromAfter, toAfter] = await Promise.all([from.id, to.id].map((id) => new BalanceService().getBalance(id)));
      expect(fromAfter.amount.amount).to.equal(before[0].amount.amount - 123);
      expect(toAfter.amount.amount).to.equal(before[1].amount.amount + 123);
    });
  });

  describe('createTransfer function', () => {
    it('should be able to create a new transfer', async () => {
      const req: TransferRequest = {
        amount: {
          amount: 10,
          precision: dinero.defaultPrecision,
          currency: dinero.defaultCurrency,
        },
        description: 'cool',
        fromId: ctx.users[0].id,
        toId: undefined,
        vatId: ctx.vatGroups[0].id,
      };
      const resPost = await new TransferService().createTransfer(req);
      expect(resPost).to.not.be.null;

      const [transfers] = await new TransferService().getTransfers();
      const records = transfers.map((t) => TransferService.asTransferResponse(t));
      const lastEntry = records.reduce((prev, curr) => (prev.id < curr.id ? curr : prev));
      expect(lastEntry.amountInclVat.amount).to.equal(req.amount.amount);
      expect(lastEntry.amountInclVat.currency).to.equal(req.amount.currency);
      expect(lastEntry.amountInclVat.precision).to.equal(req.amount.precision);
      expect(lastEntry.description).to.equal(req.description);
      expect(lastEntry.from.id).to.equal(req.fromId);
      expect(lastEntry.to).to.be.undefined;
      expect(lastEntry.vat.id).to.equal(req.vatId);
    });
  });
  describe('deleteTransfer function', () => {
    const amount = (value: number) => ({
      amount: value, precision: dinero.defaultPrecision, currency: dinero.defaultCurrency,
    });

    it('should keep the transfer and post the opposite one', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (from: User, to: User) => {
        const vat = ctx.vatGroups.find((v) => !v.deleted);
        const transfer = await new TransferService().createTransfer({
          amount: amount(250), description: 'typed by an admin', fromId: from.id, toId: to.id, vatId: vat.id,
        });

        const { id } = await new TransferService().deleteTransfer(transfer.id, ctx.users[0]);

        const [[original]] = await new TransferService().getTransfers({ id: transfer.id });
        expect(original.from.id).to.equal(from.id);
        expect(original.to.id).to.equal(to.id);
        expect(original.amountInclVat.getAmount()).to.equal(250);

        const [[reversal]] = await new TransferService().getTransfers({ id });
        expect(reversal.from.id).to.equal(to.id);
        expect(reversal.to.id).to.equal(from.id);
        expect(reversal.amountInclVat.getAmount()).to.equal(250);
        expect(reversal.vat.id).to.equal(vat.id);
        expect(reversal.description).to.equal(`Reversal of transfer ${transfer.id}`);

        expect(TransferService.asTransferResponse(original)).to.include({ reversesId: null, reversedById: id });
        expect(TransferService.asTransferResponse(reversal)).to.include({ reversesId: transfer.id, reversedById: null });

        const entry = await AuditLogEntry.findOneOrFail({
          where: { action: AuditAction.TRANSFER_DELETE, entityId: String(transfer.id) },
        });
        expect(entry.changes.reversedById).to.equal(id);
      });
    });

    it('should restore the balance without changing earlier balances', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const lastWeek = new Date(Date.now() - 7 * 86400000);
        const yesterday = new Date(Date.now() - 86400000);
        const transfer = await new TransferService().createTransfer({
          amount: amount(1000), description: 'correction', fromId: 0, toId: user.id, createdAt: lastWeek.toISOString(),
        });
        const balanceOf = async (date?: Date) => (await new BalanceService().getBalance(user.id, date)).amount.amount;
        await new BalanceService().updateBalances({ ids: [user.id] });
        expect(await balanceOf()).to.equal(1000);

        await new TransferService().deleteTransfer(transfer.id, ctx.users[0]);

        expect(await balanceOf()).to.equal(0);
        expect(await balanceOf(yesterday)).to.equal(1000);
      });
    });

    it('should drop the cached balance of both users', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (from: User, to: User) => {
        const transfer = await new TransferService().createTransfer({
          amount: amount(250), description: 'correction', fromId: from.id, toId: to.id,
        });
        const ids = [from.id, to.id];
        await new BalanceService().updateBalances({ ids });
        const cached = () => Balance.count({ where: { userId: In(ids) } });
        expect(await cached()).to.equal(2);

        await new TransferService().deleteTransfer(transfer.id, ctx.users[0]);

        expect(await cached()).to.equal(0);
        const [balances] = await new BalanceService().getBalances({ ids });
        expect(balances.map((b) => b.amount.amount)).to.deep.equal([0, 0]);
      });
    });

    it('should not reverse a transfer twice, or reverse a reversal', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const service = new TransferService();
        const transfer = await service.createTransfer({
          amount: amount(100), description: 'correction', fromId: 0, toId: user.id,
        });
        const reversal = await service.deleteTransfer(transfer.id, ctx.users[0]);
        const count = await Transfer.count();

        await expect(service.deleteTransfer(transfer.id, ctx.users[0]))
          .to.be.rejected.and.eventually.have.property('code', 'TRANSFER_ALREADY_REVERSED');
        await expect(service.deleteTransfer(reversal.id, ctx.users[0]))
          .to.be.rejected.and.eventually.have.property('code', 'TRANSFER_IS_REVERSAL');
        expect(await Transfer.count()).to.equal(count);
      });
    });

    it('should reverse a transfer once when two requests come in at the same time', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const transfer = await new TransferService().createTransfer({
          amount: amount(100), description: 'correction', fromId: 0, toId: user.id,
        });

        const results = await Promise.allSettled([1, 2].map(() => (
          new TransferService().deleteTransfer(transfer.id, ctx.users[0]))));

        const failures = results.filter((r): r is PromiseRejectedResult => r.status === 'rejected');
        expect(failures.map((r) => r.reason.code)).to.deep.equal(['TRANSFER_ALREADY_REVERSED']);
        expect(await Transfer.count({ where: { reversesId: transfer.id } })).to.equal(1);
      });
    });

    it('should not reverse a transfer of a deleted user', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const transfer = await new TransferService().createTransfer({
          amount: amount(100), description: 'correction', fromId: 0, toId: user.id,
        });
        await User.update(user.id, { deleted: true });

        await expect(new TransferService().deleteTransfer(transfer.id, ctx.users[0]))
          .to.be.rejected.and.eventually.have.property('code', 'USER_DELETED');
        expect(await Transfer.count({ where: { reversesId: transfer.id } })).to.equal(0);
      });
    });

    it('should serialise a reversal against deleting the user so a deleted user keeps a zero balance', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const service = new TransferService();
        const credit = await service.createTransfer({
          amount: amount(100), description: 'credit', fromId: 0, toId: user.id,
        });
        await service.createTransfer({
          amount: amount(100), description: 'debit', fromId: user.id, toId: 0,
        });

        const results = await Promise.allSettled([
          service.deleteTransfer(credit.id, ctx.users[0]),
          new UserService().deleteUser(user.id, ctx.users[0]),
        ]);

        const fulfilled = results.filter((r) => r.status === 'fulfilled');
        const rejected = results.filter((r) => r.status === 'rejected');
        expect(fulfilled).to.have.length(1);
        expect(rejected).to.have.length(1);

        const storedUser = await User.findOneByOrFail({ id: user.id });
        const balance = (await new BalanceService().getBalance(user.id)).amount.amount;
        if (storedUser.deleted) {
          expect(balance).to.equal(0);
        } else {
          expect(balance).to.equal(-100);
        }
      });
    });

    it('should skip loading reversals when getTransfers matches nothing', async () => {
      const findSpy = sinon.spy(AppDataSource.manager, 'find');
      try {
        const [transfers, count] = await new TransferService().getTransfers({ id: 999999999 });
        expect(transfers).to.deep.equal([]);
        expect(count).to.equal(0);
        expect(findSpy).to.have.been.calledOnce;
      } finally {
        findSpy.restore();
      }
    });

    it('should count reversals in their own categories', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const service = new TransferService();
        const credit = await service.createTransfer({
          amount: amount(500), description: 'credit', fromId: 0, toId: user.id,
        });
        const debit = await service.createTransfer({
          amount: amount(200), description: 'debit', fromId: user.id, toId: 0,
        });
        await service.deleteTransfer(credit.id, ctx.users[0]);
        await service.deleteTransfer(debit.id, ctx.users[0]);

        const incoming = await service.getTransferSummary({ toId: user.id });
        expect(incoming.manualCreations.total.getAmount()).to.equal(500);
        expect(incoming.reversalCreations.total.getAmount()).to.equal(200);
        const outgoing = await service.getTransferSummary({ fromId: user.id });
        expect(outgoing.manualDeletions.total.getAmount()).to.equal(200);
        expect(outgoing.reversalDeletions.total.getAmount()).to.equal(500);
      });
    });

    it('should keep an internal transfer and its reversal out of the manual and reversal categories', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (from: User, to: User) => {
        const service = new TransferService();
        const categories = [
          TransferCategory.MANUAL_CREATION,
          TransferCategory.MANUAL_DELETION,
          TransferCategory.REVERSAL_CREATION,
          TransferCategory.REVERSAL_DELETION,
        ];
        const before = await Promise.all(categories.map((category) => service.getTransferAggregate({ category })));

        const transfer = await service.createTransfer({
          amount: amount(250), description: 'correction', fromId: from.id, toId: to.id,
        });
        const reversal = await service.deleteTransfer(transfer.id, ctx.users[0]);
        expect(reversal.fromId).to.equal(to.id);
        expect(reversal.toId).to.equal(from.id);
        expect(reversal.reversesId).to.equal(transfer.id);

        const after = await Promise.all(categories.map((category) => service.getTransferAggregate({ category })));
        expect(after.map((aggregate) => aggregate.count)).to.deep.equal(before.map((aggregate) => aggregate.count));
        expect(after.map((aggregate) => aggregate.total.getAmount()))
          .to.deep.equal(before.map((aggregate) => aggregate.total.getAmount()));
      });
    });

    it('should throw error when trying to delete a transfer with invoice relation', async () => {
      const transfer = ctx.transfers.find((t) => t.invoice != null);
      expect(transfer).to.not.be.undefined;

      const transferCount = await Transfer.count();
      try {
        await new TransferService().deleteTransfer(transfer.id, ctx.users[0]);
        expect.fail('Should have thrown an error');
      } catch (error) {
        expect(error.message).to.equal('Cannot delete transfer because it is referenced by another entity.');
      }

      expect(await Transfer.count()).to.equal(transferCount);
      expect(await Transfer.findOne({ where: { id: transfer.id } })).to.not.be.null;
    });

    it('should throw error when trying to delete a transfer with payoutRequest relation', async () => {
      const transfer = ctx.transfers.find((t) => t.payoutRequest != null);
      expect(transfer).to.not.be.undefined;

      const transferCount = await Transfer.count();
      try {
        await new TransferService().deleteTransfer(transfer.id, ctx.users[0]);
        expect.fail('Should have thrown an error');
      } catch (error) {
        expect(error.message).to.equal('Cannot delete transfer because it is referenced by another entity.');
      }

      expect(await Transfer.count()).to.equal(transferCount);
      expect(await Transfer.findOne({ where: { id: transfer.id } })).to.not.be.null;
    });

    it('should throw error when trying to delete a transfer with sellerPayout relation', async () => {
      const sellerPayoutTransfer = ctx.sellerPayouts[0].transfer;
      expect(sellerPayoutTransfer).to.not.be.undefined;

      const transferCount = await Transfer.count();
      try {
        await new TransferService().deleteTransfer(sellerPayoutTransfer.id, ctx.users[0]);
        expect.fail('Should have thrown an error');
      } catch (error) {
        expect(error.message).to.equal('Cannot delete transfer because it is referenced by another entity.');
      }

      expect(await Transfer.count()).to.equal(transferCount);
      expect(await Transfer.findOne({ where: { id: sellerPayoutTransfer.id } })).to.not.be.null;
    });

    it('should throw error when trying to delete a transfer with deposit relation', async () => {
      const transfer = ctx.transfers.find((t) => t.deposit != null);
      expect(transfer).to.not.be.undefined;

      const transferCount = await Transfer.count();
      try {
        await new TransferService().deleteTransfer(transfer.id, ctx.users[0]);
        expect.fail('Should have thrown an error');
      } catch (error) {
        expect(error.message).to.equal('Cannot delete transfer because it is referenced by another entity.');
      }

      expect(await Transfer.count()).to.equal(transferCount);
      expect(await Transfer.findOne({ where: { id: transfer.id } })).to.not.be.null;
    });

    it('should throw error when trying to delete a transfer with fine relation', async () => {
      const transfer = ctx.transfers.find((t) => t.fine != null);
      expect(transfer).to.not.be.undefined;

      const transferCount = await Transfer.count();
      try {
        await new TransferService().deleteTransfer(transfer.id, ctx.users[0]);
        expect.fail('Should have thrown an error');
      } catch (error) {
        expect(error.message).to.equal('Cannot delete transfer because it is referenced by another entity.');
      }

      expect(await Transfer.count()).to.equal(transferCount);
      expect(await Transfer.findOne({ where: { id: transfer.id } })).to.not.be.null;
    });

    it('should throw error when trying to delete a non-existent transfer', async () => {
      const maxId = ctx.transfers.reduce((max, t) => Math.max(max, t.id), 0);
      const nonExistentId = maxId + 100;

      try {
        await new TransferService().deleteTransfer(nonExistentId, ctx.users[0]);
        expect.fail('Should have thrown an error');
      } catch (error) {
        expect(error.message).to.equal('Transfer not found');
      }
    });
  });

  describe('getTransferAggregate function', async () => {
    let creditInvoiceTransfer: Transfer;
    let originalInvoiceTransfer: Transfer;

    beforeAll(async () => {
      const user = ctx.users[0];

      originalInvoiceTransfer = await Transfer.save(Object.assign(new Transfer(), {
        to: user,
        amountInclVat: DineroTransformer.Instance.from(1000),
        description: 'Invoice transfer for aggregate test',
      }));

      creditInvoiceTransfer = await Transfer.save(Object.assign(new Transfer(), {
        from: user,
        amountInclVat: DineroTransformer.Instance.from(1000),
        description: 'Credit invoice transfer for aggregate test',
      }));

      const invoice = Object.assign(new Invoice(), {
        to: user,
        addressee: user.firstName,
        reference: 'SVC-AGG-CREDIT-001',
        city: 'Eindhoven',
        country: 'Netherlands',
        postalCode: '5612 AE',
        street: 'Test Street 1',
        description: 'Aggregate test credited invoice',
        transfer: originalInvoiceTransfer,
        creditTransfer: creditInvoiceTransfer,
        date: new Date(),
        subTransactionRows: [],
        invoiceStatus: [],
      });
      const savedInvoice = await Invoice.save(invoice);
      originalInvoiceTransfer.invoice = savedInvoice;
      await Transfer.save(originalInvoiceTransfer);
    });

    it('should return the total and count for all transfers', async () => {
      const allTransfers = await Transfer.find();
      const result = await new TransferService().getTransferAggregate();
      expect(result.count).to.equal(allTransfers.length);
      const expectedTotal = allTransfers.reduce((sum, t) => sum + t.amountInclVat.getAmount(), 0);
      expect(result.total.getAmount()).to.equal(expectedTotal);
    });

    it('should return all invoice transfers for the INVOICE category', async () => {
      const invoiceTransfers = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.invoice', 'invoice')
        .getMany();

      const result = await new TransferService().getTransferAggregate({ category: TransferCategory.INVOICE });
      expect(result.count).to.equal(invoiceTransfers.length);
      expect(result.total.getAmount()).to.equal(
        invoiceTransfers.reduce((sum, t) => sum + t.amountInclVat.getAmount(), 0),
      );
    });

    it('should return only credit invoice transfers for the CREDIT_INVOICE category', async () => {
      const creditTransfers = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.creditInvoice', 'creditInvoice')
        .getMany();

      const result = await new TransferService().getTransferAggregate({ category: TransferCategory.CREDIT_INVOICE });
      expect(result.count).to.equal(creditTransfers.length);
      expect(result.count).to.be.greaterThan(0);
      expect(result.total.getAmount()).to.equal(
        creditTransfers.reduce((sum, t) => sum + t.amountInclVat.getAmount(), 0),
      );
    });

    it('should not count the credited invoice original transfer under CREDIT_INVOICE', async () => {
      const creditInvoiceIds = (await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.creditInvoice', 'creditInvoice')
        .select('transfer.id')
        .getMany()).map((t) => t.id);

      // The credit transfer itself should be listed; the original invoice transfer should not
      expect(creditInvoiceIds).to.include(creditInvoiceTransfer.id);
      expect(creditInvoiceIds).to.not.include(originalInvoiceTransfer.id);
    });

    it('should return all transfers with null fromId for the MANUAL_CREATION category', async () => {
      const manualCreations = await Transfer.createQueryBuilder('transfer')
        .leftJoin('transfer.deposit', 'deposit')
        .leftJoin('transfer.payoutRequest', 'payoutRequest')
        .leftJoin('transfer.sellerPayout', 'sellerPayout')
        .leftJoin('transfer.invoice', 'invoice')
        .leftJoin('transfer.creditInvoice', 'creditInvoice')
        .leftJoin('transfer.fine', 'fine')
        .leftJoin('transfer.waivedFines', 'waivedFines')
        .leftJoin('transfer.writeOff', 'writeOff')
        .leftJoin('transfer.inactiveAdministrativeCost', 'inactiveAdministrativeCost')
        .where('deposit.id IS NULL')
        .andWhere('payoutRequest.id IS NULL')
        .andWhere('sellerPayout.id IS NULL')
        .andWhere('invoice.id IS NULL')
        .andWhere('creditInvoice.id IS NULL')
        .andWhere('fine.id IS NULL')
        .andWhere('waivedFines.id IS NULL')
        .andWhere('writeOff.id IS NULL')
        .andWhere('inactiveAdministrativeCost.id IS NULL')
        .andWhere('transfer.reversesId IS NULL')
        .andWhere('transfer.fromId IS NULL')
        .getMany();

      const result = await new TransferService().getTransferAggregate({ category: TransferCategory.MANUAL_CREATION });
      expect(result.count).to.equal(manualCreations.length);
      expect(result.count).to.be.greaterThan(0);
      expect(result.total.getAmount()).to.equal(
        manualCreations.reduce((sum, t) => sum + t.amountInclVat.getAmount(), 0),
      );
    });

    it('should return all transfers with null toId for the MANUAL_DELETION category', async () => {
      const manualDeletions = await Transfer.createQueryBuilder('transfer')
        .leftJoin('transfer.deposit', 'deposit')
        .leftJoin('transfer.payoutRequest', 'payoutRequest')
        .leftJoin('transfer.sellerPayout', 'sellerPayout')
        .leftJoin('transfer.invoice', 'invoice')
        .leftJoin('transfer.creditInvoice', 'creditInvoice')
        .leftJoin('transfer.fine', 'fine')
        .leftJoin('transfer.waivedFines', 'waivedFines')
        .leftJoin('transfer.writeOff', 'writeOff')
        .leftJoin('transfer.inactiveAdministrativeCost', 'inactiveAdministrativeCost')
        .where('deposit.id IS NULL')
        .andWhere('payoutRequest.id IS NULL')
        .andWhere('sellerPayout.id IS NULL')
        .andWhere('invoice.id IS NULL')
        .andWhere('creditInvoice.id IS NULL')
        .andWhere('fine.id IS NULL')
        .andWhere('waivedFines.id IS NULL')
        .andWhere('writeOff.id IS NULL')
        .andWhere('inactiveAdministrativeCost.id IS NULL')
        .andWhere('transfer.reversesId IS NULL')
        .andWhere('transfer.toId IS NULL')
        .getMany();

      const result = await new TransferService().getTransferAggregate({ category: TransferCategory.MANUAL_DELETION });
      expect(result.count).to.equal(manualDeletions.length);
      expect(result.count).to.be.greaterThan(0);
      expect(result.total.getAmount()).to.equal(
        manualDeletions.reduce((sum, t) => sum + t.amountInclVat.getAmount(), 0),
      );
    });
  });

  describe('getTransferSummary function', async () => {
    it('should contain all expected category keys', async () => {
      const summary = await new TransferService().getTransferSummary();
      expect(summary).to.have.all.keys([
        'total', 'deposits', 'payoutRequests', 'sellerPayouts',
        'invoices', 'creditInvoices', 'fines', 'waivedFines',
        'writeOffs', 'inactiveAdministrativeCosts', 'terminalPayments', 'paymentRequests', 'externalPaymentRequests',
        'manualCreations', 'manualDeletions',
        'reversalCreations', 'reversalDeletions',
      ]);
    });

    it('should match the unfiltered aggregate for the overall total', async () => {
      const [aggregate, summary] = await Promise.all([
        new TransferService().getTransferAggregate(),
        new TransferService().getTransferSummary(),
      ]);
      expect(summary.total.count).to.equal(aggregate.count);
      expect(summary.total.total.getAmount()).to.equal(aggregate.total.getAmount());
    });

    it('should match per-category aggregates for invoices and creditInvoices', async () => {
      const [invoiceAggregate, creditInvoiceAggregate, summary] = await Promise.all([
        new TransferService().getTransferAggregate({ category: TransferCategory.INVOICE }),
        new TransferService().getTransferAggregate({ category: TransferCategory.CREDIT_INVOICE }),
        new TransferService().getTransferSummary(),
      ]);
      expect(summary.invoices.count).to.equal(invoiceAggregate.count);
      expect(summary.invoices.total.getAmount()).to.equal(invoiceAggregate.total.getAmount());
      expect(summary.creditInvoices.count).to.equal(creditInvoiceAggregate.count);
      expect(summary.creditInvoices.total.getAmount()).to.equal(creditInvoiceAggregate.total.getAmount());
    });

    it('should apply filters across all categories', async () => {
      const user = ctx.users[0];
      const [aggregate, summary] = await Promise.all([
        new TransferService().getTransferAggregate({ fromId: user.id }),
        new TransferService().getTransferSummary({ fromId: user.id }),
      ]);
      expect(summary.total.count).to.equal(aggregate.count);
      expect(summary.total.total.getAmount()).to.equal(aggregate.total.getAmount());
    });
  });

  describe('invalidateBalanceCaches function', async () => {
    let clearStub: sinon.SinonStub;

    beforeEach(() => {
      // Stub the prototype method directly and make it return a resolved promise.
      // A static import is required: under nodenext the dynamic import() is kept
      // as a real import, which vitest evaluates in a separate module instance
      // from the require() graph the compiled service runs on, so stubbing the
      // dynamically imported class would never intercept production calls.
      clearStub = sinon.stub(BalanceService.prototype, 'clearBalanceCache').resolves();
    });

    afterEach(() => {
      sinon.restore();
    });

    it('should invalidate balance caches for both from and to users', async () => {
      const transfer = await Transfer.save({
        from: ctx.users[0],
        to: ctx.users[1],
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer for deletion',
        version: 1,
      } as Transfer);

      await new TransferService().invalidateBalanceCaches(transfer as Transfer);

      expect(clearStub).to.have.been.calledOnce;
      const calledWith = clearStub.getCall(0).args[0];
      expect(calledWith).to.include(transfer.from.id);
      expect(calledWith).to.include(transfer.to.id);
    });

    it('should invalidate balance cache for only to user if from is null', async () => {
      const user = ctx.users[0];
      const transfer = new Transfer();
      transfer.from = null;
      transfer.to = user;

      await new TransferService().invalidateBalanceCaches(transfer);

      expect(clearStub).to.have.been.calledOnce;
      const calledWith = clearStub.getCall(0).args[0];
      expect(calledWith).to.include(user.id);
    });

    it('should invalidate balance cache for only from user if to is null', async () => {
      const user = ctx.users[1];
      const transfer = new Transfer();
      transfer.from = user;
      transfer.to = null;

      await new TransferService().invalidateBalanceCaches(transfer);

      expect(clearStub).to.have.been.calledOnce;
      const calledWith = clearStub.getCall(0).args[0];
      expect(calledWith).to.include(user.id);
    });

    it('should do nothing if both from and to are null', async () => {
      const transfer = new Transfer();
      transfer.from = null as any;
      transfer.to = null as any;

      await new TransferService().invalidateBalanceCaches(transfer);

      expect(clearStub).to.not.have.been.called;
    });
  });

  describe('transfer links to what they pay for', async () => {
    let terminalPayment: TerminalPayment;

    beforeAll(async () => {
      const { terminalPayments } = await new TerminalPaymentSeeder()
        .seed(ctx.users.slice(0, 1), ctx.pointOfSaleRevisions, []);
      const tp = terminalPayments.find((t) => t.getState() === TerminalPaymentState.PROCESSING)!;
      tp.stripePaymentIntent.terminalPayment = tp;
      // Handling the payment builds a Stripe client but never calls Stripe, so this needs no STRIPE_PRIVATE_KEY.
      const stripe = stubStripeClient();
      try {
        terminalPayment = await new TerminalPaymentService().handleTerminalPaymentSuccess(tp.stripePaymentIntent);
      } finally {
        stripe.factory.restore();
      }
    });

    it('getTransfers returns creditInvoice for an invoice reversal', async () => {
      const invoice = await Invoice.findOne({
        where: { creditTransfer: IsNull() },
        relations: { to: true, transfer: true, invoiceStatus: true, pdfs: true },
      });
      if (!invoice || InvoiceService.isState(invoice, InvoiceState.DELETED)) throw new Error('no usable invoice');
      await InvoicePdf.save(Object.assign(new InvoicePdf(), {
        downloadName: 'embedded-invoice.pdf',
        location: 'embedded-invoice.pdf',
        createdBy: invoice.to,
        hash: 'issued',
        invoice,
        documentVersion: invoice.version,
      }));
      const deleted = await AppDataSource.manager.transaction(async (manager) => {
        return new InvoiceService(manager).deleteInvoice(invoice.id, invoice.to);
      });

      const [entities] = await new TransferService().getTransfers({}, {}, invoice.to);
      const records = entities.map((t) => TransferService.asTransferResponse(t));
      const reversal = records.find((r) => r.id === deleted!.creditTransfer.id)!;
      expect(reversal.creditInvoice!.id).to.equal(invoice.id);
      expect(reversal.creditInvoice!.to.id).to.equal(invoice.to.id);
      expect(reversal.creditInvoice!.pdf).to.equal('embedded-invoice.pdf');
      expect(reversal.creditInvoice!.creditTransfer!.id).to.equal(deleted!.creditTransfer.id);
      expect(reversal.creditInvoice!.currentState.createdAt).to.be.a('string');
      expect(reversal.creditInvoice!.history.map((status) => status.state)).to.include('DELETED');
      const original = records.find((r) => r.id === invoice.transfer.id)!;
      expect(original.creditInvoice).to.be.null;
      expect(original.invoice!.to.id).to.equal(invoice.to.id);
      expect(original.invoice!.pdf).to.equal('embedded-invoice.pdf');
      expect(original.invoice!.creditTransfer!.id).to.equal(deleted!.creditTransfer.id);
    });

    it('getTransfers returns the terminal payment and its transaction', async () => {
      const [entities] = await new TransferService().getTransfers({ id: terminalPayment.transfer!.id });
      const records = entities.map((t) => TransferService.asTransferResponse(t));
      expect(records).to.have.length(1);
      expect(records[0].terminalPayment!.id).to.equal(terminalPayment.id);
      expect(records[0].terminalPayment!.transactionId).to.equal(terminalPayment.finalTransaction!.id);
      expect(records[0].creditInvoice).to.be.null;
    });

    it('manual creation aggregate excludes terminal credits', async () => {
      const { toId, createdAt } = terminalPayment.transfer!;
      const filters = { toId, fromDate: new Date(createdAt.getTime() - 1000) };
      const manual = await new TransferService().getTransferAggregate({
        ...filters, category: TransferCategory.MANUAL_CREATION,
      });
      const terminal = await new TransferService().getTransferAggregate({
        ...filters, category: TransferCategory.TERMINAL_PAYMENT,
      });
      expect(manual.count).to.equal(0);
      expect(terminal.count).to.equal(1);
      const summary = await new TransferService().getTransferSummary(filters);
      expect(summary.terminalPayments.count).to.equal(terminal.count);
      const { total, ...categories } = summary;
      expect(Object.values(categories).reduce((sum, item) => sum + item.count, 0)).to.equal(total.count);
      expect(Object.values(categories).reduce((sum, item) => sum + item.total.getAmount(), 0)).to.equal(total.total.getAmount());
    });

    it('preserves the credit and terminal payment on attempted manual deletion', async () => {
      const transferId = terminalPayment.transfer!.id;
      await expect(new TransferService().deleteTransfer(transferId, ctx.users[0])).to.be.rejectedWith('referenced by another entity');
      const saved = await TerminalPayment.findOneByOrFail({ id: terminalPayment.id });
      expect(saved.transfer!.id).to.equal(transferId);
    });

    it('getTransfers returns the payment request of its credit', async () => {
      const member = ctx.users[0];
      const request = await new PaymentRequestService().createPaymentRequest({
        for: member,
        createdBy: member,
        amount: DineroTransformer.Instance.from(1234),
        expiresAt: new Date(Date.now() + 86400000),
      });
      await AppDataSource.manager.transaction(
        (manager) => new PaymentRequestService(manager).markFulfilledExternally(request, 'Bank transfer', member),
      );
      const credit = await Transfer.findOneByOrFail({ paymentRequest: { id: request.id } });

      const [entities] = await new TransferService().getTransfers({ id: credit.id });
      const records = entities.map((t) => TransferService.asTransferResponse(t));
      expect(records).to.have.length(1);
      expect(records[0].paymentRequest!.uuid).to.equal(request.id);
      expect(records[0].fulfilledExternally).to.be.true;

      const filters = { toId: member.id, fromDate: new Date(credit.createdAt.getTime() - 1000) };
      const manual = await new TransferService().getTransferAggregate({
        ...filters, category: TransferCategory.MANUAL_CREATION,
      });
      const linked = await new TransferService().getTransferAggregate({
        ...filters, category: TransferCategory.EXTERNAL_PAYMENT_REQUEST,
      });
      expect(manual.count).to.equal(0);
      expect(linked.count).to.equal(1);

      // An older request can also have a credit from a later Stripe payment.
      const stripeCredit = await new TransferService().createTransfer({
        amount: { amount: 500, precision: 2, currency: 'EUR' },
        toId: member.id,
        fromId: undefined,
        description: 'pi_test_late',
      }, { paymentRequest: request });
      const idsOf = async (category: TransferCategory | TransferCategory[]) => (
        await new TransferService().getTransfers({ ...filters, category })
      )[0].map((t) => t.id);
      expect(await idsOf(TransferCategory.EXTERNAL_PAYMENT_REQUEST)).to.deep.equal([credit.id]);
      expect(await idsOf(TransferCategory.PAYMENT_REQUEST)).to.deep.equal([stripeCredit.id]);
      expect(await idsOf([TransferCategory.PAYMENT_REQUEST, TransferCategory.EXTERNAL_PAYMENT_REQUEST]))
        .to.have.members([credit.id, stripeCredit.id]);

      const summary = await new TransferService().getTransferSummary(filters);
      expect(summary.externalPaymentRequests.count).to.equal(1);
      expect(summary.externalPaymentRequests.total.getAmount()).to.equal(1234);
      expect(summary.paymentRequests.count).to.equal(1);
      expect(summary.paymentRequests.total.getAmount()).to.equal(500);
      const { total, ...categories } = summary;
      expect(Object.values(categories).reduce((sum, item) => sum + item.count, 0)).to.equal(total.count);
      expect(Object.values(categories).reduce((sum, item) => sum + item.total.getAmount(), 0)).to.equal(total.total.getAmount());

      await expect(new TransferService().deleteTransfer(credit.id, ctx.users[0])).to.be.rejectedWith('referenced by another entity');
      expect(await Transfer.countBy({ id: credit.id, paymentRequest: { id: request.id } })).to.equal(1);
    });
  });
});
