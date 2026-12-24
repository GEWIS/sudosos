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
/* eslint-disable @typescript-eslint/dot-notation -- Tests call private service methods through bracket notation. */

import express, { Application } from 'express';
import { expect } from 'chai';
import sinon from 'sinon';
import { setImmediate as nextImmediate } from 'node:timers/promises';
import { DataSource, Not } from 'typeorm';
import { SwaggerSpecification } from 'swagger-model-validator';
import log4js, { Logger } from 'log4js';
import dinero from 'dinero.js';
import Transaction from '../../../src/entity/transactions/transaction';
import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import TransactionService, {
  InvalidTransactionError,
  InvoicedTransactionError,
  PaidOutTransactionError,
  TransactionWithValue,
} from '../../../src/service/transaction-service';
import { parseGetTransactionsFilters } from '../../../src/controller/request/filters/transaction-filters';
import WebSocketService from '../../../src/service/websocket-service';
import InvoiceService from '../../../src/service/invoice-service';
import SellerPayoutService from '../../../src/service/seller-payout-service';
import BalanceService from '../../../src/service/balance-service';
import { RequestWithToken } from '../../../src/middleware/token-middleware';
import { verifyBaseTransactionEntity } from '../validators';
import Swagger from '../../../src/start/swagger';
import {
  SubTransactionRequest,
  SubTransactionRowRequest,
  TransactionRequest,
} from '../../../src/controller/request/transaction-request';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import User, { UserType } from '../../../src/entity/user/user';
import { createValidTransactionRequest, createValidTransactionRequestPOS, getPOSOwnedBy, requestToTransaction } from '../../helpers/transaction-factory';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import { PointOfSaleWithContainersResponse } from '../../../src/controller/response/point-of-sale-response';
import { toMySQLString } from '../../../src/helpers/timestamps';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import ContainerRevision from '../../../src/entity/container/container-revision';
import generateBalance, { finishTestDB } from '../../helpers/test-helpers';
import { inUserContext, ORGAN_USER, UserFactory } from '../../helpers/user-factory';
import { truncateAllTables } from '../../helpers/database-helpers';
import ProductRevision from '../../../src/entity/product/product-revision';
import { calculateBalance } from '../../helpers/balance';
import { ContainerSeeder, PointOfSaleSeeder, ProductSeeder, TransactionSeeder, UserSeeder } from '../../seed';
import Container from '../../../src/entity/container/container';
import Role from '../../../src/entity/rbac/role';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import { SELLER_ROLE } from '../../../src/rbac/default-roles';
import {
  IdempotencyKeyReusedError,
  InsufficientBalanceError,
  InvalidInputError,
  TransactionDeletedError,
} from '../../../src/errors';
import UserFineGroup from '../../../src/entity/fine/userFineGroup';
import TransactionIdempotencyKey from '../../../src/entity/transactions/transaction-idempotency-key';
import ProductService from '../../../src/service/product-service';

function verifyTransactionWithValue(spec: SwaggerSpecification, transaction: TransactionWithValue): void {
  expect(transaction).to.be.instanceOf(Transaction);
  // The model describes the JSON that clients receive, which drops undefined keys.
  const response = JSON.parse(JSON.stringify(TransactionService.asBaseTransactionResponse(transaction)));
  verifyBaseTransactionEntity(spec, response);
}

