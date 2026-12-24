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

import { DataSource, IsNull, Not } from 'typeorm';
import express, { Application } from 'express';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import { SwaggerSpecification } from 'swagger-model-validator';
import log4js, { Logger } from 'log4js';
import sinon from 'sinon';
import TransactionController from '../../../src/controller/transaction-controller';
import Transaction from '../../../src/entity/transactions/transaction';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import SellerPayout from '../../../src/entity/transactions/payout/seller-payout';
import Transfer from '../../../src/entity/transactions/transfer';
import Database from '../../../src/database/database';
import seedDatabase from '../../seed';
import Swagger from '../../../src/start/swagger';
import TokenHandler from '../../../src/authentication/token-handler';
import User, { UserType } from '../../../src/entity/user/user';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { BaseTransactionResponse } from '../../../src/controller/response/transaction-response';
import { verifyBaseTransactionEntity } from '../validators';
import RoleManager from '../../../src/rbac/role-manager';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import { defaultPagination, maxPagination, PaginationResult } from '../../../src/helpers/pagination';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { truncateAllTables } from '../../helpers/database-helpers';
import generateBalance, { finishTestDB } from '../../helpers/test-helpers';
import BalanceService from '../../../src/service/balance-service';
import dinero from 'dinero.js';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import { PdfError } from '../../../src/errors';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import TerminalPayment from '../../../src/entity/transactions/terminal/terminal-payment';
import TransactionPdfService from '../../../src/service/pdf/transaction-pdf-service';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import ProductService from '../../../src/service/product-service';
import ContainerService from '../../../src/service/container-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import Role from '../../../src/entity/rbac/role';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import { SELLER_ROLE } from '../../../src/rbac/default-roles';
import { createValidTransactionRequestPOS, getPOSOwnedBy } from '../../helpers/transaction-factory';
import { PointOfSaleWithContainersResponse } from '../../../src/controller/response/point-of-sale-response';

