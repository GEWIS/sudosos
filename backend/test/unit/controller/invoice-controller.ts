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

import { DataSource, In, Not } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import { request } from '../../helpers/request';
import sinon from 'sinon';
import fs from 'fs';

import User, { UserType } from '../../../src/entity/user/user';
import InvoiceController from '../../../src/controller/invoice-controller';
import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { BaseInvoiceResponse, InvoiceResponse } from '../../../src/controller/response/invoice-response';
import Invoice from '../../../src/entity/invoices/invoice';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import {
  CreateInvoiceParams,
  CreateInvoiceRequest,
  UpdateInvoiceRequest,
} from '../../../src/controller/request/invoice-request';
import Transaction from '../../../src/entity/transactions/transaction';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import {
  INVALID_INVOICE_AMOUNT,
  INVALID_INVOICE_USER_TYPE,
  INVALID_TRANSACTION_OWNER,
  INVALID_USER_ID, INVOICE_IS_DELETED,
  INVOICE_IS_PAID, INVOICE_RECIPIENT_DELETED,
  INVALID_INVOICE_STATE_TRANSITION, MAX_STRING_SIZE, NO_TRANSACTION_IDS,
  REQUIRED_VALUE,
  SAME_INVOICE_STATE,
  SUBTRANSACTION_ALREADY_INVOICED,
  TRANSACTION_PAID_BY_TERMINAL,
  ZERO_LENGTH_STRING,
} from '../../../src/controller/request/validators/validation-errors';
import { acceptCurrentTos, inUserContext, INTEGRATION_USER, INVOICE_USER, ORGAN_USER, UserFactory } from '../../helpers/user-factory';
import { TransactionResponse } from '../../../src/controller/response/transaction-response';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import BalanceService from '../../../src/service/balance-service';
import InvoiceStatus, { InvoiceState } from '../../../src/entity/invoices/invoice-status';
import InvoiceService from '../../../src/service/invoice-service';
import InvoiceUser from '../../../src/entity/user/invoice-user';
import { UpdateInvoiceUserRequest } from '../../../src/controller/request/user-request';
import InvoicePdf from '../../../src/entity/file/invoice-pdf';
import { truncateAllTables } from '../../helpers/database-helpers';
import { createInvoiceWithTransfers, markTransactionPaidByTerminal } from '../../helpers/invoice-helpers';
import Transfer from '../../../src/entity/transactions/transfer';
import { finishTestDB } from '../../helpers/test-helpers';
import { createTransactionRequest, requestToTransaction } from '../../helpers/transaction-factory';
import { InvoiceSeeder, TransactionSeeder, UserSeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import TermsOfServiceAcceptance from '../../../src/entity/user/terms-of-service-acceptance';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { ConflictError, InvalidInputError, NotFoundError, PdfError } from '../../../src/errors';
import { INVOICE_PDF_LOCATION } from '../../../src/files/storage';

async function currentInvoicePdfLocations(): Promise<Set<string>> {
  const pdfs = await InvoicePdf.find();
  const locations: string[] = [];
  for (const pdf of pdfs) {
    if (pdf.location) locations.push(pdf.location);
  }
  return new Set(locations);
}

async function removeNewInvoicePdfFiles(before: Set<string>): Promise<void> {
  const pdfs = await InvoicePdf.find();
  for (const pdf of pdfs) {
    if (pdf.location && !before.has(pdf.location) && fs.existsSync(pdf.location)) {
      fs.rmSync(pdf.location);
    }
  }
}
describe('InvoiceController', async () => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: InvoiceController,
    adminUser: User,
    localUser: User,
    adminToken: string,
    invoiceToken: string,
    tokenHandler: TokenHandler,
    validInvoiceRequest: CreateInvoiceRequest,
    token: string,
    invoiceUser: User,
    invoices: Invoice[],
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    await new UserSeeder().seed();

    // create dummy users
    const adminUser = {
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    } as User;

    const localUser = {
      firstName: 'User',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User;

    let invoiceUser = {
      firstName: 'User',
      type: UserType.INVOICE,
      active: true,
      tosRequired: false,
    } as User;

    let invoiceUser2 = {
      firstName: 'User2',
      type: UserType.INVOICE,
      active: true,
      tosRequired: false,
    } as User;

    let invoiceUser3 = {
      firstName: 'User3',
      type: UserType.INVOICE,
      active: true,
      tosRequired: false,
    } as User;

    let invoiceUser4 = {
      firstName: 'User4',
      type: UserType.INVOICE,
      active: true,
      tosRequired: false,
    } as User;

    await User.save(adminUser);
    await User.save(localUser);
    await User.save(invoiceUser);
    await User.save(invoiceUser2);
    await User.save(invoiceUser3);
    await User.save(invoiceUser4);
    await acceptCurrentTos(adminUser, localUser);

    const { transactions } = await new TransactionSeeder().seed([adminUser, localUser, invoiceUser, invoiceUser2, invoiceUser3, invoiceUser4]);
    const { invoices } = await new InvoiceSeeder().seed([invoiceUser, invoiceUser2, invoiceUser3, invoiceUser4], transactions);

    const app = express();
    app.set('query parser', 'extended');
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    // create bearer tokens
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, tokenHandler);
    const invoiceToken = await signTokenFor(invoiceUser, tokenHandler);

    const controller = new InvoiceController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/invoices', controller.getRouter());

    const validInvoiceRequest: CreateInvoiceRequest = {
      addressee: 'InvoiceRequest',
      byId: adminUser.id,
      description: 'InvoiceRequest test',
      forId: localUser.id,
      reference: 'BAC-41',
      city: 'city',
      country: 'country',
      postalCode: 'postalCode',
      street: 'street',
      transactionIDs: [],
      amount: {
        amount: 100,
        currency: 'EUR',
        precision: 2,
      },
    };

    ctx = {
      connection,
      app,
      validInvoiceRequest,
      specification,
      controller,
      adminUser,
      localUser,
      invoiceToken,
      tokenHandler,
      adminToken,
      token,
      invoiceUser,
      invoices,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /invoices', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/invoices')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedInvoiceResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all existing invoices if admin', async () => {
      const res = await request(ctx.app)
        .get('/invoices')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const invoices = res.body.records as BaseInvoiceResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      const invoiceCount = await Invoice.count();
      expect(invoices.length).to.equal(Math.min(invoiceCount, defaultPagination()));

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(invoiceCount);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/invoices')
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/invoices')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const invoices = res.body.records as BaseInvoiceResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      const invoiceCount = await Invoice.count();
      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(invoiceCount);
      expect(invoices.length).to.be.at.most(take);
    });
    it('should only return invoice entries when returnEntries is true', async () => {
      const withEntries = await request(ctx.app)
        .get('/invoices')
        .query({ returnEntries: true })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(withEntries.status).to.equal(200);
      expect(withEntries.body.records.length).to.be.greaterThan(0);
      withEntries.body.records.forEach((i: InvoiceResponse) => expect(i.invoiceEntries).to.be.an('array'));

      const withoutEntries = await request(ctx.app)
        .get('/invoices')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(withoutEntries.status).to.equal(200);
      withoutEntries.body.records.forEach((i: InvoiceResponse) => expect(i.invoiceEntries).to.be.undefined);
    });
    it('should filter on one or more states by name or number', async () => {
      const statesOf = async (query: string) => {
        const res = await request(ctx.app)
          .get(`/invoices?take=500&${query}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status, query).to.equal(200);
        return (res.body.records as BaseInvoiceResponse[]).map((i) => i.currentState.state);
      };
      const all = await statesOf('');
      const expected = (...states: string[]) => all.filter((s) => states.includes(s));
      expect(expected('CREATED')).to.not.be.empty;
      expect(expected('SENT')).to.not.be.empty;

      expect(await statesOf('status=SENT')).to.have.members(expected('SENT'));
      expect(await statesOf(`status=${InvoiceState.SENT}`)).to.have.members(expected('SENT'));
      expect(await statesOf(`status=CREATED&status=${InvoiceState.SENT}`))
        .to.have.members(expected('CREATED', 'SENT'));
    });
    it('should search by reference', async () => {
      const { id } = ctx.invoices[0];
      const { reference } = await Invoice.findOneByOrFail({ id });
      await Invoice.update(id, { reference: 'qzx-7' });
      const res = await request(ctx.app)
        .get('/invoices')
        .query({ search: ' qzx-7 ' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      await Invoice.update(id, { reference });

      expect(res.status).to.equal(200);
      expect(res.body.records.map((i: BaseInvoiceResponse) => i.id)).to.deep.equal([id]);
    });
    it('should return an HTTP 400 for invalid filters', async () => {
      for (const query of [
        'status=UNKNOWN', 'status=9', 'status=SENT&status=UNKNOWN', 'status=SENT&status=',
        'status[0][0]=1', 'search=a&search=b', 'description=a&description=b', 'fromDate=nope',
      ]) {
        const res = await request(ctx.app)
          .get(`/invoices?${query}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status, query).to.equal(400);
        expect(res.body.code, query).to.equal('INVALID_FILTER');
      }
    });
  });
  async function testValidationOnRoute(type:any, route: string) {
    async function expectError(req: CreateInvoiceRequest | CreateInvoiceParams, error: string) {
      // @ts-ignore
      const res = await ((request(ctx.app)[type])(route)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req));
      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include(error);
    }

    it('should verify that all transactions are owned by the debtor', async () => {
      const transactionIDs = (await Transaction.find({ relations: {
        from: true,
      } })).filter((i) => i.from.id !== ctx.adminUser.id).map((t) => t.id);
      const req: CreateInvoiceRequest = { ...ctx.validInvoiceRequest, transactionIDs };
      await expectError(req, INVALID_TRANSACTION_OWNER().value);
    });
    it('should verify that forId is a valid user', async () => {
      const req: CreateInvoiceRequest = { ...ctx.validInvoiceRequest, forId: -1, transactionIDs: [1] };
      await expectError(req, INVALID_USER_ID().value);
    });
    it('should verify that forId is a user type that can be invoiced', async () => {
      const organUsers = await (await UserFactory(await ORGAN_USER())).clone(1);
      const integrationUsers = await (await UserFactory(await INTEGRATION_USER())).clone(1);
      await inUserContext([...organUsers, ...integrationUsers], async (...users) => {
        for (const user of users) {
          const req: CreateInvoiceRequest = { ...ctx.validInvoiceRequest, forId: user.id, transactionIDs: [1] };
          await expectError(req, INVALID_INVOICE_USER_TYPE().value);
        }
      });
    });
    it('should require address fields and addressee when the recipient has no invoice defaults', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const { transactions, total } = await requestToTransaction(
          await createTransactionRequest(debtor.id, creditor.id, 1),
        );
        const invoiceRequest: CreateInvoiceRequest = {
          ...ctx.validInvoiceRequest,
          forId: debtor.id,
          byId: creditor.id,
          transactionIDs: transactions.map((t) => t.tId),
          amount: { amount: total, currency: 'EUR', precision: 2 },
        };

        for (const field of ['addressee', 'street', 'postalCode', 'city', 'country'] as const) {
          const withoutField = { ...invoiceRequest };
          delete withoutField[field];
          const res = await request(ctx.app)
            .post('/invoices')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(withoutField);

          expect(res.status, field).to.equal(400);
          expect(res.body.errors[0], field).to.include(`${field}: ${REQUIRED_VALUE().value}`);
        }
      });
    });
    it('should validate the date and maximum field lengths', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const { transactions, total } = await requestToTransaction(
          await createTransactionRequest(debtor.id, creditor.id, 1),
        );
        const invoiceRequest: CreateInvoiceRequest = {
          ...ctx.validInvoiceRequest,
          forId: debtor.id,
          byId: creditor.id,
          transactionIDs: transactions.map((t) => t.tId),
          amount: { amount: total, currency: 'EUR', precision: 2 },
        };

        for (const date of ['garbage', '2026-13-45']) {
          await expectError({ ...invoiceRequest, date }, 'is not a valid Date.');
        }
        for (const field of ['addressee', 'street', 'postalCode', 'city', 'country', 'reference', 'description', 'attention'] as const) {
          await expectError({ ...invoiceRequest, [field]: 'x'.repeat(256) }, 'is too long.');
        }
      });
    });
    it('should verify that the amount matches the selected transactions', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const { transactions, total } = await requestToTransaction(
          await createTransactionRequest(debtor.id, creditor.id, 1),
        );
        const req: CreateInvoiceRequest = {
          ...ctx.validInvoiceRequest,
          forId: debtor.id,
          byId: creditor.id,
          transactionIDs: transactions.map((t) => t.tId),
          amount: { amount: total + 1, currency: 'EUR', precision: 2 },
        };
        await expectError(req, INVALID_INVOICE_AMOUNT().value);
      });
    });
    it('should verify that transactions paid by card terminal cannot be invoiced', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const { transactions, total } = await requestToTransaction(
          await createTransactionRequest(debtor.id, creditor.id, 1),
        );
        await markTransactionPaidByTerminal(transactions[0].tId, creditor);
        const req: CreateInvoiceRequest = {
          ...ctx.validInvoiceRequest,
          forId: debtor.id,
          byId: creditor.id,
          transactionIDs: transactions.map((t) => t.tId),
          amount: { amount: total, currency: 'EUR', precision: 2 },
        };
        await expectError(req, TRANSACTION_PAID_BY_TERMINAL([transactions[0].tId]).value);
      });
    });
    it('should verify that transactionIDs is not empty', async () => {
      const req: CreateInvoiceRequest = { ...ctx.validInvoiceRequest, transactionIDs: [] };
      await expectError(req, NO_TRANSACTION_IDS().value);
    });
    it('should verify that description is a valid string', async () => {
      const transactionIDs = (await Transaction.find({ relations: {
        from: true,
      } })).filter((i) => i.from.id === ctx.validInvoiceRequest.forId).map((t) => t.id);
      const req: CreateInvoiceRequest = { ...ctx.validInvoiceRequest, description: '', transactionIDs };
      await expectError(req, ZERO_LENGTH_STRING().value);
    });
    it('should disallow double invoicing of a transaction', async () => {
      await inUserContext(await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const transactionRequests: TransactionRequest[] = await createTransactionRequest(
            debtor.id, creditor.id, 2,
          );
          const { transactions, total } = await requestToTransaction(transactionRequests);
          const tIds = transactions.map((transaction) => transaction.tId);

          const createInvoiceRequest: CreateInvoiceParams = {
            city: 'city',
            country: 'country',
            postalCode: 'postalCode',
            street: 'street',
            byId: creditor.id,
            addressee: 'Addressee',
            description: 'Description',
            forId: debtor.id,
            transactionIDs: tIds,
            date: new Date().toISOString(),
            reference: 'BAC-41',
            amount: {
              amount: total,
              currency: 'EUR',
              precision: 2,
            },
          };

          const invoiceTransactions = await Transaction.find({ where: { id: In(tIds) }, relations: {
            subTransactions: {
              subTransactionRows: {
                invoice: true,
              },
            },
          } });
          const subIDs: number[] = [];
          invoiceTransactions.forEach((t) => {
            t.subTransactions.forEach((tSub) => {
              tSub.subTransactionRows.forEach((tSubRow) => {
                if (tSubRow.invoice !== undefined) subIDs.push(tSubRow.id);
              });
            });
          });

          await AppDataSource.manager.transaction(async (manager) => {
            return new InvoiceService(manager).createInvoice(createInvoiceRequest, ctx.adminUser);
          });
          await expectError(createInvoiceRequest, (SUBTRANSACTION_ALREADY_INVOICED(subIDs)).value);
        });
    });
  }
  describe('POST /invoices', () => {
    describe('verifyInvoiceRequest Specification', async () => {
      await testValidationOnRoute('post', '/invoices');
    });
    it('should return an HTTP 403 if not admin', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const newRequest = {
          ...ctx.validInvoiceRequest,
          forId: debtor.id,
          byId: creditor.id,
        };
        const res = await request(ctx.app)
          .post('/invoices')
          .set('Authorization', `Bearer ${ctx.token}`)
          .send(newRequest);
        expect(res.status).to.equal(403);
      });
    });
    it('should create an Invoice and return an HTTP 201 if admin', async () => {
      await inUserContext(await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
        // Spent money.
          const transactionRequests: TransactionRequest[] = await createTransactionRequest(
            debtor.id, creditor.id, 2,
          );

          const { transactions, total } = await requestToTransaction(transactionRequests);
          const tIds = transactions.map((transaction) => transaction.tId);
          const newRequest: CreateInvoiceRequest = {
            ...ctx.validInvoiceRequest,
            transactionIDs: tIds,
            forId: debtor.id,
            byId: creditor.id,
            amount: {
              amount: total,
              currency: 'EUR',
              precision: 2,
            },
          };

          await new Promise((f) => setTimeout(f, 500));
          expect((await new BalanceService().getBalance(debtor.id)).amount.amount).is.equal(-1 * total);

          const count = await Invoice.count();
          const res = await request(ctx.app)
            .post('/invoices')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(newRequest);

          expect((await new BalanceService().getBalance(debtor.id)).amount.amount).is.equal(0);
          expect(await Invoice.count()).to.equal(count + 1);

          expect(res.status).to.equal(201);
        });
    });
    it('should allow invoicing users with stale ToS acceptance', async () => {
      await inUserContext(await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const transactionRequests: TransactionRequest[] = await createTransactionRequest(
            debtor.id, creditor.id, 1,
          );
          const { transactions, total } = await requestToTransaction(transactionRequests);
          await TermsOfServiceAcceptance.delete({ userId: debtor.id });
          await TermsOfServiceAcceptance.delete({ userId: creditor.id });

          const newRequest: CreateInvoiceRequest = {
            ...ctx.validInvoiceRequest,
            transactionIDs: transactions.map((transaction) => transaction.tId),
            forId: debtor.id,
            byId: creditor.id,
            amount: {
              amount: total,
              currency: 'EUR',
              precision: 2,
            },
          };

          const count = await Invoice.count();
          const res = await request(ctx.app)
            .post('/invoices')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(newRequest);

          expect(res.status).to.equal(201);
          expect(await Invoice.count()).to.equal(count + 1);
        });
    });
    it('should reject whitespace-only required fields and empty date on POST /invoices', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions, total } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 1),
          );
          const baseRequest: CreateInvoiceRequest = {
            ...ctx.validInvoiceRequest,
            forId: debtor.id,
            byId: creditor.id,
            transactionIDs: transactions.map((t) => t.tId),
            amount: { amount: total, currency: 'EUR', precision: 2 },
          };

          const blankRes = await request(ctx.app)
            .post('/invoices')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ ...baseRequest, street: '   ' });
          expect(blankRes.status).to.equal(400);
          expect(blankRes.body.valid).to.be.false;
          expect(blankRes.body.errors[0]).to.include(ZERO_LENGTH_STRING().value);

          const emptyDateRes = await request(ctx.app)
            .post('/invoices')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ ...baseRequest, date: '' });
          expect(emptyDateRes.status).to.equal(400);
          expect(emptyDateRes.body.valid).to.be.false;
        },
      );
    });
    it('should fill missing address fields from the recipient invoice defaults', async () => {
      await inUserContext(
        await (await UserFactory(await INVOICE_USER())).clone(2),
        async (debtor: User, creditor: User) => {
          await InvoiceUser.save(Object.assign(new InvoiceUser(), {
            userId: debtor.id,
            street: 'Default street',
            postalCode: '1234 AB',
            city: 'Default city',
            country: 'Default country',
            automatic: false,
          }));
          const { transactions, total } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 1),
          );
          const invoiceRequest: CreateInvoiceRequest = {
            ...ctx.validInvoiceRequest,
            forId: debtor.id,
            byId: creditor.id,
            transactionIDs: transactions.map((t) => t.tId),
            amount: { amount: total, currency: 'EUR', precision: 2 },
          };
          for (const field of ['addressee', 'street', 'postalCode', 'city', 'country'] as const) {
            delete invoiceRequest[field];
          }

          const res = await request(ctx.app)
            .post('/invoices')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(invoiceRequest);

          expect(res.status).to.equal(201);
          const body = res.body as InvoiceResponse;
          expect(body.addressee).to.equal(`${debtor.firstName} ${debtor.lastName}`.trim());
          expect(body.street).to.equal('Default street');
          expect(body.postalCode).to.equal('1234 AB');
          expect(body.city).to.equal('Default city');
          expect(body.country).to.equal('Default country');
        },
      );
    });
    it('should map service domain errors to 404, 409 and 400 instead of 500', async () => {
      await inUserContext(
        await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const { transactions, total } = await requestToTransaction(
            await createTransactionRequest(debtor.id, creditor.id, 1),
          );
          const invoiceRequest: CreateInvoiceRequest = {
            ...ctx.validInvoiceRequest,
            forId: debtor.id,
            byId: creditor.id,
            transactionIDs: transactions.map((t) => t.tId),
            amount: { amount: total, currency: 'EUR', precision: 2 },
          };
          const cases = [
            {
              error: new NotFoundError('Transaction not found'),
              status: 404,
              body: { code: 'TRANSACTION_NOT_FOUND', message: 'Transaction not found.' },
            },
            {
              error: new ConflictError('Transaction already invoiced'),
              status: 409,
              body: { code: 'INVOICE_CONFLICT', message: 'Transaction already invoiced' },
            },
            {
              error: new InvalidInputError('The amount must equal the sum of the selected transactions.'),
              status: 400,
              body: {
                code: 'VALIDATION_ERROR',
                message: 'The amount must equal the sum of the selected transactions.',
                valid: false,
                errors: ['The amount must equal the sum of the selected transactions.'],
              },
            },
          ];

          for (const testCase of cases) {
            const stub = sinon.stub(InvoiceService.prototype, 'createInvoice').rejects(testCase.error);
            try {
              // eslint-disable-next-line no-await-in-loop
              const res = await request(ctx.app)
                .post('/invoices')
                .set('Authorization', `Bearer ${ctx.adminToken}`)
                .send(invoiceRequest);
              expect(res.status, testCase.error.name).to.equal(testCase.status);
              expect(res.body, testCase.error.name).to.deep.equal(testCase.body);
            } finally {
              stub.restore();
            }
          }
        },
      );
    });
    it('should filter on invoice status', async () => {
      const sent = (await Invoice.find({ where: { invoiceStatus: true }, relations: {
        invoiceStatus: true,
      } }))
        .filter((i) => i.invoiceStatus[i.invoiceStatus.length - 1].state === InvoiceState.SENT);
      expect(sent.length).to.be.at.least(1);
      expect(sent.length).to.not.equal(await Invoice.count());
      const res = await request(ctx.app)
        .get('/invoices')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ status: 'SENT' });

      expect(res.status).to.equal(200);
      res.body.records.forEach((invoice: InvoiceResponse) => {
        expect(invoice.currentState.state).to.equal('SENT');
      });
    });
  });
  describe('POST /invoices/preview', () => {
    async function createPreviewRequest(debtor: User, creditor: User): Promise<CreateInvoiceRequest> {
      const transactionRequests = await createTransactionRequest(debtor.id, creditor.id, 2);
      const { transactions, total } = await requestToTransaction(transactionRequests);
      return {
        ...ctx.validInvoiceRequest,
        forId: debtor.id,
        byId: creditor.id,
        transactionIDs: transactions.map((transaction) => transaction.tId),
        amount: { amount: total, currency: 'EUR', precision: 2 },
      };
    }

    it('should compile a draft invoice PDF without writing anything', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const previewRequest = await createPreviewRequest(debtor, creditor);
        const counts = await Promise.all([Invoice.count(), Transfer.count(), InvoicePdf.count()]);
        const compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

        try {
          const res = await request(ctx.app)
            .post('/invoices/preview')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(previewRequest);

          expect(res.status).to.equal(200);
          expect(res.header['content-type']).to.equal('application/pdf');
          expect(res.header['content-disposition']).to.match(/\.pdf"; filename\*=UTF-8''[^;]*\.pdf$/);
          expect(compileStub).to.have.been.calledOnce;
          expect(await Promise.all([Invoice.count(), Transfer.count(), InvoicePdf.count()])).to.deep.equal(counts);
        } finally {
          compileStub.restore();
        }
      });
    });

    it('should return raw HTML with a DRAFT sequence placeholder when fileType is HTML', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const previewRequest = await createPreviewRequest(debtor, creditor);
        const compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

        try {
          const res = await request(ctx.app)
            .post('/invoices/preview')
            .query({ fileType: 'HTML' })
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(previewRequest);

          expect(res.status).to.equal(200);
          expect(res.header['content-type']).to.match(/^text\/html/);
          expect(res.text).to.contain('DRAFT');
          expect(res.text).to.contain(previewRequest.addressee);
          expect(compileStub).to.not.have.been.called;
        } finally {
          compileStub.restore();
        }
      });
    });

    it('should escape HTML in preview fields when fileType is HTML', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const previewRequest = await createPreviewRequest(debtor, creditor);
        previewRequest.addressee = '<script>alert(1)</script>';
        const compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

        try {
          const res = await request(ctx.app)
            .post('/invoices/preview')
            .query({ fileType: 'HTML' })
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(previewRequest);

          expect(res.status).to.equal(200);
          expect(res.text).to.not.contain('<script>alert(1)</script>');
          expect(res.text).to.contain('&lt;script&gt;alert(1)&lt;/script&gt;');
          expect(compileStub).to.not.have.been.called;
        } finally {
          compileStub.restore();
        }
      });
    });

    it('should return 400 INVALID_FILTER when fileType is invalid', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const previewRequest = await createPreviewRequest(debtor, creditor);

        const res = await request(ctx.app)
          .post('/invoices/preview')
          .query({ fileType: 'INVALID' })
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(previewRequest);

        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
      });
    });

    it('should return 502 when PDF generation fails', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const previewRequest = await createPreviewRequest(debtor, creditor);
        const compileStub = sinon.stub(PdfCompiler, 'compile').rejects(new PdfError('Failed to generate PDF'));

        try {
          const res = await request(ctx.app)
            .post('/invoices/preview')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(previewRequest);

          expect(res.status).to.equal(502);
          expect(res.body).to.deep.equal({
            code: 'PDF_SERVICE_FAILED',
            message: 'PDF Generator service failed.',
          });
        } finally {
          compileStub.restore();
        }
      });
    });

    it('should return 403 if not admin', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const previewRequest = await createPreviewRequest(debtor, creditor);

        const res = await request(ctx.app)
          .post('/invoices/preview')
          .set('Authorization', `Bearer ${ctx.token}`)
          .send(previewRequest);

        expect(res.status).to.equal(403);
      });
    });

    it('should validate the request body', async () => {
      const res = await request(ctx.app)
        .post('/invoices/preview')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validInvoiceRequest, transactionIDs: [] });

      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
    });
  });
  describe('GET /invoices/eligible-transactions', () => {
    it('should require forId and fromDate', async () => {
      for (const query of [{}, { forId: ctx.localUser.id }, { fromDate: new Date().toISOString() }]) {
        const res = await request(ctx.app)
          .get('/invoices/eligible-transactions')
          .query(query)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
      }
    });
    it('should return eligible non-terminal transactions', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const { transactions } = await requestToTransaction(
          await createTransactionRequest(debtor.id, creditor.id, 2),
        );
        await markTransactionPaidByTerminal(transactions[0].tId, creditor);

        const res = await request(ctx.app)
          .get('/invoices/eligible-transactions')
          .query({ forId: debtor.id, fromDate: new Date(0).toISOString() })
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(ctx.specification.validateModel(
          'PaginatedTransactionResponse',
          res.body,
          false,
          true,
        ).valid).to.be.true;
        expect(res.body.records).to.have.lengthOf(1);
        expect(res.body.records[0].id).to.equal(transactions[1].tId);
        expect(res.body._pagination).to.deep.equal({
          take: defaultPagination(),
          skip: 0,
          count: 1,
        });
      });
    });
    it('should paginate eligible transactions and return the full count', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const { transactions } = await requestToTransaction(
          await createTransactionRequest(debtor.id, creditor.id, 3),
        );
        try {
          const fullRes = await request(ctx.app)
            .get('/invoices/eligible-transactions')
            .query({ forId: debtor.id, fromDate: new Date(0).toISOString(), take: 500 })
            .set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(fullRes.status).to.equal(200);
          const all = fullRes.body.records as TransactionResponse[];
          expect(all).to.have.lengthOf(3);

          const res = await request(ctx.app)
            .get('/invoices/eligible-transactions')
            .query({
              forId: debtor.id,
              fromDate: new Date(0).toISOString(),
              take: 1,
              skip: 1,
            })
            .set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(res.status).to.equal(200);
          expect((res.body.records as TransactionResponse[]).map((t) => t.id)).to.deep.equal([all[1].id]);
          expect(res.body._pagination).to.deep.equal({ take: 1, skip: 1, count: 3 });
        } finally {
          await AppDataSource.manager.delete(Transaction, transactions.map((t) => t.tId));
        }
      });
    });
    it('should return 400 for invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/invoices/eligible-transactions')
        .query({ forId: ctx.localUser.id, fromDate: new Date(0).toISOString(), take: 'invalid' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
    it('should reject malformed query parameters', async () => {
      const res = await request(ctx.app)
        .get('/invoices/eligible-transactions')
        .query({ forId: ctx.localUser.id, fromDate: 'not-a-date' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
  });
  describe('GET /invoices/{id}', () => {
    it('should return correct model', async () => {
      const invoice = (await Invoice.find())[0];
      const res = await request(ctx.app)
        .get(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'InvoiceResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
    });
    it('should return an HTTP 200 and the requested invoice if exists and admin', async () => {
      const invoice = (await Invoice.find())[0];
      const res = await request(ctx.app)
        .get(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect((res.body as InvoiceResponse).id).to.be.equal(invoice.id);
    });
    it('should return an HTTP 200 and the requested invoice if exists and user owns Invoice', async () => {
      const invoice = (await Invoice.find())[0];
      const res = await request(ctx.app)
        .get(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.invoiceToken}`);

      expect(res.status).to.equal(200);
      expect((res.body as InvoiceResponse).id).to.be.equal(invoice.id);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const invoice = (await Invoice.find())[0];
      const res = await request(ctx.app)
        .get(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if invoice does not exist', async () => {
      const count = await Invoice.count();
      const invoice = await Invoice.findOne({ where: { id: count + 1 } });
      expect(invoice).to.be.null;

      const res = await request(ctx.app)
        .get(`/invoices/${count + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 404 instead of 403 for an invoice user requesting an unknown invoice', async () => {
      const count = await Invoice.count();
      const invoice = await Invoice.findOne({ where: { id: count + 1 } });
      expect(invoice).to.be.null;

      const res = await request(ctx.app)
        .get(`/invoices/${count + 1}`)
        .set('Authorization', `Bearer ${ctx.invoiceToken}`);

      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('INVOICE_NOT_FOUND');
    });
    it('should include creditTransfer in the response for a deleted invoice', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const transactionRequests: TransactionRequest[] = await createTransactionRequest(debtor.id, creditor.id, 1);
        const { transactions, total } = await requestToTransaction(transactionRequests);
        const tIds = transactions.map((t) => t.tId);

        const createParams: CreateInvoiceParams = {
          city: 'city', country: 'country', postalCode: 'postalCode', street: 'street',
          reference: 'BAC-41', byId: ctx.adminUser.id, addressee: 'Addressee',
          description: 'Description', forId: debtor.id, date: new Date().toISOString(),
          transactionIDs: tIds, amount: { amount: total, currency: 'EUR', precision: 2 },
        };

        const invoice = await AppDataSource.manager.transaction(async (manager) => {
          return new InvoiceService(manager).createInvoice(createParams, ctx.adminUser);
        });
        await AppDataSource.manager.transaction(async (manager) => {
          return new InvoiceService(manager).deleteInvoice(invoice.id, ctx.adminUser);
        });

        const res = await request(ctx.app)
          .get(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        const body = res.body as InvoiceResponse;
        expect(body.creditTransfer).to.not.be.undefined;
        expect(body.creditTransfer.amountInclVat.amount).to.equal(total);
      });
    });
    it('should not include creditTransfer in the response for a non-deleted invoice', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const transactionRequests: TransactionRequest[] = await createTransactionRequest(debtor.id, creditor.id, 1);
        const { transactions, total } = await requestToTransaction(transactionRequests);
        const tIds = transactions.map((t) => t.tId);

        const createParams: CreateInvoiceParams = {
          city: 'city', country: 'country', postalCode: 'postalCode', street: 'street',
          reference: 'BAC-41', byId: ctx.adminUser.id, addressee: 'Addressee',
          description: 'Description', forId: debtor.id, date: new Date().toISOString(),
          transactionIDs: tIds, amount: { amount: total, currency: 'EUR', precision: 2 },
        };

        const invoice = await AppDataSource.manager.transaction(async (manager) => {
          return new InvoiceService(manager).createInvoice(createParams, ctx.adminUser);
        });

        const res = await request(ctx.app)
          .get(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        const body = res.body as InvoiceResponse;
        expect(body.creditTransfer).to.be.undefined;
      });
    });
  });
  describe('PATCH /invoices/{id}', () => {
    let compileStub: sinon.SinonStub;
    let pdfFilesBefore: Set<string>;

    beforeEach(async () => {
      fs.mkdirSync(INVOICE_PDF_LOCATION, { recursive: true });
      pdfFilesBefore = await currentInvoicePdfLocations();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(async () => {
      compileStub.restore();
      await removeNewInvoicePdfFiles(pdfFilesBefore);
    });

    it('should return an HTTP 200 and update an invoice if admin', async () => {
      const invoice = (await Invoice.find({ relations: {
        invoiceStatus: true,
      } }))
        .filter((i) => i.invoiceStatus[i.invoiceStatus.length - 1].state === InvoiceState.SENT)[0];
      const updateRequest: UpdateInvoiceRequest = {
        addressee: 'Updated-addressee',
        description: 'Updated-description',
        state: 'PAID',
      };

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updateRequest);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'BaseInvoiceResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;

      expect(res.status).to.equal(200);
      const body = res.body as InvoiceResponse;
      expect(body.description).to.equal(updateRequest.description);
      expect(body.addressee).to.equal(updateRequest.addressee);
      expect(body.currentState.state).to.equal(updateRequest.state);
    });
    it('should return an HTTP 400 if an addressing field exceeds 255 characters', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;
      const fields: (keyof UpdateInvoiceRequest)[] = ['addressee', 'street', 'postalCode', 'city', 'country', 'attention', 'reference', 'description'];

      for (const field of fields) {
        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ [field]: 'x'.repeat(256) });

        expect(res.status, field).to.equal(400);
      }
    });
    it('should return an HTTP 400 if a required addressing field is null', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;
      const fields: (keyof UpdateInvoiceRequest)[] = ['addressee', 'street', 'postalCode', 'city', 'country', 'reference'];

      for (const field of fields) {
        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ [field]: null });

        expect(res.status, field).to.equal(400);
      }
    });
    it('should return an HTTP 400 if a required addressing field is empty', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;
      const fields: (keyof UpdateInvoiceRequest)[] = ['addressee', 'street', 'postalCode', 'city', 'country', 'reference'];

      for (const field of fields) {
        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ [field]: '' });

        expect(res.status, field).to.equal(400);
      }
    });
    it('should return an HTTP 400 if attention or description is null', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;

      for (const field of ['attention', 'description'] as const) {
        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ [field]: null });

        expect(res.status, field).to.equal(400);
      }
    });
    it('should allow clearing description and attention', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ description: '', attention: '' });

      expect(res.status).to.equal(200);
      expect((res.body as BaseInvoiceResponse).description).to.equal('');
      expect((res.body as BaseInvoiceResponse).attention).to.equal('');
    });
    it('should reject an amount update', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ amount: { amount: 100, currency: 'EUR', precision: 2 } });

      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 400 if the date is invalid', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;

      for (const date of ['garbage', '2026-13-45']) {
        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ date });

        expect(res.status, date).to.equal(400);
      }
    });
    it('should return an HTTP 400 if byId does not exist', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.CREATED));
      expect(invoice).to.not.be.undefined;
      const byId = (await User.count()) + 1;

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ state: 'SENT', byId });

      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 404 if the invoice does not exist', async () => {
      const id = (await Invoice.count()) + 1;

      const res = await request(ctx.app)
        .patch(`/invoices/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ state: 'SENT' });

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found.',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const invoice = (await Invoice.find())[0];
      const updateRequest: UpdateInvoiceRequest = {
        addressee: 'Updated-addressee',
        description: 'Updated-description',
        state: 'PAID',
      };

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(updateRequest);

      expect(res.status).to.equal(403);
    });
    it('should verify that new invoice state is not the same as current', async () => {
      const invoice = (await Invoice.find({
        relations: { invoiceStatus: true },
        order: { id: 'ASC' },
      })).find((i) => [InvoiceState.CREATED, InvoiceState.SENT]
        .includes(i.invoiceStatus[i.invoiceStatus.length - 1].state));
      expect(invoice).to.not.be.undefined;
      const currentState = invoice.invoiceStatus[invoice.invoiceStatus.length - 1].state;
      const req: UpdateInvoiceRequest = {
        addressee: 'Updated-addressee',
        description: 'Updated-description',
        state: InvoiceState[currentState] as UpdateInvoiceRequest['state'],
      };
      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);

      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include(SAME_INVOICE_STATE().value);
    });
    it('should verify that invoice is not deleted', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.DELETED));
      expect(invoice).to.not.be.undefined;
      const req: UpdateInvoiceRequest = {
        addressee: 'Updated-addressee',
        description: 'Updated-description',
      };

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);

      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include(INVOICE_IS_DELETED().value);
    });
    it('should verify that invoice is not paid', async () => {
      const invoice = ctx.invoices.find((i) => InvoiceService.isState(i, InvoiceState.PAID));
      expect(invoice).to.not.be.undefined;
      const req: UpdateInvoiceRequest = {
        addressee: 'Updated-addressee',
        description: 'Updated-description',
      };

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);

      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include(INVOICE_IS_PAID().value);
    });

    async function updatableInvoices(): Promise<Invoice[]> {
      return (await Invoice.find({ relations: { invoiceStatus: true, transfer: true }, order: { id: 'ASC' } }))
        .filter((i) => ![InvoiceState.PAID, InvoiceState.DELETED]
          .includes(i.invoiceStatus[i.invoiceStatus.length - 1].state));
    }

    it('should record every changed field of the update', async () => {
      const [invoice] = await updatableInvoices();
      expect(invoice).to.not.be.undefined;
      const updateRequest: UpdateInvoiceRequest = {
        street: `${invoice.street}-updated`,
        attention: `${invoice.attention}-updated`,
        date: '2020-01-01T00:00:00.000Z',
        // Unchanged, so it must not show up in the recorded changes.
        city: invoice.city,
      };

      const res = await request(ctx.app)
        .patch(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updateRequest);
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.INVOICE_UPDATE, entityId: String(invoice.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.changes).to.deep.equal({
        street: { before: invoice.street, after: updateRequest.street },
        attention: { before: invoice.attention, after: updateRequest.attention },
        date: { before: invoice.date.toISOString(), after: updateRequest.date },
      });
    });
    it('should reject a PATCH to DELETED and leave the invoice untouched', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const entityId = String(invoice.id);
        const statusCount = await InvoiceStatus.count({ where: { invoice: { id: invoice.id } } });
        const transferCount = await Transfer.count();

        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'DELETED', street: 'Ignored-street' });

        expect(res.status).to.equal(400);
        expect(res.body.valid).to.be.false;
        expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);

        const reloaded = await Invoice.findOneOrFail({
          where: { id: invoice.id },
          relations: { invoiceStatus: true },
        });
        expect(reloaded.invoiceStatus[reloaded.invoiceStatus.length - 1].state).to.equal(InvoiceState.CREATED);
        expect(await InvoiceStatus.count({ where: { invoice: { id: invoice.id } } })).to.equal(statusCount);
        expect(await Transfer.count()).to.equal(transferCount);
        expect(await AuditLogEntry.count({
          where: { action: AuditAction.INVOICE_DELETE, entityId },
        })).to.equal(0);
      });
    });
    it('should reject moving an invoice state backwards', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const toSent = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'SENT' });
        expect(toSent.status).to.equal(200);

        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'CREATED' });

        expect(res.status).to.equal(400);
        expect(res.body.valid).to.be.false;
        expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
        expect(res.body.errors[0]).to.include(INVALID_INVOICE_STATE_TRANSITION().value);

        const reloaded = await Invoice.findOneOrFail({
          where: { id: invoice.id },
          relations: { invoiceStatus: true },
        });
        expect(reloaded.invoiceStatus[reloaded.invoiceStatus.length - 1].state).to.equal(InvoiceState.SENT);
      });
    });
    it('should allow skipping forward to PAID from CREATED', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'PAID' });

        expect(res.status).to.equal(200);
        expect((res.body as BaseInvoiceResponse).currentState.state).to.equal('PAID');
      });
    });
    it('should allow updating with a stale ToS user as byId', async () => {
      await inUserContext(await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
          await TermsOfServiceAcceptance.delete({ userId: creditor.id });

          const res = await request(ctx.app)
            .patch(`/invoices/${invoice.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ state: 'SENT', byId: creditor.id });

          expect(res.status).to.equal(200);
          expect((res.body as BaseInvoiceResponse).currentState.state).to.equal('SENT');
        });
    });
    it('should still answer 200 when storing the PDF fails', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        compileStub.rejects(new PdfError('Failed to generate PDF'));

        const res = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'SENT' });

        expect(res.status).to.equal(200);
        expect((res.body as BaseInvoiceResponse).currentState.state).to.equal('SENT');
        expect(await InvoicePdf.count({ where: { invoice: { id: invoice.id } } })).to.equal(0);
      });
    });
  });
  describe('DELETE /invoices/{id}', () => {
    let compileStub: sinon.SinonStub;
    let pdfFilesBefore: Set<string>;

    beforeEach(async () => {
      fs.mkdirSync(INVOICE_PDF_LOCATION, { recursive: true });
      pdfFilesBefore = await currentInvoicePdfLocations();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(async () => {
      compileStub.restore();
      await removeNewInvoicePdfFiles(pdfFilesBefore);
    });

    it('should return an HTTP 200 and delete the requested invoice if exists and admin', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

        const res = await request(ctx.app)
          .delete(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(204);
        expect(res.body).to.be.empty;
      });
    });
    it('should return an HTTP 204 and delete a SENT invoice if admin', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const sent = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'SENT' });
        expect(sent.status).to.equal(200);

        const res = await request(ctx.app)
          .delete(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(204);
        const reloaded = await Invoice.findOneOrFail({
          where: { id: invoice.id },
          relations: { invoiceStatus: true },
        });
        expect(reloaded.invoiceStatus[reloaded.invoiceStatus.length - 1].state).to.equal(InvoiceState.DELETED);
      });
    });
    it('should return an HTTP 409 and keep the invoice paid if invoice is paid', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const paid = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'PAID' });
        expect(paid.status).to.equal(200);

        for (const backwardState of ['SENT', 'CREATED'] as const) {
          // eslint-disable-next-line no-await-in-loop
          const backward = await request(ctx.app)
            .patch(`/invoices/${invoice.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ state: backwardState });
          expect(backward.status).to.equal(400);
          expect(backward.body.valid).to.be.false;
          expect(backward.body.errors[0]).to.include(INVOICE_IS_PAID().value);
        }
        const transferCount = await Transfer.count();
        const balance = await new BalanceService().getBalance(debtor.id);

        const res = await request(ctx.app)
          .delete(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'INVOICE_CONFLICT',
          message: INVOICE_IS_PAID().value,
        });
        expect(await Transfer.count()).to.equal(transferCount);
        expect((await new BalanceService().getBalance(debtor.id)).amount.amount).to.equal(balance.amount.amount);

        const reloaded = await Invoice.findOneOrFail({
          where: { id: invoice.id },
          relations: { invoiceStatus: true },
        });
        expect(reloaded.invoiceStatus[reloaded.invoiceStatus.length - 1].state).to.equal(InvoiceState.PAID);
        expect(await AuditLogEntry.count({
          where: { action: AuditAction.INVOICE_DELETE, entityId: String(invoice.id) },
        })).to.equal(0);
      });
    });
    it('should return an HTTP 409 and not debit a soft-deleted recipient', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        await User.update(debtor.id, { deleted: true });
        const transferCount = await Transfer.count();

        const res = await request(ctx.app)
          .delete(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'INVOICE_CONFLICT',
          message: INVOICE_RECIPIENT_DELETED().value,
        });
        expect(await Transfer.count()).to.equal(transferCount);

        const reloaded = await Invoice.findOneOrFail({
          where: { id: invoice.id },
          relations: { invoiceStatus: true },
        });
        expect(reloaded.invoiceStatus.some((s) => s.state === InvoiceState.DELETED)).to.be.false;
      });
    });
    it('should answer 409 and only delete once for concurrent deletes', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const transferCount = await Transfer.count();

        const [first, second] = await Promise.all([
          request(ctx.app)
            .delete(`/invoices/${invoice.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`),
          request(ctx.app)
            .delete(`/invoices/${invoice.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`),
        ]);

        expect([first.status, second.status].sort((a, b) => a - b)).to.deep.equal([204, 409]);
        const rejected = first.status === 409 ? first : second;
        expect(rejected.body).to.deep.equal({
          code: 'INVOICE_CONFLICT',
          message: INVOICE_IS_DELETED().value,
        });
        expect(await Transfer.count()).to.equal(transferCount + 1);
        expect(await InvoiceStatus.count({
          where: { invoice: { id: invoice.id }, state: InvoiceState.DELETED },
        })).to.equal(1);
      });
    });
    it('should record who deleted the invoice', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

        const res = await request(ctx.app)
          .delete(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(204);

        const entry = await AuditLogEntry.findOne({
          where: { action: AuditAction.INVOICE_DELETE, entityId: String(invoice.id) },
        });
        expect(entry).to.not.be.null;
        expect(entry.actor.id).to.equal(ctx.adminUser.id);
      });
    });
    it('should record nothing when the invoice does not exist', async () => {
      const count = await Invoice.count();

      const res = await request(ctx.app)
        .delete(`/invoices/${count + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);

      expect(await AuditLogEntry.count({
        where: { action: AuditAction.INVOICE_DELETE, entityId: String(count + 1) },
      })).to.equal(0);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const invoice = (await Invoice.find())[0];

      const res = await request(ctx.app)
        .delete(`/invoices/${invoice.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 409 and not create a second credit transfer if invoice is already deleted', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);

        const first = await request(ctx.app)
          .delete(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(first.status).to.equal(204);
        const transferCount = await Transfer.count();
        const balance = await new BalanceService().getBalance(debtor.id);

        const second = await request(ctx.app)
          .delete(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(second.status).to.eq(409);
        expect(second.body).to.deep.equal({
          code: 'INVOICE_CONFLICT',
          message: INVOICE_IS_DELETED().value,
        });
        expect(await Transfer.count()).to.equal(transferCount);
        expect((await new BalanceService().getBalance(debtor.id)).amount.amount).to.equal(balance.amount.amount);
      });
    });
    it('should return an HTTP 404 if invoice does not exist', async () => {
      const count = await Invoice.count();
      const invoice = await Invoice.findOne({ where: { id: count + 1 } });
      expect(invoice).to.be.null;

      const res = await request(ctx.app)
        .delete(`/invoices/${count + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
    });
  });

  describe('GET /invoices/drift', () => {
    it('should return a paginated drift response', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const cents = invoice.transfer.amountInclVat.getAmount();
        await Transfer.update(invoice.transfer.id, {
          amountInclVat: DineroTransformer.Instance.from(cents + 200),
        });

        try {
          const res = await request(ctx.app)
            .get('/invoices/drift')
            .query({ take: 1, skip: 0 })
            .set('Authorization', `Bearer ${ctx.adminToken}`);

          expect(res.status).to.equal(200);
          expect(ctx.specification.validateModel(
            'PaginatedInvoiceDriftResponse', res.body, false, true,
          ).valid).to.be.true;
          // eslint-disable-next-line no-underscore-dangle
          const pagination = res.body._pagination as PaginationResult;
          expect(pagination.take).to.equal(1);
          expect(pagination.skip).to.equal(0);
          expect(pagination.count).to.be.at.least(1);
          expect(res.body.records.length).to.be.at.most(1);
          expect(res.body.records.map((r: { invoice: BaseInvoiceResponse }) => r.invoice.id)).to.not.be.empty;
        } finally {
          await Transfer.update(invoice.transfer.id, {
            amountInclVat: DineroTransformer.Instance.from(cents),
          });
        }
      });
    });
    it('should return an HTTP 400 for invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/invoices/drift')
        .query({ take: 'not-a-number' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_FILTER',
        message: 'Invalid pagination parameters',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/invoices/drift')
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
  });

  describe('GET /invoices/{id}/pdf/download', () => {
    let compileStub: sinon.SinonStub;
    let pdfFilesBefore: Set<string>;

    beforeEach(async () => {
      fs.mkdirSync(INVOICE_PDF_LOCATION, { recursive: true });
      pdfFilesBefore = await currentInvoicePdfLocations();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(async () => {
      compileStub.restore();
      await removeNewInvoicePdfFiles(pdfFilesBefore);
    });

    it('should return the stored PDF for an authenticated caller', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        compileStub.resolves(Buffer.from('stored PDF'));
        const sent = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'SENT' });
        expect(sent.status).to.equal(200);
        compileStub.resetHistory();

        const res = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdf/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .buffer(true);

        expect(res.status).to.equal(200);
        expect(res.header['content-type']).to.equal('application/pdf');
        expect(res.header['content-disposition']).to.include(`invoice-${invoice.id}.pdf`);
        expect(Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text)).to.deep.equal(Buffer.from('stored PDF'));
        expect(compileStub).to.not.have.been.called;
      });
    });
    it('should render a draft invoice live without storing it', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        compileStub.resolves(Buffer.from('live PDF'));

        const download = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdf/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .buffer(true);

        expect(download.status).to.equal(200);
        expect(download.header['content-type']).to.equal('application/pdf');
        expect(Buffer.isBuffer(download.body) ? download.body : Buffer.from(download.text))
          .to.deep.equal(Buffer.from('live PDF'));
        expect(compileStub).to.have.been.calledOnce;

        const versions = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(versions.status).to.equal(200);
        expect(versions.body).to.deep.equal([]);
        expect(await InvoicePdf.count({ where: { invoice: { id: invoice.id } } })).to.equal(0);
      });
    });
    it('should return 404 if the invoice does not exist', async () => {
      const res = await request(ctx.app)
        .get('/invoices/999/pdf/download')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found.',
      });
    });
    it('should return 502 when PDF generation fails on download', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        compileStub.rejects(new PdfError('Failed to generate PDF'));

        const res = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdf/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(502);
        expect(res.body).to.deep.equal({
          code: 'PDF_SERVICE_FAILED',
          message: 'PDF Generator service failed.',
        });
      });
    });
    it('should return 403 if not admin', async () => {
      const invoice = (await Invoice.find())[0];
      expect(invoice).to.not.be.null;

      const res = await request(ctx.app)
        .get(`/invoices/${invoice.id}/pdf/download`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
  });

  describe('GET /invoices/{id}/pdfs', () => {
    let compileStub: sinon.SinonStub;
    let pdfFilesBefore: Set<string>;

    beforeEach(async () => {
      fs.mkdirSync(INVOICE_PDF_LOCATION, { recursive: true });
      pdfFilesBefore = await currentInvoicePdfLocations();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(async () => {
      compileStub.restore();
      await removeNewInvoicePdfFiles(pdfFilesBefore);
    });

    it('should keep both versions when a sent invoice is edited', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        compileStub.onFirstCall().resolves(Buffer.from('first version'));
        compileStub.onSecondCall().resolves(Buffer.from('second version'));

        const sent = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'SENT' });
        expect(sent.status).to.equal(200);

        const initial = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(initial.status).to.equal(200);
        expect(initial.body).to.have.length(1);
        const firstVersion = initial.body[0];
        expect(firstVersion.createdAt).to.be.a('string');
        expect(sent.body.pdf).to.equal((await InvoicePdf.findOneByOrFail({ id: firstVersion.id })).downloadName);

        const edited = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ description: 'Edited description' });
        expect(edited.status).to.equal(200);

        const versions = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(versions.status).to.equal(200);
        expect(versions.body).to.have.length(2);
        expect(versions.body[1].id).to.equal(firstVersion.id);
        expect(versions.body[0].id).to.be.greaterThan(versions.body[1].id);
        expect(edited.body.pdf).to.equal((await InvoicePdf.findOneByOrFail({ id: versions.body[0].id })).downloadName);
        expect(compileStub).to.have.been.calledTwice;

        const older = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs/${firstVersion.id}/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .buffer(true);
        expect(older.status).to.equal(200);
        expect(older.header['content-disposition']).to.include(`invoice-${invoice.id}-${firstVersion.id}.pdf`);
        expect(Buffer.isBuffer(older.body) ? older.body : Buffer.from(older.text))
          .to.deep.equal(Buffer.from('first version'));

        const newer = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs/${versions.body[0].id}/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .buffer(true);
        expect(newer.status).to.equal(200);
        expect(Buffer.isBuffer(newer.body) ? newer.body : Buffer.from(newer.text))
          .to.deep.equal(Buffer.from('second version'));
      });
    });
    it('should let the recipient list and download their own invoice versions', async () => {
      const invoiceUsers = await UserFactory(await INVOICE_USER());
      await inUserContext(invoiceUsers.clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        compileStub.resolves(Buffer.from('recipient PDF'));

        const sent = await request(ctx.app)
          .patch(`/invoices/${invoice.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ state: 'SENT' });
        expect(sent.status).to.equal(200);

        const recipientToken = await signTokenFor(debtor, ctx.tokenHandler);
        const list = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs`)
          .set('Authorization', `Bearer ${recipientToken}`);
        expect(list.status).to.equal(200);
        expect(list.body).to.have.length(1);

        const download = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs/${list.body[0].id}/download`)
          .set('Authorization', `Bearer ${recipientToken}`)
          .buffer(true);
        expect(download.status).to.equal(200);
        expect(Buffer.isBuffer(download.body) ? download.body : Buffer.from(download.text))
          .to.deep.equal(Buffer.from('recipient PDF'));

        const otherList = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs`)
          .set('Authorization', `Bearer ${ctx.token}`);
        expect(otherList.status).to.equal(403);

        const otherDownload = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs/${list.body[0].id}/download`)
          .set('Authorization', `Bearer ${ctx.token}`);
        expect(otherDownload.status).to.equal(403);
      });
    });
    it('should return 404 if the invoice does not exist', async () => {
      const res = await request(ctx.app)
        .get('/invoices/999/pdfs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found.',
      });
    });
    it('should return 403 if not admin', async () => {
      const invoice = (await Invoice.find())[0];
      expect(invoice).to.not.be.null;

      const res = await request(ctx.app)
        .get(`/invoices/${invoice.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
  });

  describe('GET /invoices/{id}/pdfs/{pdfId}/download', () => {
    let compileStub: sinon.SinonStub;
    let pdfFilesBefore: Set<string>;

    beforeEach(async () => {
      fs.mkdirSync(INVOICE_PDF_LOCATION, { recursive: true });
      pdfFilesBefore = await currentInvoicePdfLocations();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(async () => {
      compileStub.restore();
      await removeNewInvoicePdfFiles(pdfFilesBefore);
    });

    it('should return 404 PDF_NOT_FOUND for a pdf of another invoice', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const otherInvoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        compileStub.resolves(Buffer.from('PDF content'));

        for (const id of [otherInvoice.id, invoice.id]) {
          // eslint-disable-next-line no-await-in-loop
          const sent = await request(ctx.app)
            .patch(`/invoices/${id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ state: 'SENT' });
          expect(sent.status).to.equal(200);
        }

        const versions = await request(ctx.app)
          .get(`/invoices/${otherInvoice.id}/pdfs`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(versions.status).to.equal(200);
        expect(versions.body).to.have.length(1);

        const res = await request(ctx.app)
          .get(`/invoices/${invoice.id}/pdfs/${versions.body[0].id}/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'PDF_NOT_FOUND',
          message: 'Invoice PDF not found.',
        });
      });
    });
    it('should return 404 if the invoice does not exist', async () => {
      const res = await request(ctx.app)
        .get('/invoices/999/pdfs/1/download')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'INVOICE_NOT_FOUND',
        message: 'Invoice not found.',
      });
    });
    it('should return 403 if not admin', async () => {
      const invoice = (await Invoice.find())[0];
      expect(invoice).to.not.be.null;

      const res = await request(ctx.app)
        .get(`/invoices/${invoice.id}/pdfs/1/download`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
  });

  describe('/invoices/users/{id}', () => {
    describe('GET /invoices/users/{id}', () => {
      it('should return an HTTP 403 if not admin', async () => {
        const invoiceUser = await InvoiceUser.findOne({ where: { user: { deleted: false, type: UserType.INVOICE } }, relations: {
          user: true,
        } });
        expect(invoiceUser).to.not.be.null;

        const res = await request(ctx.app)
          .get(`/invoices/users/${invoiceUser.userId}`)
          .set('Authorization', `Bearer ${ctx.token}`);

        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INSUFFICIENT_PERMISSIONS',
          message: 'You have insufficient permissions for the requested action.',
        });
      });
      it('should return an HTTP 200 and the InvoiceUser if admin', async () => {
        const invoiceUser = await InvoiceUser.findOne({ where: { user: { deleted: false, type: UserType.INVOICE } }, relations: {
          user: true,
        } });
        expect(invoiceUser).to.not.be.null;

        const res = await request(ctx.app)
          .get(`/invoices/users/${invoiceUser.userId}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        const validation = ctx.specification.validateModel(
          'InvoiceUserResponse',
          res.body,
          false,
          true,
        );
        expect(validation.valid).to.be.true;
      });
      it('should return an HTTP 404 if user is not found', async () => {
        const count = await User.count();
        const user = await User.findOne({ where: { id: count + 1 } });
        expect(user).to.be.null;

        const res = await request(ctx.app)
          .get(`/invoices/users/${count + 1}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
        });
      });
      it('should return an HTTP 404 if user has no matched InvoiceUser', async () => {
        const invoiceUser = await InvoiceUser.findOne({ where: { userId: ctx.invoiceUser.id } });
        expect(invoiceUser).to.be.null;

        const res = await request(ctx.app)
          .get(`/invoices/users/${ctx.invoiceUser.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'INVOICE_USER_NOT_FOUND',
          message: 'Invoice User not found.',
        });
      });
      it('should return an HTTP 200 and the InvoiceUser for an ORGAN user', async () => {
        await inUserContext(await (await UserFactory(await ORGAN_USER())).clone(1),
          async (organ: User) => {
            await InvoiceUser.save(Object.assign(new InvoiceUser(), {
              automatic: false,
              city: 'Eindhoven',
              country: 'Nederland',
              postalCode: '5612 AE',
              street: 'Groene Loper 5',
              userId: organ.id,
            }));

            const res = await request(ctx.app)
              .get(`/invoices/users/${organ.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`);

            expect(res.status).to.equal(200);
            expect(ctx.specification.validateModel(
              'InvoiceUserResponse',
              res.body,
              false,
              true,
            ).valid).to.be.true;
          });
      });
      it('should return an HTTP 400 if user is not of type INVOICE or ORGAN', async () => {
        const user = await User.findOne({ where: { type: Not(In([UserType.INVOICE, UserType.ORGAN])) } });
        expect(user).to.not.be.null;

        const res = await request(ctx.app)
          .get(`/invoices/users/${user.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(400);
        expect(res.body).to.deep.equal({
          code: 'INVALID_USER_TYPE',
          message: `User is of type ${UserType[user.type]} and not of type INVOICE or ORGAN.`,
        });
      });
    });
    describe('DELETE /invoices/users/{id}', () => {
      it('should return an HTTP 403 if not admin', async () => {
        const invoiceUser = await InvoiceUser.findOne({ where: { user: { deleted: false, type: UserType.INVOICE } }, relations: {
          user: true,
        } });
        expect(invoiceUser).to.not.be.null;

        const res = await request(ctx.app)
          .delete(`/invoices/users/${invoiceUser.userId}`)
          .set('Authorization', `Bearer ${ctx.token}`);

        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INSUFFICIENT_PERMISSIONS',
          message: 'You have insufficient permissions for the requested action.',
        });
      });
      it('should return an HTTP 204 and delete the InvoiceUser', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            // Create invoice User
            const invoiceUser = Object.assign(new InvoiceUser(), {
              automatic: false,
              city: 'city',
              country: 'country',
              postalCode: 'postalCode',
              street: 'street',
              userId: user.id,
            });
            await InvoiceUser.save(invoiceUser);

            const res = await request(ctx.app)
              .delete(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`);

            expect(res.status).to.equal(204);
            expect(res.body).to.be.empty;

            const deleted = await InvoiceUser.findOne({ where: { userId: user.id }, relations: {
              user: true,
            } });
            expect(deleted).to.be.null;
          });
      });
      it('should return an HTTP 404 if user is not found', async () => {
        const count = await User.count();
        const user = await User.findOne({ where: { id: count + 1 } });
        expect(user).to.be.null;

        const res = await request(ctx.app)
          .delete(`/invoices/users/${count + 1}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
        });
      });
      it('should return an HTTP 404 if the user has no invoice defaults', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            const res = await request(ctx.app)
              .delete(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`);

            expect(res.status).to.equal(404);
            expect(res.body).to.deep.equal({
              code: 'INVOICE_USER_NOT_FOUND',
              message: 'Invoice User not found.',
            });
            expect(await AuditLogEntry.count({
              where: { action: AuditAction.INVOICE_USER_DELETE, entityId: String(user.id) },
            })).to.equal(0);
          });
      });
      it('should return an HTTP 400 and keep defaults if user is not of type INVOICE or ORGAN', async () => {
        await inUserContext(await (await UserFactory()).clone(1),
          async (user: User) => {
            await InvoiceUser.save(Object.assign(new InvoiceUser(), {
              automatic: false,
              city: 'city',
              country: 'country',
              postalCode: 'postalCode',
              street: 'street',
              userId: user.id,
            }));

            const res = await request(ctx.app)
              .delete(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`);

            expect(res.status).to.equal(400);
            expect(res.body).to.deep.equal({
              code: 'INVALID_USER_TYPE',
              message: `User is of type ${UserType[user.type]} and not of type INVOICE or ORGAN.`,
            });
            expect(await InvoiceUser.findOne({ where: { userId: user.id } })).to.not.be.null;
            expect(await AuditLogEntry.count({
              where: { action: AuditAction.INVOICE_USER_DELETE, entityId: String(user.id) },
            })).to.equal(0);
          });
      });
      it('should record who deleted the defaults', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            await InvoiceUser.save(Object.assign(new InvoiceUser(), {
              automatic: false,
              city: 'city',
              country: 'country',
              postalCode: 'postalCode',
              street: 'street',
              userId: user.id,
            }));

            const res = await request(ctx.app)
              .delete(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`);
            expect(res.status).to.equal(204);

            const entry = await AuditLogEntry.findOne({
              where: { action: AuditAction.INVOICE_USER_DELETE, entityId: String(user.id) },
            });
            expect(entry).to.not.be.null;
            expect(entry.actor.id).to.equal(ctx.adminUser.id);
            expect(entry.entityType).to.equal(AuditEntityType.INVOICE_USER);
            expect(entry.changes).to.deep.equal({
              street: { before: 'street', after: null },
              postalCode: { before: 'postalCode', after: null },
              city: { before: 'city', after: null },
              country: { before: 'country', after: null },
              automatic: { before: false, after: null },
            });
          });
      });
    });
    describe('PUT /invoices/users/{id}', () => {
      it('should return an HTTP 200 and the updated InvoiceUser if admin', async () => {
        const invoiceUser = await InvoiceUser.findOne({ where: { user: { deleted: false, type: UserType.INVOICE } }, relations: {
          user: true,
        } });
        expect(invoiceUser).to.not.be.null;

        const update: UpdateInvoiceUserRequest = {
          automatic: false,
          city: 'Eindhoven',
          country: 'Nederland',
          postalCode: '5612 AE',
          street: 'Groene Loper 5 ',
        };

        const res = await request(ctx.app)
          .put(`/invoices/users/${invoiceUser.userId}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(update);

        expect(res.status).to.equal(200);
        const validation = ctx.specification.validateModel(
          'InvoiceUserResponse',
          res.body,
          false,
          true,
        );
        expect(validation.valid).to.be.true;

        for (let updateKey in update) {
          // @ts-ignore
          expect(update[updateKey]).to.equal(res.body[updateKey]);
        }
      });
      it('should return an HTTP 200 if user is of type ORGAN', async () => {
        const u = await (await UserFactory(await ORGAN_USER())).get();
        const update: UpdateInvoiceUserRequest = {
          automatic: false,
          city: 'Eindhoven',
          country: 'Nederland',
          postalCode: '5612 AE',
          street: 'Groene Loper 5 ',
        };

        const res = await request(ctx.app)
          .put(`/invoices/users/${u.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(update);

        expect(res.status).to.equal(200);
      });
      it('should create an InvoiceUser if admin and if it does not exist', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {

            let invoiceUser = await InvoiceUser.findOne({ where: { userId: user.id } });
            expect(invoiceUser).to.be.null;

            const update: UpdateInvoiceUserRequest = {
              automatic: false,
              city: 'Eindhoven',
              country: 'Nederland',
              postalCode: '5612 AE',
              street: 'Groene Loper 5 ',
            };

            const res = await request(ctx.app)
              .put(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`)
              .send(update);

            expect(res.status).to.equal(200);
            const validation = ctx.specification.validateModel(
              'InvoiceUserResponse',
              res.body,
              false,
              true,
            );
            expect(validation.valid).to.be.true;

            invoiceUser = await InvoiceUser.findOne({ where: { userId: user.id } });
            expect(invoiceUser).to.not.be.null;

            for (let updateKey in update) {
              // @ts-ignore
              expect(update[updateKey]).to.equal(res.body[updateKey]);
            }
          });
      });
      it('should return an HTTP 403 if not admin', async () => {
        const invoiceUser = await InvoiceUser.findOne({ where: { user: { deleted: false, type: UserType.INVOICE } }, relations: {
          user: true,
        } });
        expect(invoiceUser).to.not.be.null;

        const update: UpdateInvoiceUserRequest = {
          automatic: false,
          city: 'Eindhoven',
          country: 'Nederland',
          postalCode: '5612 AE',
          street: 'Groene Loper 5 ',
        };

        const res = await request(ctx.app)
          .put(`/invoices/users/${invoiceUser.userId}`)
          .set('Authorization', `Bearer ${ctx.token}`)
          .send(update);

        expect(res.status).to.equal(403);
      });
      it('should return an HTTP 404 if user is not  found', async () => {
        const count = await User.count();
        const user = await User.findOne({ where: { id: count + 1 } });
        expect(user).to.be.null;

        const update: UpdateInvoiceUserRequest = {
          automatic: false,
          city: 'Eindhoven',
          country: 'Nederland',
          postalCode: '5612 AE',
          street: 'Groene Loper 5 ',
        };

        const res = await request(ctx.app)
          .put(`/invoices/users/${count + 1}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(update);

        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'USER_NOT_FOUND',
          message: 'User not found.',
        });
      });
      it('should return an HTTP 400 if user is not of type INVOICE or ORGAN', async () => {
        const user = await User.findOne({ where: { type: Not(In([UserType.INVOICE, UserType.ORGAN])) } });
        expect(user).to.not.be.null;

        const update: UpdateInvoiceUserRequest = {
          automatic: false,
          city: 'Eindhoven',
          country: 'Nederland',
          postalCode: '5612 AE',
          street: 'Groene Loper 5 ',
        };

        const res = await request(ctx.app)
          .put(`/invoices/users/${user.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(update);

        expect(res.status).to.equal(400);
        expect(res.body).to.deep.equal({
          code: 'INVALID_USER_TYPE',
          message: `User is of type ${UserType[user.type]} and not of type INVOICE or ORGAN.`,
        });
      });
      it('should reject address fields longer than 255 characters without saving or auditing', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            await InvoiceUser.save(Object.assign(new InvoiceUser(), {
              automatic: false,
              city: 'city',
              country: 'country',
              postalCode: 'postalCode',
              street: 'street',
              userId: user.id,
            }));
            const update: UpdateInvoiceUserRequest = {
              automatic: false,
              city: 'city',
              country: 'country',
              postalCode: 'postalCode',
              street: 'street',
            };
            for (const field of ['street', 'postalCode', 'city', 'country'] as const) {
              // eslint-disable-next-line no-await-in-loop
              const res = await request(ctx.app)
                .put(`/invoices/users/${user.id}`)
                .set('Authorization', `Bearer ${ctx.adminToken}`)
                .send({ ...update, [field]: 'a'.repeat(256) });

              expect(res.status).to.equal(400);
              expect(res.body.valid).to.be.false;
              expect(res.body.errors[0]).to.include(`${field}:`);
              expect(res.body.errors[0]).to.include(MAX_STRING_SIZE().value);
            }

            const stored = await InvoiceUser.findOne({ where: { userId: user.id } });
            expect(stored.street).to.equal(update.street);
            expect(await AuditLogEntry.count({
              where: { action: AuditAction.INVOICE_USER_UPDATE, entityId: String(user.id) },
            })).to.equal(0);
          });
      });
      it('should reject empty address fields without saving or auditing', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            const update: UpdateInvoiceUserRequest = {
              automatic: false,
              city: 'city',
              country: 'country',
              postalCode: 'postalCode',
              street: 'street',
            };
            for (const field of ['street', 'postalCode', 'city', 'country'] as const) {
              // eslint-disable-next-line no-await-in-loop
              const res = await request(ctx.app)
                .put(`/invoices/users/${user.id}`)
                .set('Authorization', `Bearer ${ctx.adminToken}`)
                .send({ ...update, [field]: '' });

              expect(res.status).to.equal(400);
              expect(res.body.valid).to.be.false;
              expect(res.body.errors[0]).to.include(`${field}:`);
              expect(res.body.errors[0]).to.include(ZERO_LENGTH_STRING().value);
            }

            expect(await InvoiceUser.findOne({ where: { userId: user.id } })).to.be.null;
            expect(await AuditLogEntry.count({
              where: { action: AuditAction.INVOICE_USER_UPDATE, entityId: String(user.id) },
            })).to.equal(0);
          });
      });
      it('should reject whitespace-only address fields without saving or auditing', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            const update: UpdateInvoiceUserRequest = {
              automatic: false,
              city: 'city',
              country: 'country',
              postalCode: 'postalCode',
              street: 'street',
            };
            for (const field of ['street', 'postalCode', 'city', 'country'] as const) {
              // eslint-disable-next-line no-await-in-loop
              const res = await request(ctx.app)
                .put(`/invoices/users/${user.id}`)
                .set('Authorization', `Bearer ${ctx.adminToken}`)
                .send({ ...update, [field]: '   ' });

              expect(res.status).to.equal(400);
              expect(res.body.valid).to.be.false;
              expect(res.body.errors[0]).to.include(`${field}:`);
              expect(res.body.errors[0]).to.include(ZERO_LENGTH_STRING().value);
            }

            expect(await InvoiceUser.findOne({ where: { userId: user.id } })).to.be.null;
            expect(await AuditLogEntry.count({
              where: { action: AuditAction.INVOICE_USER_UPDATE, entityId: String(user.id) },
            })).to.equal(0);
          });
      });
      it('should record null changes when defaults are unchanged', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            const defaults: UpdateInvoiceUserRequest = {
              automatic: true,
              city: 'Eindhoven',
              country: 'Nederland',
              postalCode: '5612 AE',
              street: 'Groene Loper 5',
            };
            await InvoiceUser.save(Object.assign(new InvoiceUser(), {
              ...defaults,
              userId: user.id,
            }));

            const res = await request(ctx.app)
              .put(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`)
              .send(defaults);
            expect(res.status).to.equal(200);

            const entry = await AuditLogEntry.findOne({
              where: { action: AuditAction.INVOICE_USER_UPDATE, entityId: String(user.id) },
            });
            expect(entry).to.not.be.null;
            expect(entry.changes).to.be.null;
          });
      });
      it('should record the created defaults and actor', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            const update: UpdateInvoiceUserRequest = {
              automatic: false,
              city: 'Eindhoven',
              country: 'Nederland',
              postalCode: '5612 AE',
              street: 'Groene Loper 5',
            };

            const res = await request(ctx.app)
              .put(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`)
              .send(update);
            expect(res.status).to.equal(200);

            const entry = await AuditLogEntry.findOne({
              where: { action: AuditAction.INVOICE_USER_UPDATE, entityId: String(user.id) },
            });
            expect(entry).to.not.be.null;
            expect(entry.actor.id).to.equal(ctx.adminUser.id);
            expect(entry.entityType).to.equal(AuditEntityType.INVOICE_USER);
            expect(entry.changes).to.deep.equal({
              street: { before: null, after: update.street },
              postalCode: { before: null, after: update.postalCode },
              city: { before: null, after: update.city },
              country: { before: null, after: update.country },
              automatic: { before: null, after: update.automatic },
            });
          });
      });
      it('should record only the changed defaults and actor', async () => {
        await inUserContext(await (await UserFactory(await INVOICE_USER())).clone(1),
          async (user: User) => {
            await InvoiceUser.save(Object.assign(new InvoiceUser(), {
              automatic: true,
              city: 'Eindhoven',
              country: 'Nederland',
              postalCode: '5612 AE',
              street: 'Groene Loper 5',
              userId: user.id,
            }));
            const update: UpdateInvoiceUserRequest = {
              automatic: false,
              city: 'Amsterdam',
              country: 'Nederland',
              postalCode: '5612 AE',
              street: 'Groene Loper 5',
            };

            const res = await request(ctx.app)
              .put(`/invoices/users/${user.id}`)
              .set('Authorization', `Bearer ${ctx.adminToken}`)
              .send(update);
            expect(res.status).to.equal(200);

            const entry = await AuditLogEntry.findOne({
              where: { action: AuditAction.INVOICE_USER_UPDATE, entityId: String(user.id) },
            });
            expect(entry).to.not.be.null;
            expect(entry.actor.id).to.equal(ctx.adminUser.id);
            expect(entry.entityType).to.equal(AuditEntityType.INVOICE_USER);
            expect(entry.changes).to.deep.equal({
              city: { before: 'Eindhoven', after: 'Amsterdam' },
              automatic: { before: true, after: false },
            });
          });
      });
    });
  });
});
