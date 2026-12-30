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
import dinero from 'dinero.js';
import { EntityManager } from 'typeorm';
import UserController from '../../../src/controller/user-controller';
import {
  PaginatedUserSearchResponse, UserSearchResponse,
} from '../../../src/controller/response/user-response';
import Container from '../../../src/entity/container/container';
import ContainerRevision from '../../../src/entity/container/container-revision';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import Product from '../../../src/entity/product/product';
import ProductCategory from '../../../src/entity/product/product-category';
import ProductRevision from '../../../src/entity/product/product-revision';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import Transaction from '../../../src/entity/transactions/transaction';
import MemberUser from '../../../src/entity/user/member-user';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import VatGroup from '../../../src/entity/vat-group';
import { defaultPagination } from '../../../src/helpers/pagination';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { request } from '../../helpers/request';
import { defaultAfter, defaultBefore, DefaultContext } from '../../helpers/test-helpers';
import { acceptCurrentTos, ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';

const DAY = 24 * 60 * 60 * 1000;

interface Till {
  pointOfSale: PointOfSale;
  revision: PointOfSaleRevision;
  token: string;
}

describe('GET /users/search', () => {
  let ctx: DefaultContext & {
    admin: User, organ: User, cashier: User,
    adminToken: string, sellerToken: string, memberToken: string,
    till: Till, otherTill: Till,
    container: ContainerRevision, beer: ProductRevision, cola: ProductRevision,
  };

  let manager: EntityManager;

  async function createUser(firstName: string, lastName = '', overrides: Partial<User> = {}): Promise<User> {
    return manager.save(User, Object.assign(new User(), {
      firstName, lastName, type: UserType.MEMBER, active: true, tosRequired: true, ofAge: true, ...overrides,
    }));
  }

  async function createProduct(name: string, amount: number): Promise<ProductRevision> {
    const product = await manager.save(Product, Object.assign(new Product(), { owner: ctx.organ, currentRevision: 1 }));
    const vat = await manager.save(VatGroup, { name, percentage: 21 });
    const category = await manager.save(ProductCategory, { name });
    return manager.save(ProductRevision, Object.assign(new ProductRevision(), {
      product, revision: 1, name, priceInclVat: dinero({ amount }), vat, category, alcoholPercentage: 0,
    }));
  }

  async function createTill(name: string, owner: User): Promise<Till> {
    const user = await createUser(name, '', { type: UserType.POINT_OF_SALE, tosRequired: false });
    const pointOfSale = await manager.save(PointOfSale, Object.assign(new PointOfSale(), { owner, user, currentRevision: 1 }));
    const revision = await manager.save(PointOfSaleRevision, Object.assign(new PointOfSaleRevision(), {
      pointOfSale, revision: 1, name, useAuthentication: false, containers: [],
    }));
    return { pointOfSale, revision, token: await signTokenFor(user, ctx.tokenHandler) };
  }

  async function buy(
    from: User, when: number | Date, till: Till = ctx.till, rows: [ProductRevision, number][] = [[ctx.beer, 1]],
  ): Promise<Transaction> {
    const createdAt = when instanceof Date ? when : new Date(Date.now() - when * DAY);
    const transaction = await manager.save(Transaction, Object.assign(new Transaction(), {
      from, createdBy: ctx.cashier, pointOfSale: till.revision, createdAt,
    }));
    const subTransaction = await manager.save(SubTransaction, Object.assign(new SubTransaction(), {
      transaction, to: ctx.organ, container: ctx.container,
    }));
    for (const [product, amount] of rows) {
      await manager.save(SubTransactionRow, Object.assign(new SubTransactionRow(), { subTransaction, product, amount }));
    }
    return transaction;
  }

  async function get(query: object, token = ctx.till.token) {
    return request(ctx.app).get('/users/search').query(query).set('Authorization', `Bearer ${token}`);
  }

  /** Searches as the till, at its own point of sale unless the query says otherwise. */
  async function search(query: object, token?: string): Promise<PaginatedUserSearchResponse> {
    const res = await get({ pointOfSaleId: ctx.till.pointOfSale.id, ...query }, token);
    expect(res.status).to.equal(200);
    return res.body;
  }

  const ids = (body: PaginatedUserSearchResponse) => body.records.map((user) => user.id);

  beforeAll(async () => {
    const base = await defaultBefore();
    ctx = base as typeof ctx;
    manager = ctx.connection.manager;
    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();
    await ensureProductionRoles();
    await ctx.roleManager.initialize();

    ctx.app.use(new TokenMiddleware({ tokenHandler: ctx.tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    ctx.app.use('/users', new UserController({
      specification: ctx.specification, roleManager: ctx.roleManager,
    }).getRouter());

    ctx.admin = await createUser('Beheerder', '', { type: UserType.LOCAL_ADMIN });
    ctx.organ = await createUser('Barcommissie', '', { type: UserType.ORGAN, tosRequired: false });
    ctx.cashier = await createUser('Tapper', 'Achterdebar');
    ctx.adminToken = await signTokenFor(ctx.admin, ctx.tokenHandler);
    ctx.sellerToken = await signTokenFor(ctx.cashier, ctx.tokenHandler, 'nonce', [ctx.organ]);
    ctx.memberToken = await signTokenFor(ctx.cashier, ctx.tokenHandler);

    ctx.till = await createTill('Kassa', ctx.organ);
    ctx.otherTill = await createTill('Andere kassa', await createUser('Feestcommissie', '', { type: UserType.ORGAN }));
    ctx.beer = await createProduct('Beer', 150);
    ctx.cola = await createProduct('Cola', 100);
    const container = await manager.save(Container, Object.assign(new Container(), {
      owner: ctx.organ, currentRevision: 1, public: true,
    }));
    ctx.container = await manager.save(ContainerRevision, Object.assign(new ContainerRevision(), {
      container, revision: 1, name: 'Fridge', products: [ctx.beer, ctx.cola],
    }));
  });

  afterAll(async () => {
    await defaultAfter(ctx);
  });

  describe('matching', () => {
    it('should keep a better match above someone who bought once', async () => {
      const typo = await createUser('Roderik', 'Matchtest');
      const substring = await createUser('Brodrikus', 'Matchtest');
      const prefix = await createUser('Rodrikus', 'Matchtest');
      const exact = await createUser('Rodrik', 'Matchtest');
      await buy(typo, 0);
      await buy(substring, 0);
      await buy(prefix, 1);

      const body = await search({ search: 'rodrik matchtest' });
      expect(ids(body)).to.deep.equal([exact.id, prefix.id, substring.id, typo.id]);
      expect(body._pagination.count).to.equal(4);
    });

    it('should require every word of a name to match', async () => {
      const elias = await createUser('Elias', 'de Wit');
      const otherElias = await createUser('Elias', 'de Groot');
      const otherWit = await createUser('Sanne', 'de Wit');

      expect(ids(await search({ search: 'Elias de Wit' }))).to.deep.equal([elias.id]);
      expect(ids(await search({ search: 'Elias de' }))).to.have.members([elias.id, otherElias.id]);
      expect(ids(await search({ search: 'de wit' }))).to.have.members([elias.id, otherWit.id]);
    });

    it('should ignore case and accents, and tolerate a typo', async () => {
      const user = await createUser('Zoë', 'Björkström');
      for (const text of ['zoe bjorkstrom', 'ZOË BJÖRKSTRÖM', 'bjorkstorm', 'Zoë Bjorkst']) {
        expect(ids(await search({ search: text })), text).to.deep.equal([user.id]);
      }
    });

    it('should not treat LIKE wildcards as wildcards', async () => {
      for (const text of ['%', '_', '%%%', '\\', '\'']) {
        const body = await search({ search: text });
        expect(body.records, text).to.be.empty;
        expect(body._pagination.count).to.equal(0);
      }
    });

    it('should match the nickname and member number, but not the email address', async () => {
      const user = await createUser('Willemijn', 'Nummer', { nickname: 'Pinguin', email: 'geheimadres@example.com' });
      await manager.save(MemberUser, Object.assign(new MemberUser(), { user, memberId: 98765 }));

      for (const text of ['pinguin', '98765', 'm98765', '987']) {
        const { records } = await search({ search: text });
        expect(records.map((r) => r.memberId), text).to.deep.equal([98765]);
      }
      expect((await search({ search: 'geheimadres' })).records).to.be.empty;
    });

    it('should only return active users that can buy', async () => {
      const name = 'Uitsluiting';
      const buyers = await Promise.all([UserType.MEMBER, UserType.LOCAL_USER, UserType.LOCAL_ADMIN, UserType.INVOICE]
        .map((type) => createUser(name, type, { type })));
      const excluded = [
        await createUser(name, 'Inactive', { active: false }),
        await createUser(name, 'Deleted', { deleted: true }),
        ...await Promise.all([UserType.ORGAN, UserType.INTEGRATION, UserType.POINT_OF_SALE]
          .map((type) => createUser(name, type, { type }))),
      ];
      for (const user of excluded) await buy(user, 0);

      expect(ids(await search({ search: name }))).to.have.members(buyers.map((u) => u.id));
      const recent = ids(await search({ take: 100 }));
      excluded.forEach((user) => expect(recent).to.not.include(user.id));
    });
  });

  describe('ranking by purchases', () => {
    it('should put a regular above a slightly better match only', async () => {
      const exact = await createUser('Floor', 'Zonderaankoop');
      const prefix = await createUser('Floortje', 'Stamklant');
      const substring = await createUser('Defloor', 'Stamklant');
      for (let i = 0; i < 20; i += 1) {
        await buy(prefix, 1);
        await buy(substring, 1);
      }

      expect(ids(await search({ search: 'floor' }))).to.deep.equal([prefix.id, exact.id, substring.id]);
    });

    it('should put a complete name above a regular, also typed without spaces', async () => {
      const complete = await createUser('Quinten', 'Heuvel');
      const regular = await createUser('Quinten', 'van den Heuvel');
      for (let i = 0; i < 20; i += 1) await buy(regular, 0);

      expect(ids(await search({ search: 'quinten heuvel' }))).to.deep.equal([complete.id, regular.id]);
      expect(ids(await search({ search: 'quintenheuvel' }))).to.deep.equal([complete.id]);
      expect(ids(await search({ search: 'quinten' }))).to.deep.equal([regular.id, complete.id]);
    });

    it('should not let an account without a last name outrank a regular', async () => {
      const mononymous = await createUser('Bart', '', { type: UserType.INVOICE, tosRequired: false });
      const regular = await createUser('Bart', 'de Vries');
      for (let i = 0; i < 20; i += 1) await buy(regular, 0);

      expect(ids(await search({ search: 'bart' }))).to.deep.equal([regular.id, mononymous.id]);
    });

    it('should put an exact member number above a regular with a longer number', async () => {
      const exact = await createUser('Lid', 'Exact');
      const regular = await createUser('Lid', 'Stamklant');
      await manager.save(MemberUser, Object.assign(new MemberUser(), { user: exact, memberId: 5432 }));
      await manager.save(MemberUser, Object.assign(new MemberUser(), { user: regular, memberId: 54321 }));
      for (let i = 0; i < 20; i += 1) await buy(regular, 0);

      expect(ids(await search({ search: '5432' }))).to.deep.equal([exact.id, regular.id]);
      expect(ids(await search({ search: 'm5432' }))).to.deep.equal([exact.id, regular.id]);
    });

    it('should put recent and frequent buyers at the point of sale first', async () => {
      const [never, elsewhere, longAgo, once, regular] = await Promise.all(
        ['A', 'B', 'C', 'D', 'E'].map((lastName) => createUser('Stamgast', lastName)),
      );
      for (let i = 0; i < 5; i += 1) await buy(elsewhere, 0, ctx.otherTill);
      await buy(longAgo, 60);
      await buy(once, 2);
      for (let i = 0; i < 5; i += 1) await buy(regular, 2);

      const found = ids(await search({ search: 'stamgast' }));
      expect(found.slice(0, 3)).to.deep.equal([regular.id, once.id, longAgo.id]);
      // Without purchases here, the newest account comes first.
      expect(found.slice(3)).to.deep.equal([elsewhere.id, never.id].sort((a, b) => b - a));

      const { records } = await search({ search: 'stamgast' });
      expect(records.find((r) => r.id === elsewhere.id).latestTransaction).to.be.undefined;
    });

    it('should use all purchases without a point of sale, only for who may see them all', async () => {
      const buyer = await createUser('Overal', 'A');
      const newest = await createUser('Overal', 'B');
      await buy(buyer, 1, ctx.otherTill);

      const asAdmin = await get({ search: 'overal' }, ctx.adminToken);
      expect(ids(asAdmin.body)).to.deep.equal([buyer.id, newest.id]);
      for (const token of [ctx.till.token, ctx.sellerToken]) {
        const res = await get({ search: 'overal' }, token);
        expect(res.status).to.equal(200);
        expect(ids(res.body)).to.deep.equal([newest.id, buyer.id]);
      }
      asAdmin.body.records.forEach((r: UserSearchResponse) => expect(r).to.not.have.property('latestTransaction'));
    });

    it('should list the recent buyers, latest first, without a search', async () => {
      const till = await createTill('Lege kassa', ctx.organ);
      const [first, second, old] = await Promise.all(['A', 'B', 'C'].map((lastName) => createUser('Koper', lastName)));
      await buy(old, 91, till);
      for (let i = 0; i < 3; i += 1) await buy(first, 3, till);
      await buy(second, 1, till);

      const pointOfSaleId = till.pointOfSale.id;
      for (const query of [{ pointOfSaleId }, { pointOfSaleId, search: '' }, { pointOfSaleId, search: '  ' }]) {
        const body = await search(query, till.token);
        expect(ids(body)).to.deep.equal([second.id, first.id]);
        expect(body._pagination.count).to.equal(2);
      }
    });
  });

  describe('response', () => {
    it('should return the latest purchase at the point of sale', async () => {
      const user = await createUser('Laatste', 'Aankoop', { ofAge: false });
      await buy(user, 100);
      const latest = await buy(user, 1, ctx.till, [[ctx.beer, 2], [ctx.cola, 3]]);
      await buy(user, 2);
      await buy(user, 0, ctx.otherTill);

      const body = await search({ search: 'laatste aankoop' });
      expect(ctx.specification.validateModel('PaginatedUserSearchResponse', body, false, true).valid).to.be.true;
      expect(body.records).to.deep.equal([{
        id: user.id,
        firstName: 'Laatste',
        lastName: 'Aankoop',
        nickname: null,
        type: user.type,
        ofAge: false,
        acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
        latestTransaction: {
          id: latest.id,
          createdAt: latest.createdAt.toISOString(),
          createdBy: {
            id: ctx.cashier.id, firstName: 'Tapper', lastName: 'Achterdebar', nickname: null, type: ctx.cashier.type,
          },
          products: [{ name: 'Beer', amount: 2 }, { name: 'Cola', amount: 3 }],
          totalPriceInclVat: dinero({ amount: 600 }).toObject(),
        },
      }]);
    });

    it('should return a latest purchase from before the ranking period', async () => {
      const user = await createUser('Terugkeerder');
      const { id } = await buy(user, 200);
      expect((await search({ search: 'terugkeerder' })).records[0].latestTransaction.id).to.equal(id);
    });

    it('should return the newest of two purchases at the same moment', async () => {
      const user = await createUser('Dubbel');
      const moment = new Date(Date.now() - DAY);
      await buy(user, moment);
      const second = await buy(user, moment);
      expect((await search({ search: 'dubbel' })).records[0].latestTransaction.id).to.equal(second.id);
    });

    it('should tell whether the terms of service are accepted', async () => {
      const user = await createUser('Voorwaarden');
      await acceptCurrentTos(user);
      expect((await search({ search: 'voorwaarden' })).records[0].acceptedToS).to.equal(TermsOfServiceStatus.ACCEPTED);
    });
  });

  describe('pagination', () => {
    it('should return stable pages and the full count', async () => {
      const users = [];
      for (let i = 0; i < 5; i += 1) users.push(await createUser('Bladzijde'));
      const expected = users.map((u) => u.id).reverse();

      const pages = await Promise.all([0, 2, 4, 6].map((skip) => search({ search: 'bladzijde', take: 2, skip })));
      expect(pages.flatMap(ids)).to.deep.equal(expected);
      pages.forEach((page, i) => expect(page._pagination).to.deep.equal({ take: 2, skip: i * 2, count: 5 }));
    });

    it('should use the default take and cap it at 100', async () => {
      expect((await search({}))._pagination.take).to.equal(defaultPagination());
      expect((await search({ take: 500 }))._pagination.take).to.equal(100);
    });
  });

  describe('invalid requests', () => {
    it('should give HTTP 400 for invalid parameters', async () => {
      const queries = [
        {}, { search: '' }, { search: ' ' },
        { search: 'a'.repeat(101) }, { search: ['a', 'b'] },
        ...['abc', '', '0', '-1', '1.5', ['1', '2']].map((pointOfSaleId) => ({ search: 'jan', pointOfSaleId })),
        { search: 'jan', take: 'many' }, { search: 'jan', skip: '-1' },
      ];
      for (const query of queries) {
        const res = await get(query);
        expect(res.status, JSON.stringify(query)).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
      }
    });

    it('should give HTTP 404 for a missing or deleted point of sale to who may see all transactions', async () => {
      const deleted = await createTill('Oude kassa', ctx.organ);
      await manager.softDelete(PointOfSale, deleted.pointOfSale.id);
      for (const pointOfSaleId of [999999, deleted.pointOfSale.id]) {
        const res = await get({ pointOfSaleId }, ctx.adminToken);
        expect(res.status).to.equal(404);
        expect(res.body.code).to.equal('POS_NOT_FOUND');
        expect((await get({ pointOfSaleId })).status).to.equal(403);
      }
    });
  });

  describe('permissions', () => {
    it('should let a till search at its own point of sale only', async () => {
      expect((await get({ pointOfSaleId: ctx.till.pointOfSale.id })).status).to.equal(200);

      const pointOfSaleId = ctx.otherTill.pointOfSale.id;
      for (const query of [{ pointOfSaleId }, { pointOfSaleId, search: 'jan' }]) {
        const res = await get(query);
        expect(res.status).to.equal(403);
        expect(res.body.code).to.equal('INSUFFICIENT_PERMISSIONS');
      }
    });

    it('should let an organ member search at the points of sale of the organ only', async () => {
      expect((await get({ pointOfSaleId: ctx.till.pointOfSale.id }, ctx.sellerToken)).status).to.equal(200);
      expect((await get({ pointOfSaleId: ctx.otherTill.pointOfSale.id }, ctx.sellerToken)).status).to.equal(403);
    });

    it('should let an admin search at every point of sale', async () => {
      for (const { pointOfSale } of [ctx.till, ctx.otherTill]) {
        expect((await get({ pointOfSaleId: pointOfSale.id }, ctx.adminToken)).status).to.equal(200);
      }
    });

    it('should refuse an ordinary member', async () => {
      for (const query of [{ search: 'jan' }, { pointOfSaleId: ctx.till.pointOfSale.id }, {}]) {
        expect((await get(query, ctx.memberToken)).status).to.equal(403);
      }
    });

    it('should refuse someone who signed in at the till', async () => {
      const pointOfSaleId = ctx.till.pointOfSale.id;
      const token = await signTokenFor(ctx.admin, ctx.tokenHandler, 'nonce', [], pointOfSaleId);
      const res = await get({ pointOfSaleId, search: 'jan' }, token);
      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('LESSER_TOKEN_FORBIDDEN');
    });

    it('should refuse a request without a token', async () => {
      expect((await request(ctx.app).get('/users/search')).status).to.equal(401);
    });
  });
});
