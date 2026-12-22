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

import { DataSource, In } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { json } from 'body-parser';
import chai, { expect } from 'chai';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';
import User, { UserType } from '../../../src/entity/user/user';
import Invoice from '../../../src/entity/invoices/invoice';
import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import Swagger from '../../../src/start/swagger';
import {
  BaseInvoiceResponse,
  InvoiceResponse,
} from '../../../src/controller/response/invoice-response';
import InvoiceService, { InvoiceFilterParameters } from '../../../src/service/invoice-service';
import { CreateInvoiceParams, UpdateInvoiceParams } from '../../../src/controller/request/invoice-request';
import TransactionService from '../../../src/service/transaction-service';
import BalanceService from '../../../src/service/balance-service';
import { createTransactionRequest, createTransactions, requestToTransaction } from '../../helpers/transaction-factory';
import { inUserContext, ORGAN_USER, UserFactory } from '../../helpers/user-factory';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import InvoiceStatus, { InvoiceState } from '../../../src/entity/invoices/invoice-status';
import Transaction from '../../../src/entity/transactions/transaction';
import InvoiceUser from '../../../src/entity/user/invoice-user';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { createInvoiceWithTransfers, markTransactionPaidByTerminal } from '../../helpers/invoice-helpers';
import { InvoiceSeeder, TransactionSeeder, UserSeeder } from '../../seed';
import Transfer from '../../../src/entity/transactions/transfer';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import ProductRevision from '../../../src/entity/product/product-revision';
import { InvalidInputError, InvalidStateTransitionError } from '../../../src/errors';
import { toMySQLString } from '../../../src/helpers/timestamps';
import { getLatestStatus } from '../../../src/helpers/latest-status';

chai.use(deepEqualInAnyOrder);

function keyMapping(invoice: BaseInvoiceResponse | Invoice) {
  return {
    id: invoice.id,
    toId: invoice.to.id,
  };
}

export type T = InvoiceResponse | BaseInvoiceResponse | Invoice;

function returnsAll(response: T[], superset: Invoice[], mapping: any) {
  expect(response.map(mapping)).to.deep.equalInAnyOrder(superset.map(mapping));
}

/** The billed product revision and amount of each row or deleted invoice entry. */
function entriesOf(rows: Array<{ product: ProductRevision; amount: number }>) {
  return rows.map((row) => ({ productId: row.product.productId, revision: row.product.revision, amount: row.amount }));
}

