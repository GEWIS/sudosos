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
import dinero from 'dinero.js';
import { DataSource } from 'typeorm';
import Database from '../../../src/database/database';
import { TransactionRequest } from '../../../src/controller/request/transaction-request';
import ContainerRevision from '../../../src/entity/container/container-revision';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import QuickBuySpot from '../../../src/entity/point-of-sale/quick-buy-spot';
import ProductCategory from '../../../src/entity/product/product-category';
import ProductRevision from '../../../src/entity/product/product-revision';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import Transaction from '../../../src/entity/transactions/transaction';
import TransactionIdempotencyKey from '../../../src/entity/transactions/transaction-idempotency-key';
import User, { UserType } from '../../../src/entity/user/user';
import VatGroup from '../../../src/entity/vat-group';
import ContainerService from '../../../src/service/container-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import ProductService from '../../../src/service/product-service';
import QuickBuyService from '../../../src/service/quick-buy-service';
import TermsOfServiceService from '../../../src/service/terms-of-service-service';
import TransactionService from '../../../src/service/transaction-service';
import UserDataExportService from '../../../src/service/user-data-export-service';
import UserService from '../../../src/service/user-service';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';

const DAY_MS = 24 * 60 * 60 * 1000;

describe('QuickBuyService', () => {
  let ctx: {
    connection: DataSource,
    service: QuickBuyService,
    organ: User,
    others: User[],
    products: ProductRevision[],
    fridge: ContainerRevision,
    shelf: ContainerRevision,
    bar: PointOfSaleRevision,
    borrel: PointOfSaleRevision,
  };
  let mila: User;

  const spots = () => ctx.connection.getRepository(QuickBuySpot);

  const createUser = (overrides: Partial<User> = {}) => User.save(Object.assign(new User(), {
    firstName: 'Mila',
    lastName: 'Visser',
    type: UserType.MEMBER,
    active: true,
    deleted: false,
    extensiveDataProcessing: true,
    canGoIntoDebt: true,
    tosRequired: false,
    ...overrides,
  }));

  const createPointOfSale = (name: string, containers: ContainerRevision[], useAuthentication = true) => (
    new PointOfSaleService().createPointOfSale({
      ownerId: ctx.organ.id, name, containers: containers.map((c) => c.containerId), useAuthentication,
    }, ctx.organ)
  );

  const buy = (
    from: User, products: ProductRevision[],
    {
      times = 1, daysAgo = 0, createdBy = from, pointOfSale = ctx.bar, container = ctx.fridge,
    }: {
      times?: number, daysAgo?: number, createdBy?: User, pointOfSale?: PointOfSaleRevision, container?: ContainerRevision,
    } = {},
  ) => {
    const createdAt = new Date(Date.now() - daysAgo * DAY_MS);
    return ctx.connection.manager.save(Array.from({ length: times }, () => Object.assign(new Transaction(), {
      from,
      createdBy,
      pointOfSale,
      createdAt,
      subTransactions: [Object.assign(new SubTransaction(), {
        to: ctx.organ,
        container,
        createdAt,
        subTransactionRows: products.map((product) => Object.assign(new SubTransactionRow(), {
          product, amount: 6, createdAt,
        })),
      })],
    })));
  };

  const requestFor = (from: User, product: ProductRevision, createdBy = from, pointOfSale = ctx.bar): TransactionRequest => {
    const price = product.priceInclVat.toObject();
    return {
      from: from.id,
      createdBy: createdBy.id,
      pointOfSale: { id: pointOfSale.pointOfSaleId, revision: pointOfSale.revision },
      totalPriceInclVat: price,
      subTransactions: [{
        to: ctx.organ.id,
        container: { id: ctx.fridge.containerId, revision: ctx.fridge.revision },
        totalPriceInclVat: price,
        subTransactionRows: [{
          product: { id: product.productId, revision: product.revision }, amount: 1, totalPriceInclVat: price,
        }],
      }],
    };
  };

  /** Makes a purchase and waits for the docks that are saved after it. */
  const purchase = async (
    req: TransactionRequest, actor: User, posId: number | undefined = ctx.bar.pointOfSaleId, key?: string,
  ) => {
    const save = sinon.spy(QuickBuyService.prototype, 'saveAfterPurchase');
    try {
      await new TransactionService().purchase(req, actor, posId, key);
      await new Promise((resolve) => { setImmediate(resolve); });
      await Promise.all(save.returnValues);
      return save.callCount;
    } finally {
      save.restore();
    }
  };

  const dockOf = async (user: User, pointOfSale = ctx.bar) => {
    const dock = (await ctx.service.getQuickBuy(user.id, pointOfSale.pointOfSaleId))!;
    const names = new Map(ctx.products.map((p) => [p.productId, p.name]));
    return { personal: dock.personal, spots: dock.spots.map((s) => [s.spot, names.get(s.productId)]) };
  };

  const savedSpots = (userId: number | null, pointOfSale = ctx.bar) => spots().createQueryBuilder('spot')
    .where(userId === null ? 'spot.userId IS NULL' : 'spot.userId = :userId', { userId })
    .andWhere('spot.pointOfSaleId = :id', { id: pointOfSale.pointOfSaleId })
    .getCount();

  const buyFavourites = async () => {
    for (const [index, product] of ctx.products.slice(0, 6).entries()) {
      await buy(mila, [product], { times: 24 - 4 * index });
    }
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    ctx = { connection, service: new QuickBuyService() } as typeof ctx;
    ctx.organ = await createUser({ firstName: 'Organ', type: UserType.ORGAN, extensiveDataProcessing: false });
    ctx.others = [];
    for (let i = 0; i < 6; i += 1) ctx.others.push(await createUser({ firstName: `Other ${i}` }));

    const vat = await VatGroup.save(Object.assign(new VatGroup(), {
      name: 'High', percentage: 21, deleted: false, hidden: false,
    }));
    const category = await ProductCategory.save(Object.assign(new ProductCategory(), { name: 'Drinks' }));
    ctx.products = [];
    for (const name of ['Cola', 'Blond', 'IPA', 'Chips', 'Fanta', 'Water', 'Toastie', 'Radler']) {
      ctx.products.push(await new ProductService().createProduct({
        ownerId: ctx.organ.id,
        name,
        priceInclVat: { amount: 110, currency: dinero.defaultCurrency, precision: dinero.defaultPrecision },
        vat: vat.id,
        category: category.id,
        alcoholPercentage: 0,
      }, ctx.organ));
    }
    const createContainer = (name: string, products: ProductRevision[]) => new ContainerService().createContainer({
      ownerId: ctx.organ.id, name, public: true, products: products.map((p) => p.productId),
    }, ctx.organ);
    ctx.fridge = await createContainer('Fridge', ctx.products);
    ctx.shelf = await createContainer('Shelf', [ctx.products[0]]);
    ctx.bar = await createPointOfSale('Bar', [ctx.fridge, ctx.shelf]);
    ctx.borrel = await createPointOfSale('Borrel', [ctx.fridge], false);
  });

  beforeEach(async () => {
    for (const entity of [QuickBuySpot, TransactionIdempotencyKey, SubTransactionRow, SubTransaction, Transaction]) {
      await ctx.connection.manager.createQueryBuilder().delete().from(entity).execute();
    }
    mila = await createUser();
  });

  afterEach(() => {
    sinon.restore();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('getQuickBuy', () => {
    it('returns the products someone buys most, and saves nothing', async () => {
      await buyFavourites();

      expect(await dockOf(mila)).to.deep.equal({
        personal: true,
        spots: [[0, 'Cola'], [1, 'Blond'], [2, 'IPA'], [3, 'Chips'], [4, 'Fanta'], [5, 'Water']],
      });
      expect(await spots().count()).to.equal(0);
    });

    it('counts purchases, not pieces or what others ring up', async () => {
      const [cola, blond, ipa] = ctx.products;
      await buy(mila, [cola], { times: 2 });
      await buy(mila, [blond]);
      await buy(mila, [ipa], { times: 5, createdBy: ctx.others[0], pointOfSale: ctx.borrel });
      await buy(ctx.others[0], [ipa], { times: 5, createdBy: mila });

      expect((await dockOf(mila)).spots).to.deep.equal([[0, 'Cola'], [1, 'Blond']]);
    });

    it('counts own purchases at another point of sale', async () => {
      const other = await createPointOfSale('Other bar', [ctx.fridge]);
      await buy(mila, [ctx.products[1]], { pointOfSale: other });

      expect((await dockOf(mila)).spots).to.deep.equal([[0, 'Blond']]);
    });

    it('returns only popular products without consent', async () => {
      const [cola, blond, , , , water] = ctx.products;
      const robin = await createUser({ extensiveDataProcessing: false });
      await buy(robin, [water], { times: 20 });
      for (const other of ctx.others) await buy(other, [cola, blond]);

      expect(await dockOf(robin)).to.deep.equal({ personal: false, spots: [[0, 'Cola'], [1, 'Blond']] });
    });

    it('returns the popular dock to an invoice account, also with consent', async () => {
      const invoice = await createUser({ type: UserType.INVOICE });
      await buy(invoice, [ctx.products[0]], { times: 5 });

      expect(await dockOf(invoice)).to.deep.equal({ personal: false, spots: [] });
    });

    it('does not call a product popular with four buyers, nor count a point of sale account', async () => {
      const radler = ctx.products[7];
      const { user } = await new PointOfSaleService().getSinglePointOfSaleWithUser(ctx.bar.pointOfSaleId) as PointOfSale;
      for (const buyer of [...ctx.others.slice(0, 4), user]) await buy(buyer, [radler], { times: 3 });
      const robin = await createUser({ extensiveDataProcessing: false });

      expect((await dockOf(robin)).spots).to.deep.equal([]);
    });

    it('uses the container a product was last bought from while it still holds the product', async () => {
      const [cola] = ctx.products;
      await buy(mila, [cola], { container: ctx.shelf });
      const { containerId } = (await ctx.service.getQuickBuy(mila.id, ctx.bar.pointOfSaleId))!.spots[0];
      expect(containerId).to.equal(ctx.shelf.containerId);

      const withoutShelf = await createPointOfSale('No shelf', [ctx.fridge]);
      const elsewhere = await ctx.service.getQuickBuy(mila.id, withoutShelf.pointOfSaleId);
      expect(elsewhere!.spots[0].containerId).to.equal(ctx.fridge.containerId);
    });

    it('picks the lowest container id when a product is bought from two containers in one purchase', async () => {
      const [cola] = ctx.products;
      const createdAt = new Date();
      await ctx.connection.manager.save(Object.assign(new Transaction(), {
        from: mila,
        createdBy: mila,
        pointOfSale: ctx.bar,
        createdAt,
        subTransactions: [ctx.shelf, ctx.fridge].map((container) => Object.assign(new SubTransaction(), {
          to: ctx.organ,
          container,
          createdAt,
          subTransactionRows: [Object.assign(new SubTransactionRow(), {
            product: cola, amount: 1, createdAt,
          })],
        })),
      }));

      const { containerId } = (await ctx.service.getQuickBuy(mila.id, ctx.bar.pointOfSaleId))!.spots[0];
      expect(containerId).to.equal(Math.min(ctx.fridge.containerId, ctx.shelf.containerId));
    });

    it('returns an empty dock for a soft-deleted point of sale', async () => {
      const closing = await createPointOfSale('Closing', [ctx.fridge]);
      await buy(mila, [ctx.products[0]], { pointOfSale: closing });
      await new PointOfSaleService().deletePointOfSale(closing.pointOfSaleId, ctx.organ);

      expect((await dockOf(mila, closing)).spots).to.deep.equal([]);
    });

    it('returns nothing for an inactive user', async () => {
      const inactive = await createUser({ active: false });

      expect(await ctx.service.getQuickBuy(inactive.id, ctx.bar.pointOfSaleId)).to.be.undefined;
    });
  });

  describe('after a purchase', () => {
    it('saves the dock without the purchase itself, so a newcomer later takes only the free spot', async () => {
      await buyFavourites();
      const toastie = ctx.products[6];

      expect(await purchase(requestFor(mila, toastie), mila)).to.equal(1);
      expect(await savedSpots(mila.id)).to.equal(6);
      await buy(mila, [toastie], { times: 8 });

      expect((await dockOf(mila)).spots).to.deep.equal([
        [0, 'Cola'], [1, 'Blond'], [2, 'IPA'], [3, 'Chips'], [4, 'Fanta'], [5, 'Toastie'],
      ]);
    });

    it('remembers the old spot of a product that left', async () => {
      await buyFavourites();
      await purchase(requestFor(mila, ctx.products[0]), mila);
      await buy(mila, [ctx.products[6]], { times: 8 });
      await purchase(requestFor(mila, ctx.products[0]), mila);

      const water = await spots().findOneByOrFail({ userId: mila.id, productId: ctx.products[5].productId });
      expect(water).to.include({ spot: 5, onDock: false });
      expect(await savedSpots(mila.id)).to.equal(7);
    });

    it('saves only the shared dock without consent', async () => {
      const robin = await createUser({ extensiveDataProcessing: false });
      for (const other of ctx.others) await buy(other, [ctx.products[0]]);

      await purchase(requestFor(robin, ctx.products[1]), robin);

      expect(await savedSpots(robin.id)).to.equal(0);
      expect(await savedSpots(null)).to.equal(1);
    });

    it('saves nothing for a repeated request', async () => {
      await buyFavourites();
      const req = requestFor(mila, ctx.products[0]);

      expect(await purchase(req, mila, ctx.bar.pointOfSaleId, 'same-order')).to.equal(1);
      await spots().clear();

      expect(await purchase(req, mila, ctx.bar.pointOfSaleId, 'same-order')).to.equal(0);
      expect(await spots().count()).to.equal(0);
    });

    it('saves nothing when charging someone else or without the token of the point of sale', async () => {
      const [cola] = ctx.products;
      const elias = ctx.others[0];

      expect(await purchase(requestFor(elias, cola, mila), mila)).to.equal(0);
      expect(await purchase(requestFor(mila, cola), mila, ctx.borrel.pointOfSaleId)).to.equal(0);
      expect(await purchase(requestFor(mila, cola, mila, ctx.borrel), mila, ctx.borrel.pointOfSaleId)).to.equal(0);
    });

    it('does not bring spots back when consent is withdrawn while they are computed', async () => {
      await buyFavourites();
      const [sale] = await buy(mila, [ctx.products[0]]);
      const prototype = QuickBuyService.prototype as unknown as { getScores: (...args: unknown[]) => Promise<unknown> };
      const { getScores } = prototype;
      sinon.stub(prototype, 'getScores').callsFake(async function (this: unknown, ...args: unknown[]) {
        const scores = await getScores.apply(this, args);
        await new UserService().patchUser(mila.id, { extensiveDataProcessing: false }, mila);
        return scores;
      });

      await ctx.service.saveAfterPurchase(mila.id, ctx.bar.pointOfSaleId, sale.id);

      expect(await savedSpots(mila.id)).to.equal(0);
    });

    it('computes point-of-sale scores once when saving both personal and shared docks', async () => {
      await buyFavourites();
      const [sale] = await buy(mila, [ctx.products[0]]);
      const getScoresSpy = sinon.spy(
        QuickBuyService.prototype as unknown as { getScores: (...args: unknown[]) => Promise<unknown> },
        'getScores',
      );

      await ctx.service.saveAfterPurchase(mila.id, ctx.bar.pointOfSaleId, sale.id);

      expect(getScoresSpy.callCount).to.equal(1);
    });

    it('keeps the sale when saving the dock fails', async () => {
      sinon.stub(QuickBuyService.prototype, 'saveAfterPurchase').rejects(new Error('database is gone'));

      const sale = await new TransactionService().purchase(
        requestFor(mila, ctx.products[0]), mila, ctx.bar.pointOfSaleId,
      );
      await new Promise((resolve) => { setImmediate(resolve); });

      expect(await Transaction.existsBy({ id: sale.id })).to.be.true;
    });
  });

  describe('cleanup', () => {
    const saveSpot = (userId: number | null, pointOfSaleId = ctx.bar.pointOfSaleId) => spots().save(
      Object.assign(new QuickBuySpot(), {
        userId, pointOfSaleId, productId: ctx.products[0].productId, spot: 0, onDock: true,
      }),
    );

    it('forgets the personal docks when consent is withdrawn on the profile', async () => {
      await saveSpot(mila.id);
      await saveSpot(null);

      await new UserService().patchUser(mila.id, { extensiveDataProcessing: false }, mila);

      expect(await savedSpots(mila.id)).to.equal(0);
      expect(await savedSpots(null)).to.equal(1);
    });

    it('forgets the personal docks when new terms are accepted without consent', async () => {
      await saveSpot(mila.id);

      await new UserService().acceptToS(mila.id, {
        version: await TermsOfServiceService.getCurrentVersion(), extensiveDataProcessing: false,
      });

      expect(await savedSpots(mila.id)).to.equal(0);
    });

    it('keeps the docks of a closed account and forgets those of a deleted one', async () => {
      await saveSpot(mila.id);
      await new UserService().closeUser(mila.id, ctx.organ);
      expect(await savedSpots(mila.id)).to.equal(1);

      await new UserService().closeUser(mila.id, ctx.organ, true);
      expect(await savedSpots(mila.id)).to.equal(0);
    });

    it('forgets every dock of a deleted point of sale', async () => {
      const closing = await createPointOfSale('Closing', [ctx.fridge]);
      await saveSpot(mila.id, closing.pointOfSaleId);
      await saveSpot(null, closing.pointOfSaleId);
      await saveSpot(mila.id);

      await new PointOfSaleService().deletePointOfSale(closing.pointOfSaleId, ctx.organ);

      expect(await spots().countBy({ pointOfSaleId: closing.pointOfSaleId })).to.equal(0);
      expect(await savedSpots(mila.id)).to.equal(1);
    });

    it('includes the docks in the personal data export', async () => {
      await saveSpot(mila.id);
      const user = await User.findOneOrFail(UserService.getOptions({ id: mila.id }));

      const { quickBuySpots } = await new UserDataExportService().getUserDataExport(user, []);

      expect(quickBuySpots).to.deep.equal([{
        pointOfSaleId: ctx.bar.pointOfSaleId, productId: ctx.products[0].productId, spot: 0, onDock: true,
      }]);
    });
  });
});