describe('TransactionService', (): void => {
  let ctx: {
    connection: DataSource,
    app: Application,
    transactions: Transaction[],
    users: User[],
    validTransReq: TransactionRequest,
    pointsOfSale: PointOfSaleRevision[],
    containers: ContainerRevision[],
    products: ProductRevision[],
    spec: SwaggerSpecification,
    logger: Logger,
  };

  beforeAll(async () => {
    const logger: Logger = log4js.getLogger('TransactionServiceTest');
    logger.level = 'ALL';
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const app = express();
    const users = await new UserSeeder().seed();
    const { productRevisions } = await new ProductSeeder().seed(users);
    const { containerRevisions } = await new ContainerSeeder().seed(users, productRevisions);
    const { pointOfSaleRevisions } = await new PointOfSaleSeeder().seed(users, containerRevisions);
    const { transactions } = await new TransactionSeeder().seed(users, pointOfSaleRevisions);

    await generateBalance(1000, 7);

    const pos = pointOfSaleRevisions.filter((p) => p.pointOfSale.deletedAt == null)[0];
    const conts = pos.containers.filter((c) => c.container.deletedAt == null).slice(0, 2);
    const products = conts.map((c) => c.products.filter((p) => p.product.deletedAt == null).slice(0, 2));
    // users[6] is a local admin who owns this POS's containers, and a buyer cannot be a seller.
    const validTransReq: TransactionRequest = {
      from: users[2].id,
      createdBy: users[2].id,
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
      connection,
      app,
      validTransReq,
      transactions,
      users,
      pointsOfSale: pointOfSaleRevisions,
      containers: containerRevisions,
      products: productRevisions,
      spec: await Swagger.importSpecification(),
      logger,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('Get total cost of a transaction', () => {
    it('should return the total cost of a transaction', async () => {
      const rows: SubTransactionRowRequest[] = [];
      ctx.validTransReq.subTransactions.forEach(
        (sub) => sub.subTransactionRows.forEach((row) => rows.push(row)),
      );
      expect((await new TransactionService().getTotalCost(rows)).toObject()).to.eql(ctx.validTransReq.totalPriceInclVat);
    });
  });

  describe('Verifiy balance', () => {
    it('should return true if the balance is sufficient', async () => {
      const transactionValue = ctx.validTransReq.totalPriceInclVat.amount;
      const userWithSufficientBalance = ctx.users.find((u) => calculateBalance(
        u, ctx.transactions, ctx.transactions.map((t) => t.subTransactions).flat(), [],
      ).amount.getAmount() > transactionValue);
      expect(await new TransactionService().verifyBalance({
        ...ctx.validTransReq,
        from: userWithSufficientBalance.id,
      })).to.be.true;
    });
    it('should return false if the balance is insuficient', async () => {
      expect(await new TransactionService().verifyBalance({
        ...ctx.validTransReq,
        from: 1,
      })).to.be.false;
    });
  });

  describe('Verify transaction', () => {
    it('should return true if the transaction request is valid', async () => {
      expect((await new TransactionService().verifyTransaction(ctx.validTransReq)).valid).to.be.true;
    });
    it('should return false if the point of sale does not exist', async () => {
      // Undefined pos
      const badPOSReq = {
        ...ctx.validTransReq,
        pointOfSale: undefined,
      } as TransactionRequest;
      expect((await new TransactionService().verifyTransaction(badPOSReq)).valid, 'undefined accepted').to.be.false;

      // Non existent pos
      badPOSReq.pointOfSale = {
        revision: 1,
        id: 12345,
      };
      expect((await new TransactionService().verifyTransaction(badPOSReq)).valid, 'non existent accepted').to.be.false;
    });
    it('should return false if the point of sale is soft deleted', async () => {
      const pointOfSale = ctx.pointsOfSale.find((p) => p.pointOfSale.deletedAt != null && p.revision === p.pointOfSale.currentRevision);
      const badPOSReq = {
        ...ctx.validTransReq,
        pointOfSale: {
          id: pointOfSale.pointOfSaleId,
          revision: pointOfSale.revision,
        },
      } as TransactionRequest;
      expect((await new TransactionService().verifyTransaction(badPOSReq)).valid, 'soft deleted point of sale accepted').to.be.false;
    });
    it('should return false if a specified top level user is invalid', async () => {
      // Undefined from
      const badFromReq = {
        ...ctx.validTransReq,
        from: undefined,
      } as TransactionRequest;
      expect((await new TransactionService().verifyTransaction(badFromReq)).valid, 'undefined from accepted').to.be.false;

      // Non existent from user
      badFromReq.from = 0;
      expect((await new TransactionService().verifyTransaction(badFromReq)).valid, 'non existent from accepted').to.be.false;

      // Inactive from user
      badFromReq.from = 5;
      expect((await new TransactionService().verifyTransaction(badFromReq)).valid, 'inactive from accepted').to.be.false;

      // Undefined createdBy
      const badCreatedByReq = {
        ...ctx.validTransReq,
        createdBy: undefined,
      } as TransactionRequest;
      expect((await new TransactionService().verifyTransaction(badCreatedByReq)).valid, 'undefined createdBy accepted').to.be.false;

      // Non existent createdBy user
      badCreatedByReq.createdBy = 0;
      expect((await new TransactionService().verifyTransaction(badCreatedByReq)).valid, 'nonexistent createdBy accepted').to.be.false;

      // Inactive createdBy user
      badCreatedByReq.createdBy = 5;
      expect((await new TransactionService().verifyTransaction(badCreatedByReq)).valid, 'inactive createdBy accepted').to.be.false;
    });
    it('should return false if the price is set incorrectly', async () => {
      // Undefined price
      const badPriceReq = {
        ...ctx.validTransReq,
        totalPriceInclVat: undefined,
      } as TransactionRequest;
      expect((await new TransactionService().verifyTransaction(badPriceReq)).valid, 'undefined accepted').to.be.false;

      // Incorrect price
      badPriceReq.totalPriceInclVat = {
        amount: 1,
        currency: 'EUR',
        precision: 2,
      };
      expect((await new TransactionService().verifyTransaction(badPriceReq)).valid, 'incorrect accepted').to.be.false;
    });
    it('should return false if from user is an organ', async () => {
      const organ = ctx.users[ctx.users.findIndex((u) => u.type === UserType.ORGAN)];
      const badFromReq: TransactionRequest = {
        ...ctx.validTransReq,
        from: organ.id,
      };
      expect((await new TransactionService().verifyTransaction(badFromReq)).valid, 'organ accepted as from-user').to.be.false;
    });
    it('should return false if the buyer is also a seller', async () => {
      // The factory creates the container through the service, so the seller is a regular
      // user, like a legacy container that predates the organ-owner rule.
      await inUserContext((await UserFactory()).clone(2), async (seller: User, otherBuyer: User) => {
        const otherBuyerReq = await createValidTransactionRequest(otherBuyer.id, seller.id);
        expect((await new TransactionService().verifyTransaction(otherBuyerReq)).valid, 'sale to another buyer rejected').to.be.true;

        const selfSaleReq = await createValidTransactionRequest(seller.id, seller.id);
        expect((await new TransactionService().verifyTransaction(selfSaleReq)).valid, 'buyer accepted as seller').to.be.false;
      });
    });
    it('should return false if an involved user has not accepted TOS', async () => {
      const user = Object.assign(new User(), {
        firstName: 'Bart-jan',
        lastName: 'van de CBC',
        type: UserType.LOCAL_USER,
        active: true,
        ofAge: true,
        tosRequired: true,
      }) as User;
      await User.save(user);

      const badFromReq: TransactionRequest = {
        ...ctx.validTransReq,
        from: user.id,
      };
      expect((await new TransactionService().verifyTransaction(badFromReq)).valid).to.be.false;

      const badCreatedByReq: TransactionRequest = {
        ...ctx.validTransReq,
        createdBy: user.id,
      };
      expect((await new TransactionService().verifyTransaction(badCreatedByReq)).valid).to.be.false;

      const badToReq: TransactionRequest = {
        ...ctx.validTransReq,
        subTransactions: [
          {
            ...ctx.validTransReq.subTransactions[0],
            to: user.id,
          },
        ],
      };
      expect((await new TransactionService().verifyTransaction(badToReq)).valid).to.be.false;
    });
    it('should only grant Seller cashier access for the system default Seller role', async () => {
      await inUserContext(
        (await UserFactory()).clone(3),
        async (owner: User, member: User, buyer: User) => {
          const [organ] = await (await UserFactory(await ORGAN_USER())).clone(1);
          await OrganMembership.save(
            Object.assign(new OrganMembership(), { userId: member.id, organId: organ.id, index: 0 }),
          );

          const pos = await getPOSOwnedBy(owner.id);
          const posEntity = await PointOfSale.findOne({
            where: { id: pos.id },
            relations: { cashierRoles: true },
          });
          expect(posEntity).to.not.be.null;

          const req = await createValidTransactionRequestPOS(buyer.id, owner.id, 1, pos);
          req.createdBy = member.id;

          const existingSeller = await Role.findOne({ where: { name: SELLER_ROLE } });
          if (existingSeller) {
            await Role.remove(existingSeller);
          }

          let customSeller: Role | undefined;
          let systemSeller: Role | undefined;
          try {
            customSeller = await Role.save({ name: SELLER_ROLE, systemDefault: false });
            posEntity.cashierRoles = [customSeller];
            await posEntity.save();

            const customResult = await new TransactionService().verifyTransaction(req, false, member);
            expect(customResult.valid).to.be.false;
            expect(customResult.reason).to.equal('NOT_POS_CASHIER');

            posEntity.cashierRoles = [];
            await posEntity.save();
            await Role.remove(customSeller);
            customSeller = undefined;

            systemSeller = await Role.save({ name: SELLER_ROLE, systemDefault: true });
            posEntity.cashierRoles = [systemSeller];
            await posEntity.save();

            const systemResult = await new TransactionService().verifyTransaction(req, false, member);
            expect(systemResult.valid).to.be.true;
          } finally {
            posEntity.cashierRoles = [];
            await posEntity.save();
            if (customSeller) {
              await Role.remove(customSeller);
            }
            if (systemSeller) {
              await Role.remove(systemSeller);
            }
            if (existingSeller) {
              await Role.save({ name: existingSeller.name, systemDefault: existingSeller.systemDefault });
            }
          }
        },
      );
    });
  });

  describe('Verifiy sub transaction', () => {
    it('should return true if the sub transaction request is valid', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      expect(await transactionService['verifySubTransaction'](
        ctx.validTransReq.subTransactions[0], ctx.pointsOfSale[0], verification.context,
      )).to.be.true;
    });
    it('should return false if the container is invalid', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      // Undefined container
      const badContainerReq = {
        ...ctx.validTransReq.subTransactions[0],
        container: undefined,
      } as SubTransactionRequest;
      expect(await transactionService['verifySubTransaction'](badContainerReq, ctx.pointsOfSale[0], context), 'undefined accepted')
        .to.be.false;

      // Non existent container
      badContainerReq.container = {
        revision: 1,
        id: 12345,
      };
      expect(await transactionService['verifySubTransaction'](badContainerReq, ctx.pointsOfSale[0], context), 'non existent accepted')
        .to.be.false;

      // Container not in point of sale
      const badContainer = ctx.containers.find((c1) => !ctx.pointsOfSale[0].containers.some((c2) => c2.containerId === c1.containerId));
      expect(badContainer).to.not.be.undefined;
      badContainerReq.container = {
        revision: badContainer.revision,
        id: badContainer.containerId,
      };
      expect(await transactionService['verifySubTransaction'](badContainerReq, ctx.pointsOfSale[0], context), 'container not in point of sale accepted')
        .to.be.false;
    });
    it('should return false if the container is soft deleted', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      const container = ctx.containers.find((c) => c.container.deletedAt != null && c.revision === c.container.currentRevision);
      const badContainerReq = {
        ...ctx.validTransReq.subTransactions[0],
        container: {
          id: container.containerId,
          revision: container.revision,
        },
      } as SubTransactionRequest;
      expect(await transactionService['verifySubTransaction'](badContainerReq, ctx.pointsOfSale[0], context), 'soft deleted container accepted')
        .to.be.false;
    });
    it('should return false if the to user is invalid', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      // Undefined to
      const badToReq = {
        ...ctx.validTransReq.subTransactions[0],
        to: undefined,
      } as SubTransactionRequest;
      expect(await transactionService['verifySubTransaction'](badToReq, ctx.pointsOfSale[0], context), 'undefined to accepted').to.be.false;

      // Non existent to user
      badToReq.to = 0;
      expect(await transactionService['verifySubTransaction'](badToReq, ctx.pointsOfSale[0], context), 'non existent to accepted').to.be.false;

      // Inactive to user
      badToReq.to = 5;
      expect(await transactionService['verifySubTransaction'](badToReq, ctx.pointsOfSale[0], context), 'inactive to accepted').to.be.false;
    });
    it('should return false if the price is set incorrectly', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      // Undefined price
      const badPriceReq = {
        ...ctx.validTransReq.subTransactions[0],
        totalPriceInclVat: undefined,
      } as SubTransactionRequest;
      expect(await transactionService['verifySubTransaction'](badPriceReq, ctx.pointsOfSale[0], context), 'undefined accepted').to.be.false;

      // Incorrect price
      badPriceReq.totalPriceInclVat = {
        amount: 1,
        currency: 'EUR',
        precision: 2,
      };
      expect(await transactionService['verifySubTransaction'](badPriceReq, ctx.pointsOfSale[0], context), 'incorrect accepted').to.be.false;
    });
    it('should reject if "to" user is not the container owner', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }

      const container = await Container.findOne({ where: { id: ctx.validTransReq.subTransactions[0].container.id } });
      const nonContainerOwner = await User.findOne({ where: { id: Not(container?.owner.id) } });

      // Incorrect "to" user
      const badReq: TransactionRequest = {
        ...ctx.validTransReq,
        subTransactions: [
          { ...ctx.validTransReq.subTransactions[0], to: nonContainerOwner.id },
          ...ctx.validTransReq.subTransactions.slice(1),
        ],
      };
      expect((await transactionService.verifyTransaction(badReq)).valid, 'incorrect accepted').to.be.false;
    });
  });

  describe('Verifiy sub transaction row', () => {
    it('should return true if the sub transaction row request is valid', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      expect(await transactionService['verifySubTransactionRow'](
        ctx.validTransReq.subTransactions[0].subTransactionRows[0], ctx.containers[0], verification.context,
      )).to.be.true;
    });
    it('should return false if the product is invalid', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      // Undefined product
      const badProductReq = {
        ...ctx.validTransReq.subTransactions[0].subTransactionRows[0],
        product: undefined,
      } as SubTransactionRowRequest;
      expect(await transactionService['verifySubTransactionRow'](badProductReq, ctx.containers[0], context), 'undefined product accepted').to.be.false;

      // Non existent product
      badProductReq.product = {
        revision: 1,
        id: 12345,
      };
      expect(await transactionService['verifySubTransactionRow'](badProductReq, ctx.containers[0], context), 'non existent product accepted').to.be.false;

      // Product not in container
      const badProduct = ctx.products.find((p1) => !ctx.pointsOfSale[0].containers
        .some((c) => c.products
          .some((p2) => p1.productId === p2.productId)));
      badProductReq.product = {
        revision: badProduct.revision,
        id: badProduct.productId,
      };
      expect(await transactionService['verifySubTransactionRow'](badProductReq, ctx.containers[0], context), 'product not in container accepted').to.be.false;
    });
    it('should return false if the product is soft deleted', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      const product = ctx.products.find((p) => p.product.deletedAt != null && p.revision === p.product.currentRevision);
      const badProductReq = {
        ...ctx.validTransReq.subTransactions[0].subTransactionRows[0],
        product: {
          id: product.productId,
          revision: product.revision,
        },
      } as SubTransactionRowRequest;
      expect(await transactionService['verifySubTransactionRow'](badProductReq, ctx.containers[0], context), 'soft deleted product accepted').to.be.false;
    });
    it('should return false if the specified amount of the product is invalid', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      // Undefined amount
      const badAmountReq = {
        ...ctx.validTransReq.subTransactions[0].subTransactionRows[0],
        amount: undefined,
      } as SubTransactionRowRequest;
      expect(await transactionService['verifySubTransactionRow'](badAmountReq, ctx.containers[0], context), 'undefined amount accepted').to.be.false;

      // Amount not greater than 0
      badAmountReq.amount = 0;
      expect(await transactionService['verifySubTransactionRow'](badAmountReq, ctx.containers[0], context), 'amount not greater than 0 accepted').to.be.false;

      // Amount not an integer
      badAmountReq.amount = 1.1;
      expect(await transactionService['verifySubTransactionRow'](badAmountReq, ctx.containers[0], context), 'non integer amount accepted').to.be.false;
    });
    it('should return false if the price is set incorrectly', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const context = verification.context;

      // Undefined price
      const badPriceReq = {
        ...ctx.validTransReq.subTransactions[0].subTransactionRows[0],
        totalPriceInclVat: undefined,
      } as SubTransactionRowRequest;
      expect(await transactionService['verifySubTransactionRow'](badPriceReq, ctx.containers[0], context), 'undefined accepted').to.be.false;

      // Incorrect price
      badPriceReq.totalPriceInclVat = {
        amount: 1,
        currency: 'EUR',
        precision: 2,
      };
      expect(await transactionService['verifySubTransactionRow'](badPriceReq, ctx.containers[0], context), 'incorrect accepted').to.be.false;
    });
  });

  describe('Get all transactions', () => {
    it('should return all transactions', async () => {
      const [records, count] = await new TransactionService().getTransactions({});

      expect(records.length).to.equal(ctx.transactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));

      expect(count).to.equal(ctx.transactions.length);
    });

    it('should return the stored version from the list and single loaders', async () => {
      const transactionService = new TransactionService();
      const [records] = await transactionService.getTransactions({}, { take: 5 });
      expect(records).to.not.be.empty;
      records.forEach((record) => {
        expect(record.version).to.be.a('number');
        expect(TransactionService.asBaseTransactionResponse(record).version).to.equal(record.version);
      });

      const single = await transactionService.getSingleTransaction(records[0].id);
      expect(single.version).to.equal(records[0].version);
      expect(TransactionService.asTransactionResponse(single, false).version).to.equal(single.version);
    });

    it('should return a paginated list when take is set', async () => {
      const take = 69;
      const [records, count] = await new TransactionService().getTransactions({}, { take });

      const total = await Transaction.count();

      expect(records.length).to.equal(take);
      expect(count).to.equal(total);
    });

    it('should not return a paginated list when skip is set', async () => {
      const skip = 69;
      const take = 999999999999;
      const [records] = await new TransactionService().getTransactions({}, { take, skip });

      expect(records.length).to.equal(ctx.transactions.length - 69);
    });

    it('should return a paginated list when take and skip are set', async () => {
      const skip = 120;
      const take = 50;
      const [records, count] = await new TransactionService().getTransactions({}, { take, skip });

      const total = await Transaction.count();

      expect(count).to.equal(total);
      expect(records.length).to.equal(
        Math.min(take, ctx.transactions.length - skip),
      );
    });

    it('should filter on fromId', async () => {
      const fromId = 1;
      const [records] = await new TransactionService().getTransactions({
        fromId,
      });

      const actualTransactions = ctx.transactions.filter(
        (transaction) => transaction.from.id === fromId,
      );

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(t.from.id).to.be.equal(fromId));
    });

    it('should filter on createdById', async () => {
      const createdById = 1;
      const [records] = await new TransactionService().getTransactions({
        createdById,
      });

      const actualTransactions = ctx.transactions.filter(
        (transaction) => transaction.createdBy.id === createdById,
      );

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(t.createdBy.id).to.be.equal(createdById));
    });

    it('should filter on toId', async () => {
      const toId = 7;
      const [records] = await new TransactionService().getTransactions({
        toId,
      });
      const transactionIds = ctx.transactions.map((t) => {
        if (t.subTransactions.some((s) => s.to.id === toId)) {
          return t.id;
        }
        return undefined;
      }).filter((i) => i !== undefined);

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.subTransactions
          .some((subTransaction) => subTransaction.to.id === toId));

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(transactionIds).to.include(t.id));
    });

    it('should filter on an array of transactionIds (including user-scoped UNION queries)', async () => {
      const targetUser = ctx.transactions[0].from;
      const userTransactions = ctx.transactions.filter(
        (t) => t.from.id === targetUser.id || t.subTransactions.some((s) => s.to.id === targetUser.id),
      );
      const selectedIds = userTransactions.slice(0, 2).map((t) => t.id);
      expect(selectedIds.length).to.be.greaterThan(0);

      const [records, count] = await new TransactionService().getTransactions({
        transactionId: selectedIds,
      });
      expect(count).to.equal(selectedIds.length);
      expect(records.map((t) => t.id)).to.deep.equalInAnyOrder(selectedIds);

      const [userRecords, userCount] = await new TransactionService().getTransactions(
        { transactionId: selectedIds },
        {},
        targetUser,
      );
      expect(userCount).to.equal(selectedIds.length);
      expect(userRecords.map((t) => t.id)).to.deep.equalInAnyOrder(selectedIds);
    });

    it('should parse single and array transactionId query parameters in parseGetTransactionsFilters', () => {
      const single = parseGetTransactionsFilters({
        query: { transactionId: '42' },
      } as unknown as RequestWithToken);
      expect(single.transactionId).to.equal(42);

      const multi = parseGetTransactionsFilters({
        query: { transactionId: ['1', '2', '3'] },
      } as unknown as RequestWithToken);
      expect(multi.transactionId).to.deep.equal([1, 2, 3]);

      const omitted = parseGetTransactionsFilters({
        query: {},
      } as unknown as RequestWithToken);
      expect(omitted.transactionId).to.be.undefined;

      expect(() => parseGetTransactionsFilters({
        query: { transactionId: ['1', 'abc'] },
      } as unknown as RequestWithToken)).to.throw(InvalidInputError);
    });

    it('should filter on point of sale', async () => {
      const pointOfSale = { id: 14 };
      const [records] = await new TransactionService().getTransactions({
        pointOfSaleId: pointOfSale.id,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.pointOfSale.pointOfSale.id === pointOfSale.id);

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(t.pointOfSale.pointOfSale.id).to.be.equal(pointOfSale.id));
    });

    it('should filter on point of sale with revision', async () => {
      const pointOfSale = { id: 14, revision: 2 };
      const [records] = await new TransactionService().getTransactions({
        pointOfSaleId: pointOfSale.id,
        pointOfSaleRevision: pointOfSale.revision,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.pointOfSale.pointOfSale.id === pointOfSale.id
          && transaction.pointOfSale.revision === pointOfSale.revision);

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(t.pointOfSale.pointOfSale.id).to.be.equal(pointOfSale.id));
    });

    it('should filter on container', async () => {
      const container = { id: 11 };
      const [records] = await new TransactionService().getTransactions({
        containerId: container.id,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.subTransactions
          .some((subTransaction) => subTransaction.container.container.id === container.id));

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(actualTransactions.map((at) => at.id)).to.include(t.id));
    });

    it('should filter on container with revision', async () => {
      const container = { id: 11, revision: 2 };
      const [records] = await new TransactionService().getTransactions({
        containerId: container.id,
        containerRevision: container.revision,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.subTransactions
          .some((subTransaction) => subTransaction.container.container.id === container.id
            && subTransaction.container.revision === container.revision));

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(actualTransactions.map((at) => at.id)).to.include(t.id));
    });

    it('should filter on product', async () => {
      const product = { id: 44 };
      const [records] = await new TransactionService().getTransactions({
        productId: product.id,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.subTransactions
          .some((subTransaction) => subTransaction.subTransactionRows
            .some((subTransactionRow) => subTransactionRow.product.product.id === product.id)));

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(actualTransactions.map((at) => at.id)).to.include(t.id));
    });

    it('should filter on product with revision', async () => {
      const product = { id: 44, revision: 2 };
      const [records] = await new TransactionService().getTransactions({
        productId: product.id,
        productRevision: product.revision,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.subTransactions
          .some((subTransaction) => subTransaction.subTransactionRows
            .some((subTransactionRow) => subTransactionRow.product.product.id === product.id
              && subTransactionRow.product.revision === product.revision)));

      expect(records.length).to.equal(actualTransactions.length);
      records.map((t) => verifyTransactionWithValue(ctx.spec, t));
      records.map((t) => expect(actualTransactions.map((at) => at.id)).to.include(t.id));
    });

    it('should return transactions newer than date', async () => {
      let fromDate = new Date(ctx.transactions[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      let [records] = await new TransactionService().getTransactions({
        fromDate,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.createdAt.getTime() >= fromDate.getTime());

      const nrOfTransactions = actualTransactions.length;

      expect(records.length).to.equal(nrOfTransactions);
      records.forEach((t) => {
        verifyTransactionWithValue(ctx.spec, t);
        expect(t.createdAt).to.be.greaterThan(fromDate);
      });

      fromDate = new Date(ctx.transactions[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      [records] = await new TransactionService().getTransactions({
        fromDate,
      });

      expect(records.length).to.equal(0);
    });

    it('should return transactions older than date', async () => {
      let tillDate = new Date(ctx.transactions[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      let [records] = await new TransactionService().getTransactions({
        tillDate,
      });

      const actualTransactions = ctx.transactions
        .filter((transaction) => transaction.createdAt.getTime() <= tillDate.getTime());

      const nrOfTransactions = actualTransactions.length;

      expect(records.length).to.equal(nrOfTransactions);
      records.forEach((t) => {
        verifyTransactionWithValue(ctx.spec, t);
        expect(t.createdAt).to.be.lessThan(tillDate);
      });

      tillDate = new Date(ctx.transactions[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      [records] = await new TransactionService().getTransactions({
        tillDate,
      });

      expect(records.length).to.equal(0);
    });

    it('should not return transactions createdBy given user', async () => {
      const transaction = ctx.transactions[0];

      const [records] = await new TransactionService().getTransactions({ excludeById: transaction.createdBy.id });
      records.forEach((r) => {
        expect(r.createdBy).to.not.eq(transaction.createdBy.id);
      });
    });
  });

  describe('Get all transactions involving a user', () => {
    it('should return a paginated list', async () => {
      const user = ctx.users[0];
      const [records] = await new TransactionService().getTransactions({}, {}, user);

      const actualTransactions = await AppDataSource.createQueryBuilder(Transaction, 'transaction')
        .leftJoinAndSelect('transaction.from', 'from')
        .leftJoinAndSelect('transaction.createdBy', 'createdBy')
        .leftJoinAndSelect('transaction.pointOfSale', 'pointOfSaleRev')
        .leftJoinAndSelect('pointOfSaleRev.pointOfSale', 'pointOfSale')
        .leftJoin('transaction.subTransactions', 'subTransaction')
        .leftJoin('subTransaction.subTransactionRows', 'subTransactionRow')
        .where('transaction.fromId = :userId OR transaction.createdById = :userId OR subTransaction.toId = :userId', { userId: user.id })
        .distinct(true)
        .getRawMany();

      expect(records.length).to.equal(Math.min(23, actualTransactions.length));
      expect(records.map((r) => r.id)).to.deep.equalInAnyOrder(
        actualTransactions.map((t) => t.transaction_id),
      );
    });

    it('should total only the part a seller sold, but everything for the buyer', async () => {
      const [buyer, seller, otherSeller] = ctx.users;
      const { container, subTransactionRows: [{ product }] } = ctx.transactions[0].subTransactions[0];
      const repository = AppDataSource.getRepository(Transaction);
      const tx = await repository.save(repository.create({
        from: buyer,
        createdBy: buyer,
        pointOfSale: ctx.transactions[0].pointOfSale,
        subTransactions: [
          { to: seller, container, subTransactionRows: [{ product, amount: 1 }] },
          { to: otherSeller, container, subTransactionRows: [{ product, amount: 2 }] },
        ],
      }));

      try {
        const price = product.priceInclVat.getAmount();
        const valueFor = async (user: User) => {
          const [[transaction]] = await new TransactionService().getTransactions({ transactionId: tx.id }, {}, user);
          return transaction.value.getAmount();
        };
        expect(await valueFor(buyer)).to.equal(3 * price);
        expect(await valueFor(seller)).to.equal(price);
        expect(await valueFor(otherSeller)).to.equal(2 * price);
      } finally {
        await repository.delete(tx.id);
      }
    });

    // verifyTransaction rejects a buyer who is also a seller, so only data saved before that
    // rule can look like this. The fixture is saved directly to cover such legacy rows.
    it('should return a legacy transaction only once when the user is both buyer and seller with different totals', async () => {
      const buyerAndSeller = ctx.users[0];
      const otherSeller = ctx.users[1];
      const pos = ctx.transactions[0].pointOfSale;
      const sampleSub = ctx.transactions[0].subTransactions[0];
      const { container } = sampleSub;
      const { product } = sampleSub.subTransactionRows[0];

      const tx = await AppDataSource.getRepository(Transaction).save({
        from: buyerAndSeller,
        createdBy: buyerAndSeller,
        pointOfSale: pos,
        subTransactions: [
          {
            to: buyerAndSeller,
            container,
            subTransactionRows: [{ product, amount: 1 }],
          },
          {
            to: otherSeller,
            container,
            subTransactionRows: [{ product, amount: 2 }],
          },
        ],
      } as any);

      try {
        const [records, total] = await new TransactionService().getTransactions(
          { transactionId: tx.id },
          { take: 10, skip: 0 },
          buyerAndSeller,
        );
        expect(records).to.have.lengthOf(1);
        expect(records[0].id).to.equal(tx.id);
        expect(total).to.equal(1);
      } finally {
        await AppDataSource.getRepository(Transaction).delete(tx.id);
      }
    });
  });

  describe('Create a transaction', () => {
    it('should return a transaction entity corresponding to the saved transaction', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const savedTransaction = await transactionService.createTransaction(ctx.validTransReq, verification.context);
      const fetchedTransaction = await new TransactionService().getSingleTransaction(savedTransaction.id);
      expect(savedTransaction.id, 'request not saved correctly').to.equal(fetchedTransaction.id);
      expect(savedTransaction.version, 'version not set on insert').to.be.a('number');
      expect(fetchedTransaction.version).to.equal(savedTransaction.version);

      const correctResponse = TransactionService.asTransactionResponse(fetchedTransaction, false);

      expect(correctResponse.version).to.equal(fetchedTransaction.version);
      expect(correctResponse.totalPriceInclVat, 'top level price incorrect').to.eql(ctx.validTransReq.totalPriceInclVat);

      for (let i = 0; i < correctResponse.subTransactions.length; i += 1) {
        expect(correctResponse.subTransactions[i].totalPriceInclVat, 'sub transaction price incorrect')
          .to.eql(ctx.validTransReq.subTransactions[i].totalPriceInclVat);

        for (let j = 0; j < correctResponse.subTransactions[i].subTransactionRows.length; j += 1) {
          expect(correctResponse.subTransactions[i].subTransactionRows[j].totalPriceInclVat, 'sub transaction row price incorrect')
            .to.eql(ctx.validTransReq.subTransactions[i].subTransactionRows[j].totalPriceInclVat);
        }
      }
    });
    it('should announce the transaction only once its database transaction commits', async () => {
      const emit = sinon.stub(WebSocketService, 'emitTransactionCreated').resolves();
      try {
        await AppDataSource.manager.transaction(async (manager) => {
          const transactionService = new TransactionService(manager);
          const verification = await transactionService.verifyTransaction(ctx.validTransReq);
          await transactionService.createTransaction(ctx.validTransReq, verification.context!);
          await new Promise((resolve) => setImmediate(resolve));
          expect(emit).to.not.have.been.called;
        });
        await new Promise((resolve) => setImmediate(resolve));
        expect(emit).to.have.been.calledOnce;
      } finally {
        emit.restore();
      }
    });
    it('should not announce a transaction that is rolled back', async () => {
      const emit = sinon.stub(WebSocketService, 'emitTransactionCreated').resolves();
      try {
        await expect(AppDataSource.manager.transaction(async (manager) => {
          const transactionService = new TransactionService(manager);
          const verification = await transactionService.verifyTransaction(ctx.validTransReq);
          await transactionService.createTransaction(ctx.validTransReq, verification.context!);
          throw new Error('Rollback');
        })).to.be.rejectedWith('Rollback');
        await new Promise((resolve) => setImmediate(resolve));
        expect(emit).to.not.have.been.called;
      } finally {
        emit.restore();
      }
    });
  });

  describe('Transaction response totals', () => {
    it('should total rows per sub transaction and overall with amounts above one', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const saved = await transactionService.createTransaction(ctx.validTransReq, verification.context);
      try {
        const transaction = await transactionService.getSingleTransaction(saved.id);
        expect(transaction.subTransactions.length).to.be.greaterThan(1);
        expect(
          transaction.subTransactions.some((sub) => sub.subTransactionRows.some((row) => row.amount > 1)),
        ).to.be.true;

        const response = TransactionService.asTransactionResponse(transaction, false);
        const rows: SubTransactionRowRequest[] = transaction.subTransactions.flatMap((sub) =>
          sub.subTransactionRows.map((row) => ({
            product: { id: row.product.productId, revision: row.product.revision },
            amount: row.amount,
            totalPriceInclVat: row.product.priceInclVat.multiply(row.amount).toObject(),
          } as SubTransactionRowRequest)));

        expect(response.totalPriceInclVat)
          .to.eql((await new TransactionService().getTotalCost(rows)).toObject());

        response.subTransactions.forEach((subResponse, index) => {
          const sub = transaction.subTransactions[index];
          const expected = sub.subTransactionRows.reduce(
            (total, row) => total.add(row.product.priceInclVat.multiply(row.amount)),
            dinero({ amount: 0 }),
          );
          expect(subResponse.totalPriceInclVat).to.eql(expected.toObject());
        });
      } finally {
        await AppDataSource.getRepository(Transaction).delete(saved.id);
      }
    });
  });

  describe('Delete a transaction', () => {
    it('should return a transaction entity corresponding to the deleted transaction', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const savedTransaction = await transactionService.createTransaction(ctx.validTransReq, verification.context);
      const deletedTransaction = await new TransactionService().deleteTransaction(savedTransaction.id, ctx.users[0]);
      expect(deletedTransaction.id, 'return value incorrect').to.equal(savedTransaction.id);

      expect(await Transaction.findOne({ where: { id: deletedTransaction.id } }), 'transaction not deleted').to.be.null;

      await Promise.all(deletedTransaction.subTransactions.map(async (sub) => {
        expect(await SubTransaction.findOne({ where: { id: sub.id } }), 'sub transaction not deleted').to.be.null;

        await Promise.all(sub.subTransactionRows.map(async (row) => {
          expect(await SubTransactionRow.findOne({ where: { id: row.id } }), 'sub transaction row not deleted').to.be.null;
        }));
      }));

      const deletedResponse = TransactionService.asTransactionResponse(deletedTransaction, false);

      expect(deletedResponse.totalPriceInclVat, 'top level price incorrect').to.eql(ctx.validTransReq.totalPriceInclVat);

      for (let i = 0; i < deletedResponse.subTransactions.length; i += 1) {
        expect(deletedResponse.subTransactions[i].totalPriceInclVat, 'sub transaction price incorrect')
          .to.eql(ctx.validTransReq.subTransactions[i].totalPriceInclVat);

        for (let j = 0;
          j < deletedResponse.subTransactions[i].subTransactionRows.length;
          j += 1) {
          expect(deletedResponse.subTransactions[i].subTransactionRows[j].totalPriceInclVat, 'sub transaction row price incorrect')
            .to.eql(ctx.validTransReq.subTransactions[i].subTransactionRows[j].totalPriceInclVat);
        }
      }
    });
  });

  describe('Update a transaction', () => {
    it('should return a transaction entity corresponding to the updated transaction', async () => {
      const transactionService = new TransactionService();
      const verification = await transactionService.verifyTransaction(ctx.validTransReq);
      if (!verification.valid || !verification.context) {
        throw new Error('Invalid transaction in test');
      }
      const savedTransaction = await transactionService.createTransaction(ctx.validTransReq, verification.context);

      const updateReq = { ...ctx.validTransReq };
      const price = Math.round(updateReq.subTransactions[0].subTransactionRows[0].totalPriceInclVat.amount / updateReq.subTransactions[0].subTransactionRows[0].amount);
      updateReq.subTransactions[0].subTransactionRows[0].amount += 1;
      updateReq.subTransactions[0].subTransactionRows[0].totalPriceInclVat.amount += price;
      updateReq.subTransactions[0].totalPriceInclVat.amount += price;
      updateReq.totalPriceInclVat.amount += price;

      // The seeded buyer cannot go into debt, and the update raises the total.
      const { amount: balance } = await new BalanceService().getBalance(updateReq.from);
      await generateBalance(Math.max(0, -balance.amount) + updateReq.totalPriceInclVat.amount, updateReq.from);

      const updatedTransaction = await new TransactionService().updateTransaction(
        savedTransaction.id, updateReq, ctx.users[0],
      );

      const currentTransaction = await new TransactionService().getSingleTransaction(savedTransaction.id);
      expect(savedTransaction.id, 'transaction not updated').to.equal(currentTransaction.id);
      expect(updatedTransaction.id, 'transaction updated incorrectly').to.equal(currentTransaction.id);

      await Promise.all(savedTransaction.subTransactions.map(async (sub) => {
        expect(await SubTransaction.findOne({ where: { id: sub.id } }), 'sub transaction not deleted').to.be.null;

        await Promise.all(sub.subTransactionRows.map(async (row) => {
          expect(await SubTransactionRow.findOne({ where: { id: row.id } }), 'sub transaction row not deleted').to.be.null;
        }));
      }));

      const updatedResponse = TransactionService.asTransactionResponse(updatedTransaction, false);

      expect(updatedResponse.totalPriceInclVat, 'top level price incorrect').to.eql(updateReq.totalPriceInclVat);

      for (let i = 0; i < updatedResponse.subTransactions.length; i += 1) {
        expect(updatedResponse.subTransactions[i].totalPriceInclVat, 'sub transaction price incorrect')
          .to.eql(updateReq.subTransactions[i].totalPriceInclVat);

        // Sort rows by id before comparing with the request rows.
        updatedResponse.subTransactions[i].subTransactionRows.sort((a, b) => {
          if (a.id < b.id) return -1;
          if (a.id > b.id) return 1;
          return 0;
        });

        for (let j = 0;
          j < updatedResponse.subTransactions[i].subTransactionRows.length;
          j += 1) {
          expect(updatedResponse.subTransactions[i].subTransactionRows[j].totalPriceInclVat, 'sub transaction row price incorrect')
            .to.eql(updateReq.subTransactions[i].subTransactionRows[j].totalPriceInclVat);
        }
      }
    });
  });

  describe('Update a transaction in place', () => {
    async function create(req: TransactionRequest) {
      const service = new TransactionService();
      const { context } = await service.verifyTransaction(req);
      return service.createTransaction(req, context);
    }

    function withOneMoreOfFirstRow(req: TransactionRequest): TransactionRequest {
      const updateReq = JSON.parse(JSON.stringify(req)) as TransactionRequest;
      const row = updateReq.subTransactions[0].subTransactionRows[0];
      const price = row.totalPriceInclVat.amount / row.amount;
      row.amount += 1;
      row.totalPriceInclVat.amount += price;
      updateReq.subTransactions[0].totalPriceInclVat.amount += price;
      updateReq.totalPriceInclVat.amount += price;
      return updateReq;
    }

    it('should keep the transaction row instead of inserting a new one', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);
        const before = await Transaction.findOne({ where: { id: saved.id } });

        await new TransactionService().updateTransaction(saved.id, withOneMoreOfFirstRow(req), seller);

        const after = await Transaction.findOne({ where: { id: saved.id } });
        expect(after.createdAt.getTime()).to.equal(before.createdAt.getTime());
        expect(after.version).to.equal(before.version + 1);
      });
    });

    it('should raise the version and updatedAt on every correction of only the rows', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);
        const before = await Transaction.findOne({ where: { id: saved.id } });

        const once = await new TransactionService().updateTransaction(
          saved.id, withOneMoreOfFirstRow(req), seller,
        );
        const afterOnce = await Transaction.findOne({ where: { id: saved.id } });
        expect(once.version).to.equal(afterOnce.version);
        expect(afterOnce.version).to.equal(before.version + 1);
        expect(afterOnce.updatedAt.getTime()).to.be.greaterThan(before.updatedAt.getTime());

        const twice = await new TransactionService().updateTransaction(
          saved.id, withOneMoreOfFirstRow(withOneMoreOfFirstRow(req)), seller,
        );
        const afterTwice = await Transaction.findOne({ where: { id: saved.id } });
        expect(twice.version).to.equal(afterTwice.version);
        expect(afterTwice.version).to.equal(before.version + 2);
        expect(afterTwice.updatedAt.getTime()).to.be.greaterThan(afterOnce.updatedAt.getTime());
      });
    });

    it('should reject raising the total beyond the balance of a buyer who cannot go into debt', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: false });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await generateBalance(req.totalPriceInclVat.amount, buyer.id);
        const saved = await create(req);

        const update = withOneMoreOfFirstRow(req);
        await expect(AppDataSource.manager.transaction((manager) => new TransactionService(manager)
          .updateTransaction(saved.id, update, seller))).to.eventually.be.rejectedWith(InsufficientBalanceError);

        const unchanged = await new TransactionService().getSingleTransaction(saved.id);
        expect(unchanged.subTransactions[0].subTransactionRows[0].amount)
          .to.equal(req.subTransactions[0].subTransactionRows[0].amount);
      });
    });

    it('should allow lowering the total of a buyer who cannot go into debt', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = withOneMoreOfFirstRow(await createValidTransactionRequest(buyer.id, seller.id));
        const saved = await create(req);
        await User.update(buyer.id, { canGoIntoDebt: false });

        const lower = await createValidTransactionRequest(buyer.id, seller.id);
        const updated = await new TransactionService().updateTransaction(saved.id, lower, seller);
        expect(updated).to.not.be.undefined;
      });
    });

    it('should refuse to change who rang up the transaction', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);

        const update = { ...withOneMoreOfFirstRow(req), createdBy: seller.id };
        expect(await new TransactionService().updateTransaction(saved.id, update, seller)).to.be.undefined;
      });
    });

    it('should refuse to move the transaction to another point of sale revision', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);
        const current = await PointOfSaleRevision.findOne({
          where: { pointOfSale: { id: req.pointOfSale.id }, revision: req.pointOfSale.revision },
          relations: { containers: { container: true } },
        });
        const revised = await new PointOfSaleService().updatePointOfSale({
          id: req.pointOfSale.id,
          name: current.name,
          useAuthentication: current.useAuthentication,
          containers: current.containers.map((container) => container.container.id),
          revision: current.revision,
        }, seller);

        const update = withOneMoreOfFirstRow(req);
        update.pointOfSale = { id: req.pointOfSale.id, revision: revised.revision };
        expect(await new TransactionService().updateTransaction(saved.id, update, seller)).to.be.undefined;
      });
    });

    it('should refuse to move the transaction onto a deleted buyer', async () => {
      await inUserContext((await UserFactory()).clone(3), async (seller: User, buyer: User, other: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        await User.update(other.id, { canGoIntoDebt: true, deleted: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);

        expect(await new TransactionService().updateTransaction(saved.id, { ...req, from: other.id }, seller)).to.be.undefined;
        expect((await Transaction.findOne({ where: { id: saved.id }, relations: { from: true } })).from.id)
          .to.equal(buyer.id);
      });
    });

    it('should return undefined instead of throwing when subTransactions is missing', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);

        const malformed = { ...req, subTransactions: undefined } as unknown as TransactionRequest;
        expect(await new TransactionService().updateTransaction(saved.id, malformed, seller)).to.be.undefined;
      });
    });

    it('should allow correcting the transaction of a buyer deleted since', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);
        await User.update(buyer.id, { deleted: true });

        expect(await new TransactionService().updateTransaction(saved.id, withOneMoreOfFirstRow(req), seller)).to.not.be.undefined;
      });
    });

    async function invoice(req: TransactionRequest, transactionId: number, seller: User) {
      return AppDataSource.manager.transaction((manager) => new InvoiceService(manager).createInvoice({
        city: 'city',
        country: 'country',
        postalCode: 'postalCode',
        street: 'street',
        reference: 'BAC-1',
        byId: seller.id,
        addressee: 'Addressee',
        description: 'Description',
        forId: req.from,
        date: new Date().toISOString(),
        transactionIDs: [transactionId],
        amount: req.totalPriceInclVat,
      }, seller));
    }

    it('should refuse to update a transaction with invoiced rows', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);
        await invoice(req, saved.id, seller);

        await expect(new TransactionService().updateTransaction(saved.id, withOneMoreOfFirstRow(req), seller))
          .to.eventually.be.rejectedWith(InvoicedTransactionError);
        const rows = (await new TransactionService().getSingleTransaction(saved.id))
          .subTransactions.flatMap((sub) => sub.subTransactionRows);
        expect(rows.every((row) => row.invoiceId != null)).to.be.true;
      });
    });

    it('should refuse to delete a transaction with invoiced rows', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);
        await invoice(req, saved.id, seller);

        await expect(new TransactionService().deleteTransaction(saved.id, seller))
          .to.eventually.be.rejectedWith(InvoicedTransactionError);
        expect(await Transaction.findOne({ where: { id: saved.id } })).to.not.be.null;
      });
    });

    it('should show the invoice of each row in the response', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);

        const service = new TransactionService();
        const before = TransactionService.asTransactionResponse(await service.getSingleTransaction(saved.id), false);
        expect(before.subTransactions.flatMap((sub) => sub.subTransactionRows)
          .every((row) => row.invoiceId === null)).to.be.true;

        const created = await invoice(req, saved.id, seller);
        const after = TransactionService.asTransactionResponse(await service.getSingleTransaction(saved.id), false);
        expect(after.subTransactions.flatMap((sub) => sub.subTransactionRows)
          .every((row) => row.invoiceId === created.id)).to.be.true;
      });
    });

    it('should refuse to update or delete a transaction with a paid out sub-transaction', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(seller.id, { type: UserType.ORGAN });
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await create(req);
        const payout = await new SellerPayoutService().createSellerPayout({
          requestedById: seller.id,
          startDate: new Date(0),
          endDate: new Date(Date.now() + 60_000),
          reference: 'TEST',
        }, seller);

        const before = await new TransactionService().getSingleTransaction(saved.id);
        expect(before.subTransactions.every((sub) => sub.sellerPayoutId === payout.id)).to.be.true;

        await expect(new TransactionService().updateTransaction(saved.id, withOneMoreOfFirstRow(req), seller))
          .to.eventually.be.rejectedWith(PaidOutTransactionError);
        await expect(new TransactionService().deleteTransaction(saved.id, seller))
          .to.eventually.be.rejectedWith(PaidOutTransactionError);

        const after = await new TransactionService().getSingleTransaction(saved.id);
        expect(after.subTransactions.flatMap((sub) => sub.subTransactionRows.map((row) => row.amount)))
          .to.deep.equal(before.subTransactions.flatMap((sub) => sub.subTransactionRows.map((row) => row.amount)));
      });
    });

    it('should allow deleting a transaction after its payout is deleted and leave it out of a new payout', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(seller.id, { type: UserType.ORGAN });
        await User.update(buyer.id, { canGoIntoDebt: true });
        const startDate = new Date(0);
        const endDate = new Date(Date.now() + 60_000);
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await create(req);
        const removed = await create(withOneMoreOfFirstRow(req));
        const payout = await new SellerPayoutService().createSellerPayout({
          requestedById: seller.id,
          startDate,
          endDate,
          reference: 'TEST-1',
        }, seller);

        await new SellerPayoutService().deleteSellerPayout(payout.id, seller);
        const deleted = await new TransactionService().deleteTransaction(removed.id, seller);
        expect(deleted.id).to.equal(removed.id);

        const next = await new SellerPayoutService().createSellerPayout({
          requestedById: seller.id,
          startDate,
          endDate,
          reference: 'TEST-2',
        }, seller);
        expect(next.amount.toObject()).to.deep.equal(req.totalPriceInclVat);
      });
    });

    it('should allow changing a transaction outside an already paid out window', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(seller.id, { type: UserType.ORGAN });
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const paidOut = await create(req);
        await AppDataSource.query(
          'UPDATE `transaction` SET createdAt = ? WHERE id = ?',
          [toMySQLString(new Date(Date.now() - 2 * 86_400_000)), paidOut.id],
        );
        const saved = await create(req);
        await new SellerPayoutService().createSellerPayout({
          requestedById: seller.id,
          startDate: new Date(0),
          endDate: new Date(Date.now() - 86_400_000),
          reference: 'EARLIER',
        }, seller);

        const updated = await new TransactionService().updateTransaction(
          saved.id, withOneMoreOfFirstRow(req), seller,
        );
        expect(updated).to.not.be.undefined;
      });
    });

    it('should allow adding a seller whose window was already paid out without linking the new sub-transaction', async () => {
      await inUserContext((await UserFactory()).clone(3), async (seller: User, otherSeller: User, buyer: User) => {
        await User.update(otherSeller.id, { type: UserType.ORGAN });
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const otherReq = await createValidTransactionRequest(buyer.id, otherSeller.id);
        await create(otherReq);

        const currentPos = await PointOfSaleRevision.findOne({
          where: { pointOfSale: { id: req.pointOfSale.id }, revision: req.pointOfSale.revision },
          relations: { containers: { container: true } },
        });
        const updatedPos = await new PointOfSaleService().updatePointOfSale({
          id: currentPos.pointOfSaleId,
          name: currentPos.name,
          useAuthentication: currentPos.useAuthentication,
          containers: [
            ...currentPos.containers.map((container) => container.container.id),
            otherReq.subTransactions[0].container.id,
          ],
          revision: currentPos.revision,
        }, seller);

        const saved = await create({
          ...req,
          pointOfSale: { id: req.pointOfSale.id, revision: updatedPos.revision },
        });
        await new SellerPayoutService().createSellerPayout({
          requestedById: otherSeller.id,
          startDate: new Date(0),
          endDate: new Date(Date.now() + 60_000),
          reference: 'OTHER',
        }, otherSeller);

        const update = await new TransactionService().updateTransaction(saved.id, {
          ...req,
          pointOfSale: { id: req.pointOfSale.id, revision: updatedPos.revision },
          subTransactions: [req.subTransactions[0], otherReq.subTransactions[0]],
          totalPriceInclVat: dinero(req.totalPriceInclVat).add(dinero(otherReq.totalPriceInclVat)).toObject(),
        }, seller);

        expect(update).to.not.be.undefined;
        const added = update.subTransactions.find((sub) => sub.to.id === otherSeller.id);
        expect(added).to.not.be.undefined;
        expect(added.sellerPayoutId).to.be.null;
      });
    });

    describe('WebSocket announcements', () => {
      it('should announce the updated transaction with its stored version and not reassign the same buyer', async () => {
        const updatedEmit = sinon.stub(WebSocketService, 'emitTransactionUpdated').resolves();
        const reassignedEmit = sinon.stub(WebSocketService, 'emitTransactionReassigned').resolves();
        try {
          await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
            await User.update(buyer.id, { canGoIntoDebt: true });
            const req = await createValidTransactionRequest(buyer.id, seller.id);
            const saved = await create(req);

            const updated = await new TransactionService().updateTransaction(
              saved.id, withOneMoreOfFirstRow(req), seller,
            );
            await new Promise((resolve) => setImmediate(resolve));

            expect(updated).to.not.be.undefined;
            expect(updatedEmit).to.have.been.calledOnce;
            const payload = updatedEmit.firstCall.args[0];
            expect(payload.id).to.equal(saved.id);
            expect(payload.from.id).to.equal(buyer.id);
            expect(payload.version).to.equal(updated.version);
            expect(payload.version).to.equal(TransactionService.asTransactionResponse(updated, false).version);
            expect(reassignedEmit).to.not.have.been.called;
          });
        } finally {
          updatedEmit.restore();
          reassignedEmit.restore();
        }
      });

      it('should announce the new buyer and reassign the previous buyer without revealing the new one', async () => {
        const updatedEmit = sinon.stub(WebSocketService, 'emitTransactionUpdated').resolves();
        const reassignedEmit = sinon.stub(WebSocketService, 'emitTransactionReassigned').resolves();
        try {
          await inUserContext((await UserFactory()).clone(3), async (seller: User, buyer: User, other: User) => {
            await User.update(buyer.id, { canGoIntoDebt: true });
            await User.update(other.id, { canGoIntoDebt: true });
            const req = await createValidTransactionRequest(buyer.id, seller.id);
            const saved = await create(req);

            const updated = await new TransactionService().updateTransaction(
              saved.id, { ...req, from: other.id }, seller,
            );
            await new Promise((resolve) => setImmediate(resolve));

            expect(updated).to.not.be.undefined;
            expect(updated.from.id).to.equal(other.id);
            expect(updatedEmit).to.have.been.calledOnce;
            const updatedPayload = updatedEmit.firstCall.args[0];
            expect(updatedPayload.from.id).to.equal(other.id);
            expect(updatedPayload.version).to.equal(updated.version);

            expect(reassignedEmit).to.have.been.calledOnce;
            expect(reassignedEmit.firstCall.args[0]).to.deep.equal({
              id: saved.id,
              version: updated.version,
              from: { id: buyer.id },
            });
          });
        } finally {
          updatedEmit.restore();
          reassignedEmit.restore();
        }
      });

      it('should announce a deletion with a version above the last update', async () => {
        const updatedEmit = sinon.stub(WebSocketService, 'emitTransactionUpdated').resolves();
        const deletedEmit = sinon.stub(WebSocketService, 'emitTransactionDeleted').resolves();
        try {
          await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
            await User.update(buyer.id, { canGoIntoDebt: true });
            const req = await createValidTransactionRequest(buyer.id, seller.id);
            const saved = await create(req);

            const updated = await new TransactionService().updateTransaction(
              saved.id, withOneMoreOfFirstRow(req), seller,
            );
            await new Promise((resolve) => setImmediate(resolve));
            expect(updatedEmit).to.have.been.calledOnce;

            await new TransactionService().deleteTransaction(saved.id, seller);
            await new Promise((resolve) => setImmediate(resolve));

            expect(deletedEmit).to.have.been.calledOnce;
            expect(deletedEmit.firstCall.args[0]).to.deep.equal({
              id: saved.id,
              version: updated.version + 1,
              pointOfSale: { id: req.pointOfSale.id },
              from: { id: buyer.id },
            });
            expect(deletedEmit.firstCall.args[0].version).to.be.greaterThan(updatedEmit.firstCall.args[0].version);
          });
        } finally {
          updatedEmit.restore();
          deletedEmit.restore();
        }
      });

      it('should not announce a refused update or delete', async () => {
        const updatedEmit = sinon.stub(WebSocketService, 'emitTransactionUpdated').resolves();
        const reassignedEmit = sinon.stub(WebSocketService, 'emitTransactionReassigned').resolves();
        const deletedEmit = sinon.stub(WebSocketService, 'emitTransactionDeleted').resolves();
        try {
          await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
            await User.update(buyer.id, { canGoIntoDebt: false });
            const req = await createValidTransactionRequest(buyer.id, seller.id);
            await generateBalance(req.totalPriceInclVat.amount, buyer.id);
            const saved = await create(req);

            await expect(new TransactionService().updateTransaction(saved.id, withOneMoreOfFirstRow(req), seller))
              .to.eventually.be.rejectedWith(InsufficientBalanceError);
            await new Promise((resolve) => setImmediate(resolve));
            expect(updatedEmit).to.not.have.been.called;
            expect(reassignedEmit).to.not.have.been.called;

            await User.update(buyer.id, { canGoIntoDebt: true });
            await invoice(req, saved.id, seller);
            await expect(new TransactionService().updateTransaction(saved.id, withOneMoreOfFirstRow(req), seller))
              .to.eventually.be.rejectedWith(InvoicedTransactionError);
            await expect(new TransactionService().deleteTransaction(saved.id, seller))
              .to.eventually.be.rejectedWith(InvoicedTransactionError);
            await new Promise((resolve) => setImmediate(resolve));
            expect(updatedEmit).to.not.have.been.called;
            expect(deletedEmit).to.not.have.been.called;
          });
        } finally {
          updatedEmit.restore();
          reassignedEmit.restore();
          deletedEmit.restore();
        }
      });

      it('should not announce an update or delete rolled back by the caller', async () => {
        const updatedEmit = sinon.stub(WebSocketService, 'emitTransactionUpdated').resolves();
        const reassignedEmit = sinon.stub(WebSocketService, 'emitTransactionReassigned').resolves();
        const deletedEmit = sinon.stub(WebSocketService, 'emitTransactionDeleted').resolves();
        try {
          await inUserContext((await UserFactory()).clone(3), async (seller: User, buyer: User, other: User) => {
            await User.update(buyer.id, { canGoIntoDebt: true });
            await User.update(other.id, { canGoIntoDebt: true });
            const req = await createValidTransactionRequest(buyer.id, seller.id);
            const saved = await create(req);

            await expect(AppDataSource.manager.transaction(async (manager) => {
              await new TransactionService(manager).updateTransaction(saved.id, { ...req, from: other.id }, seller);
              throw new Error('Rollback');
            })).to.be.rejectedWith('Rollback');
            await new Promise((resolve) => setImmediate(resolve));
            expect(updatedEmit).to.not.have.been.called;
            expect(reassignedEmit).to.not.have.been.called;

            await expect(AppDataSource.manager.transaction(async (manager) => {
              await new TransactionService(manager).deleteTransaction(saved.id, seller);
              throw new Error('Rollback');
            })).to.be.rejectedWith('Rollback');
            await new Promise((resolve) => setImmediate(resolve));
            expect(deletedEmit).to.not.have.been.called;

            const still = await new TransactionService().getSingleTransaction(saved.id);
            expect(still.from.id).to.equal(buyer.id);
          });
        } finally {
          updatedEmit.restore();
          reassignedEmit.restore();
          deletedEmit.restore();
        }
      });
    });
  });

  describe('Fines after a transaction change', () => {
    async function create(req: TransactionRequest) {
      const service = new TransactionService();
      const { context } = await service.verifyTransaction(req);
      return service.createTransaction(req, context);
    }

    async function fine(user: User) {
      const group = await UserFineGroup.save(Object.assign(new UserFineGroup(), { userId: user.id }));
      await User.update(user.id, { currentFines: group });
    }

    async function currentFines(user: User) {
      return (await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines;
    }

    it('should clear the fines of a buyer whose deleted purchase brings them to zero or above', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await generateBalance(req.totalPriceInclVat.amount - 100, buyer.id);
        const saved = await create(req);
        expect((await new BalanceService().getBalance(buyer.id)).amount.amount).to.equal(-100);
        await fine(buyer);

        await AppDataSource.manager.transaction((manager) => new TransactionService(manager)
          .deleteTransaction(saved.id, seller));

        expect(await currentFines(buyer)).to.be.null;
      });
    });

    it('should keep the fines of a buyer who is still below zero after a deleted purchase', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await generateBalance(req.totalPriceInclVat.amount - 100, buyer.id);
        const saved = await create(req);
        await create(req);
        await fine(buyer);

        await AppDataSource.manager.transaction((manager) => new TransactionService(manager)
          .deleteTransaction(saved.id, seller));

        expect((await new BalanceService().getBalance(buyer.id)).amount.amount).to.equal(-100);
        expect(await currentFines(buyer)).to.not.be.null;
      });
    });

    it('should clear the fines of the old buyer when a purchase moves to another buyer', async () => {
      await inUserContext((await UserFactory()).clone(3), async (seller: User, buyer: User, other: User) => {
        await User.update(buyer.id, { canGoIntoDebt: true });
        await User.update(other.id, { canGoIntoDebt: true });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await generateBalance(req.totalPriceInclVat.amount - 100, buyer.id);
        const saved = await create(req);
        await fine(buyer);
        await fine(other);

        await AppDataSource.manager.transaction((manager) => new TransactionService(manager)
          .updateTransaction(saved.id, { ...req, from: other.id }, seller));

        expect(await currentFines(buyer)).to.be.null;
        expect(await currentFines(other)).to.not.be.null;
      });
    });
  });

  describe('createValidTransactionRequest function', () => {
    it('should return a valid TransactionRequest', async () => {
      await inUserContext(await (await UserFactory()).clone(2),
        async (debtor: User, creditor: User) => {
          const transaction = await createValidTransactionRequest(
            debtor.id, creditor.id,
          );
          expect((await new TransactionService().verifyTransaction(transaction)).valid).to.be.true;
        });
    });
  });

  describe('Purchase with idempotency keys', () => {
    function requestFor(buyer: User): TransactionRequest {
      return {
        ...JSON.parse(JSON.stringify(ctx.validTransReq)),
        from: buyer.id,
        createdBy: buyer.id,
      } as TransactionRequest;
    }

    /** A repeat with reordered arrays and properties, and unknown fields the request may carry. */
    function scrambled(req: TransactionRequest): TransactionRequest {
      return {
        totalPriceInclVat: {
          precision: req.totalPriceInclVat.precision,
          currency: req.totalPriceInclVat.currency,
          amount: req.totalPriceInclVat.amount,
        },
        subTransactions: [...req.subTransactions].reverse().map((sub) => ({
          totalPriceInclVat: {
            precision: sub.totalPriceInclVat.precision,
            currency: sub.totalPriceInclVat.currency,
            amount: sub.totalPriceInclVat.amount,
          },
          subTransactionRows: [...sub.subTransactionRows].reverse().map((row) => ({
            totalPriceInclVat: {
              precision: row.totalPriceInclVat.precision,
              currency: row.totalPriceInclVat.currency,
              amount: row.totalPriceInclVat.amount,
            },
            amount: row.amount,
            product: { revision: row.product.revision, id: row.product.id },
            ignoredExtra: 'not part of the order',
          })),
          container: { revision: sub.container.revision, id: sub.container.id },
          to: sub.to,
          ignoredExtra: 'not part of the order',
        })),
        pointOfSale: { revision: req.pointOfSale.revision, id: req.pointOfSale.id },
        createdBy: req.createdBy,
        from: req.from,
        ignoredExtra: 'not part of the order',
      } as TransactionRequest;
    }

    function withOneMore(req: TransactionRequest): TransactionRequest {
      const changed = JSON.parse(JSON.stringify(req)) as TransactionRequest;
      const sub = changed.subTransactions[0];
      const row = sub.subTransactionRows[0];
      const unitPrice = row.totalPriceInclVat.amount / row.amount;
      row.amount += 1;
      row.totalPriceInclVat.amount += unitPrice;
      sub.totalPriceInclVat.amount += unitPrice;
      changed.totalPriceInclVat.amount += unitPrice;
      return changed;
    }

    it('should replay the same sale without recording another or charging again', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: false });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await generateBalance(req.totalPriceInclVat.amount * 2, buyer.id);

        const first = await new TransactionService().purchase(req, buyer, undefined, 'repeat-key');
        const replay = await new TransactionService().purchase(req, buyer, undefined, 'repeat-key');

        expect(replay.id).to.equal(first.id);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
        expect(await TransactionIdempotencyKey.countBy({ transactionId: first.id })).to.equal(1);
        expect((await new BalanceService().getBalance(buyer.id)).amount.amount)
          .to.equal(req.totalPriceInclVat.amount);
      });
    });

    it('should replay after the buyer spent the rest of their balance', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: false });
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await generateBalance(req.totalPriceInclVat.amount, buyer.id);

        const first = await new TransactionService().purchase(req, buyer, undefined, 'spent-key');
        expect((await new BalanceService().getBalance(buyer.id)).amount.amount).to.equal(0);
        const replay = await new TransactionService().purchase(req, buyer, undefined, 'spent-key');

        expect(replay.id).to.equal(first.id);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
      });
    });

    it('should replay after the rows and sub transactions were sent in another order', async () => {
      await inUserContext((await UserFactory()).clone(1), async (buyer: User) => {
        const req = requestFor(buyer);
        expect(req.subTransactions.length).to.be.greaterThan(1);
        const first = await new TransactionService().purchase(req, buyer, undefined, 'reordered-key');
        const replay = await new TransactionService().purchase(
          scrambled(req), buyer, undefined, 'reordered-key',
        );

        expect(replay.id).to.equal(first.id);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
      });
    });

    it('should replay after the buyer and cashier were deactivated', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        req.createdBy = seller.id;
        const first = await new TransactionService().purchase(req, seller, undefined, 'inactive-key');
        await User.update(buyer.id, { active: false });
        await User.update(seller.id, { active: false });

        const replay = await new TransactionService().purchase(req, seller, undefined, 'inactive-key');

        expect(replay.id).to.equal(first.id);
      });
    });

    it('should replay after the catalogue changed', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const first = await new TransactionService().purchase(req, buyer, undefined, 'catalogue-key');
        await new ProductService().deleteProduct(req.subTransactions[0].subTransactionRows[0].product.id, seller);

        const replay = await new TransactionService().purchase(req, buyer, undefined, 'catalogue-key');

        expect(replay.id).to.equal(first.id);
      });
    });

    it('should refuse the same key for another order', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        await new TransactionService().purchase(req, buyer, undefined, 'other-order-key');

        await expect(new TransactionService().purchase(
          withOneMore(req), buyer, undefined, 'other-order-key',
        )).to.eventually.be.rejectedWith(IdempotencyKeyReusedError);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
      });
    });

    it('should scope keys to the point of sale', async () => {
      await inUserContext((await UserFactory()).clone(3), async (
        seller: User, otherSeller: User, buyer: User,
      ) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const otherReq = await createValidTransactionRequest(buyer.id, otherSeller.id);

        const first = await new TransactionService().purchase(req, buyer, undefined, 'pos-key');
        const second = await new TransactionService().purchase(otherReq, buyer, undefined, 'pos-key');

        expect(second.id).to.not.equal(first.id);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(2);
      });
    });

    it('should not keep a key when the request is refused', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        await User.update(buyer.id, { canGoIntoDebt: false });
        const req = await createValidTransactionRequest(buyer.id, seller.id);

        await expect(new TransactionService().purchase(req, buyer, undefined, 'refused-key'))
          .to.eventually.be.rejectedWith(InsufficientBalanceError);
        await generateBalance(req.totalPriceInclVat.amount, buyer.id);
        const saved = await new TransactionService().purchase(req, buyer, undefined, 'refused-key');

        expect(saved).to.not.be.undefined;
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
      });
    });

    it('should reject a missing point of sale without using the key', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const missingPos = {
          ...req,
          pointOfSale: { id: 999999, revision: 1 },
        } as TransactionRequest;

        await expect(new TransactionService().purchase(missingPos, buyer, undefined, 'missing-pos-key'))
          .to.eventually.be.rejectedWith(InvalidTransactionError);
        const saved = await new TransactionService().purchase(req, buyer, undefined, 'missing-pos-key');

        expect(saved).to.not.be.undefined;
      });
    });

    it('should return the corrected sale on a replay', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await new TransactionService().purchase(req, buyer, undefined, 'corrected-key');
        const updatedReq = withOneMore(req);
        await new TransactionService().updateTransaction(saved.id, updatedReq, buyer);

        const replay = await new TransactionService().purchase(req, buyer, undefined, 'corrected-key');

        expect(replay.id).to.equal(saved.id);
        expect(TransactionService.asTransactionResponse(replay, false).totalPriceInclVat)
          .to.deep.equal(updatedReq.totalPriceInclVat);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
      });
    });

    it('should refuse a deleted sale without recording another', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const saved = await new TransactionService().purchase(req, buyer, undefined, 'deleted-key');
        await new TransactionService().deleteTransaction(saved.id, buyer);

        await expect(new TransactionService().purchase(req, buyer, undefined, 'deleted-key'))
          .to.eventually.be.rejectedWith(TransactionDeletedError);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(0);
      });
    });

    it('should create two sales without a key', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const first = await new TransactionService().purchase(req, buyer);
        const second = await new TransactionService().purchase(req, buyer);

        expect(second.id).to.not.equal(first.id);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(2);
      });
    });

    it('should announce only the first sale when a request is replayed', async () => {
      const emit = sinon.stub(WebSocketService, 'emitTransactionCreated').resolves();
      try {
        await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
          const req = await createValidTransactionRequest(buyer.id, seller.id);
          const first = await new TransactionService().purchase(req, buyer, undefined, 'event-key');
          const replay = await new TransactionService().purchase(req, buyer, undefined, 'event-key');
          expect(replay.id).to.equal(first.id);
        });
        await nextImmediate();
        expect(emit).to.have.been.calledOnce;
      } finally {
        emit.restore();
      }
    });

    it('should record one sale for concurrent requests with the same key', async () => {
      await inUserContext((await UserFactory()).clone(2), async (seller: User, buyer: User) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const buy = () => new TransactionService().purchase(req, buyer, undefined, 'concurrent-key');

        const [first, second] = await Promise.all([buy(), buy()]);

        expect(second.id).to.equal(first.id);
        expect(await Transaction.countBy({ from: { id: buyer.id } })).to.equal(1);
      });
    });

    it('should record one sale when concurrent requests share a key for different buyers', async () => {
      await inUserContext((await UserFactory()).clone(3), async (
        seller: User, buyer: User, otherBuyer: User,
      ) => {
        const req = await createValidTransactionRequest(buyer.id, seller.id);
        const otherReq = await createValidTransactionRequest(otherBuyer.id, seller.id);

        const results = await Promise.allSettled([
          new TransactionService().purchase(req, buyer, undefined, 'shared-key'),
          new TransactionService().purchase(otherReq, otherBuyer, undefined, 'shared-key'),
        ]);

        expect(results.filter((result) => result.status === 'fulfilled')).to.have.length(1);
        const rejected = results.find((result) => result.status === 'rejected') as PromiseRejectedResult;
        expect(rejected.reason).to.be.instanceOf(IdempotencyKeyReusedError);
        const count = (await Transaction.countBy({ from: { id: buyer.id } }))
          + (await Transaction.countBy({ from: { id: otherBuyer.id } }));
        expect(count).to.equal(1);
      });
    });
  });

  describe('getRecentlyChargedUsers', () => {
    async function getPOSResponse(pos: PointOfSaleRevision): Promise<PointOfSaleWithContainersResponse> {
      const [revisions] = await new PointOfSaleService().getPointsOfSale({
        pointOfSaleId: pos.pointOfSaleId,
        pointOfSaleRevision: pos.revision,
        returnContainers: true,
        returnProducts: true,
      });
      return PointOfSaleService.asPointOfSaleResponse(revisions[0]) as PointOfSaleWithContainersResponse;
    }

    it('should return empty array if cashier has no transactions', async () => {
      await inUserContext((await UserFactory()).clone(1), async (cashier: User) => {
        const [users, count] = await new TransactionService().getRecentlyChargedUsers(cashier.id);
        expect(users).to.be.empty;
        expect(count).to.equal(0);
      });
    });

    it('should return users charged via authenticated POS', async () => {
      await inUserContext((await UserFactory()).clone(3), async (cashier: User, buyer1: User, buyer2: User) => {
        await generateBalance(1000, buyer1.id);
        await generateBalance(1000, buyer2.id);

        const authPos = await PointOfSaleRevision.findOne({
          where: { useAuthentication: true },
          relations: {
            containers: {
              products: true,
            },
          },
        });
        expect(authPos).to.not.be.null;
        const posResponse = await getPOSResponse(authPos);
        const containerOwner = posResponse.containers[0].owner.id;

        const req1 = await createValidTransactionRequestPOS(buyer1.id, containerOwner, 1, posResponse);
        req1.createdBy = cashier.id;
        const req2 = await createValidTransactionRequestPOS(buyer2.id, containerOwner, 1, posResponse);
        req2.createdBy = cashier.id;
        const admin = await User.findOne({ where: { type: UserType.LOCAL_ADMIN } });
        expect(admin).to.not.be.null;
        await requestToTransaction([req1, req2], admin);

        const [users, count] = await new TransactionService().getRecentlyChargedUsers(cashier.id);
        const ids = users.map((u) => u.id);
        expect(ids).to.include.members([buyer1.id, buyer2.id]);
        expect(count).to.equal(ids.length);
      });
    });

    it('should not include users from non-authenticated POS transactions', async () => {
      await inUserContext((await UserFactory()).clone(2), async (cashier: User, buyer: User) => {
        await generateBalance(1000, buyer.id);

        const nonAuthPos = await PointOfSaleRevision.findOne({
          where: { useAuthentication: false },
          relations: {
            containers: {
              products: true,
            },
          },
        });
        expect(nonAuthPos).to.not.be.null;
        const posResponse = await getPOSResponse(nonAuthPos);
        const containerOwner = posResponse.containers[0].owner.id;

        const req = await createValidTransactionRequestPOS(buyer.id, containerOwner, 1, posResponse);
        req.createdBy = cashier.id;
        const admin = await User.findOne({ where: { type: UserType.LOCAL_ADMIN } });
        expect(admin).to.not.be.null;
        await requestToTransaction([req], admin);

        const [users] = await new TransactionService().getRecentlyChargedUsers(cashier.id);
        const ids = users.map((u) => u.id);
        expect(ids).to.not.include(buyer.id);
      });
    });

    it('should order by most recent transaction first', async () => {
      await inUserContext((await UserFactory()).clone(3), async (cashier: User, buyer1: User, buyer2: User) => {
        await generateBalance(1000, buyer1.id);
        await generateBalance(1000, buyer2.id);

        const authPos = await PointOfSaleRevision.findOne({
          where: { useAuthentication: true },
          relations: {
            containers: {
              products: true,
            },
          },
        });
        const posResponse = await getPOSResponse(authPos);
        const containerOwner = posResponse.containers[0].owner.id;

        const req1 = await createValidTransactionRequestPOS(buyer1.id, containerOwner, 1, posResponse);
        req1.createdBy = cashier.id;
        const admin = await User.findOne({ where: { type: UserType.LOCAL_ADMIN } });
        expect(admin).to.not.be.null;
        const { transactions: [{ tId }] } = await requestToTransaction([req1], admin);

        // Backdate buyer1's transaction so buyer2 is more recent
        const past = new Date('2020-01-01T00:00:00.000Z');
        await AppDataSource.query(`UPDATE \`transaction\` SET createdAt = '${toMySQLString(past)}' WHERE id = ${tId}`);

        const req2 = await createValidTransactionRequestPOS(buyer2.id, containerOwner, 1, posResponse);
        req2.createdBy = cashier.id;
        await requestToTransaction([req2], admin);

        const [users] = await new TransactionService().getRecentlyChargedUsers(cashier.id);
        const ids = users.map((u) => u.id);
        expect(ids.indexOf(buyer2.id)).to.be.lessThan(ids.indexOf(buyer1.id));
      });
    });

    it('should respect the take limit', async () => {
      await inUserContext((await UserFactory()).clone(4), async (cashier: User, b1: User, b2: User, b3: User) => {
        await generateBalance(1000, b1.id);
        await generateBalance(1000, b2.id);
        await generateBalance(1000, b3.id);

        const authPos = await PointOfSaleRevision.findOne({
          where: { useAuthentication: true },
          relations: {
            containers: {
              products: true,
            },
          },
        });
        const posResponse = await getPOSResponse(authPos);
        const containerOwner = posResponse.containers[0].owner.id;

        const admin = await User.findOne({ where: { type: UserType.LOCAL_ADMIN } });
        expect(admin).to.not.be.null;
        for (const buyer of [b1, b2, b3]) {
          const req = await createValidTransactionRequestPOS(buyer.id, containerOwner, 1, posResponse);
          req.createdBy = cashier.id;
          await requestToTransaction([req], admin);
        }

        const [users, count] = await new TransactionService().getRecentlyChargedUsers(cashier.id, { take: 2 });
        expect(users.length).to.equal(2);
        expect(count).to.equal(3);
      });
    });

    it('should paginate recently charged users and return the full count', async () => {
      await inUserContext((await UserFactory()).clone(4), async (cashier: User, b1: User, b2: User, b3: User) => {
        await generateBalance(1000, b1.id);
        await generateBalance(1000, b2.id);
        await generateBalance(1000, b3.id);

        const authPos = await PointOfSaleRevision.findOne({
          where: { useAuthentication: true },
          relations: {
            containers: {
              products: true,
            },
          },
        });
        const posResponse = await getPOSResponse(authPos);
        const containerOwner = posResponse.containers[0].owner.id;

        const admin = await User.findOne({ where: { type: UserType.LOCAL_ADMIN } });
        expect(admin).to.not.be.null;
        const transactionIds: number[] = [];
        try {
          for (const buyer of [b1, b2, b3]) {
            const req = await createValidTransactionRequestPOS(buyer.id, containerOwner, 1, posResponse);
            req.createdBy = cashier.id;
            const { transactions } = await requestToTransaction([req], admin);
            transactionIds.push(...transactions.map((t) => t.tId));
          }

          const [all] = await new TransactionService().getRecentlyChargedUsers(cashier.id);
          expect(all).to.have.lengthOf(3);

          const [users, count] = await new TransactionService()
            .getRecentlyChargedUsers(cashier.id, { take: 1, skip: 1 });
          expect(users.map((u) => u.id)).to.deep.equal([all[1].id]);
          expect(count).to.equal(3);
        } finally {
          await AppDataSource.manager.delete(Transaction, transactionIds);
        }
      });
    });

    it('should exclude the caller and inactive buyers from records and count', async () => {
      await inUserContext((await UserFactory()).clone(3), async (cashier: User, kept: User, inactive: User) => {
        const pointOfSale = await PointOfSaleRevision.findOneOrFail({ where: { useAuthentication: true } });
        const transactions = await AppDataSource.manager.save(Transaction, [cashier, kept, inactive].map((from) => (
          Object.assign(new Transaction(), { from, createdBy: cashier, pointOfSale, subTransactions: [] })
        )));
        try {
          await User.update(inactive.id, { active: false });
          const [users, count] = await new TransactionService().getRecentlyChargedUsers(cashier.id);
          expect(users.map((u) => u.id)).to.deep.equal([kept.id]);
          expect(count).to.equal(1);
        } finally {
          await AppDataSource.manager.delete(Transaction, transactions.map((t) => t.id));
        }
      });
    });

    it('should exclude deleted buyers from records and count', async () => {
      await inUserContext((await UserFactory()).clone(3), async (cashier: User, kept: User, deleted: User) => {
        await generateBalance(1000, kept.id);
        await generateBalance(1000, deleted.id);

        const authPos = await PointOfSaleRevision.findOne({
          where: { useAuthentication: true },
          relations: {
            containers: {
              products: true,
            },
          },
        });
        const posResponse = await getPOSResponse(authPos);
        const containerOwner = posResponse.containers[0].owner.id;

        const admin = await User.findOne({ where: { type: UserType.LOCAL_ADMIN } });
        expect(admin).to.not.be.null;
        const transactionIds: number[] = [];
        try {
          for (const buyer of [kept, deleted]) {
            const req = await createValidTransactionRequestPOS(buyer.id, containerOwner, 1, posResponse);
            req.createdBy = cashier.id;
            const { transactions } = await requestToTransaction([req], admin);
            transactionIds.push(...transactions.map((t) => t.tId));
          }

          await User.update(deleted.id, { deleted: true });
          const [users, count] = await new TransactionService().getRecentlyChargedUsers(cashier.id);
          expect(users.map((u) => u.id)).to.deep.equal([kept.id]);
          expect(count).to.equal(1);
        } finally {
          await User.update(deleted.id, { deleted: false });
          await AppDataSource.manager.delete(Transaction, transactionIds);
        }
      });
    });
  });
});