describe('InvoiceService', () => {
  let ctx: {
    connection: DataSource;
    app: Application;
    specification: SwaggerSpecification;
    users: User[];
    invoices: Invoice[];
  };

  beforeAll(async function test(): Promise<void> {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { transactions } = await new TransactionSeeder().seed(users);
    const { invoices } = await new InvoiceSeeder().seed(users, transactions);

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(json());

    // initialize context
    ctx = {
      connection,
      app,
      specification,
      users,
      invoices,
    };
  });

  // close database connection
  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getInvoices function', () => {
    it('should return all invoices with no input specification', async () => {
      const res = (await new InvoiceService().getInvoices());
      returnsAll(res, ctx.invoices, keyMapping);
    });
    it('should return all invoices and their entries if specified', async () => {
      const res: Invoice[] = (
        await new InvoiceService().getInvoices({ returnInvoiceEntries: true })
      );
      returnsAll(res, ctx.invoices, keyMapping);
    });
    it('should return a specific invoice if the ID is specified', async () => {
      const invoiceId = ctx.invoices[0].id;
      const res: Invoice[] = (
        await new InvoiceService().getInvoices({ invoiceId })
      );
      returnsAll(res, [ctx.invoices[0]], keyMapping);
    });
    it('should return invoices whose description contains the search term', async () => {
      const target = ctx.invoices[0];
      // Use a mid-string slice to ensure LIKE '%term%' (not just a prefix match)
      const start = Math.floor(target.description.length / 2);
      const substring = target.description.substring(start, start + 4);
      const res = await new InvoiceService().getInvoices({ description: substring });
      expect(res.length).to.be.greaterThan(0);
      res.forEach((inv) => {
        expect(inv.description.toLowerCase()).to.include(substring.toLowerCase());
      });
    });
    it('should return no invoices when the description does not match', async () => {
      const res = await new InvoiceService().getInvoices({ description: '__no_match_xyzzy__' });
      expect(res).to.be.empty;
    });

    describe('with search, date and ordering', () => {
      async function withTwoInvoices(
        first: Partial<Invoice>, second: Partial<Invoice>, test: (firstId: number, secondId: number) => Promise<void>,
      ) {
        await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
          const { id: firstId } = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const { id: secondId } = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await Invoice.update(firstId, first);
          await Invoice.update(secondId, second);
          await test(firstId, secondId);
        });
      }
      const idsOf = async (params: InvoiceFilterParameters) => (await new InvoiceService().getInvoices(params)).map((i) => i.id);

      it('should search in both the reference and the description', async () => {
        await withTwoInvoices(
          { reference: 'BAC-qzsearch-1', description: 'Drinks' },
          { reference: 'BAC-2', description: 'Borrel qzsearch' },
          async (firstId, secondId) => {
            expect(await idsOf({ search: 'qzsearch' })).to.have.members([firstId, secondId]);
            expect(await idsOf({ search: 'qzsearch-1' })).to.deep.equal([firstId]);
            expect(await idsOf({ search: 'Borrel qzsearch' })).to.deep.equal([secondId]);

            const [page, count] = await new InvoiceService().getPaginatedInvoices({ search: 'qzsearch' }, { take: 1, skip: 0 });
            expect(page).to.have.length(1);
            expect(count).to.equal(2);
          },
        );
      });

      it('should apply the other filters together with the search', async () => {
        await withTwoInvoices(
          { reference: 'qzfilter-1', description: 'Drinks' },
          { reference: 'BAC-2', description: 'Borrel qzfilter' },
          async (firstId, secondId) => {
            expect(await idsOf({ search: 'qzfilter', description: 'Drinks' })).to.deep.equal([firstId]);
            expect(await idsOf({ search: 'qzfilter', description: 'Borrel' })).to.deep.equal([secondId]);
            expect(await idsOf({ search: 'qzfilter', invoiceId: secondId })).to.deep.equal([secondId]);
            expect(await idsOf({ search: 'qzfilter', latestState: InvoiceState.CREATED })).to.have.members([firstId, secondId]);
            expect(await idsOf({ search: 'qzfilter', latestState: InvoiceState.PAID })).to.be.empty;
          },
        );
      });

      it('should match LIKE wildcards literally', async () => {
        await withTwoInvoices(
          { reference: 'qzwild_50%!', description: '' },
          { reference: 'qzwildA50BC', description: '' },
          async (firstId) => {
            expect(await idsOf({ search: 'qzwild_50%!' })).to.deep.equal([firstId]);
            expect(await idsOf({ search: 'qzwild_' })).to.deep.equal([firstId]);
          },
        );
      });

      it('should filter on the invoice date instead of the creation date', async () => {
        const fromDate = new Date('2001-02-01T00:00:00.000Z');
        const tillDate = new Date('2001-03-01T00:00:00.000Z');
        await withTwoInvoices({ date: fromDate }, { date: tillDate }, async (firstId) => {
          expect(await idsOf({ fromDate, tillDate })).to.deep.equal([firstId]);
        });
      });

      it('should order invoices with the same creation date by descending id', async () => {
        await withTwoInvoices({ reference: 'qzorder' }, { reference: 'qzorder' }, async (firstId, secondId) => {
          const [{ createdAt }] = await AppDataSource.query('SELECT createdAt FROM invoice WHERE id = ?', [firstId]);
          await AppDataSource.query('UPDATE invoice SET createdAt = ? WHERE id IN (?, ?)', [createdAt, firstId, secondId]);
          expect(await idsOf({ search: 'qzorder' })).to.deep.equal([secondId, firstId]);
        });
      });
    });
  });
  describe('getDefaultInvoiceParams function', () => {
    it('should return the default invoice parameters for an invoice user', async () => {
      const user = User.create({
        firstName: 'John',
        lastName: 'Doe',
        type: UserType.INVOICE,
      });
      await user.save();

      const invoiceUser = InvoiceUser.create({
        userId: user.id,
        street: 'Groene Loper 5',
        postalCode: '5612 AE',
        city: 'Eindhoven',
        country: 'Netherlands',
        automatic: true,
      });
      await invoiceUser.save();

      const defaults = await AppDataSource.manager.transaction(async (manager) => {
        return new InvoiceService(manager).getDefaultInvoiceParams(user.id);
      });

      expect(defaults).to.not.be.undefined;
      expect(defaults.addressee).to.eq('John Doe');
      expect(defaults.street).to.eq('Groene Loper 5');
      expect(defaults.postalCode).to.eq('5612 AE');
      expect(defaults.city).to.eq('Eindhoven');
      expect(defaults.country).to.eq('Netherlands');
    });

    it('should return the default invoice parameters for an organ user', async () => {
      const organ = User.create({
        firstName: 'BAC',
        lastName: '',
        type: UserType.ORGAN,
      });
      await organ.save();

      const invoiceUser = InvoiceUser.create({
        userId: organ.id,
        street: 'Groene Loper 5',
        postalCode: '5612 AE',
        city: 'Eindhoven',
        country: 'Netherlands',
        automatic: false,
      });
      await invoiceUser.save();

      const defaults = await AppDataSource.manager.transaction(async (manager) => {
        return new InvoiceService(manager).getDefaultInvoiceParams(organ.id);
      });

      expect(defaults).to.not.be.undefined;
      expect(defaults.addressee).to.eq('BAC');
      expect(defaults.street).to.eq('Groene Loper 5');
      expect(defaults.postalCode).to.eq('5612 AE');
      expect(defaults.city).to.eq('Eindhoven');
      expect(defaults.country).to.eq('Netherlands');
    });
  });
  describe('createTransfer function', () => {
    it('should return a correct Transfer', async () => {
      const toId = (await User.findOne({ where: {} })).id;
      const [transactions] = await new TransactionService().getTransactions({ fromId: toId });
      let value = 0;
      transactions.forEach((t) => {
        value += t.value.getAmount();
      });

      expect(transactions).to.not.be.empty;
      const transfer: Transfer = (
        await new InvoiceService().createTransfer(toId,
          await AppDataSource.manager.find(Transaction, { where: { id: In(transactions.map((t) => t.id)) } }),
          { amount: value, currency: 'EUR', precision: 2 }));
      expect(transfer.amountInclVat.getAmount()).to.be.equal(value);
      expect(transfer.to.id).to.be.equal(toId);
    });
  });
  describe('createInvoice function', () => {
    it('should create Invoice from transaction', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        },
      );
    });

    it('should create Invoice from multiple transactions', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          await createInvoiceWithTransfers(debtor.id, creditor.id, 20);
        },
      );
    });
    it('should create Invoice for all transactions since date', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          // Spent more money.
          const transactionRequestsBeforeDate: TransactionRequest[] =
                        await createTransactionRequest(debtor.id, creditor.id, 2);
          const transactionsBeforeDate = await requestToTransaction(
            transactionRequestsBeforeDate,
          );
          await new Promise((f) => setTimeout(f, 1000));

          const fromDate = new Date();

          await new Promise((f) => setTimeout(f, 1000));

          // Spent more money.
          const transactionRequestsAfterDate: TransactionRequest[] =
            await createTransactionRequest(debtor.id, creditor.id, 2);
          const transactionsAfterDate = await requestToTransaction(
            transactionRequestsAfterDate,
          );
          const total = transactionsAfterDate.total;

          const [transactions] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate,
          });

          expect(transactions).length.to.be.greaterThan(0);

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-41',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: transactions.map((t) => t.id),
            amount: {
              amount: total,
              currency: 'EUR',
              precision: 2,
            },
          };

          const invoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).createInvoice(createInvoiceRequest, ctx.users[0]);
          });
          expect(invoice.transfer.amountInclVat.getAmount()).is.equal(total);
          expect(
            (await new BalanceService().getBalance(debtor.id)).amount.amount,
          ).is.equal(-1 * transactionsBeforeDate.total);
        },
      );
    });
    it('should create an Invoice for specific transactions', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          // Spent money
          const transactionRequests: TransactionRequest[] =
                        await createTransactionRequest(debtor.id, creditor.id, 5);

          const { transactions } = await requestToTransaction(
            transactionRequests,
          );

          const chosenTransactions = transactions.slice(0, 2);

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-41',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: chosenTransactions.map(
              (transaction) => transaction.tId,
            ),
            amount: {
              amount: chosenTransactions.reduce(
                (acc, curr) => acc + curr.amount,
                0,
              ),
              currency: 'EUR',
              precision: 2,
            },
          };

          const invoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).createInvoice(createInvoiceRequest, ctx.users[0]);
          });
          expect(invoice.transfer.amountInclVat.getAmount()).is.equal(
            chosenTransactions.reduce(
              (sum, current) => sum + current.amount,
              0,
            ),
          );
        },
      );
    });
    it('should reject an amount that does not match the selected transactions', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions, total } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 1),
          );

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-45',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: [transactions[0].tId],
            amount: { amount: total + 1, currency: 'EUR', precision: 2 },
          };

          await expect(new InvoiceService().createInvoice(createInvoiceRequest, ctx.users[0]))
            .to.be.rejectedWith(InvalidInputError, 'amount must equal the sum');
        },
      );
    });

    it('should reject transactions paid by card terminal', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions, total } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 1),
          );
          await markTransactionPaidByTerminal(transactions[0].tId, creditor);

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-46',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: [transactions[0].tId],
            amount: { amount: total, currency: 'EUR', precision: 2 },
          };

          await expect(new InvoiceService().createInvoice(createInvoiceRequest, ctx.users[0]))
            .to.be.rejectedWith(InvalidInputError, 'paid by card terminal');
        },
      );
    });

    it('should reject a user type that cannot be invoiced', async () => {
      await inUserContext(
        await (await UserFactory(await ORGAN_USER())).clone(1),
        async (organ: User) => {
          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-47',
            byId: organ.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: organ.id,
            date: new Date().toISOString(),
            transactionIDs: [1],
            amount: { amount: 100, currency: 'EUR', precision: 2 },
          };

          await expect(new InvoiceService().createInvoice(createInvoiceRequest, ctx.users[0]))
            .to.be.rejectedWith(InvalidInputError, 'User type cannot be invoiced.');
        },
      );
    });

    it('should set a reference to Invoice for all SubTransactionRows', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const transactionRequests: TransactionRequest[] =
                        await createTransactionRequest(debtor.id, creditor.id, 2);
          const { transactions, total } = await requestToTransaction(
            transactionRequests,
          );

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-41',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: transactions.map((t) => t.tId),
            amount: {
              amount: total,
              currency: 'EUR',
              precision: 2,
            },
          };

          const invoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).createInvoice(createInvoiceRequest, ctx.users[0]);
          });
          expect(
            (await new BalanceService().getBalance(debtor.id)).amount.amount,
          ).is.equal(0);
          const linkedTransactions = await Transaction.find({
            where: {
              id: In(transactions.map((transaction) => transaction.tId)),
            },
            relations: {
              subTransactions: {
                subTransactionRows: {
                  invoice: true,
                },
              },
            },
          });
          linkedTransactions.forEach((t) => {
            t.subTransactions.forEach((tSub) => {
              tSub.subTransactionRows.forEach((tSubRow) => {
                expect(tSubRow.invoice.id).to.equal(invoice.id);
              });
            });
          });
        },
      );
    });
  });
  describe('getInvoices with latestState', () => {
    it('should filter on one latest state when two statuses share a timestamp', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await InvoiceStatus.save(Object.assign(new InvoiceStatus(), {
            invoice, changedBy: creditor, state: InvoiceState.DELETED,
          }));
          // Give both statuses the same timestamp, as MariaDB's second precision can. Raw SQL,
          // since TypeORM skips createdAt on update and formats it differently on insert.
          const [{ createdAt }] = await AppDataSource.query(
            'SELECT MIN(createdAt) AS createdAt FROM invoice_status WHERE invoiceId = ?', [invoice.id]);
          await AppDataSource.query('UPDATE invoice_status SET createdAt = ? WHERE invoiceId = ?', [createdAt, invoice.id]);

          const ids = async (latestState: InvoiceState | InvoiceState[]) => (await new InvoiceService()
            .getInvoices({ invoiceId: invoice.id, latestState })).map((i) => i.id);
          expect(await ids(InvoiceState.DELETED)).to.deep.equal([invoice.id]);
          expect(await ids(InvoiceState.CREATED)).to.deep.equal([]);
          expect(await ids([InvoiceState.CREATED, InvoiceState.DELETED])).to.deep.equal([invoice.id]);
          expect(await ids([InvoiceState.CREATED, InvoiceState.SENT])).to.deep.equal([]);
          expect(await ids([])).to.deep.equal([]);
        },
      );
    });
  });

  describe('updateInvoice function', () => {
    it('should update an invoice description and addressee', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          // First create an Invoice.
          const invoice = await createInvoiceWithTransfers(
            debtor.id,
            creditor.id,
            1,
          );

          const validUpdateInvoiceParams: UpdateInvoiceParams = {
            addressee: 'Updated-addressee',
            byId: creditor.id,
            description: 'Updated-description',
            invoiceId: invoice.id,
          };

          // Test if attributes were updated
          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              validUpdateInvoiceParams, ctx.users[0],
            );
          });
          expect(updatedInvoice.description).to.equal(
            validUpdateInvoiceParams.description,
          );
          expect(updatedInvoice.addressee).to.equal(
            validUpdateInvoiceParams.addressee,
          );

          // Sanity check
          const fromDB = await Invoice.findOne({ where: { id: invoice.id } });
          expect(fromDB.description).to.equal(
            validUpdateInvoiceParams.description,
          );
          expect(fromDB.addressee).to.equal(validUpdateInvoiceParams.addressee);
        },
      );
    });
    it('should not change the invoice version on a state-only update', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const before = await Invoice.findOne({ where: { id: invoice.id } });

          const updated = await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice({ byId: creditor.id, invoiceId: invoice.id, state: InvoiceState.SENT }, ctx.users[0]));
          expect(InvoiceService.isState(updated, InvoiceState.SENT)).to.be.true;

          const after = await Invoice.findOne({ where: { id: invoice.id } });
          expect(after.version).to.equal(before.version);
        },
      );
    });
    it('should accept a printed field change on a sent invoice and increase its version', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice({ byId: creditor.id, invoiceId: invoice.id, state: InvoiceState.SENT }, ctx.users[0]));
          const before = await Invoice.findOne({ where: { id: invoice.id } });

          const updated = await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice({ byId: creditor.id, invoiceId: invoice.id, reference: 'Changed' }, ctx.users[0]));
          expect(updated.reference).to.equal('Changed');

          const after = await Invoice.findOne({ where: { id: invoice.id } });
          expect(after.version).to.equal(before.version + 1);
        },
      );
    });
    it('should increase the invoice version when the invoice is deleted', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const before = await Invoice.findOne({ where: { id: invoice.id } });

          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .deleteInvoice(invoice.id, creditor));

          const after = await Invoice.findOne({ where: { id: invoice.id } });
          expect(after.version).to.be.greaterThan(before.version);
        },
      );
    });
    it('should update the postalCode if update.postalCode is provided', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const validUpdateInvoiceParams = {
            postalCode: '12345',
            byId: creditor.id,
            invoiceId: invoice.id,
          };

          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              validUpdateInvoiceParams, ctx.users[0],
            );
          });
          expect(updatedInvoice.postalCode).to.equal(validUpdateInvoiceParams.postalCode);

          const fromDB = await Invoice.findOne({ where: { id: invoice.id } });
          expect(fromDB.postalCode).to.equal(validUpdateInvoiceParams.postalCode);
        },
      );
    });
    it('should update the city to the city if update.city is provided', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const validUpdateInvoiceParams = {
            city: 'Weert',
            byId: creditor.id,
            invoiceId: invoice.id,
          };

          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              validUpdateInvoiceParams, ctx.users[0],
            );
          });
          expect(updatedInvoice.city).to.equal(validUpdateInvoiceParams.city);

          const fromDB = await Invoice.findOne({ where: { id: invoice.id } });
          expect(fromDB.city).to.equal(validUpdateInvoiceParams.city);
        },
      );
    });
    it('should update the country to the country if update.country is provided', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const validUpdateInvoiceParams = {
            country: 'Kazachstan',
            byId: creditor.id,
            invoiceId: invoice.id,
          };

          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              validUpdateInvoiceParams, ctx.users[0],
            );
          });
          expect(updatedInvoice.country).to.equal(validUpdateInvoiceParams.country);

          const fromDB = await Invoice.findOne({ where: { id: invoice.id } });
          expect(fromDB.country).to.equal(validUpdateInvoiceParams.country);
        },
      );
    });
    it('should update the reference if update.reference is provided', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const validUpdateInvoiceParams = {
            reference: 'BAC-123456',
            byId: creditor.id,
            invoiceId: invoice.id,
          };

          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              validUpdateInvoiceParams, ctx.users[0],
            );
          });
          expect(updatedInvoice.reference).to.equal(validUpdateInvoiceParams.reference);

          const fromDB = await Invoice.findOne({ where: { id: invoice.id } });
          expect(fromDB.reference).to.equal(validUpdateInvoiceParams.reference);
        },
      );
    });

    it('should update an Invoice state', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          // First create an Invoice.
          const invoice = await createInvoiceWithTransfers(
            debtor.id,
            creditor.id,
            1,
          );

          const { addressee, description } = invoice;
          const validUpdateInvoiceParams: UpdateInvoiceParams = {
            addressee,
            byId: creditor.id,
            description,
            invoiceId: invoice.id,
            state: InvoiceState.SENT,
          };

          // Test if attributes were updated
          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              validUpdateInvoiceParams, ctx.users[0],
            );
          });
          expect(InvoiceService.isState(updatedInvoice, InvoiceState.SENT)).to.be.true;
        },
      );
    });
    it('should update an Invoice state twice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          // First create an Invoice.
          const invoice = await createInvoiceWithTransfers(
            debtor.id,
            creditor.id,
            1,
          );

          const { addressee, description } = invoice;
          const makeParamsState = (state: InvoiceState) => ({
            addressee,
            byId: creditor.id,
            description,
            invoiceId: invoice.id,
            state,
          });

          // Test if attributes were updated
          let updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              makeParamsState(InvoiceState.SENT), ctx.users[0],
            );
          });

          expect(InvoiceService.isState(updatedInvoice, InvoiceState.SENT)).to.be.true;

          updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).updateInvoice(
              makeParamsState(InvoiceState.PAID), ctx.users[0],
            );
          });

          expect(InvoiceService.isState(updatedInvoice, InvoiceState.PAID)).to.be.true;
        },
      );
    });
    const makeParamsState = (addressee: string, description: string, creditor: User, invoiceId: number, state: InvoiceState) => ({
      addressee,
      byId: creditor.id,
      description,
      invoiceId,
      state,
    });

    it('should reject updating a paid invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice(makeParamsState(invoice.addressee, invoice.description, creditor, invoice.id, InvoiceState.PAID), ctx.users[0]));

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice({ byId: creditor.id, invoiceId: invoice.id, reference: 'Changed' }, ctx.users[0])))
            .to.be.rejectedWith(InvalidInputError, 'Invoice is paid.');
        },
      );
    });
    it('should reject updating a deleted invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .deleteInvoice(invoice.id, ctx.users[0]));

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice({ byId: creditor.id, invoiceId: invoice.id, reference: 'Changed' }, ctx.users[0])))
            .to.be.rejectedWith(InvalidInputError, 'Invoice is deleted.');
        },
      );
    });
    it('should reject an update whose state equals the current state without adding a status', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const statusCount = async () => (await Invoice.findOneOrFail({
            where: { id: invoice.id },
            relations: { invoiceStatus: true },
          })).invoiceStatus.length;
          const countBefore = await statusCount();

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice(makeParamsState(invoice.addressee, invoice.description, creditor, invoice.id, InvoiceState.CREATED), ctx.users[0])))
            .to.be.rejectedWith(InvalidInputError, 'Update state is same as current state.');
          expect(await statusCount()).to.equal(countBefore);
        },
      );
    });
    it('should delete an Invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          // First create an Invoice.
          const invoice = await createInvoiceWithTransfers(
            debtor.id,
            creditor.id,
            1,
          );

          // Test if attributes were updated
          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });
          expect(InvoiceService.isState(updatedInvoice, InvoiceState.DELETED)).to.be.true;

          // Check if the balance has been decreased
          expect(
            (await new BalanceService().getBalance(debtor.id)).amount.amount,
          ).is.equal(-1 * invoice.transfer.amountInclVat.getAmount());
        },
      );
    });
    it('should delete invoice reference from subTransactions when Invoice is deleted', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const transactionRequests: TransactionRequest[] =
                        await createTransactionRequest(debtor.id, creditor.id, 2);
          const { transactions, total } = await requestToTransaction(
            transactionRequests,
          );

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-41',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: transactions.map((t) => t.tId),
            amount: {
              amount: total,
              currency: 'EUR',
              precision: 2,
            },
          };

          const invoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).createInvoice(createInvoiceRequest, ctx.users[0]);
          });
          const oldSubtransactionRows = invoice.subTransactionRows;
          let invoiceTransactions = await Transaction.find({
            where: {
              id: In(transactions.map((transaction) => transaction.tId)),
            },
            relations: {
              subTransactions: {
                subTransactionRows: {
                  invoice: true,
                },
              },
            },
          });
          invoiceTransactions.forEach((t) => {
            t.subTransactions.forEach((tSub) => {
              tSub.subTransactionRows.forEach((tSubRow) => {
                expect(tSubRow.invoice.id).to.equal(invoice.id);
              });
            });
          });

          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });
          expect(InvoiceService.isState(updatedInvoice, InvoiceState.DELETED)).to.be.true;
          expect(entriesOf(updatedInvoice.deletedEntries))
            .to.deep.equalInAnyOrder(entriesOf(oldSubtransactionRows));
          invoiceTransactions = await Transaction.find({
            where: {
              id: In(transactions.map((transaction) => transaction.tId)),
            },
            relations: {
              subTransactions: {
                subTransactionRows: {
                  invoice: true,
                },
              },
            },
          });
          invoiceTransactions.forEach((t) => {
            t.subTransactions.forEach((tSub) => {
              tSub.subTransactionRows.forEach((tSubRow) => {
                expect(tSubRow.invoice).to.equal(null);
              });
            });
          });
        },
      );
    });
    it('should move invoice entries to deleted sub transaction rows after deleting invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const subTransactionRows = invoice.subTransactionRows;

          const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });

          expect(entriesOf(subTransactionRows))
            .to.deep.equalInAnyOrder(entriesOf(updatedInvoice.deletedEntries));
          expect(InvoiceService.isState(updatedInvoice, InvoiceState.DELETED)).to.be.true;
        });
    });
    it('should keep the entries of a deleted invoice when its transactions are deleted', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 2);
          const entries = entriesOf(invoice.subTransactionRows);

          await AppDataSource.manager.transaction(async (manager) => new InvoiceService(manager).deleteInvoice(
            invoice.id, creditor,
          ));
          const transactions = await Transaction.find({
            where: { subTransactions: { subTransactionRows: { id: In(invoice.subTransactionRows.map((row) => row.id)) } } },
          });
          expect(transactions).to.not.be.empty;
          for (const transaction of transactions) {
            // eslint-disable-next-line no-await-in-loop
            await new TransactionService().deleteTransaction(transaction.id, creditor);
          }

          const deleted = await Invoice.findOne(InvoiceService.getOptions({ invoiceId: invoice.id, returnInvoiceEntries: true }));
          expect(entriesOf(deleted.deletedEntries)).to.deep.equalInAnyOrder(entries);
          expect(InvoiceService.asInvoiceResponse(deleted).invoiceEntries).to.have.lengthOf(entries.length);
        });
    });
    it('should set creditTransfer on the invoice after deletion', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const originalAmount = invoice.transfer.amountInclVat.getAmount();

          const deletedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });

          expect(deletedInvoice.creditTransfer).to.not.be.undefined;
          expect(deletedInvoice.creditTransfer.amountInclVat.getAmount()).to.equal(originalAmount);
          expect(deletedInvoice.creditTransfer.from.id).to.equal(debtor.id);
        },
      );
    });
    it('should not create a second credit transfer when deleting an already deleted invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

          const deletedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });
          const transferCount = await Transfer.count();

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .deleteInvoice(invoice.id, creditor)))
            .to.be.rejectedWith(InvalidStateTransitionError, 'Invoice is deleted.');

          expect(await Transfer.count()).to.equal(transferCount);
          const reloaded = await Invoice.findOne(InvoiceService.getOptions({ invoiceId: invoice.id }));
          expect(reloaded.creditTransfer.id).to.equal(deletedInvoice.creditTransfer.id);
          expect(reloaded.invoiceStatus.filter((s) => s.state === InvoiceState.DELETED)).to.have.length(1);
        },
      );
    });
    it('should include creditTransfer in asBaseInvoiceResponse for a deleted invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const originalAmount = invoice.transfer.amountInclVat.getAmount();

          const deletedInvoice = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });

          const response = InvoiceService.asBaseInvoiceResponse(deletedInvoice);
          expect(response.creditTransfer).to.not.be.undefined;
          expect(response.creditTransfer.amountInclVat.amount).to.equal(originalAmount);
        },
      );
    });
    it('should not include creditTransfer in asBaseInvoiceResponse for a non-deleted invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const [loaded] = await new InvoiceService().getInvoices({ invoiceId: invoice.id });

          const response = InvoiceService.asBaseInvoiceResponse(loaded);
          expect(response.creditTransfer).to.be.undefined;
        },
      );
    });
    it('should reject updating an invoice state to DELETED without deleting the invoice', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const transferCount = await Transfer.count();

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice(makeParamsState(invoice.addressee, invoice.description, creditor, invoice.id, InvoiceState.DELETED), ctx.users[0])))
            .to.be.rejectedWith(InvalidInputError, 'Invoice state cannot be set to DELETED; delete the invoice instead.');

          expect(await Transfer.count()).to.equal(transferCount);
          const reloaded = await Invoice.findOne(InvoiceService.getOptions({ invoiceId: invoice.id }));
          expect(reloaded.invoiceStatus.filter((s) => s.state === InvoiceState.DELETED)).to.have.length(0);
          expect(InvoiceService.isState(reloaded, InvoiceState.DELETED)).to.be.false;
        },
      );
    });
    it('should reject moving an invoice state backwards', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice(makeParamsState(invoice.addressee, invoice.description, creditor, invoice.id, InvoiceState.SENT), ctx.users[0]));
          const reloaded = await Invoice.findOne(InvoiceService.getOptions({ invoiceId: invoice.id }));
          const statusCount = reloaded.invoiceStatus.length;

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice(makeParamsState(invoice.addressee, invoice.description, creditor, invoice.id, InvoiceState.CREATED), ctx.users[0])))
            .to.be.rejectedWith(InvalidInputError, 'Invoice state can only move forward.');

          const after = await Invoice.findOne(InvoiceService.getOptions({ invoiceId: invoice.id }));
          expect(getLatestStatus(after.invoiceStatus).state).to.equal(InvoiceState.SENT);
          expect(after.invoiceStatus).to.have.length(statusCount);
        },
      );
    });
    it('should allow moving an invoice state from CREATED directly to PAID', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

          const updatedInvoice = await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice(makeParamsState(invoice.addressee, invoice.description, creditor, invoice.id, InvoiceState.PAID), ctx.users[0]));

          expect(InvoiceService.isState(updatedInvoice, InvoiceState.PAID)).to.be.true;
        },
      );
    });
    it('should reject deleting a paid invoice without touching money or state', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .updateInvoice(makeParamsState(invoice.addressee, invoice.description, creditor, invoice.id, InvoiceState.PAID), ctx.users[0]));
          const transferCount = await Transfer.count();
          const debtorBalance = (await new BalanceService().getBalance(debtor.id)).amount.amount;

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .deleteInvoice(invoice.id, ctx.users[0])))
            .to.be.rejectedWith(InvalidStateTransitionError, 'Invoice is paid.');

          expect(await Transfer.count()).to.equal(transferCount);
          expect((await new BalanceService().getBalance(debtor.id)).amount.amount).to.equal(debtorBalance);
          const reloaded = await Invoice.findOne(InvoiceService.getOptions({ invoiceId: invoice.id }));
          expect(getLatestStatus(reloaded.invoiceStatus).state).to.equal(InvoiceState.PAID);
          expect(reloaded.invoiceStatus.filter((s) => s.state === InvoiceState.DELETED)).to.have.length(0);
        },
      );
    });
    it('should reject deleting an invoice whose recipient is deleted', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await User.update(debtor.id, { deleted: true });
          const transferCount = await Transfer.count();

          await expect(AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .deleteInvoice(invoice.id, ctx.users[0])))
            .to.be.rejectedWith(InvalidStateTransitionError, 'Invoice recipient is deleted.');

          expect(await Transfer.count()).to.equal(transferCount);
          const reloaded = await Invoice.findOne(InvoiceService.getOptions({ invoiceId: invoice.id }));
          expect(reloaded.invoiceStatus.filter((s) => s.state === InvoiceState.DELETED)).to.have.length(0);
        },
      );
    });
  });
  describe('getTransactionInvoices', () => {
    it('should return invoices containing subtransaction rows from the transaction', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        // Create invoice with transfers - this creates transactions and then an invoice from them
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

        // Get the transaction from the invoice's subtransaction rows
        const subTransactionRow = await SubTransactionRow.findOne({
          where: { id: invoice.subTransactionRows[0].id },
          relations: {
            subTransaction: {
              transaction: true,
            },
          },
        });
        const transaction = subTransactionRow.subTransaction.transaction;

        // Call getTransactionInvoices
        const invoices = await new InvoiceService().getTransactionInvoices(transaction.id);

        // Verify the invoice is returned
        expect(invoices).to.be.an('array');
        expect(invoices.length).to.equal(1);
        expect(invoices[0].id).to.equal(invoice.id);
        expect(invoices[0].to.id).to.equal(debtor.id);
      });
    });

    it('should return empty array when transaction has no invoices', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        // Create a transaction without creating an invoice
        const { transactions } = await createTransactions(debtor.id, creditor.id, 1);

        // Call getTransactionInvoices
        const invoices = await new InvoiceService().getTransactionInvoices(transactions[0].tId);

        // Verify empty array is returned
        expect(invoices).to.be.an('array');
        expect(invoices.length).to.equal(0);
      });
    });

    it('should not return duplicate invoices when multiple rows from same transaction belong to same invoice', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        // Create invoice with multiple transactions (which will have multiple subtransaction rows)
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 3);

        // Get one of the transactions
        const subTransactionRow = await SubTransactionRow.findOne({
          where: { id: invoice.subTransactionRows[0].id },
          relations: {
            subTransaction: {
              transaction: true,
            },
          },
        });
        const transaction = subTransactionRow.subTransaction.transaction;

        // Verify this transaction has multiple subtransaction rows
        const transactionWithRows = await Transaction.findOne({
          where: { id: transaction.id },
          relations: {
            subTransactions: {
              subTransactionRows: true,
            },
          },
        });
        const totalRows = transactionWithRows.subTransactions
          .map((s) => s.subTransactionRows.length)
          .reduce((sum, count) => sum + count, 0);
        expect(totalRows).to.be.greaterThan(0);

        // Call getTransactionInvoices
        const invoices = await new InvoiceService().getTransactionInvoices(transaction.id);

        // Verify the invoice appears only once, even though multiple rows are in the invoice
        expect(invoices).to.be.an('array');
        expect(invoices.length).to.equal(1);
        expect(invoices[0].id).to.equal(invoice.id);
      });
    });

    it('should return empty array when transaction does not exist', async () => {
      const nonExistentId = 999999;
      const invoices = await new InvoiceService().getTransactionInvoices(nonExistentId);

      expect(invoices).to.be.an('array');
      expect(invoices.length).to.equal(0);
    });

    it('should return all relations needed for BaseInvoiceResponse conversion', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

        const subTransactionRow = await SubTransactionRow.findOne({
          where: { id: invoice.subTransactionRows[0].id },
          relations: {
            subTransaction: {
              transaction: true,
            },
          },
        });
        const transaction = subTransactionRow.subTransaction.transaction;

        const invoices = await new InvoiceService().getTransactionInvoices(transaction.id);

        expect(invoices).to.be.an('array');
        expect(invoices.length).to.equal(1);

        // Verify all required relations are loaded on the Invoice entity
        const returnedInvoice = invoices[0];
        expect(returnedInvoice.id).to.be.a('number');
        expect(returnedInvoice.to).to.not.be.undefined;
        expect(returnedInvoice.to.id).to.equal(debtor.id);
        expect(returnedInvoice.invoiceStatus).to.not.be.undefined;
        expect(returnedInvoice.invoiceStatus.length).to.be.greaterThan(0);
        expect(returnedInvoice.transfer).to.not.be.undefined;

        // Verify the entity can be successfully converted to BaseInvoiceResponse
        const response = InvoiceService.asBaseInvoiceResponse(returnedInvoice);
        expect(response.currentState).to.not.be.undefined;
        expect(response.to.id).to.equal(debtor.id);
      });
    });
  });

  describe('findDriftedInvoices function', () => {
    it('should return an invoice whose transfer amount does not match the row sum', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const originalCents = invoice.transfer.amountInclVat.getAmount();

          // Introduce drift by bumping the transfer amount by 100 cents
          await Transfer.update(invoice.transfer.id, {
            amountInclVat: DineroTransformer.Instance.from(originalCents + 100),
          });

          const results = await new InvoiceService().findDriftedInvoices();
          const match = results.find((r) => r.invoice.id === invoice.id);

          expect(match).to.not.be.undefined;
          expect(match.deltaAmount.getAmount()).to.equal(100);
          expect(match.actualAmount.getAmount()).to.equal(originalCents + 100);
          expect(match.expectedAmount.getAmount()).to.equal(originalCents);
        },
      );
    });

    it('should not return an invoice whose transfer amount matches the row sum', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

          const results = await new InvoiceService().findDriftedInvoices();
          const ids = results.map((r) => r.invoice.id);

          expect(ids).to.not.include(invoice.id);
        },
      );
    });

    it('should not return a deleted invoice when its credit transfer matches the original', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

          // Delete it — the service creates a credit transfer equal to the original amount
          await AppDataSource.manager.transaction(async (manager) => {
            await new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });

          const results = await new InvoiceService().findDriftedInvoices();
          const ids = results.map((r) => r.invoice.id);

          expect(ids).to.not.include(invoice.id);
        },
      );
    });

    it('should report a deleted invoice without a credit transfer as drifted against zero', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const originalCents = invoice.transfer.amountInclVat.getAmount();
          await AppDataSource.manager.transaction(async (manager) => {
            await new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });
          await AppDataSource.query('UPDATE `invoice` SET `creditTransferId` = NULL WHERE `id` = ?', [invoice.id]);

          const results = await new InvoiceService().findDriftedInvoices();
          const match = results.find((r) => r.invoice.id === invoice.id);

          expect(match).to.not.be.undefined;
          expect(match.actualAmount.getAmount()).to.equal(originalCents);
          expect(match.expectedAmount.getAmount()).to.equal(0);
          expect(match.deltaAmount.getAmount()).to.equal(originalCents);
        },
      );
    });

    it('should return a deleted invoice when its credit transfer does not match the original transfer', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const originalCents = invoice.transfer.amountInclVat.getAmount();

          // Delete it so a credit transfer is created
          const deleted = await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).deleteInvoice(invoice.id, creditor);
          });

          // Tamper with the credit transfer so it no longer matches
          await Transfer.update(deleted.creditTransfer.id, {
            amountInclVat: DineroTransformer.Instance.from(originalCents + 300),
          });

          const results = await new InvoiceService().findDriftedInvoices();
          const match = results.find((r) => r.invoice.id === invoice.id);

          expect(match).to.not.be.undefined;
          expect(match.deltaAmount.getAmount()).to.equal(-300);
        },
      );
    });

    it('asInvoiceDriftResponse should embed a full BaseInvoiceResponse', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const cents = invoice.transfer.amountInclVat.getAmount();

          await Transfer.update(invoice.transfer.id, {
            amountInclVat: DineroTransformer.Instance.from(cents + 200),
          });

          const results = await new InvoiceService().findDriftedInvoices();
          const match = results.find((r) => r.invoice.id === invoice.id);
          expect(match).to.not.be.undefined;

          const response = InvoiceService.asInvoiceDriftResponse(match);
          expect(response.invoice).to.not.be.undefined;
          expect(response.invoice.id).to.equal(invoice.id);
          expect(response.invoice.to.id).to.equal(debtor.id);
          expect(response.deltaAmount.amount).to.equal(200);
          expect(response.actualAmount.amount).to.equal(cents + 200);
          expect(response.expectedAmount.amount).to.equal(cents);
        },
      );
    });
  });

  describe('getPaginatedDriftedInvoices', () => {
    it('should return a page and the total drifted count', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const first = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          const second = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          for (const invoice of [first, second]) {
            const cents = invoice.transfer.amountInclVat.getAmount();
            // eslint-disable-next-line no-await-in-loop
            await Transfer.update(invoice.transfer.id, {
              amountInclVat: DineroTransformer.Instance.from(cents + 100),
            });
          }

          const [all, allCount] = await new InvoiceService().getPaginatedDriftedInvoices();
          const ids = all.map((result) => result.invoice.id);
          expect(ids).to.include(first.id);
          expect(ids).to.include(second.id);
          expect(allCount).to.equal(all.length);

          const [page, count] = await new InvoiceService().getPaginatedDriftedInvoices({ take: 1, skip: 1 });
          expect(count).to.equal(allCount);
          expect(page).to.have.lengthOf(1);
          expect(page[0].invoice.id).to.equal(ids[1]);
        },
      );
    });
  });

  describe('getEligibleTransactions', () => {
    it('should exclude already-invoiced transactions and return only uninvoiced ones', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const transactionRequests: TransactionRequest[] =
            await createTransactionRequest(debtor.id, creditor.id, 3);
          const { transactions } = await requestToTransaction(transactionRequests);

          const toInvoice = transactions.slice(0, 2);
          const uninvoiced = transactions[2];

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-42',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: toInvoice.map((t) => t.tId),
            amount: {
              amount: toInvoice.reduce((acc, curr) => acc + curr.amount, 0),
              currency: 'EUR',
              precision: 2,
            },
          };

          await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).createInvoice(createInvoiceRequest, ctx.users[0]);
          });

          const [eligible, count] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate: new Date(0),
          });

          expect(eligible.map((t) => t.id)).to.deep.equal([uninvoiced.tId]);
          expect(count).to.equal(1);
          expect(eligible[0].from.id).to.equal(debtor.id);
          expect(eligible[0].subTransactions[0].to.id).to.equal(creditor.id);
        },
      );
    });

    it('should return an empty array when all transactions are already invoiced', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const transactionRequests: TransactionRequest[] =
            await createTransactionRequest(debtor.id, creditor.id, 2);
          const { transactions } = await requestToTransaction(transactionRequests);

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-43',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: transactions.map((t) => t.tId),
            amount: {
              amount: transactions.reduce((acc, curr) => acc + curr.amount, 0),
              currency: 'EUR',
              precision: 2,
            },
          };

          await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).createInvoice(createInvoiceRequest, ctx.users[0]);
          });

          const [eligible, count] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate: new Date(0),
          });

          expect(eligible).to.deep.equal([]);
          expect(count).to.equal(0);
        },
      );
    });

    it('should return an empty array when the user has no transactions', async () => {
      await inUserContext(
        await (await UserFactory()).clone(1),
        async (debtor: User) => {
          const [eligible, count] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate: new Date(0),
          });

          expect(eligible).to.deep.equal([]);
          expect(count).to.equal(0);
        },
      );
    });

    it('should exclude transactions with any invoiced row and keep all rows of eligible transactions', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 4),
          );
          const invoiceable = transactions[0];
          const partial = transactions[1];

          const invoice = await new InvoiceService().createInvoice({
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            reference: 'BAC-44',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            date: new Date().toISOString(),
            transactionIDs: [invoiceable.tId],
            amount: { amount: invoiceable.amount, currency: 'EUR', precision: 2 },
          }, ctx.users[0]);

          const row = await SubTransactionRow.findOneOrFail({
            where: { subTransaction: { transaction: { id: partial.tId } } },
          });
          row.invoice = invoice;
          await AppDataSource.manager.save(SubTransactionRow, row);

          const [eligible, count] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate: new Date(0),
          });
          expect(eligible.map((t) => t.id)).to.have.members([transactions[2].tId, transactions[3].tId]);
          expect(count).to.equal(2);
          for (const transaction of eligible) {
            expect(transaction.subTransactions.flatMap((sub) => sub.subTransactionRows)).to.have.length(3);
          }
        },
      );
    });

    it('should exclude transactions paid by card terminal', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 2),
          );
          await markTransactionPaidByTerminal(transactions[0].tId, creditor);

          const [eligible, count] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate: new Date(0),
          });
          expect(eligible.map((t) => t.id)).to.deep.equal([transactions[1].tId]);
          expect(count).to.equal(1);
        },
      );
    });

    it('should sort eligible transactions newest first with an id tie-breaker', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 2),
          );
          const older = new Date('2024-01-01T00:00:00.000Z');
          const newer = new Date('2024-01-02T00:00:00.000Z');
          await AppDataSource.query(
            'UPDATE `transaction` SET createdAt = ? WHERE id = ?',
            [toMySQLString(older), transactions[0].tId],
          );
          await AppDataSource.query(
            'UPDATE `transaction` SET createdAt = ? WHERE id = ?',
            [toMySQLString(newer), transactions[1].tId],
          );

          const [eligible] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate: new Date(0),
          });
          expect(eligible.map((t) => t.id))
            .to.deep.equal([transactions[1].tId, transactions[0].tId]);
        },
      );
    });

    it('should sort eligible transactions with equal createdAt by descending id', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 2),
          );
          const [lower, higher] = [...transactions].sort((a, b) => a.tId - b.tId);
          expect(higher.tId).to.be.greaterThan(lower.tId);
          const createdAt = new Date('2024-01-01T00:00:00.000Z');
          await AppDataSource.query(
            'UPDATE `transaction` SET createdAt = ? WHERE id IN (?, ?)',
            [toMySQLString(createdAt), lower.tId, higher.tId],
          );

          const [eligible] = await new InvoiceService().getEligibleTransactions({
            forId: debtor.id,
            fromDate: new Date(0),
          });
          expect(eligible.map((t) => t.id))
            .to.deep.equal([higher.tId, lower.tId]);
        },
      );
    });

    it('should paginate eligible transactions and return the full count', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 4),
          );
          try {
            const [all] = await new InvoiceService().getEligibleTransactions({
              forId: debtor.id,
              fromDate: new Date(0),
            });
            expect(all).to.have.lengthOf(4);

            const [eligible, count] = await new InvoiceService().getEligibleTransactions({
              forId: debtor.id,
              fromDate: new Date(0),
            }, { take: 1, skip: 1 });
            expect(eligible.map((t) => t.id)).to.deep.equal([all[1].id]);
            expect(count).to.equal(4);
          } finally {
            await AppDataSource.manager.delete(Transaction, transactions.map((t) => t.tId));
          }
        },
      );
    });
  });

  describe('Invoice response mapping', () => {
    it('should include createdAt and the full status history in chronological order', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager).updateInvoice({
            byId: creditor.id,
            invoiceId: invoice.id,
            state: InvoiceState.SENT,
          }, ctx.users[0]));
          await AppDataSource.manager.transaction((manager) => new InvoiceService(manager).updateInvoice({
            byId: creditor.id,
            invoiceId: invoice.id,
            state: InvoiceState.PAID,
          }, ctx.users[0]));

          const loaded = await new InvoiceService().getSingleInvoice(invoice.id, true);
          const response = InvoiceService.asInvoiceResponse(loaded);

          expect(response.currentState.createdAt).to.be.a('string');
          expect(response.history.map((status) => status.state)).to.deep.equal(['CREATED', 'SENT', 'PAID']);
          expect(response.history.every((status) => !Number.isNaN(Date.parse(status.createdAt)))).to.be.true;
          expect(response.currentState.state).to.equal('PAID');
        },
      );
    });

    it('should include the source transaction id on every entry and sort entries by row id', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 3);
          const rows = await AppDataSource.manager.find(SubTransactionRow, {
            where: { invoiceId: invoice.id },
            relations: { subTransaction: { transaction: true } },
          });
          const expected = [...rows]
            .sort((a, b) => a.id - b.id)
            .map((row) => row.subTransaction.transaction.id);

          const loaded = await new InvoiceService().getSingleInvoice(invoice.id, true);
          const response = InvoiceService.asInvoiceResponse(loaded);

          expect(response.invoiceEntries).to.have.lengthOf(expected.length);
          expect(response.invoiceEntries.map((entry) => entry.transactionId)).to.deep.equal(expected);
        },
      );
    });

    it('should keep the source transaction id on deleted invoice entries after the row is deleted', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 2);
          const expected = [...invoice.subTransactionRows]
            .sort((a, b) => a.id - b.id)
            .map((row) => row.subTransaction.transaction.id);
          const transactionIds = [...new Set(expected)].sort((a, b) => a - b);
          const deleted = await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
            .deleteInvoice(invoice.id, creditor));

          for (const transactionId of transactionIds) {
            // eslint-disable-next-line no-await-in-loop
            await new TransactionService().deleteTransaction(transactionId, creditor);
          }

          const loaded = await new InvoiceService().getSingleInvoice(deleted.id, true);
          const response = InvoiceService.asInvoiceResponse(loaded);
          expect(response.invoiceEntries.map((entry) => entry.transactionId)).to.deep.equal(expected);
        },
      );
    });

    it('should reject createInvoice when transactionIDs is empty', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          let thrown: unknown;
          try {
            await new InvoiceService().createInvoice({
              forId: debtor.id,
              byId: creditor.id,
              addressee: 'Debtor',
              street: 'Street 1',
              postalCode: '1234 AB',
              city: 'Eindhoven',
              country: 'Nederland',
              reference: 'REF-1',
              description: 'Test',
              date: new Date().toISOString(),
              transactionIDs: [],
              amount: { amount: 0, currency: 'EUR', precision: 2 },
            }, creditor);
          } catch (error) {
            thrown = error;
          }
          expect(thrown).to.be.instanceOf(InvalidInputError);
        },
      );
    });

    it('should reject getEligibleTransactions with an invalid fromDate', async () => {
      let thrown: unknown;
      try {
        await new InvoiceService().getEligibleTransactions({
          forId: ctx.users[0].id,
          fromDate: new Date('not-a-date'),
        });
      } catch (error) {
        thrown = error;
      }
      expect(thrown).to.be.instanceOf(InvalidInputError);
    });
  });
});
