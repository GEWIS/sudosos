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

import { expect } from 'chai';
import sinon from 'sinon';
import { DataSource, EntityManager } from 'typeorm';
import dinero from 'dinero.js';
import { SwaggerSpecification } from 'swagger-model-validator';
import Config from '../../../src/config';
import Database from '../../../src/database/database';
import { runInSerialTransaction } from '../../../src/database/with-manager';
import WrappedService, { UpdateWrappedParameters } from '../../../src/service/wrapped-service';
import UserService, { AcceptTosResult } from '../../../src/service/user-service';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import TermsOfServiceService from '../../../src/service/terms-of-service-service';
import TermsOfServiceAcceptance from '../../../src/entity/user/terms-of-service-acceptance';
import Wrapped from '../../../src/entity/wrapped';
import WrappedOrganMember from '../../../src/entity/wrapped/wrapped-organ-member';
import User, { UserType } from '../../../src/entity/user/user';
import Transaction from '../../../src/entity/transactions/transaction';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import Transfer from '../../../src/entity/transactions/transfer';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import Fine from '../../../src/entity/fine/fine';
import FineHandoutEvent from '../../../src/entity/fine/fineHandoutEvent';
import UserFineGroup from '../../../src/entity/fine/userFineGroup';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import ProductRevision from '../../../src/entity/product/product-revision';
import ContainerRevision from '../../../src/entity/container/container-revision';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import VatGroup from '../../../src/entity/vat-group';
import ProductCategory from '../../../src/entity/product/product-category';
import ProductService from '../../../src/service/product-service';
import ContainerService from '../../../src/service/container-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import Swagger from '../../../src/start/swagger';
import { finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';

const YEAR = 2023;

interface Shop {
  organ: User;
  container: ContainerRevision;
  pointOfSale: PointOfSaleRevision;
}

describe('WrappedService', (): void => {
  let ctx: {
    connection: DataSource,
    specification: SwaggerSpecification,
    service: WrappedService,
    alice: User,
    bob: User,
    carol: User,
    optedOut: User,
    inactive: User,
    deleted: User,
    beer: ProductRevision,
    snack: ProductRevision,
    sodas: ProductRevision[],
    bar: Shop,
    fridge: Shop,
    closedBar: Shop,
  };

  const createUser = (firstName: string, overrides: Partial<User> = {}) => User.save(Object.assign(new User(), {
    firstName,
    lastName: 'Wrapped',
    type: UserType.MEMBER,
    active: true,
    deleted: false,
    extensiveDataProcessing: true,
    tosRequired: false,
    ...overrides,
  }));

  const createShop = async (organ: User, products: ProductRevision[], useAuthentication = false): Promise<Shop> => {
    const container = await new ContainerService().createContainer({
      ownerId: organ.id,
      name: `Fridge of ${organ.firstName}`,
      public: true,
      products: products.map((p) => p.productId),
    }, organ);
    const pointOfSale = await new PointOfSaleService().createPointOfSale({
      ownerId: organ.id,
      name: `Bar of ${organ.firstName}`,
      containers: [container.containerId],
      useAuthentication,
    }, organ);
    return { organ, container, pointOfSale };
  };

  const buy = (
    from: User,
    createdAt: Date,
    rows: [ProductRevision, number][],
    { createdBy = from, shop = ctx.bar }: { createdBy?: User, shop?: Shop } = {},
  ) => ctx.connection.manager.save(Object.assign(new Transaction(), {
    from,
    createdBy,
    pointOfSale: shop.pointOfSale,
    createdAt,
    subTransactions: [Object.assign(new SubTransaction(), {
      to: shop.organ,
      container: shop.container,
      createdAt,
      subTransactionRows: rows.map(([product, amount]) => Object.assign(new SubTransactionRow(), {
        product,
        amount,
        createdAt,
      })),
    })],
  }));

  const update = (params: UpdateWrappedParameters = {}) => ctx.service.updateWrapped({ year: YEAR, ...params });

  const wrappedOf = (user: User) => ctx.service.getWrappedForUser(user.id, YEAR);

  /**
   * Run `change` once, after the statistics are computed and before they are saved. MariaDB uses another
   * connection for it. SQLite has only one, so there it joins the transaction that is open.
   */
  const changeBeforeSave = (change: (manager?: EntityManager) => Promise<unknown>) => {
    const prototype = WrappedService.prototype as unknown as { computeOrganMembers: (...args: unknown[]) => unknown };
    const compute = prototype.computeOrganMembers;
    const stub = sinon.stub(prototype, 'computeOrganMembers').callThrough();
    stub.onFirstCall().callsFake(async function (this: { manager: EntityManager }, ...args: unknown[]) {
      const members = await compute.apply(this, args);
      await change(Config.get().database.isSqlite ? this.manager : undefined);
      return members;
    });
  };

  const LOSING_ELIGIBILITY: [string, (user: User, manager?: EntityManager) => Promise<unknown>][] = [
    ['withdraws their consent', (user, manager) => (
      new UserService(manager).updateUser(user.id, { extensiveDataProcessing: false }, ctx.alice)
    )],
    ['is deactivated', (user, manager) => (
      new UserService(manager).updateUser(user.id, { active: false }, ctx.alice)
    )],
    ['is deleted', (user, manager) => new UserService(manager).deleteUser(user.id, ctx.alice)],
  ];

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const [alice, bob, carol] = await Promise.all(['Alice', 'Bob', 'Carol'].map((name) => createUser(name)));
    const optedOut = await createUser('OptedOut', { extensiveDataProcessing: false });
    const inactive = await createUser('Inactive', { active: false });
    const deleted = await createUser('Deleted', { deleted: true });
    const organ = await createUser('Organ', { type: UserType.ORGAN, extensiveDataProcessing: false });
    const closedOrgan = await createUser('ClosedOrgan', {
      type: UserType.ORGAN, extensiveDataProcessing: false, active: false,
    });
    await OrganMembership.save([alice, bob, carol, optedOut].flatMap((user, index) => [organ, closedOrgan].map((o) => (
      Object.assign(new OrganMembership(), { userId: user.id, organId: o.id, index })
    ))));

    const vat = await VatGroup.save(Object.assign(new VatGroup(), {
      name: 'High', percentage: 21, deleted: false, hidden: false,
    }));
    const [drinks, food] = await ProductCategory.save(['Drinks', 'Food'].map((name) => (
      Object.assign(new ProductCategory(), { name })
    )));
    const createProduct = (
      name: string, amount: number, category = drinks, alcoholPercentage = 0,
    ) => new ProductService().createProduct({
      ownerId: organ.id,
      name,
      priceInclVat: { amount, currency: dinero.defaultCurrency, precision: dinero.defaultPrecision },
      vat: vat.id,
      category: category.id,
      alcoholPercentage,
    }, organ);
    const beer = await createProduct('Beer', 100, drinks, 5);
    const snack = await createProduct('Snack', 250, food);
    const sodas: ProductRevision[] = [];
    for (const name of ['Cola', 'Fanta', 'Sprite', 'Cassis']) sodas.push(await createProduct(name, 50));
    const products = [beer, snack, ...sodas];

    ctx = {
      connection,
      specification: await Swagger.importSpecification(),
      service: new WrappedService(connection.manager),
      alice,
      bob,
      carol,
      optedOut,
      inactive,
      deleted,
      beer,
      snack,
      sodas,
      bar: await createShop(organ, products),
      fridge: await createShop(organ, products, true),
      closedBar: await createShop(closedOrgan, products),
    };
  });

  beforeEach(async () => {
    for (const entity of [
      SubTransactionRow, SubTransaction, Transaction, WrappedOrganMember, Wrapped,
      Fine, UserFineGroup, FineHandoutEvent, StripeDeposit, StripePaymentIntent, Transfer,
    ]) {
      await ctx.connection.manager.createQueryBuilder().delete().from(entity).execute();
    }
  });

  afterEach(() => {
    sinon.restore();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('updateWrapped', () => {
    it('should only create a Wrapped for active users that allow extensive data processing', async () => {
      await update();

      const userIds = (await Wrapped.find()).map((w) => w.userId);
      expect(userIds).to.have.members([ctx.alice.id, ctx.bob.id, ctx.carol.id]);
    });

    it('should remove the Wrapped of a user that is no longer eligible', async () => {
      await update();
      await User.update(ctx.carol.id, { extensiveDataProcessing: false });

      try {
        await update();
        expect(await wrappedOf(ctx.carol)).to.be.undefined;
      } finally {
        await User.update(ctx.carol.id, { extensiveDataProcessing: true });
      }
    });

    LOSING_ELIGIBILITY.forEach(([description, change]) => {
      it(`should not save the Wrapped of a user that ${description} while it is computed`, async () => {
        const seller = await createUser('Seller');
        await buy(ctx.carol, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1]], { createdBy: seller });
        await update();
        expect((await wrappedOf(seller)).organs).to.have.length(1);
        changeBeforeSave((manager) => change(seller, manager));

        await update();

        expect(await Wrapped.countBy({ userId: seller.id })).to.equal(0);
        expect(await WrappedOrganMember.countBy({ userId: seller.id })).to.equal(0);
        expect((await wrappedOf(ctx.carol)).transactionCount).to.equal(1);
      });
    });

    it('should save the Wrapped of a user that signs in while it is computed', async () => {
      await buy(ctx.bob, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1]]);
      changeBeforeSave((manager = ctx.connection.manager) => manager.update(User, ctx.bob.id, { lastSeen: new Date() }));

      await update();

      expect((await wrappedOf(ctx.bob)).transactionCount).to.equal(1);
      expect(await Wrapped.count()).to.equal(3);
    });

    it('should keep the Wrapped of a user that gave consent and requested it while the others were computed', async () => {
      process.env.WRAPPED_YEAR = String(YEAR);
      const user = await createUser('Newcomer', { extensiveDataProcessing: false });
      changeBeforeSave(async (manager) => {
        await new UserService(manager).updateUser(user.id, { extensiveDataProcessing: true }, ctx.alice);
        await new WrappedService(manager).ensureWrappedForUser(user.id, user);
      });

      try {
        await update();

        expect(await wrappedOf(user)).to.not.be.undefined;
        expect(await wrappedOf(ctx.alice)).to.not.be.undefined;
      } finally {
        delete process.env.WRAPPED_YEAR;
        await new UserService().updateUser(user.id, { extensiveDataProcessing: false }, ctx.alice);
      }
    });

    it('should join the transaction of the caller', async () => {
      await runInSerialTransaction(undefined, async (manager) => {
        await new WrappedService(manager).updateWrapped({ year: YEAR });
        expect(await manager.count(Wrapped)).to.equal(3);
      });

      expect(await Wrapped.count()).to.equal(3);
    });

    it('should not fail when no requested user is eligible', async () => {
      await update({ ids: [ctx.optedOut.id] });

      expect(await Wrapped.count()).to.equal(0);
    });

    it('should keep the Wrapped of other years', async () => {
      await buy(ctx.alice, new Date(YEAR - 1, 5, 1, 12), [[ctx.beer, 1]]);
      await update({ year: YEAR - 1 });

      await update();
      await update({ ids: [ctx.alice.id] });

      expect((await ctx.service.getWrappedForUser(ctx.alice.id, YEAR - 1)).transactionCount).to.equal(1);
      expect((await wrappedOf(ctx.alice)).transactionCount).to.equal(0);
    });

    it('should count the transactions of the year', async () => {
      await buy(ctx.alice, new Date(YEAR - 1, 5, 1, 12), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 1, 12), [[ctx.beer, 1], [ctx.snack, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 2, 12), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR + 1, 5, 1, 12), [[ctx.beer, 1]]);

      await update();

      const wrapped = await wrappedOf(ctx.alice);
      expect(wrapped.transactionCount).to.equal(2);
      expect(wrapped.syncedFrom.getFullYear()).to.equal(YEAR);
      expect((await wrappedOf(ctx.carol)).transactionCount).to.equal(0);
    });

    it('should let a day run from 06:00 to 06:00', async () => {
      await buy(ctx.alice, new Date(YEAR, 0, 1, 5, 59), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 0, 1, 6, 0), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 0, 2, 1, 30), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 2, 26, 12), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR + 1, 0, 1, 3), [[ctx.beer, 1]]);

      await update();

      const { transactionHeatmap, transactionCount } = await wrappedOf(ctx.alice);
      expect(transactionCount).to.equal(4);
      expect(transactionHeatmap).to.have.length(365);
      expect(transactionHeatmap[0]).to.equal(2);
      expect(transactionHeatmap[84]).to.equal(1);
      expect(transactionHeatmap[364]).to.equal(1);
    });

    describe('when the clock changes', () => {
      let originalTimeZone: string | undefined;

      beforeAll(() => {
        // CI runs in UTC, which has no clock changes.
        originalTimeZone = process.env.TZ;
        process.env.TZ = 'Europe/Amsterdam';
      });

      afterAll(() => {
        if (originalTimeZone === undefined) delete process.env.TZ;
        else process.env.TZ = originalTimeZone;
      });

      const heatmapOf2027 = async (...moments: string[]) => {
        for (const moment of moments) await buy(ctx.alice, new Date(moment), [[ctx.beer, 1]]);
        await update({ year: 2027 });
        return (await ctx.service.getWrappedForUser(ctx.alice.id, 2027)).transactionHeatmap;
      };

      it('should start the day at 06:00 when summer time begins', async () => {
        const heatmap = await heatmapOf2027('2027-03-28T05:30:00+02:00', '2027-03-28T06:30:00+02:00');

        // 27 and 28 March.
        expect(heatmap.slice(85, 87)).to.deep.equal([1, 1]);
      });

      it('should start the day at 06:00 when summer time ends', async () => {
        const heatmap = await heatmapOf2027('2027-10-31T05:00:00+01:00', '2027-10-31T06:00:00+01:00');

        // 30 and 31 October.
        expect(heatmap.slice(302, 304)).to.deep.equal([1, 1]);
      });

      it('should start and end the year at 06:00', async () => {
        const heatmap = await heatmapOf2027(
          '2027-01-01T05:59:00+01:00', '2027-01-01T06:00:00+01:00', '2028-01-01T05:59:00+01:00', '2028-01-01T06:00:00+01:00',
        );

        expect(heatmap).to.have.length(365);
        expect(heatmap[0]).to.equal(1);
        expect(heatmap[364]).to.equal(1);
      });
    });

    it('should give a leap year 366 days', async () => {
      await buy(ctx.alice, new Date(2024, 2, 1, 3), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(2024, 11, 31, 12), [[ctx.beer, 1]]);

      await update({ year: 2024 });

      const { transactionHeatmap } = await ctx.service.getWrappedForUser(ctx.alice.id, 2024);
      expect(transactionHeatmap).to.have.length(366);
      // 29 February.
      expect(transactionHeatmap[59]).to.equal(1);
      expect(transactionHeatmap[365]).to.equal(1);
    });

    it('should find the busiest day', async () => {
      await buy(ctx.alice, new Date(YEAR, 3, 10, 20), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 8, 14, 22), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 8, 15, 2), [[ctx.beer, 1]]);

      await update();

      const wrapped = await wrappedOf(ctx.alice);
      expect(wrapped.transactionMaxAmount).to.equal(2);
      expect(wrapped.transactionMaxDate).to.deep.equal(new Date(YEAR, 8, 14));

      const empty = await wrappedOf(ctx.carol);
      expect(empty.transactionMaxAmount).to.equal(0);
      expect(empty.transactionMaxDate).to.be.null;
    });

    it('should rank users among the users with transactions that year', async () => {
      await buy(ctx.alice, new Date(YEAR, 1, 1, 12), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 1, 2, 12), [[ctx.beer, 1]]);
      await buy(ctx.bob, new Date(YEAR, 1, 1, 12), [[ctx.snack, 4]]);
      await buy(ctx.optedOut, new Date(YEAR, 1, 1, 12), [[ctx.snack, 40]]);
      await buy(ctx.bob, new Date(YEAR - 1, 1, 1, 12), [[ctx.beer, 1]]);
      await buy(ctx.bob, new Date(YEAR - 1, 1, 2, 12), [[ctx.beer, 1]]);

      await update();

      const [alice, bob, carol] = await Promise.all([ctx.alice, ctx.bob, ctx.carol].map(wrappedOf));
      expect(alice.transactionPercentile).to.equal(50);
      expect(alice.spentPercentile).to.equal(100);
      expect(bob.transactionPercentile).to.equal(100);
      expect(bob.spentPercentile).to.equal(50);
      expect(carol.transactionPercentile).to.equal(100);
      expect(carol.spentPercentile).to.equal(100);
    });

    it('should only update the requested users, ranked among all users', async () => {
      await buy(ctx.alice, new Date(YEAR, 1, 1, 12), [[ctx.beer, 1]]);
      await update();
      const before = await wrappedOf(ctx.alice);

      await buy(ctx.alice, new Date(YEAR, 1, 2, 12), [[ctx.beer, 1]]);
      await buy(ctx.bob, new Date(YEAR, 1, 2, 12), [[ctx.beer, 1]]);
      await buy(ctx.bob, new Date(YEAR, 1, 3, 12), [[ctx.beer, 1]]);
      await buy(ctx.bob, new Date(YEAR, 1, 4, 12), [[ctx.beer, 1]]);
      await update({ ids: [ctx.bob.id] });

      const alice = await wrappedOf(ctx.alice);
      expect(alice.transactionCount).to.equal(1);
      expect(alice.syncedTo).to.deep.equal(before.syncedTo);
      const bob = await wrappedOf(ctx.bob);
      expect(bob.transactionCount).to.equal(3);
      expect(bob.transactionPercentile).to.equal(50);
    });

    it('should total the spending of the year and of the year before', async () => {
      await buy(ctx.alice, new Date(YEAR - 1, 5, 1, 12), [[ctx.beer, 3]]);
      await buy(ctx.alice, new Date(YEAR, 5, 1, 12), [[ctx.beer, 1], [ctx.snack, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 2, 12), [[ctx.beer, 2]], { shop: ctx.fridge });

      await update();

      const wrapped = await wrappedOf(ctx.alice);
      expect(wrapped.totalSpent.getAmount()).to.equal(550);
      expect(wrapped.borrelSpent.getAmount()).to.equal(350);
      expect(wrapped.previousTotalSpent.getAmount()).to.equal(300);
      expect(wrapped.previousTransactionCount).to.equal(1);
    });

    it('should list the five most bought products', async () => {
      const [cola, fanta, sprite, cassis] = ctx.sodas;
      await buy(ctx.alice, new Date(YEAR, 5, 1, 12), [[cassis, 1], [sprite, 1], [fanta, 2], [cola, 2], [ctx.snack, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 2, 12), [[ctx.snack, 2], [ctx.beer, 4]]);

      await update();

      const { topProducts } = await wrappedOf(ctx.alice);
      expect(topProducts.map((p) => [p.name, p.count, p.totalInclVat])).to.deep.equal([
        ['Beer', 4, 400],
        ['Snack', 3, 750],
        ['Cola', 2, 100],
        ['Fanta', 2, 100],
        ['Sprite', 1, 50],
      ]);
      expect(topProducts[0].id).to.equal(ctx.beer.productId);
      expect((await wrappedOf(ctx.carol)).topProducts).to.be.empty;
    });

    it('should rank users among the buyers of their top products', async () => {
      await buy(ctx.alice, new Date(YEAR, 5, 1, 12), [[ctx.beer, 2]]);
      await buy(ctx.bob, new Date(YEAR, 5, 1, 12), [[ctx.beer, 5]]);
      await buy(ctx.carol, new Date(YEAR, 5, 1, 12), [[ctx.beer, 2]]);
      await buy(ctx.optedOut, new Date(YEAR, 5, 1, 12), [[ctx.beer, 50]]);

      await update();

      const rankOf = async (user: User) => (await wrappedOf(user)).topProducts[0].rank;
      expect(await rankOf(ctx.bob)).to.equal(1);
      expect(await rankOf(ctx.alice)).to.equal(2);
      expect(await rankOf(ctx.carol)).to.equal(2);

      await buy(ctx.carol, new Date(YEAR, 5, 2, 12), [[ctx.beer, 1]]);
      await update({ ids: [ctx.carol.id] });
      expect(await rankOf(ctx.carol)).to.equal(2);
      expect(await rankOf(ctx.alice)).to.equal(2);
    });

    it('should total the spending per product category', async () => {
      await buy(ctx.alice, new Date(YEAR, 5, 1, 12), [[ctx.beer, 1], [ctx.snack, 1], [ctx.sodas[0], 1]]);

      await update();

      const { categories } = await wrappedOf(ctx.alice);
      expect(categories.map((c) => [c.name, c.totalInclVat])).to.deep.equal([['Food', 250], ['Drinks', 150]]);
    });

    it('should keep the name of a deleted product category', async () => {
      await buy(ctx.alice, new Date(YEAR, 5, 1, 12), [[ctx.snack, 1]]);
      await ProductCategory.getRepository().softDelete(ctx.snack.category.id);

      try {
        await update();

        const { categories } = await wrappedOf(ctx.alice);
        expect(categories.map((c) => [c.name, c.totalInclVat])).to.deep.equal([['Food', 250]]);
      } finally {
        await ProductCategory.getRepository().restore(ctx.snack.category.id);
      }
    });

    it('should count the transactions per hour of the day', async () => {
      await buy(ctx.alice, new Date(YEAR, 5, 1, 14, 0), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 1, 14, 30), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 2, 23, 0), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 9, 3, 47), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 20, 6, 30), [[ctx.beer, 1]]);

      await update();

      const wrapped = await wrappedOf(ctx.alice);
      expect(wrapped.hourHistogram).to.have.length(24);
      expect(wrapped.hourHistogram[14]).to.equal(2);
      expect(wrapped.hourHistogram[3]).to.equal(1);
      expect(wrapped.hourHistogram.reduce((a, b) => a + b)).to.equal(5);
    });

    it('should count the transactions between 06:00 and 16:30', async () => {
      await buy(ctx.alice, new Date(YEAR, 5, 1, 5, 59), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 1, 6, 0), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 1, 16, 29), [[ctx.beer, 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 1, 16, 30), [[ctx.beer, 1]]);

      await update();

      expect((await wrappedOf(ctx.alice)).daytimeTransactionCount).to.equal(2);
    });

    it('should find the transaction with the most products', async () => {
      await buy(ctx.alice, new Date(YEAR, 5, 1, 21), [[ctx.snack, 2]]);
      await buy(ctx.alice, new Date(YEAR, 5, 2, 21), [[ctx.beer, 3], [ctx.sodas[0], 1]]);
      await buy(ctx.alice, new Date(YEAR, 5, 3, 21), [[ctx.beer, 2], [ctx.snack, 2]]);

      await update();

      const wrapped = await wrappedOf(ctx.alice);
      expect(wrapped.biggestRoundItems).to.equal(4);
      expect(wrapped.biggestRoundSpent.getAmount()).to.equal(700);
      expect(wrapped.biggestRoundDate).to.deep.equal(new Date(YEAR, 5, 3, 21));
      expect((await wrappedOf(ctx.carol)).biggestRoundDate).to.be.null;
    });

    it('should count the products, the alcoholic ones and the different ones', async () => {
      await buy(ctx.alice, new Date(YEAR, 5, 1, 21), [[ctx.beer, 3], [ctx.snack, 2]]);
      await buy(ctx.alice, new Date(YEAR, 5, 2, 21), [[ctx.beer, 1], [ctx.sodas[0], 1]]);

      await update();

      const wrapped = await wrappedOf(ctx.alice);
      expect(wrapped.itemCount).to.equal(7);
      expect(wrapped.alcoholicItemCount).to.equal(4);
      expect(wrapped.distinctProducts).to.equal(3);
    });

    it('should total the Stripe deposits and the fines of the year', async () => {
      const topUp = async (amount: number, createdAt: Date) => {
        const transfer = await Transfer.save(Object.assign(new Transfer(), {
          toId: ctx.alice.id, amountInclVat: dinero({ amount }), createdAt,
        }));
        const stripePaymentIntent = await StripePaymentIntent.save(Object.assign(new StripePaymentIntent(), {
          stripeId: `pi_${transfer.id}`, amount: dinero({ amount }), paymentIntentStatuses: [],
        }));
        await StripeDeposit.save(Object.assign(new StripeDeposit(), { to: ctx.alice, transfer, stripePaymentIntent }));
      };
      const fine = async (amount: number, createdAt: Date) => {
        const fineHandoutEvent = await FineHandoutEvent.save(Object.assign(new FineHandoutEvent(), {
          referenceDate: createdAt, createdBy: ctx.bob,
        }));
        const userFineGroup = await UserFineGroup.save(Object.assign(new UserFineGroup(), { userId: ctx.alice.id }));
        await Fine.save(Object.assign(new Fine(), {
          fineHandoutEvent, userFineGroup, amount: dinero({ amount }), createdAt,
        }));
      };
      await topUp(1000, new Date(YEAR, 2, 1, 12));
      await topUp(2500, new Date(YEAR, 7, 1, 12));
      await topUp(5000, new Date(YEAR - 1, 7, 1, 12));
      await Transfer.save(Object.assign(new Transfer(), {
        toId: ctx.alice.id, amountInclVat: dinero({ amount: 9000 }), createdAt: new Date(YEAR, 3, 1, 12),
      }));
      await fine(500, new Date(YEAR, 4, 1, 12));
      await fine(500, new Date(YEAR + 1, 4, 1, 12));

      await update();

      const wrapped = await wrappedOf(ctx.alice);
      expect(wrapped.topUpCount).to.equal(2);
      expect(wrapped.topUpTotal.getAmount()).to.equal(3500);
      expect(wrapped.fineCount).to.equal(1);
      expect(wrapped.fineTotal.getAmount()).to.equal(500);
      expect((await wrappedOf(ctx.bob)).topUpCount).to.equal(0);
    });

    it('should rank the sellers of an organ', async () => {
      await buy(ctx.carol, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1], [ctx.snack, 1]], { createdBy: ctx.alice });
      await buy(ctx.carol, new Date(YEAR, 4, 1, 22), [[ctx.beer, 1]], { createdBy: ctx.bob });
      await buy(ctx.carol, new Date(YEAR, 4, 1, 23), [[ctx.beer, 1]], { createdBy: ctx.bob });
      await buy(ctx.carol, new Date(YEAR, 4, 2, 21), [[ctx.snack, 40]], { createdBy: ctx.optedOut });
      await buy(ctx.carol, new Date(YEAR - 1, 4, 1, 21), [[ctx.snack, 40]], { createdBy: ctx.bob });
      await buy(ctx.carol, new Date(YEAR, 4, 3, 21), [[ctx.snack, 40]], { createdBy: ctx.bob, shop: ctx.closedBar });

      await update();

      const organsOf = async (user: User) => (await wrappedOf(user)).organs.map((o) => ({
        organId: o.organId, transactions: o.ordinalTransactionCreated, turnover: o.ordinalTurnoverCreated,
      }));
      expect(await organsOf(ctx.alice)).to.deep.equal([{ organId: ctx.bar.organ.id, transactions: 1, turnover: 0 }]);
      expect(await organsOf(ctx.bob)).to.deep.equal([{ organId: ctx.bar.organ.id, transactions: 0, turnover: 1 }]);
      expect(await organsOf(ctx.carol)).to.be.empty;

      const [bob] = WrappedService.asWrappedResponse(await wrappedOf(ctx.bob)).organs;
      expect(bob.organ.firstName).to.equal('Organ');
      expect(bob.transactionsCreated).to.equal(2);
      expect(bob.turnoverCreated.amount).to.equal(200);
      expect(bob.customersServed).to.equal(1);
      expect(bob.sellerCount).to.equal(2);
    });

    describe('with equal sellers', () => {
      /** Rings up one transaction for each of the given rows. */
      const sell = async (seller: User, ...transactions: [ProductRevision, number][]) => {
        for (const row of transactions) {
          await buy(ctx.optedOut, new Date(YEAR, 4, 1, 21), [row], { createdBy: seller });
        }
      };

      const ranksOf = async (user: User) => {
        const [organ] = (await wrappedOf(user)).organs;
        return { transactions: organ.ordinalTransactionCreated, turnover: organ.ordinalTurnoverCreated };
      };

      it('should share the first place and skip the second', async () => {
        await sell(ctx.alice, [ctx.beer, 1], [ctx.beer, 1]);
        await sell(ctx.bob, [ctx.beer, 1], [ctx.beer, 1]);
        await sell(ctx.carol, [ctx.beer, 1]);

        await update();

        expect(await ranksOf(ctx.alice)).to.deep.equal({ transactions: 0, turnover: 0 });
        expect(await ranksOf(ctx.bob)).to.deep.equal({ transactions: 0, turnover: 0 });
        expect(await ranksOf(ctx.carol)).to.deep.equal({ transactions: 2, turnover: 2 });
      });

      it('should share only the transaction rank when the turnover differs', async () => {
        await sell(ctx.alice, [ctx.beer, 1], [ctx.beer, 1]);
        await sell(ctx.bob, [ctx.snack, 1], [ctx.snack, 1]);
        await sell(ctx.carol, [ctx.beer, 1]);

        await update();

        expect(await ranksOf(ctx.alice)).to.deep.equal({ transactions: 0, turnover: 1 });
        expect(await ranksOf(ctx.bob)).to.deep.equal({ transactions: 0, turnover: 0 });
        expect(await ranksOf(ctx.carol)).to.deep.equal({ transactions: 2, turnover: 2 });
      });

      it('should share only the turnover rank when the number of transactions differs', async () => {
        await sell(ctx.alice, [ctx.beer, 2]);
        await sell(ctx.bob, [ctx.beer, 1], [ctx.beer, 1]);
        await sell(ctx.carol, [ctx.sodas[0], 1], [ctx.sodas[0], 1], [ctx.sodas[0], 1]);

        await update();

        expect(await ranksOf(ctx.alice)).to.deep.equal({ transactions: 2, turnover: 0 });
        expect(await ranksOf(ctx.bob)).to.deep.equal({ transactions: 1, turnover: 0 });
        expect(await ranksOf(ctx.carol)).to.deep.equal({ transactions: 0, turnover: 2 });
      });

      it('should give a user the same ranks when only that user is updated', async () => {
        await sell(ctx.alice, [ctx.beer, 1], [ctx.beer, 1]);
        await sell(ctx.bob, [ctx.beer, 1], [ctx.beer, 1]);
        await sell(ctx.carol, [ctx.beer, 1]);

        for (const [user, rank] of [[ctx.alice, 0], [ctx.bob, 0], [ctx.carol, 2]] as const) {
          await update();
          const full = await ranksOf(user);
          await WrappedOrganMember.delete({ userId: user.id });
          await update({ ids: [user.id] });

          expect(await ranksOf(user)).to.deep.equal(full);
          expect(full).to.deep.equal({ transactions: rank, turnover: rank });
        }
      });
    });

    it('should only count transactions rung up for others at points of sale without authentication', async () => {
      const membership = { userId: ctx.carol.id, organId: ctx.bar.organ.id };
      const index = (await OrganMembership.findOneByOrFail(membership)).index;
      await OrganMembership.delete(membership);

      try {
        await buy(ctx.carol, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1]]);
        await buy(ctx.alice, new Date(YEAR, 4, 1, 12), [[ctx.beer, 1]], { createdBy: ctx.carol, shop: ctx.fridge });
        await update();
        expect((await wrappedOf(ctx.carol)).organs).to.be.empty;

        await buy(ctx.alice, new Date(YEAR, 4, 2, 21), [[ctx.beer, 2]], { createdBy: ctx.carol });
        await update({ ids: [ctx.carol.id] });
        const organs = (await wrappedOf(ctx.carol)).organs;
        expect(organs.map((o) => [o.organId, o.transactionsCreated, o.customersServed, o.turnoverCreated.getAmount()]))
          .to.deep.equal([[ctx.bar.organ.id, 1, 1, 200]]);
      } finally {
        await OrganMembership.save(Object.assign(new OrganMembership(), { ...membership, index }));
      }
    });

    it('should replace the organ rankings of the requested users', async () => {
      await buy(ctx.carol, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1]], { createdBy: ctx.alice });
      await update();

      await buy(ctx.carol, new Date(YEAR, 4, 2, 21), [[ctx.beer, 5]], { createdBy: ctx.bob });
      await update({ ids: [ctx.bob.id] });

      expect((await wrappedOf(ctx.alice)).organs[0].ordinalTurnoverCreated).to.equal(0);
      expect((await wrappedOf(ctx.bob)).organs[0].ordinalTurnoverCreated).to.equal(0);
      expect(await WrappedOrganMember.count()).to.equal(2);
    });
  });

  describe('deleteWrappedForUser', () => {
    it('should run when a user withdraws their consent for extensive data processing', async () => {
      await buy(ctx.carol, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1]], { createdBy: ctx.bob });
      await buy(ctx.bob, new Date(YEAR, 4, 1, 22), [[ctx.beer, 1]]);
      await update({ year: YEAR - 1 });
      await update();

      await new UserService().updateUser(ctx.bob.id, { extensiveDataProcessing: false }, ctx.alice);

      try {
        expect(await Wrapped.countBy({ userId: ctx.bob.id })).to.equal(0);
        expect(await WrappedOrganMember.countBy({ userId: ctx.bob.id })).to.equal(0);
        expect((await wrappedOf(ctx.carol)).transactionCount).to.equal(1);
      } finally {
        await new UserService().updateUser(ctx.bob.id, { extensiveDataProcessing: true }, ctx.alice);
      }
    });

    it('should run when a user accepts the terms of service without extensive data processing', async () => {
      await update();
      await TermsOfServiceAcceptance.delete({ userId: ctx.bob.id });

      await new UserService().acceptToS(ctx.bob.id, {
        extensiveDataProcessing: false, version: await TermsOfServiceService.getCurrentVersion(),
      });

      try {
        expect(await Wrapped.countBy({ userId: ctx.bob.id })).to.equal(0);
      } finally {
        await new UserService().updateUser(ctx.bob.id, { extensiveDataProcessing: true }, ctx.alice);
      }
    });

    it('should run when a user accepts the terms of service while their Wrapped is saved', async () => {
      await TermsOfServiceAcceptance.delete({ userId: ctx.bob.id });
      const version = await TermsOfServiceService.getCurrentVersion();

      try {
        let accepting: Promise<AcceptTosResult>;
        await runInSerialTransaction(undefined, async (manager) => {
          await new WrappedService(manager).updateWrapped({ year: YEAR });
          accepting = new UserService().acceptToS(ctx.bob.id, { extensiveDataProcessing: false, version });
          // Let it run until it waits for this transaction.
          await Promise.race([Promise.allSettled([accepting]), new Promise((resolve) => { setTimeout(resolve, 200); })]);
        });

        expect(await accepting).to.equal(AcceptTosResult.SUCCESS);
        expect(await Wrapped.countBy({ userId: ctx.bob.id })).to.equal(0);
      } finally {
        await new UserService().updateUser(ctx.bob.id, { extensiveDataProcessing: true }, ctx.alice);
      }
    });

    it('should keep the Wrapped when other properties of the user change', async () => {
      await update();

      await new UserService().updateUser(ctx.bob.id, { nickname: 'Bobby' }, ctx.alice);

      expect(await wrappedOf(ctx.bob)).to.not.be.null;
    });
  });

  describe('ensureWrappedForUser', () => {
    LOSING_ELIGIBILITY.forEach(([description, change]) => {
      it(`should return nothing when the user ${description} while the Wrapped is computed`, async () => {
        process.env.WRAPPED_YEAR = String(YEAR);
        const user = await createUser('Requester');
        changeBeforeSave((manager) => change(user, manager));

        try {
          expect(await ctx.service.ensureWrappedForUser(user.id, user)).to.be.undefined;

          expect(await Wrapped.countBy({ userId: user.id })).to.equal(0);
          expect(await AuditLogEntry.countBy({
            action: AuditAction.USER_COMPUTE_WRAPPED, entityId: String(user.id),
          })).to.equal(0);
        } finally {
          delete process.env.WRAPPED_YEAR;
        }
      });
    });

    it('should create one Wrapped and one entry for simultaneous requests', async () => {
      process.env.WRAPPED_YEAR = String(YEAR);
      const entity = { action: AuditAction.USER_COMPUTE_WRAPPED, entityId: String(ctx.carol.id) };
      const entriesBefore = await AuditLogEntry.countBy(entity);

      try {
        const results = await Promise.all([1, 2, 3].map(() => (
          new WrappedService().ensureWrappedForUser(ctx.carol.id, ctx.carol)
        )));

        expect(results.map((wrapped) => wrapped?.userId)).to.deep.equal([ctx.carol.id, ctx.carol.id, ctx.carol.id]);
        expect(await AuditLogEntry.countBy(entity)).to.equal(entriesBefore + 1);
      } finally {
        delete process.env.WRAPPED_YEAR;
      }
    });

    it('should join the transaction of the caller', async () => {
      process.env.WRAPPED_YEAR = String(YEAR);
      try {
        const wrapped = await runInSerialTransaction(undefined, (manager) => (
          new WrappedService(manager).ensureWrappedForUser(ctx.bob.id, ctx.bob)
        ));

        expect(wrapped.userId).to.equal(ctx.bob.id);
      } finally {
        delete process.env.WRAPPED_YEAR;
      }
    });

    it('should record computing a new Wrapped and not reuse of an existing one', async () => {
      process.env.WRAPPED_YEAR = String(YEAR);
      try {
        const wrapped = await ctx.service.ensureWrappedForUser(ctx.alice.id, ctx.bob);
        expect(wrapped.year).to.equal(YEAR);

        const filter = {
          action: AuditAction.USER_COMPUTE_WRAPPED,
          entityType: AuditEntityType.USER,
          entityId: String(ctx.alice.id),
        };
        const entries = await AuditLogEntry.find({ where: filter });
        expect(entries).to.have.length(1);
        expect(entries[0].actor.id).to.equal(ctx.bob.id);
        expect(entries[0].changes).to.deep.equal({ year: YEAR });

        await ctx.service.ensureWrappedForUser(ctx.alice.id, ctx.bob);
        expect(await AuditLogEntry.count({ where: filter })).to.equal(1);
      } finally {
        delete process.env.WRAPPED_YEAR;
      }
    });

    (['optedOut', 'inactive', 'deleted'] as const).forEach((name) => {
      it(`should compute and record nothing for an ineligible user (${name})`, async () => {
        process.env.WRAPPED_YEAR = String(YEAR);
        const transaction = sinon.spy(ctx.connection.manager, 'transaction');
        try {
          expect(await ctx.service.ensureWrappedForUser(ctx[name].id, ctx.bob)).to.be.undefined;
          expect(transaction.called).to.be.false;
          expect(await AuditLogEntry.count({
            where: {
              action: AuditAction.USER_COMPUTE_WRAPPED,
              entityType: AuditEntityType.USER,
              entityId: String(ctx[name].id),
            },
          })).to.equal(0);
        } finally {
          transaction.restore();
          delete process.env.WRAPPED_YEAR;
        }
      });
    });

    it('should return the existing Wrapped of a user that became inactive', async () => {
      await update();
      await User.update(ctx.carol.id, { active: false });
      process.env.WRAPPED_YEAR = String(YEAR);
      try {
        const wrapped = await ctx.service.ensureWrappedForUser(ctx.carol.id, ctx.bob);
        expect(wrapped.userId).to.equal(ctx.carol.id);
      } finally {
        delete process.env.WRAPPED_YEAR;
        await User.update(ctx.carol.id, { active: true });
      }
    });
  });

  describe('getWrappedForUser', () => {
    it('should return the most recent Wrapped when no year is given', async () => {
      await update({ year: YEAR - 1 });
      await update();

      expect((await ctx.service.getWrappedForUser(ctx.alice.id)).year).to.equal(YEAR);
      expect((await ctx.service.getWrappedForUser(ctx.alice.id, YEAR - 1)).year).to.equal(YEAR - 1);
      expect(await ctx.service.getWrappedForUser(ctx.alice.id, YEAR - 2)).to.be.undefined;
    });
  });

  describe('currentYear', () => {
    afterEach(() => {
      delete process.env.WRAPPED_YEAR;
    });

    it('should be the current year, and the previous year in January', () => {
      expect(WrappedService.currentYear(new Date(2026, 10, 19))).to.equal(2026);
      expect(WrappedService.currentYear(new Date(2026, 11, 31))).to.equal(2026);
      expect(WrappedService.currentYear(new Date(2027, 0, 31))).to.equal(2026);
      expect(WrappedService.currentYear(new Date(2027, 1, 1))).to.equal(2027);
    });

    it('should be overridden by WRAPPED_YEAR', () => {
      process.env.WRAPPED_YEAR = '2021';

      expect(WrappedService.currentYear(new Date(2026, 11, 1))).to.equal(2021);
    });
  });

  describe('asWrappedResponse', () => {
    it('should return a valid response', async () => {
      await buy(ctx.carol, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1]], { createdBy: ctx.alice });
      await buy(ctx.alice, new Date(YEAR, 4, 1, 21), [[ctx.beer, 1]]);
      await update();

      const response = WrappedService.asWrappedResponse(await wrappedOf(ctx.alice));

      const body = JSON.parse(JSON.stringify(response));
      expect(ctx.specification.validateModel('WrappedResponse', body, false, true).valid).to.be.true;
      expect(response.transactions.transactionMaxDate).to.equal(new Date(YEAR, 4, 1).toISOString());
      expect(response.totalSpent.amount).to.equal(100);
      expect(response.topProducts[0].totalInclVat.amount).to.equal(100);
      expect(response.categories[0].totalInclVat.amount).to.equal(100);
      expect(response.organs).to.have.length(1);
    });

    it('should omit the busiest day of a user without transactions', async () => {
      await update();

      const response = WrappedService.asWrappedResponse(await wrappedOf(ctx.carol));

      expect(ctx.specification.validateModel('WrappedResponse', response, false, true).valid).to.be.true;
      expect(response.transactions.transactionMaxDate).to.be.undefined;
    });
  });
});