describe('TransactionController', (): void => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: TransactionController,
    userToken: string,
    adminToken: string,
    organMemberToken: string,
    organ: User,
    transaction: Transaction,
    users: User[],
    transactions: Transaction[],
    validTransReq: TransactionRequest,
    swaggerspec: SwaggerSpecification,
    logger: Logger,
    tokenHandler: TokenHandler,
  };

  beforeAll(async function test(): Promise<void> {
    const logger: Logger = log4js.getLogger('TransactionControllerTest');
    logger.level = 'ALL';
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    const app = express();
    const database = await seedDatabase();
    const { users, pointOfSaleRevisions } = database;

    const pos = pointOfSaleRevisions.filter((p) => p.pointOfSale.deletedAt == null)[0];
    const conts = pos.containers.filter((c) => c.container.deletedAt == null).slice(0, 2);
    const products = conts.map((c) => c.products.filter((p) => p.product.deletedAt == null).slice(0, 2));
    // users[6] is the admin who owns this POS's containers, and a buyer cannot be a seller.
    const validTransReq: TransactionRequest = {
      from: users[2].id,
      createdBy: users[6].id,
      subTransactions: conts.map((c, i) => (
        {
          to: c.container.owner.id,
          container: {
            id: c.containerId,
            revision: c.revision,
          },
          subTransactionRows: products[i].map((p, i2) => (
            {
              product: {
                id: p.productId,
                revision: p.revision,
              },
              amount: i2 + 1,
              totalPriceInclVat: p.priceInclVat.multiply(i2 + 1).toObject(),
            }
          )),
          totalPriceInclVat: products[i].reduce((total, p, i2) => total
            .add(p.priceInclVat.multiply(i2 + 1)), dinero({ amount: 0 })).toObject(),
        }
      )),
      pointOfSale: {
        id: pos.pointOfSaleId,
        revision: pos.revision,
      },
      totalPriceInclVat: products.reduce((total1, prods) => total1
        .add(prods.reduce((total2, p, i) => total2
          .add(p.priceInclVat.multiply(i + 1)), dinero({ amount: 0 })),
        ), dinero({ amount: 0 })).toObject(),
    };
    ctx = {
      logger,
      connection,
      app,
      organ: undefined,
      swaggerspec: undefined,
      specification: undefined,
      controller: undefined,
      userToken: undefined,
      adminToken: undefined,
      organMemberToken: undefined,
      transaction: undefined,
      tokenHandler: undefined,
      validTransReq,
      ...database,
    };

    ctx.tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const settingsStore = ServerSettingsStore.getInstance();
    await settingsStore.initialize();

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();
    ctx.userToken = await signTokenFor(ctx.users[0], ctx.tokenHandler);
    ctx.adminToken = await signTokenFor(ctx.users[6], ctx.tokenHandler, 'nonce admin');
    ctx.organMemberToken = await signTokenFor(ctx.users[1], ctx.tokenHandler, 'nonce organ', [ctx.users[0]]);

    ctx.specification = await Swagger.initialize(ctx.app);
    ctx.swaggerspec = await Swagger.importSpecification();
    ctx.controller = new TransactionController({
      specification: ctx.specification,
      roleManager,
    });

    ctx.app.use(express.json());
    ctx.app.use(new TokenMiddleware({
      tokenHandler: ctx.tokenHandler,
      refreshFactor: 0.5,
    }).getMiddleware());
    ctx.app.use('/transactions', ctx.controller.getRouter());
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  /**
   * Creates a new transaction and marks it as paid by a card terminal.
   */
  async function createTerminalPaidTransaction(): Promise<number> {
    const createRes = await request(ctx.app)
      .post('/transactions')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send(ctx.validTransReq);
    expect(createRes.status).to.equal(201);
    const transaction = await Transaction.findOne({ where: { id: createRes.body.id } });

    const stripePaymentIntent = await StripePaymentIntent.save({
      stripeId: `FakeTerminalPaymentIntent_transaction_${transaction.id}`,
      amount: dinero(ctx.validTransReq.totalPriceInclVat as any),
      paymentIntentStatuses: [],
    } as StripePaymentIntent);
    await TerminalPayment.save({
      stripePaymentIntent,
      finalTransaction: transaction,
      createdBy: ctx.users[6],
    } as TerminalPayment);

    return transaction.id;
  }

  async function createTillAccount(canGoIntoDebt: boolean): Promise<User> {
    return User.save({
      firstName: 'Point of Sale',
      type: UserType.POINT_OF_SALE,
      active: true,
      tosRequired: false,
      canGoIntoDebt,
    } as User);
  }

  describe('GET /transactions', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBaseTransactionResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should only return transactions on the given invoice', async () => {
      const { invoiceId } = await SubTransactionRow.findOneOrFail({ where: { invoiceId: Not(IsNull()) } });
      const rows = await SubTransactionRow.find({
        where: { invoiceId }, relations: { subTransaction: { transaction: true } },
      });
      const res = await request(ctx.app)
        .get('/transactions')
        .query({ invoiceId, take: maxPagination() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.records.map((t: BaseTransactionResponse) => t.id))
        .to.have.members([...new Set(rows.map((r) => r.subTransaction.transaction.id))]);
    });

    it('should return all transactions if admin', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const transactions = res.body.records as BaseTransactionResponse[];
      const pagination = res.body._pagination as PaginationResult;

      expect(transactions.length).to.equal(pagination.take);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(ctx.swaggerspec, transaction);
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(ctx.transactions.length);
    });

    it('should return forbidden when user is not admin', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return return correct transactions when fromId param is set', async () => {
      const fromId = 1;

      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromId });
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions.filter(
        (transaction) => transaction.from.id === fromId,
      );

      const transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(actualTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
        expect(transaction.from.id).to.equal(fromId);
      });
    });

    it('should return 400 when fromId is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromId: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
      expect(res.body.message).to.be.a('string');
    });

    it('should filter by single and array transactionId query params', async () => {
      const firstId = ctx.transactions[0].id;
      const twoIds = [ctx.transactions[0].id, ctx.transactions[1].id];

      const singleRes = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ transactionId: firstId });
      expect(singleRes.status).to.equal(200);
      expect((singleRes.body.records as BaseTransactionResponse[]).map((t) => t.id)).to.deep.equal([firstId]);

      const multiRes = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ transactionId: twoIds });
      expect(multiRes.status).to.equal(200);
      expect((multiRes.body.records as BaseTransactionResponse[]).map((t) => t.id)).to.deep.equalInAnyOrder(twoIds);

      const badRes = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ transactionId: [firstId, 'not-a-number'] });
      expect(badRes.status).to.equal(400);
      expect(badRes.body.code).to.equal('INVALID_FILTER');
    });

    it('should return return correct transactions when createdById param is set', async () => {
      const createdById = 1;

      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ createdById });
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions.filter(
        (transaction) => transaction.createdBy.id === createdById,
      );

      const transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(actualTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
        expect(transaction.createdBy.id).to.equal(createdById);
      });
    });

    it('should return 400 when createdById is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ createdById: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return return correct transactions when toId param is set', async () => {
      const toId = 7;

      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ toId });
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions
        .filter((transactions) => transactions.subTransactions
          .some((subTransaction) => subTransaction.to.id === toId));

      const transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(actualTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
      });
    });

    it('should return 400 when toId is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ toId: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return correct transactions when fromDate is set', async () => {
      let fromDate = new Date(ctx.transactions[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      let res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate });
      expect(res.status).to.equal(200);

      let transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      const pagination = defaultPagination();
      expect(transactions.length).to.equal(pagination);
      transactions.forEach((t) => {
        verifyBaseTransactionEntity(spec, t);
        expect(new Date(t.createdAt)).to.be.greaterThan(fromDate);
      });

      fromDate = new Date(ctx.transactions[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate });
      expect(res.status).to.equal(200);
      transactions = res.body.records as BaseTransactionResponse[];

      expect(transactions.length).to.equal(0);
    });

    it('should return 400 when fromDate is not a date', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return correct transactions when tillDate is set', async () => {
      let tillDate = new Date(ctx.transactions[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      let res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ tillDate });
      expect(res.status).to.equal(200);

      let transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      const pagination = defaultPagination();
      expect(transactions.length).to.equal(pagination);
      transactions.map((t: BaseTransactionResponse): undefined => {
        verifyBaseTransactionEntity(spec, t);
        expect(new Date(t.createdAt)).to.be.lessThan(tillDate);
        return undefined;
      });

      tillDate = new Date(ctx.transactions[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ tillDate });
      expect(res.status).to.equal(200);
      transactions = res.body.records as BaseTransactionResponse[];

      expect(transactions.length).to.equal(0);
    });

    it('should return 400 when tillDate is not a date', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ tillDate: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return correct transactions when productId is set', async () => {
      const productId = 44;

      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ productId });
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.subTransactions
          .some((subTransaction) => subTransaction.subTransactionRows
            .some((subTransactionRow) => subTransactionRow.product.product.id === productId)));

      const transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(actualTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
      });
    });

    it('should return correct transactions when productId and productRevision are set', async () => {
      const productId = 44;
      const productRevision = 2;

      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ productId, productRevision });
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.subTransactions
          .some((subTransaction) => subTransaction.subTransactionRows
            .some((subTransactionRow) => subTransactionRow.product.product.id === productId
              && subTransactionRow.product.revision === productRevision)));

      const transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(actualTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
      });
    });

    it('should return 400 when only productRevision is set', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ productRevision: 2 });
      expect(res.status).to.equal(400);
    });

    it('should return 400 when productId is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ productId: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return 400 when productRevision is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ productId: 44, productRevision: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should adhere to pagination take', async () => {
      const take = 30;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take });
      expect(res.status).to.equal(200);

      const transactions = res.body.records as BaseTransactionResponse[];
      const pagination = res.body._pagination as PaginationResult;
      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(take);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
      });

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(ctx.transactions.length);
    });

    it('should return 400 when take is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should adhere to pagination skip', async () => {
      const skip = 180;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ skip });
      expect(res.status).to.equal(200);

      const transactions = res.body.records as BaseTransactionResponse[];
      const pagination = res.body._pagination as PaginationResult;
      const spec = await Swagger.importSpecification();

      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(ctx.transactions.length);
    });

    it('should return 400 when skip is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ skip: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return all transactions except from the user themself', async () => {
      const excludeFromId = ctx.users[0].id;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ excludeFromId, take: 500 });

      expect(res.status).to.equal(200);
      const transactions = res.body.records as BaseTransactionResponse[];
      const actualTransactions = ctx.transactions.filter(
        (transaction) => transaction.from.id !== excludeFromId,
      );

      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(actualTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
      });
    });

    it('should return all transactions created by the user for someone else', async () => {
      // Existing tokens don't have the correct transactions to test
      const u = ctx.users.find((us) => us.id === 15);
      const userId = u.id;
      const token = await signTokenFor(u, ctx.tokenHandler);

      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${token}`)
        .query({ createdById: userId, excludeFromId: userId });

      expect(res.status).to.equal(200);
      const transactions = res.body.records as BaseTransactionResponse[];
      expect(transactions.length).to.not.equal(0);

      const databaseTransactions = ctx.transactions.filter(
        (transaction) => transaction.createdBy.id === userId && transaction.from.id !== userId,
      );

      expect(transactions.length).to.equal(databaseTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(ctx.swaggerspec, transaction);
      });
    });

    it('should return all transactions except for the ones createdby a user themself', async () => {
      const excludeById = 7;
      const take = maxPagination();

      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take, excludeById });
      expect(res.status).to.equal(200);

      const actualTransactions = ctx.transactions
        .filter((transactions) => transactions.createdBy.id != excludeById);

      const transactions = res.body.records as BaseTransactionResponse[];
      const spec = await Swagger.importSpecification();
      expect(transactions.length).to.equal(actualTransactions.length);
      transactions.forEach((transaction: BaseTransactionResponse) => {
        verifyBaseTransactionEntity(spec, transaction);
      });
    });

    it('should return 400 when excludeById is not a number', async () => {
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ skip: '42 is erg Vo' });
      expect(res.status).to.equal(400);
    });

    it('should return transactions where user is directly connected by from', async () => {
      const fromId = ctx.users[0].id;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ fromId });
      expect(res.status).to.equal(200);

      const expected = ctx.transactions.filter(
        (t) => t.from.id === fromId,
      );
      const transactions = res.body.records as BaseTransactionResponse[];
      expect(transactions.length).to.equal(expected.length);
      transactions.forEach((t) => {
        expect(t.from.id).to.equal(fromId);
      });
    });

    it('should return forbidden if user is not directly connected by from', async () => {
      const fromId = ctx.users[2].id;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ fromId });
      expect(res.status).to.equal(403);
    });

    it('should return transactions where user is directly connected by to', async () => {
      const toId = ctx.users[0].id;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ toId });
      expect(res.status).to.equal(200);

      const expected = ctx.transactions.filter(
        (t) => t.subTransactions.some((st) => st.to.id === toId),
      );
      const transactions = res.body.records as BaseTransactionResponse[];
      expect(transactions.length).to.equal(expected.length);
    });

    it('should return forbidden if user is not directly connected by to', async () => {
      const toId = ctx.users[2].id;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ toId });
      expect(res.status).to.equal(403);
    });

    it('should return organ from filterRelation when filtering by an organ in the token', async () => {
      const req = (query: Record<string, string>) => ({
        query,
        token: { user: { id: 1 }, organs: [{ id: 50 }] },
      } as any);

      expect(await TransactionController.filterRelation(req({ toId: '50' }))).to.equal('organ');
      expect(await TransactionController.filterRelation(req({ fromId: '50' }))).to.equal('organ');
      expect(await TransactionController.filterRelation(req({ createdById: '50' }))).to.equal('organ');
      expect(await TransactionController.filterRelation(req({ toId: '99' }))).to.equal('all');
    });

    it('should not let an organ member list personal purchases of a fellow member', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (member: User, fellow: User) => {
        const organ = await User.save({
          firstName: 'Shared',
          lastName: 'Organ',
          type: UserType.ORGAN,
          active: true,
          tosRequired: false,
        } as User);
        await OrganMembership.save({ user: member, organ, index: 0 } as OrganMembership);
        await OrganMembership.save({ user: fellow, organ, index: 1 } as OrganMembership);
        const token = await signTokenFor(member, ctx.tokenHandler, 'shared-organ', [organ]);

        const list = (query: Record<string, number>) => request(ctx.app)
          .get('/transactions')
          .set('Authorization', `Bearer ${token}`)
          .query(query);

        expect((await list({ fromId: fellow.id })).status).to.equal(403);
        expect((await list({ createdById: fellow.id })).status).to.equal(403);
        expect((await list({ toId: organ.id })).status).to.equal(200);
      });
    });

    it('should return transactions where user is directly connected by createdBy', async () => {
      const createdById = ctx.users[0].id;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ createdById });
      expect(res.status).to.equal(200);

      const expected = ctx.transactions.filter(
        (t) => t.createdBy.id === createdById,
      );
      const transactions = res.body.records as BaseTransactionResponse[];
      expect(transactions.length).to.equal(expected.length);
    });

    it('should return forbidden if user is not directly connected by createdBy', async () => {
      const createdById = ctx.users[2].id;
      const res = await request(ctx.app)
        .get('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ createdById });
      expect(res.status).to.equal(403);
    });
  });


  describe('GET /transactions/{id}', () => {
    async function getTillSale(): Promise<{ pointOfSale: PointOfSale, sale: Transaction }> {
      const pointOfSales = await PointOfSale.find({
        where: { deletedAt: IsNull() },
        relations: { user: true },
      });
      for (const pointOfSale of pointOfSales) {
        const sale = ctx.transactions.find((transaction) => transaction.pointOfSale.pointOfSale.id === pointOfSale.id
          && transaction.subTransactions.length > 0
          && transaction.from.id !== pointOfSale.user.id
          && transaction.createdBy.id !== pointOfSale.user.id
          && transaction.subTransactions.every((sub) => sub.to.id !== pointOfSale.user.id));
        if (sale) return { pointOfSale, sale };
      }
      expect.fail('No seeded sale at a live point of sale');
    }

    it('lets the signed-in cashier open a receipt they created for another buyer', async () => {
      const sale = ctx.transactions.find((t) => t.createdBy.type === UserType.MEMBER
        && t.createdBy.id !== t.from.id && t.createdBy.id !== t.id);
      const tillId = sale.pointOfSale.pointOfSale.id;
      const cashierToken = await signTokenFor(sale.createdBy, ctx.tokenHandler, 'cashier', [], tillId);
      const res = await request(ctx.app)
        .get(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${cashierToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.id).to.equal(sale.id);
      expect(res.body.from.id).to.equal(sale.from.id);
      expect(res.body.subTransactions).to.be.an('array').that.is.not.empty;

      const other = ctx.users.find((u) => u.type === UserType.MEMBER && u.id !== sale.from.id && u.id !== sale.createdBy.id);
      const otherToken = await signTokenFor(other, ctx.tokenHandler, 'other', [], tillId);
      const denied = await request(ctx.app)
        .get(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${otherToken}`);
      expect(denied.status).to.equal(403);
    });

    it('should return HTTP 200 and transaction if connected via organ', async () => {
      const trans = await Transaction.findOne({ relations: {
        from: true,
      }, where: { from: { id: ctx.users[0].id } } });
      expect(trans).to.not.be.undefined;
      const res = await request(ctx.app)
        .get(`/transactions/${trans.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);
      expect(res.status).to.equal(200);
      const valid = ctx.specification.validateModel(
        'TransactionResponse',
        res.body,
        false,
        true);
      expect(valid.valid).to.be.true;
      expect(res.body.id).to.equal(trans.id);
      expect(res.body.paidByTerminal).to.be.false;
    });
    it('should return paidByTerminal true for a transaction paid by card terminal', async () => {
      const id = await createTerminalPaidTransaction();
      const res = await request(ctx.app)
        .get(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.paidByTerminal).to.be.true;
    });
    it('should return paidByTerminal in the transaction list', async () => {
      const id = await createTerminalPaidTransaction();
      const res = await request(ctx.app)
        .get('/transactions')
        .query({ fromId: ctx.validTransReq.from, take: maxPagination() })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const records = res.body.records as BaseTransactionResponse[];
      expect(records.find((t) => t.id === id).paidByTerminal).to.be.true;
      expect(records.filter((t) => t.id !== id).some((t) => t.paidByTerminal === false)).to.be.true;
    });
    it.each(['wallet', 'till'])('lets buyers open their own receipt with a %s session', async (session) => {
      const buyer = ctx.users[0];
      const sale = ctx.transactions.find((t) => t.from.id === buyer.id);
      const token = session === 'wallet' ? ctx.userToken
        : await signTokenFor(buyer, ctx.tokenHandler, 'buyer', [], sale.pointOfSale.pointOfSale.id);
      const res = await request(ctx.app)
        .get(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
      expect(res.body.id).to.equal(sale.id);
    });
    it('should allow a seller organ member to view a receipt when their organ is a subTransaction seller on another organ POS', async () => {
      const baseTx = await Transaction.findOne({
        relations: {
          from: true,
          createdBy: true,
          subTransactions: { to: true, container: true },
          pointOfSale: { pointOfSale: { owner: true } },
        },
        where: { id: ctx.transactions[0].id },
      });
      expect(baseTx).to.not.be.null;
      const sellerOrgan = await User.save(
        Object.assign(new User(), {
          firstName: 'SharedTillSellerOrgan',
          lastName: '',
          email: '',
          type: UserType.ORGAN,
          active: true,
        }),
      );
      const sharedSale = await Transaction.save(
        Object.assign(new Transaction(), {
          from: baseTx.from,
          createdBy: baseTx.createdBy,
          pointOfSale: baseTx.pointOfSale,
          subTransactions: [
            {
              to: sellerOrgan,
              container: baseTx.subTransactions[0].container,
              subTransactionRows: [],
            },
          ],
        }),
      );

      try {
        const sellerMember = await User.save(
          Object.assign(new User(), {
            firstName: 'SharedTill',
            lastName: 'Seller',
            email: 'shared-till-seller@sudosos.nl',
            type: UserType.MEMBER,
            active: true,
            ofAge: true,
          }),
        );
        await OrganMembership.save(
          Object.assign(new OrganMembership(), {
            user: sellerMember,
            organ: sellerOrgan,
            index: 0,
          }),
        );
        const sellerToken = await signTokenFor(sellerMember, ctx.tokenHandler, 'seller-subtx', [sellerOrgan]);

        const allowed = await request(ctx.app)
          .get(`/transactions/${sharedSale.id}`)
          .set('Authorization', `Bearer ${sellerToken}`);
        expect(allowed.status).to.equal(200);
        expect(allowed.body.id).to.equal(sharedSale.id);

        const unrelatedOrgan = await User.save(
          Object.assign(new User(), {
            firstName: 'UnrelatedOrgan',
            lastName: '',
            email: '',
            type: UserType.ORGAN,
            active: true,
          }),
        );
        const unrelatedMember = await User.save(
          Object.assign(new User(), {
            firstName: 'Unrelated',
            lastName: 'Seller',
            email: 'unrelated-seller@sudosos.nl',
            type: UserType.MEMBER,
            active: true,
            ofAge: true,
          }),
        );
        await OrganMembership.save(
          Object.assign(new OrganMembership(), {
            user: unrelatedMember,
            organ: unrelatedOrgan,
            index: 0,
          }),
        );
        const unrelatedToken = await signTokenFor(unrelatedMember, ctx.tokenHandler, 'unrelated-subtx', [unrelatedOrgan]);

        const denied = await request(ctx.app)
          .get(`/transactions/${sharedSale.id}`)
          .set('Authorization', `Bearer ${unrelatedToken}`);
        expect(denied.status).to.equal(403);
      } finally {
        await Transaction.remove(sharedSale);
      }
    });
    it('should return HTTP 403 if not admin and not connected via organ', async () => {
      const trans = await Transaction.findOne({ relations: {
        from: true,
      }, where: { from: { id: ctx.users[3].id } } });
      expect(trans).to.not.be.undefined;
      const res = await request(ctx.app)
        .get(`/transactions/${trans.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('lets a till read a sale of someone else rung up at its own point of sale', async () => {
      const { pointOfSale, sale } = await getTillSale();
      const token = await signTokenFor(pointOfSale.user, ctx.tokenHandler, 'till');
      const res = await request(ctx.app)
        .get(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
      expect(res.body.id).to.equal(sale.id);
      expect(res.body.from.id).to.equal(sale.from.id);
      expect(res.body.subTransactions).to.be.an('array').that.is.not.empty;
    });
    it('keeps a till of another point of sale out of a sale', async () => {
      const { pointOfSale, sale } = await getTillSale();
      const otherPos = (await PointOfSale.find({
        where: { deletedAt: IsNull() },
        relations: { user: true },
      })).find((pos) => pos.id !== pointOfSale.id);
      expect(otherPos).to.not.be.undefined;
      const otherSale = ctx.transactions.find((transaction) => transaction.pointOfSale.pointOfSale.id === otherPos.id);
      expect(otherSale).to.not.be.undefined;

      const ownTillToken = await signTokenFor(pointOfSale.user, ctx.tokenHandler, 'till');
      const otherTillToken = await signTokenFor(otherPos.user, ctx.tokenHandler, 'other till');
      const ownTillAtOther = await request(ctx.app)
        .get(`/transactions/${otherSale.id}`)
        .set('Authorization', `Bearer ${ownTillToken}`);
      expect(ownTillAtOther.status).to.equal(403);
      const otherTillAtOwn = await request(ctx.app)
        .get(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${otherTillToken}`);
      expect(otherTillAtOwn.status).to.equal(403);
    });
    it('keeps a till from altering or deleting its own point of sale sale', async () => {
      const { pointOfSale, sale } = await getTillSale();
      const token = await signTokenFor(pointOfSale.user, ctx.tokenHandler, 'till');
      const put = await request(ctx.app)
        .put(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${token}`)
        .send(ctx.validTransReq);
      expect(put.status).to.equal(403);
      const del = await request(ctx.app)
        .delete(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(del.status).to.equal(403);
    });
    it('reads a sale of a soft-deleted point of sale safely', async () => {
      const { pointOfSale, sale } = await getTillSale();
      const token = await signTokenFor(pointOfSale.user, ctx.tokenHandler, 'till');
      await PointOfSale.getRepository().softDelete(pointOfSale.id);
      try {
        const res = await request(ctx.app)
          .get(`/transactions/${sale.id}`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).to.equal(200);
        expect(res.body.id).to.equal(sale.id);
      } finally {
        await PointOfSale.getRepository().restore(pointOfSale.id);
      }
    });
    it('keeps an unrelated ordinary user out of a sale', async () => {
      const { pointOfSale, sale } = await getTillSale();
      const stranger = ctx.users.find((user) => user.active
        && user.type === UserType.LOCAL_USER
        && user.id !== sale.from.id
        && user.id !== sale.createdBy.id
        && user.id !== pointOfSale.owner.id
        && !sale.subTransactions.some((sub) => sub.to.id === user.id));
      expect(stranger).to.not.be.undefined;
      const token = await signTokenFor(stranger, ctx.tokenHandler, 'stranger');
      const res = await request(ctx.app)
        .get(`/transactions/${sale.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(403);
    });
  });

  /** Buy one more of the first product; everything but the rows and totals stays the same. */
  function withOneMoreOfFirstRow(req: TransactionRequest): TransactionRequest {
    const updateReq = JSON.parse(JSON.stringify(req)) as TransactionRequest;
    const sub = updateReq.subTransactions[0];
    const row = sub.subTransactionRows[0];
    const unitPrice = row.totalPriceInclVat.amount / row.amount;
    row.amount += 1;
    row.totalPriceInclVat.amount += unitPrice;
    sub.totalPriceInclVat.amount += unitPrice;
    updateReq.totalPriceInclVat.amount += unitPrice;
    return updateReq;
  }

  describe('POST /transactions', () => {
    it('should return an HTTP 200 and the saved transaction when user is admin', async () => {
      const res = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validTransReq);
      expect(res.status).to.equal(201);
      expect(ctx.specification.validateModel(
        'TransactionResponse',
        res.body,
        false,
        false,
      ).valid).to.be.true;
    });
    it('should return an HTTP 403 if user is not connected to createdBy via organ', async () => {
      await inUserContext(await (await UserFactory()).clone(2),
        async (user: User, otherUser: User) => {
          const canBuyToken = await ctx.tokenHandler.signToken({ user, roles: ['Buyer'] }, '39');
          const req : TransactionRequest = {
            ...ctx.validTransReq,
            createdBy: otherUser.id,
            from: user.id,
          };
          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${canBuyToken}`)
            .send(req);
          expect(res.status).to.equal(403);
        });
    });
    it('should return an HTTP 200 and the saved transaction when user is connected to createdBy via organ', async () => {
      await inUserContext(await (await UserFactory()).clone(2),
        async (user: User, otherUser: User) => {
          const organ = await User.save({
            firstName: 'POS',
            lastName: 'Organ',
            type: UserType.ORGAN,
            active: true,
            deleted: false,
            tosRequired: false,
          } as User);
          await (Object.assign(new OrganMembership(), {
            user,
            organ,
            index: 0,
          })).save();
          await (Object.assign(new OrganMembership(), {
            user: otherUser,
            organ,
            index: 1,
          })).save();

          const pos = await getPOSOwnedBy(organ.id);
          const req = await createValidTransactionRequestPOS(user.id, organ.id, 1, pos);
          req.createdBy = otherUser.id;

          // Use signTokenFor which gives LOCAL_USER full production roles including AuthorizedBuyer (create.all)
          const userToken = await signTokenFor(user, ctx.tokenHandler, 'organ-test');
          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${userToken}`)
            .send(req);
          expect(res.status).to.equal(201);
        });
    });
    it('should return an HTTP 403 when an unauthorized buyer creates a transaction for another user', async () => {
      const res = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(ctx.validTransReq);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 400 if the request is invalid', async () => {
      const badReq = {
        ...ctx.validTransReq,
        from: 0,
      } as TransactionRequest;
      const res = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(badReq);
      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 409 if the user has insufficient balance and cannot go into debt', async () => {
      const noDebtUser = await User.save({
        firstName: 'noDebt',
        lastName: 'user',
        active: true,
        deleted: false,
        type: UserType.LOCAL_USER,
        tosRequired: false,
        canGoIntoDebt: false,
      } as User);

      const badReq = {
        ...ctx.validTransReq,
        from: noDebtUser.id,
      } as TransactionRequest;

      const res = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(badReq);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_BALANCE',
        message: 'Insufficient balance.',
      });
    });

    it.each([false, true])('should return an HTTP 400 if the buyer is a till account with canGoIntoDebt %s', async (canGoIntoDebt) => {
      const till = await createTillAccount(canGoIntoDebt);
      for (const createdBy of [ctx.validTransReq.createdBy, till.id]) {
        const res = await request(ctx.app)
          .post('/transactions')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...ctx.validTransReq, from: till.id, createdBy });
        expect(res.status).to.equal(400);
        expect(res.body).to.deep.equal({ code: 'INVALID_TRANSACTION', message: 'Invalid transaction.' });
      }
      expect(await Transaction.countBy({ from: { id: till.id } })).to.equal(0);
    });

    it('should return an HTTP 400 if the buyer is an integration account', async () => {
      const integration = await User.save({
        firstName: 'Integration',
        type: UserType.INTEGRATION,
        active: true,
        tosRequired: false,
        canGoIntoDebt: true,
      } as User);
      const res = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validTransReq, from: integration.id });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({ code: 'INVALID_TRANSACTION', message: 'Invalid transaction.' });
    });

    // Only MariaDB (the coverage-mariadb CI job) interleaves these requests; SQLite runs them one by one.
    it('should let only one of several parallel purchases spend the same balance', async () => {
      const buyer = await User.save({
        firstName: 'parallel',
        lastName: 'buyer',
        active: true,
        deleted: false,
        type: UserType.LOCAL_USER,
        tosRequired: false,
        canGoIntoDebt: false,
      } as User);
      const purchase = { ...ctx.validTransReq, from: buyer.id } as TransactionRequest;
      await generateBalance(purchase.totalPriceInclVat.amount, buyer.id);

      const send = () => request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(purchase);
      const statuses = (await Promise.all([send(), send(), send(), send()])).map((res) => res.status).sort();

      expect(statuses).to.deep.equal([201, 409, 409, 409]);
      expect((await new BalanceService().getBalance(buyer.id)).amount.amount).to.equal(0);
    });

    describe('POS token verification for lesser tokens', () => {
      it('should return HTTP 201 when the token has no posId and strictPosToken is true', async () => {
        await ServerSettingsStore.getInstance().setSetting('strictPosToken', true);
        
        const token = await ctx.tokenHandler.signToken({
          user: ctx.users[0],
          roles: ['Buyer'],
        }, '39');

        // Update request to use the token user so policy passes
        const testReq = {
          ...ctx.validTransReq,
          from: ctx.users[0].id,
          createdBy: ctx.users[0].id,
        };

        // Token without posId should work fine
        ctx.users[0].canGoIntoDebt = true;
        await ctx.users[0].save();
        
        const res = await request(ctx.app)
          .post('/transactions')
          .set('Authorization', `Bearer ${token}`)
          .send(testReq);
        
        expect(res.status).to.equal(201);
      });

      it('should return HTTP 403 when lesser token posId does not match transaction posId', async () => {
        const lesserToken = await ctx.tokenHandler.signToken({
          user: ctx.users[0],
          roles: ['Buyer'],
          posId: 999,
        }, '39');

        // Update request to use the token user so policy passes
        const testReq = {
          ...ctx.validTransReq,
          from: ctx.users[0].id,
          createdBy: ctx.users[0].id,
        };

        // The token's posId 999 does not match the request's point of sale.
        const res = await request(ctx.app)
          .post('/transactions')
          .set('Authorization', `Bearer ${lesserToken}`)
          .send(testReq);
        
        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INVALID_POS_TOKEN',
          message: 'Invalid POS token.',
        });
      });

      it('should allow lesser token with matching posId when strictPosToken is true', async () => {
        await ServerSettingsStore.getInstance().setSetting('strictPosToken', true);
        
        ctx.users[0].canGoIntoDebt = true;
        await ctx.users[0].save();
        
        const lesserToken = await ctx.tokenHandler.signToken({
          user: ctx.users[0],
          roles: ['Buyer'],
          posId: ctx.validTransReq.pointOfSale.id,
        }, '39');

        // Update request to use the token user so policy passes
        const testReq = {
          ...ctx.validTransReq,
          from: ctx.users[0].id,
          createdBy: ctx.users[0].id,
        };

        const res = await request(ctx.app)
          .post('/transactions')
          .set('Authorization', `Bearer ${lesserToken}`)
          .send(testReq);
        
        expect(res.status).to.equal(201);
      });

      it('should allow non-lesser token (without posId) when strictPosToken is false', async () => {
        await ServerSettingsStore.getInstance().setSetting('strictPosToken', false);
        
        ctx.users[0].canGoIntoDebt = true;
        await ctx.users[0].save();
        
        const token = await ctx.tokenHandler.signToken({
          user: ctx.users[0],
          roles: ['Buyer'],
        }, '39');

        // Update request to use the token user so policy passes
        const testReq = {
          ...ctx.validTransReq,
          from: ctx.users[0].id,
          createdBy: ctx.users[0].id,
        };

        const res = await request(ctx.app)
          .post('/transactions')
          .set('Authorization', `Bearer ${token}`)
          .send(testReq);
        
        expect(res.status).to.equal(201);
      });

      it('should not verify POS token for non-lesser tokens', async () => {
        await ServerSettingsStore.getInstance().setSetting('strictPosToken', true);
        
        const adminToken = await ctx.tokenHandler.signToken({
          user: ctx.users[6],
          roles: ['Super admin', 'User'],
        }, '39');

        const res = await request(ctx.app)
          .post('/transactions')
          .set('Authorization', `Bearer ${adminToken}`)
          .send(ctx.validTransReq);
        
        expect(res.status).to.equal(201);
      });
    });

    describe('POS authorization (BE-10)', () => {
      async function createPos(
        ownerId: number,
        useAuthentication: boolean,
      ): Promise<PointOfSaleWithContainersResponse> {
        const product = await new ProductService().createProduct({
          ownerId,
          name: 'Test Product',
          priceInclVat: { amount: 150, currency: 'EUR', precision: 2 },
          vat: 1,
          category: 1,
          alcoholPercentage: 0,
        }, await User.findOneByOrFail({ id: ownerId }));
        const container = await new ContainerService().createContainer({
          ownerId,
          name: 'Test Bar Container',
          public: true,
          products: [product.productId],
        }, await User.findOneByOrFail({ id: ownerId }));
        const pos = await new PointOfSaleService().createPointOfSale({
          ownerId,
          name: `Test POS ${useAuthentication ? 'auth' : 'no-auth'}`,
          containers: [container.containerId],
          useAuthentication,
        }, await User.findOneByOrFail({ id: ownerId }));
        const [created] = await new PointOfSaleService().getPointsOfSale({
          pointOfSaleId: pos.pointOfSaleId,
          returnContainers: true,
          returnProducts: true,
        });
        return PointOfSaleService.asPointOfSaleResponse(created[0]) as PointOfSaleWithContainersResponse;
      }

      it('should reject non-self purchase without a POS-bound token on a POS with useAuthentication enabled', async () => {
        await inUserContext(await (await UserFactory()).clone(2), async (cashier: User, buyer: User) => {
          const pos = await createPos(cashier.id, true);
          const req = await createValidTransactionRequestPOS(buyer.id, cashier.id, 1, pos);
          req.createdBy = cashier.id;
          const token = await signTokenFor(cashier, ctx.tokenHandler, 'pos-auth-req');

          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${token}`)
            .send(req);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'POS_REQUIRES_AUTHENTICATION',
            message: 'This point of sale requires authentication at the point of sale.',
          });

          const validateRes = await request(ctx.app)
            .post('/transactions/validate')
            .set('Authorization', `Bearer ${token}`)
            .send(req);
          expect(validateRes.status).to.equal(403);
          expect(validateRes.body).to.deep.equal({
            code: 'POS_REQUIRES_AUTHENTICATION',
            message: 'This point of sale requires authentication at the point of sale.',
          });
        });
      });

      it('should allow an AuthorizedBuyer with a POS-bound token to buy for another user on a POS with useAuthentication enabled', async () => {
        await inUserContext(await (await UserFactory()).clone(3), async (owner: User, actor: User, buyer: User) => {
          buyer.canGoIntoDebt = true;
          await buyer.save();
          const pos = await createPos(owner.id, true);
          const req = await createValidTransactionRequestPOS(buyer.id, owner.id, 1, pos);
          req.createdBy = actor.id;
          const posToken = await ctx.tokenHandler.signToken({
            user: actor,
            roles: ['AuthorizedBuyer', 'Buyer', 'User'],
            posId: pos.id,
          }, 'pos-auth-other-buyer');

          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${posToken}`)
            .send(req);
          expect(res.status).to.equal(201);
          expect(res.body.from.id).to.equal(buyer.id);
          expect(res.body.createdBy.id).to.equal(actor.id);
        });
      });

      it('should reject spoofing createdBy even with a POS-bound token on a POS with useAuthentication enabled', async () => {
        await inUserContext(await (await UserFactory()).clone(3), async (owner: User, actor: User, buyer: User) => {
          buyer.canGoIntoDebt = true;
          await buyer.save();
          const pos = await createPos(owner.id, true);
          const req = await createValidTransactionRequestPOS(buyer.id, owner.id, 1, pos);
          req.createdBy = owner.id;
          const posToken = await ctx.tokenHandler.signToken({
            user: actor,
            roles: ['AuthorizedBuyer', 'Buyer', 'User'],
            posId: pos.id,
          }, 'pos-auth-spoof-creator');

          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${posToken}`)
            .send(req);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'POS_REQUIRES_AUTHENTICATION',
            message: 'This point of sale requires authentication at the point of sale.',
          });
        });
      });

      it('should reject unauthorized cashier on a POS without useAuthentication', async () => {
        await inUserContext(await (await UserFactory()).clone(3), async (owner: User, stranger: User, buyer: User) => {
          const pos = await getPOSOwnedBy(owner.id);
          const req = await createValidTransactionRequestPOS(buyer.id, owner.id, 1, pos);
          req.createdBy = stranger.id;
          const token = await signTokenFor(stranger, ctx.tokenHandler, 'not-cashier');

          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${token}`)
            .send(req);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'NOT_POS_CASHIER',
            message: 'Not authorized to create transactions for other users on this point of sale.',
          });
        });
      });

      it('should allow a user holding a configured cashierRole on a POS without useAuthentication', async () => {
        await inUserContext(await (await UserFactory()).clone(3), async (owner: User, cashier: User, buyer: User) => {
          const pos = await getPOSOwnedBy(owner.id);
          const cashierRole = await Role.save({ name: `CashierRole-${Date.now()}` } as Role);
          const posEntity = await PointOfSale.findOne({ where: { id: pos.id }, relations: { cashierRoles: true } });
          posEntity.cashierRoles = [cashierRole];
          await posEntity.save();
          await AssignedRole.save({ userId: cashier.id, roleId: cashierRole.id } as AssignedRole);

          const req = await createValidTransactionRequestPOS(buyer.id, owner.id, 1, pos);
          req.createdBy = cashier.id;
          const token = await signTokenFor(cashier, ctx.tokenHandler, 'cashier-role');

          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${token}`)
            .send(req);
          expect(res.status).to.equal(201);
        });
      });

      it('should ignore soft-deleted organ membership for SELLER_ROLE cashier authorization', async () => {
        await inUserContext(await (await UserFactory()).clone(3), async (owner: User, member: User, buyer: User) => {
          const deletedOrgan = await User.save({
            firstName: 'Deleted',
            lastName: 'Organ',
            type: UserType.ORGAN,
            active: false,
            deleted: true,
            tosRequired: false,
          } as User);
          await OrganMembership.save({ user: member, organ: deletedOrgan, index: 0 } as OrganMembership);

          const pos = await getPOSOwnedBy(owner.id);
          const sellerRole = await Role.findOne({ where: { name: SELLER_ROLE } });
          const posEntity = await PointOfSale.findOne({ where: { id: pos.id }, relations: { cashierRoles: true } });
          posEntity.cashierRoles = [sellerRole];
          await posEntity.save();

          const req = await createValidTransactionRequestPOS(buyer.id, owner.id, 1, pos);
          req.createdBy = member.id;
          const token = await signTokenFor(member, ctx.tokenHandler, 'deleted-organ-seller');

          const res = await request(ctx.app)
            .post('/transactions')
            .set('Authorization', `Bearer ${token}`)
            .send(req);
          expect(res.status).to.equal(403);
          expect(res.body).to.deep.equal({
            code: 'NOT_POS_CASHIER',
            message: 'Not authorized to create transactions for other users on this point of sale.',
          });
        });
      });
    });

    describe('Idempotency-Key header', () => {
      function post(req: TransactionRequest, options: { key?: string, token?: string } = {}) {
        const { key, token = ctx.adminToken } = options;
        const headers: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (key !== undefined) headers['Idempotency-Key'] = key;
        return request(ctx.app).post('/transactions').set(headers).send(req);
      }

      function freshRequest(
        req: TransactionRequest, buyer: User, createdBy = ctx.validTransReq.createdBy,
      ): TransactionRequest {
        return {
          ...JSON.parse(JSON.stringify(req)),
          from: buyer.id,
          createdBy,
        } as TransactionRequest;
      }

      it('replays the same sale without charging again', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          await User.update(buyer.id, { canGoIntoDebt: false });
          const req = freshRequest(ctx.validTransReq, buyer);
          const total = req.totalPriceInclVat.amount;
          await generateBalance(total * 2, buyer.id);

          const first = await post(req, { key: 'repeat-key' });
          const replay = await post(req, { key: 'repeat-key' });

          expect(first.status).to.equal(201);
          expect(replay.status).to.equal(201);
          expect(replay.body.id).to.equal(first.body.id);
          expect(ctx.specification.validateModel('TransactionResponse', replay.body, false, false).valid)
            .to.be.true;
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
          expect((await new BalanceService().getBalance(buyer.id)).amount.amount).to.equal(total);
        });
      });

      it('replays for another authorised caller', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const otherAdmin = await User.save({
            firstName: 'Other',
            lastName: 'Admin',
            type: UserType.LOCAL_ADMIN,
            active: true,
            tosRequired: false,
          } as User);
          const otherAdminToken = await signTokenFor(otherAdmin, ctx.tokenHandler, 'other-admin');

          const first = await post(req, { key: 'other-caller' });
          const replay = await post(req, { key: 'other-caller', token: otherAdminToken });

          expect(first.status).to.equal(201);
          expect(replay.status).to.equal(201);
          expect(replay.body.id).to.equal(first.body.id);
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        });
      });

      it('still applies the RBAC policy on a repeat', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const first = await post(req, { key: 'rbac-repeat' });
          const noCreateToken = await ctx.tokenHandler.signToken({
            user: buyer, roles: ['User'],
          }, 'no-create-transaction');
          const replay = await post(req, { key: 'rbac-repeat', token: noCreateToken });

          expect(first.status).to.equal(201);
          expect(replay.status).to.equal(403);
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        });
      });

      it('still requires a matching POS token on a repeat', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer, buyer.id);
          const posId = req.pointOfSale.id;
          const matchingToken = await ctx.tokenHandler.signToken({
            user: buyer, roles: ['Buyer'], posId,
          }, 'matching-pos');
          const wrongToken = await ctx.tokenHandler.signToken({
            user: buyer, roles: ['Buyer'], posId: posId + 1000,
          }, 'wrong-pos');

          const first = await post(req, { key: 'pos-token', token: matchingToken });
          const replay = await post(req, { key: 'pos-token', token: wrongToken });

          expect(first.status).to.equal(201);
          expect(replay.status).to.equal(403);
          expect(replay.body).to.deep.equal({
            code: 'INVALID_POS_TOKEN',
            message: 'Invalid POS token.',
          });
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        });
      });

      it('rejects an invalid Idempotency-Key header', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          for (const key of ['', 'has space', 'é', 'x'.repeat(256)]) {
            const res = await post(req, { key });
            expect(res.status).to.equal(400);
            expect(res.body).to.deep.equal({
              code: 'VALIDATION_ERROR',
              message: 'Invalid Idempotency-Key header.',
              valid: false,
              errors: ['Invalid Idempotency-Key header.'],
            });
          }
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(0);
        });
      });

      it('creates two sales without an Idempotency-Key header', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const first = await post(req);
          const second = await post(req);

          expect(first.status).to.equal(201);
          expect(second.status).to.equal(201);
          expect(second.body.id).to.not.equal(first.body.id);
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(2);
        });
      });

      it('rejects an order for a point of sale that does not exist', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const missingPos = {
            ...req,
            pointOfSale: { id: 999999, revision: 1 },
          } as TransactionRequest;

          const rejected = await post(missingPos, { key: 'missing-pos' });

          expect(rejected.status).to.equal(400);
          expect(rejected.body).to.deep.equal({
            code: 'INVALID_TRANSACTION',
            message: 'Invalid transaction.',
          });
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(0);

          const saved = await post(req, { key: 'missing-pos' });
          expect(saved.status).to.equal(201);
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        });
      });

      it('refuses the same key for another order', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const first = await post(req, { key: 'another-order' });
          const second = await post(withOneMoreOfFirstRow(req), { key: 'another-order' });

          expect(first.status).to.equal(201);
          expect(second.status).to.equal(409);
          expect(second.body).to.deep.equal({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'Idempotency-Key was already used for another order.',
          });
          expect(ctx.specification.validateModel(
            'IdempotencyKeyErrorResponse', second.body, false, true,
          ).valid).to.be.true;
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        });
      });

      it('treats the same key at another point of sale as unrelated', async () => {
        await inUserContext((await UserFactory()).clone(3), async (
          seller: User, otherSeller: User, buyer: User,
        ) => {
          const pos = await getPOSOwnedBy(seller.id);
          const otherPos = await getPOSOwnedBy(otherSeller.id);
          const req = await createValidTransactionRequestPOS(buyer.id, seller.id, 1, pos);
          const otherReq = await createValidTransactionRequestPOS(buyer.id, otherSeller.id, 1, otherPos);

          const first = await post(req, { key: 'pos-scope' });
          const second = await post(otherReq, { key: 'pos-scope' });

          expect(first.status).to.equal(201);
          expect(second.status).to.equal(201);
          expect(second.body.id).to.not.equal(first.body.id);
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(2);
        });
      });

      it('returns the corrected sale on a replay', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const created = await post(req, { key: 'corrected-sale' });
          expect(created.status).to.equal(201);
          const updateReq = withOneMoreOfFirstRow(req);
          const updated = await request(ctx.app)
            .put(`/transactions/${created.body.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(updateReq);
          expect(updated.status).to.equal(200);

          const replay = await post(req, { key: 'corrected-sale' });

          expect(replay.status).to.equal(201);
          expect(replay.body.id).to.equal(created.body.id);
          expect(replay.body.totalPriceInclVat).to.deep.equal(updateReq.totalPriceInclVat);
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        });
      });

      it('refuses a deleted sale without recording another', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const created = await post(req, { key: 'deleted-sale' });
          expect(created.status).to.equal(201);
          const deleted = await request(ctx.app)
            .delete(`/transactions/${created.body.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(deleted.status).to.equal(204);

          const replay = await post(req, { key: 'deleted-sale' });

          expect(replay.status).to.equal(409);
          expect(replay.body).to.deep.equal({
            code: 'TRANSACTION_DELETED',
            message: 'Transaction was deleted.',
          });
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(0);
        });
      });

      it('records one sale for concurrent requests with the same key', async () => {
        await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const [first, second] = await Promise.all([
            post(req, { key: 'concurrent-key' }),
            post(req, { key: 'concurrent-key' }),
          ]);

          expect(first.status).to.equal(201);
          expect(second.status).to.equal(201);
          expect(second.body.id).to.equal(first.body.id);
          expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        });
      });

      it('records one sale when concurrent requests share a key for different buyers', async () => {
        await inUserContext((await UserFactory()).clone(2), async (
          buyer: User, otherBuyer: User,
        ) => {
          const req = freshRequest(ctx.validTransReq, buyer);
          const otherReq = freshRequest(ctx.validTransReq, otherBuyer);
          const [first, second] = await Promise.all([
            post(req, { key: 'concurrent-other-key' }),
            post(otherReq, { key: 'concurrent-other-key' }),
          ]);

          expect([first.status, second.status].sort()).to.deep.equal([201, 409]);
          const refused = first.status === 409 ? first : second;
          expect(refused.body).to.deep.equal({
            code: 'IDEMPOTENCY_KEY_REUSED',
            message: 'Idempotency-Key was already used for another order.',
          });
          const count = (await Transaction.countBy({ from: { id: buyer.id } }))
            + (await Transaction.countBy({ from: { id: otherBuyer.id } }));
          expect(count).to.equal(1);
        });
      });
    });
  });

  /**
   * The rows of a transaction request as the audit log records them.
   */
  function auditedRows(req: TransactionRequest) {
    return req.subTransactions.flatMap((sub) => sub.subTransactionRows.map((row) => ({
      toId: sub.to,
      productId: row.product.id,
      revision: row.product.revision,
      amount: row.amount,
    }))).sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
  }

  async function createTransaction(): Promise<number> {
    const res = await request(ctx.app)
      .post('/transactions')
      .set('Authorization', `Bearer ${ctx.adminToken}`)
      .send(ctx.validTransReq);
    expect(res.status).to.equal(201);
    return res.body.id;
  }

  /** Links a sub-transaction of the transaction to a new seller payout, returning the undo. */
  async function linkToSellerPayout(transactionId: number): Promise<() => Promise<void>> {
    const sub = await SubTransaction.findOne({
      where: { transaction: { id: transactionId } },
      relations: { to: true },
    });
    const transfer = await Transfer.save(Object.assign(new Transfer(), {
      fromId: sub.to.id,
      amountInclVat: dinero({ amount: 0 }),
      description: 'Seller payout test',
    }));
    const payout = await SellerPayout.save(Object.assign(new SellerPayout(), {
      requestedBy: sub.to,
      transfer,
      amount: dinero({ amount: 0 }),
      startDate: new Date(0),
      endDate: new Date(),
      reference: 'TEST',
    }));
    await SubTransaction.update(sub.id, { sellerPayoutId: payout.id });

    return async () => {
      await SubTransaction.update(sub.id, { sellerPayoutId: null });
      await SellerPayout.delete(payout.id);
      await Transfer.delete(transfer.id);
    };
  }

  describe('PUT /transactions', () => {
    it('should return an HTTP 200 and the updated transaction if the transaction is valid and user is admin', async () => {
      const id = await createTransaction();
      let res = await request(ctx.app)
        .get(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const toUpdate = res.body;

      res = await request(ctx.app)
        .put(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(withOneMoreOfFirstRow(ctx.validTransReq));
      expect(ctx.specification.validateModel(
        'TransactionResponse',
        res.body,
        false,
        false,
      ).valid).to.be.true;

      expect(res.body).to.not.eql(toUpdate);
      expect(res.status).to.equal(200);
    });
    it('should record only the changed fields in the audit log', async () => {
      const id = await createTransaction();
      const updateReq = withOneMoreOfFirstRow(ctx.validTransReq);

      const res = await request(ctx.app)
        .put(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(updateReq);
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TRANSACTION_UPDATE, entityId: String(id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TRANSACTION);
      expect(entry.actor.id).to.equal(ctx.users[6].id);
      expect(entry.changes).to.deep.equal({
        totalPriceInclVat: {
          before: ctx.validTransReq.totalPriceInclVat,
          after: updateReq.totalPriceInclVat,
        },
        rows: {
          before: auditedRows(ctx.validTransReq),
          after: auditedRows(updateReq),
        },
      });
    });
    it('should return an HTTP 400 if the request is invalid', async () => {
      let res = await request(ctx.app)
        .get('/transactions/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const toUpdate = res.body;

      const badReq = {
        ...ctx.validTransReq,
        from: 0,
      } as TransactionRequest;

      res = await request(ctx.app)
        .put('/transactions/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(badReq);
      expect(res.status).to.equal(400);

      res = await request(ctx.app)
        .get('/transactions/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.body).to.eql(toUpdate);
    });
    it.each([false, true])('should return an HTTP 400 if the correction moves it onto a till account with canGoIntoDebt %s', async (canGoIntoDebt) => {
      const id = await createTransaction();
      const till = await createTillAccount(canGoIntoDebt);
      const res = await request(ctx.app)
        .put(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validTransReq, from: till.id });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({ code: 'INVALID_TRANSACTION', message: 'Invalid transaction.' });

      const unchanged = await Transaction.findOneOrFail({
        where: { id }, relations: { from: true, subTransactions: true },
      });
      expect(unchanged.from.id).to.equal(ctx.validTransReq.from);
      expect(unchanged.subTransactions).to.have.length(ctx.validTransReq.subTransactions.length);
    });
    it('should return an HTTP 400 if the correction changes who rang it up', async () => {
      const id = await createTransaction();
      const res = await request(ctx.app)
        .put(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...withOneMoreOfFirstRow(ctx.validTransReq), createdBy: ctx.users[0].id });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({ code: 'INVALID_TRANSACTION', message: 'Invalid transaction.' });
    });
    it('should return an HTTP 409 if the transaction was paid by card terminal', async () => {
      const id = await createTerminalPaidTransaction();
      const before = await request(ctx.app)
        .get(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const res = await request(ctx.app)
        .put(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validTransReq, from: ctx.users[0].id });
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAID_TRANSACTION',
        message: 'Transaction was paid by card terminal and cannot be modified.',
      });

      const after = await request(ctx.app)
        .get(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(after.body).to.eql(before.body);
    });
    it('should return an HTTP 409 if the transaction is part of a seller payout', async () => {
      const id = await createTransaction();
      const unlink = await linkToSellerPayout(id);
      try {
        const res = await request(ctx.app)
          .put(`/transactions/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(withOneMoreOfFirstRow(ctx.validTransReq));
        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'TRANSACTION_UPDATE_FAILED',
          message: 'Transaction is part of a seller payout. Delete the payout first.',
        });
      } finally {
        await unlink();
      }
    });
    it('should return an HTTP 404 if the transaction does not exist', async () => {
      const res = await request(ctx.app)
        .put('/transactions/0')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validTransReq);
      expect(res.body).to.deep.equal({
        code: 'TRANSACTION_NOT_FOUND',
        message: 'Transaction not found.',
      });
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .put('/transactions/1')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(ctx.validTransReq);
      expect(res.status).to.equal(403);
    });
    it("should return an HTTP 403 when a body naming the caller targets someone else's transaction", async () => {
      const id = await createTransaction();
      const can = sinon.stub(RoleManager.prototype, 'can').callThrough();
      can.withArgs(sinon.match.any, 'update', 'own', 'Transaction', ['*']).resolves(true);

      try {
        const res = await request(ctx.app)
          .put(`/transactions/${id}`)
          .set('Authorization', `Bearer ${ctx.userToken}`)
          .send({ ...ctx.validTransReq, from: ctx.users[0].id, createdBy: ctx.users[0].id });
        expect(res.status).to.equal(403);
      } finally {
        can.restore();
      }
    });

    describe('Lesser token restriction', () => {
      it('should return HTTP 403 when trying to update with lesser token', async () => {
        const createRes = await request(ctx.app)
          .post('/transactions')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(ctx.validTransReq);
        const transactionId = createRes.body.id;

        const lesserAdminToken = await ctx.tokenHandler.signToken({
          user: ctx.users[6],
          roles: ['Super admin', 'User'],
          posId: ctx.validTransReq.pointOfSale.id,
        }, '39');

        const res = await request(ctx.app)
          .put(`/transactions/${transactionId}`)
          .set('Authorization', `Bearer ${lesserAdminToken}`)
          .send(ctx.validTransReq);
        
        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'LESSER_TOKEN_FORBIDDEN',
          message: 'You have a lesser token, but this endpoint only accepts full-rights tokens.',
        });
      });
    });
  });

  describe('DELETE /transactions', () => {
    it('should return an HTTP 409 if the transaction was paid by card terminal', async () => {
      const id = await createTerminalPaidTransaction();
      const res = await request(ctx.app)
        .delete(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TERMINAL_PAID_TRANSACTION',
        message: 'Transaction was paid by card terminal and cannot be modified.',
      });
      expect(await Transaction.findOne({ where: { id } })).to.not.be.null;
    });
    it('should return an HTTP 409 if the transaction has invoiced rows', async () => {
      const row = await SubTransactionRow.findOne({
        where: { invoiceId: Not(IsNull()) },
        relations: { subTransaction: { transaction: true } },
      });
      const id = row.subTransaction.transaction.id;
      const res = await request(ctx.app)
        .delete(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TRANSACTION_UPDATE_FAILED',
        message: 'Transaction has invoiced rows and cannot be modified.',
      });
      expect(await SubTransactionRow.findOne({ where: { id: row.id } })).to.not.be.null;
    });
    it('should return an HTTP 409 if the transaction is part of a seller payout', async () => {
      const id = await createTransaction();
      const unlink = await linkToSellerPayout(id);
      try {
        const res = await request(ctx.app)
          .delete(`/transactions/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'TRANSACTION_UPDATE_FAILED',
          message: 'Transaction is part of a seller payout. Delete the payout first.',
        });
        expect(await Transaction.findOne({ where: { id } })).to.not.be.null;
      } finally {
        await unlink();
      }
    });
    it('should return an HTTP 204 if the transaction exists and user is admin', async () => {
      let res = await request(ctx.app)
        .get('/transactions/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      res = await request(ctx.app)
        .delete('/transactions/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.body).to.be.empty;
      expect(res.status).to.equal(204);
    });
    it('should record the deleted transaction in the audit log', async () => {
      const id = await createTransaction();

      const res = await request(ctx.app)
        .delete(`/transactions/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TRANSACTION_DELETE, entityId: String(id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TRANSACTION);
      expect(entry.actor.id).to.equal(ctx.users[6].id);
      expect(entry.changes).to.deep.equal({
        fromId: ctx.validTransReq.from,
        createdById: ctx.validTransReq.createdBy,
        pointOfSaleId: ctx.validTransReq.pointOfSale.id,
        totalPriceInclVat: ctx.validTransReq.totalPriceInclVat,
        rows: auditedRows(ctx.validTransReq),
      });
    });
    it('should return an HTTP 404 if the transaction does not exist', async () => {
      const res = await request(ctx.app)
        .delete('/transactions/0')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.body).to.deep.equal({
        code: 'TRANSACTION_NOT_FOUND',
        message: 'Transaction not found.',
      });
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .delete('/transactions/1')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });
  describe('POST /transactions/validate', () => {
    it('should return an HTTP 200 when the transaction is valid', async () => {
      const res = await request(ctx.app)
        .post('/transactions/validate')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validTransReq);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
    });
    it('should return HTTP 400 if the transaction is not valid', async () => {
      const badReq : TransactionRequest = {
        ...ctx.validTransReq,
        from: 0,
      };
      const res = await request(ctx.app)
        .post('/transactions/validate')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(badReq);
      expect(res.body).to.deep.equal({
        code: 'INVALID_TRANSACTION',
        message: 'Transaction is invalid.',
      });
      expect(res.status).to.equal(400);
    });

    it('should return HTTP 400 if the buyer is a till account', async () => {
      const till = await createTillAccount(false);
      const res = await request(ctx.app)
        .post('/transactions/validate')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validTransReq, from: till.id });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_TRANSACTION');
    });

    it('requires a full token even when the buyer is signed in at the matching till', async () => {
      const buyer = ctx.users[0];
      const token = await signTokenFor(buyer, ctx.tokenHandler, 'buyer', [], ctx.validTransReq.pointOfSale.id);
      const res = await request(ctx.app)
        .post('/transactions/validate')
        .set('Authorization', `Bearer ${token}`)
        .send({ ...ctx.validTransReq, from: buyer.id, createdBy: buyer.id });

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'LESSER_TOKEN_FORBIDDEN',
        message: 'You have a lesser token, but this endpoint only accepts full-rights tokens.',
      });
    });

    it('should not match arbitrary path segments as a parameter route', async () => {
      const res = await request(ctx.app)
        .post('/transactions/not-validate')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validTransReq);

      // BaseController registers router.use('/', ... => 405), so unmatched subpaths return 405.
      expect(res.status).to.equal(405);
    });
  });

  describe('GET /transactions/:id/invoices', () => {
    it('should return empty array for transaction without invoices if admin', async () => {
      const transRes = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validTransReq);
      
      const res = await request(ctx.app)
        .get(`/transactions/${transRes.body.id}/invoices`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      
      expect(res.status).to.equal(200);
      expect(res.body).to.be.an('array');
      expect(res.body.length).to.equal(0);
    });

    it('should return 404 if transaction does not exist', async () => {
      const res = await request(ctx.app)
        .get('/transactions/999999/invoices')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TRANSACTION_NOT_FOUND',
        message: 'Transaction not found.',
      });
    });

    it('should return 403 if user does not have all Invoice permissions', async () => {
      const transRes = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validTransReq);
      
      const res = await request(ctx.app)
        .get(`/transactions/${transRes.body.id}/invoices`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      
      expect(res.status).to.equal(403);
    });
  });

  describe('GET /transactions/:id/pdf', () => {
    let createPdfStub: sinon.SinonStub;
    let testTransaction: Transaction;

    beforeAll(async () => {
      const createRes = await request(ctx.app)
        .post('/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validTransReq);
      testTransaction = await Transaction.findOne({ 
        where: { id: createRes.body.id },
        relations: {
          from: true,
          createdBy: true,
        },
      });
    });

    beforeEach(() => {
      createPdfStub = sinon.stub(TransactionPdfService.prototype, 'pdf').resolves(Buffer.from('PDF content'));
    });

    afterEach(() => {
      sinon.restore();
    });

    it('should return HTTP 200 with PDF for transaction', async () => {
      expect(testTransaction).to.not.be.null;

      const res = await request(ctx.app)
        .get(`/transactions/${testTransaction.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.header['content-type']).to.include('application/pdf');
      expect(res.header['content-disposition']).to.include(`transaction-${testTransaction.id}.pdf`);
    });

    it('should return HTTP 404 if transaction does not exist', async () => {
      const maxId = ctx.transactions.reduce((max, t) => Math.max(max, t.id), 0);
      const nonExistentId = maxId + 100;

      const res = await request(ctx.app)
        .get(`/transactions/${nonExistentId}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TRANSACTION_NOT_FOUND',
        message: 'Transaction not found.',
      });
    });

    it('should return HTTP 502 if PDF generation fails with PdfError', async () => {
      createPdfStub.restore();
      createPdfStub = sinon.stub(TransactionPdfService.prototype, 'pdf').rejects(new PdfError('Transaction missing required relations'));

      expect(testTransaction).to.not.be.null;

      const res = await request(ctx.app)
        .get(`/transactions/${testTransaction.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(502);
      expect(res.body).to.deep.equal({
        code: 'PDF_SERVICE_FAILED',
        message: 'PDF Generator service failed.',
      });
    });

    it('should return HTTP 500 if PDF generation fails with other error', async () => {
      createPdfStub.restore();
      createPdfStub = sinon.stub(TransactionPdfService.prototype, 'pdf').rejects(new Error('PDF generation failed'));

      expect(testTransaction).to.not.be.null;

      const res = await request(ctx.app)
        .get(`/transactions/${testTransaction.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });

    it('should return HTTP 403 if not authorized', async () => {
      expect(testTransaction).to.not.be.null;

      const res = await request(ctx.app)
        .get(`/transactions/${testTransaction.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
    });
  });
});
