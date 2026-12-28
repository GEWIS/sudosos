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
import PinAuthenticator from '../../src/entity/authenticator/pin-authenticator';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import ContainerRevision from '../../src/entity/container/container-revision';
import Transaction from '../../src/entity/transactions/transaction';
import MemberUser from '../../src/entity/user/member-user';
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import AuthenticationService from '../../src/service/authentication-service';
import BalanceService from '../../src/service/balance-service';
import ContainerService from '../../src/service/container-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import ProductCategoryService from '../../src/service/product-category-service';
import ProductService from '../../src/service/product-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransactionService from '../../src/service/transaction-service';
import TransferService from '../../src/service/transfer-service';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import { findOrCreateCatalogOrgan } from './backoffice-catalog';
import {
  emitJson, findScenarioActor, patchUser, setCreatedAt, withBackend,
} from './core';
import { setOpeningCategories } from './backoffice-server-settings';

const PIN = '2468';

export interface ScenarioProduct {
  key: string;
  name: string;
  cents: number;
  alcohol: number;
  category: string;
  featured?: boolean;
}

export const PRODUCTS = [
  { key: 'cola', name: 'Cola', cents: 110, alcohol: 0, category: 'Soft Drinks' },
  { key: 'colaZero', name: 'Cola Zero', cents: 110, alcohol: 0, category: 'Soft Drinks' },
  { key: 'appleJuice', name: 'Apple Juice', cents: 155, alcohol: 0, category: 'Soft Drinks' },
  { key: 'blond', name: 'Blond', cents: 225, alcohol: 6.6, category: 'Beer' },
  { key: 'weizen', name: 'Weizen', cents: 200, alcohol: 5, category: 'Beer', featured: true },
  { key: 'bitterballen', name: 'Bitterballen', cents: 425, alcohol: 0, category: 'Snacks' },
  { key: 'toastie', name: 'Toastie', cents: 300, alcohol: 0, category: 'Snacks' },
] as const;

/** Take the till past the 15 products up to which it opens on "All". */
const DRINKS = ['Alcoholic', 'Non-alcoholic'].flatMap((category) => (
  Array.from({ length: 5 }, (_, index) => ({
    key: `${category}${index + 1}`, name: `${category} drink ${index + 1}`, cents: 100, alcohol: 0, category,
  }))
));

export interface Person {
  firstName: string;
  lastName: string;
  balanceCents?: number;
  canGoIntoDebt?: boolean;
  ofAge?: boolean;
  active?: boolean;
  emailName?: string;
  nickname?: string;
  acceptsTerms?: boolean;
  allowsDataUse?: boolean;
}

const CASHIERS: Record<string, Person> = {
  alice: { firstName: 'Alice', lastName: 'Cashier' },
  bob: { firstName: 'Bob', lastName: 'Cashier' },
};

export const BUYERS: Record<string, Person> = {
  elias: { firstName: 'Elias', lastName: 'de Wit', nickname: 'Eli', balanceCents: 2000 },
  mila: { firstName: 'Mila', lastName: 'Visser', balanceCents: 1000 },
  nora: { firstName: 'Nora', lastName: 'Bos', balanceCents: 600, canGoIntoDebt: false },
  robin: { firstName: 'Robin', lastName: 'Smit', balanceCents: 1000, ofAge: false },
  zoe: { firstName: 'Zoë', lastName: 'Jansen' },
  zoeJanssens: { firstName: 'Zoe', lastName: 'Janssens' },
  anna: { firstName: 'Anna', lastName: 'de Jong', emailName: 'anna-zoe' },
  zoran: { firstName: 'Zoran', lastName: 'Mulder', active: false },
  tess: { firstName: 'Tess', lastName: 'Vos', acceptsTerms: false },
  wilhelmina: { firstName: 'Wilhelmina Alexandra', lastName: 'van der Boschkamper' },
};

const memberNumberOf = ({ id }: User) => 20000 + id;

interface PastSale {
  product: string;
  amount: number;
  minutesAgo: number;
}

interface EarlierSale extends PastSale {
  buyer: string;
  cashier: keyof typeof CASHIERS;
  elsewhere?: boolean;
}

const EARLIER_SALES: EarlierSale[] = [
  { buyer: 'zoe', cashier: 'bob', product: 'cola', amount: 1, minutesAgo: 24 * 60 },
  { buyer: 'tess', cashier: 'bob', product: 'weizen', amount: 2, minutesAgo: 3 * 60 },
  { buyer: 'elias', cashier: 'bob', product: 'toastie', amount: 1, minutesAgo: 60, elsewhere: true },
  { buyer: 'mila', cashier: 'bob', product: 'blond', amount: 1, minutesAgo: 40 },
  { buyer: 'robin', cashier: 'alice', product: 'appleJuice', amount: 1, minutesAgo: 25 },
  { buyer: 'elias', cashier: 'alice', product: 'colaZero', amount: 3, minutesAgo: 2 },
];

export function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Checkout fixtures require NODE_ENV=test');
  }
}

async function acceptTerms(users: UserService, user: User, extensiveDataProcessing = true): Promise<void> {
  if (!user.tosRequired) return;
  const version = await TermsOfServiceService.getCurrentVersion();
  const result = await users.acceptToS(user.id, { version, extensiveDataProcessing });
  if (result !== AcceptTosResult.SUCCESS) throw new Error(`Could not accept the terms for ${user.firstName} ${user.lastName}`);
}

/** Gives the member whose last name is their index, and creates them only once. */
async function arrangeOrganMember(manager: EntityManager, index: number, actor: User): Promise<User> {
  const email = `checkout-member-${index}@sudosos.test`;
  const existing = await manager.findOne(User, { where: { email } });
  if (existing) return existing;
  const users = new UserService(manager);
  const created = await users.createUser({
    firstName: 'Member', lastName: `Number ${index}`, email, type: UserType.MEMBER, ofAge: true, canGoIntoDebt: true,
  }, actor);
  const user = await patchUser(manager, created.id, { active: true }, actor);
  await acceptTerms(users, user);
  return user;
}

export async function addBalance(manager: EntityManager, user: { id: number }, cents: number): Promise<void> {
  await new TransferService(manager).createTransfer({
    fromId: undefined,
    toId: user.id,
    amount: dinero({ amount: cents }).toObject(),
    description: 'Scenario starting balance',
  });
}

async function arrangePerson(manager: EntityManager, key: string, till: string, person: Person): Promise<User> {
  const actor = await findScenarioActor(manager);
  const {
    firstName, lastName, balanceCents = 0, canGoIntoDebt = true, ofAge = true, active = true, emailName = key,
    nickname, acceptsTerms = true, allowsDataUse = true,
  } = person;
  const users = new UserService(manager);
  const created = await users.createUser({
    firstName,
    lastName,
    nickname,
    email: `checkout-${till.toLowerCase()}-${emailName.toLowerCase()}@sudosos.test`,
    type: UserType.MEMBER,
    ofAge,
    canGoIntoDebt,
  }, actor);
  const user = await patchUser(manager, created.id, { active }, actor);
  await new AuthenticationService(manager).setUserAuthenticationHash(user, PIN, PinAuthenticator, actor);
  await manager.save(Object.assign(new MemberUser(), {
    user, userId: user.id, memberId: memberNumberOf(user),
  }));
  if (acceptsTerms) await acceptTerms(users, user, allowsDataUse);
  if (balanceCents > 0) {
    await addBalance(manager, user, balanceCents);
    await new BalanceService(manager).updateBalances({ ids: [user.id] });
  }
  return user;
}

async function arrangePeople(
  manager: EntityManager, till: string, people: Record<string, Person>,
): Promise<Record<string, User>> {
  const arranged: Record<string, User> = {};
  for (const [key, person] of Object.entries(people)) {
    arranged[key] = await arrangePerson(manager, key, till, person);
  }
  return arranged;
}

async function arrangeProducts(
  manager: EntityManager, owner: User, arranged: ReadonlyArray<ScenarioProduct>,
): Promise<Record<string, number>> {
  const vat = await manager.findOneOrFail(VatGroup, { where: { deleted: false } });
  const categories = new ProductCategoryService(manager);
  const categoryIds = new Map<string, number>();
  for (const name of new Set(arranged.map(({ category }) => category))) {
    const [existing] = (await categories.getProductCategories({ name }))[0];
    categoryIds.set(name, (existing ?? await categories.postProductCategory({ name }, owner)).id);
  }
  const productIds: Record<string, number> = {};
  for (const product of arranged) {
    const created = await new ProductService(manager).createProduct({
      ownerId: owner.id,
      name: product.name,
      priceInclVat: dinero({ amount: product.cents }).toObject(),
      vat: vat.id,
      category: categoryIds.get(product.category),
      alcoholPercentage: product.alcohol,
      featured: product.featured ?? false,
    }, owner);
    productIds[product.key] = created.productId;
  }
  return productIds;
}

export interface SaleTarget {
  pos: { id: number; revision: number };
  container: { id: number; revision: number };
  ownerId: number;
  products: Record<string, { id: number; revision: number; priceCents: number }>;
}

/** Records a sale of some time ago. Like a real old sale, its buyer may since have to accept new terms. */
export async function arrangePastSale(
  manager: EntityManager, target: SaleTarget, buyer: { id: number }, cashier: { id: number }, sale: PastSale,
): Promise<void> {
  const { id, revision, priceCents } = target.products[sale.product];
  const total = dinero({ amount: priceCents * sale.amount }).toObject();
  const request = {
    from: buyer.id,
    createdBy: cashier.id,
    pointOfSale: target.pos,
    totalPriceInclVat: total,
    subTransactions: [{
      to: target.ownerId,
      container: target.container,
      totalPriceInclVat: total,
      subTransactionRows: [{ product: { id, revision }, amount: sale.amount, totalPriceInclVat: total }],
    }],
  };
  const transactions = new TransactionService(manager);
  const { valid, context } = await transactions.verifyTransaction(request, true);
  if (!valid || !context) throw new Error(`Could not record the earlier sale of ${sale.product} to user ${buyer.id}`);
  const { id: transactionId } = await transactions.createTransaction(request, context);
  await setCreatedAt(manager, Transaction, transactionId, new Date(Date.now() - sale.minutesAgo * 60_000));
}

function describePeople(people: Record<string, User>) {
  return Object.fromEntries(Object.entries(people).map(([key, user]) => [
    key, {
      id: user.id, name: `${user.firstName} ${user.lastName}`, memberNumber: memberNumberOf(user), pin: PIN,
    },
  ]));
}

interface TillOptions {
  name: string;
  selfService: boolean;
  people: Record<string, Person>;
  products: ReadonlyArray<ScenarioProduct>;
}

/** Creates a point of sale with one container, and the cashiers and buyers who use it. */
export async function arrangeTill(manager: EntityManager, {
  name, selfService, people, products,
}: TillOptions) {
  const admin = await findScenarioActor(manager);
  const owner = await findOrCreateCatalogOrgan(manager, `${name}commissie`, false, false);
  const cashiers = await arrangePeople(manager, name, CASHIERS);
  await new AuthenticationService(manager).setMemberAuthenticator(Object.values(cashiers), owner, admin);
  const buyers = await arrangePeople(manager, name, people);

  const productIds = await arrangeProducts(manager, owner, products);
  const container = await new ContainerService(manager).createContainer({
    ownerId: owner.id, name: `${name} fridge`, public: false, products: Object.values(productIds),
  }, owner);
  const pos = await new PointOfSaleService(manager).createPointOfSale({
    ownerId: owner.id, name, useAuthentication: selfService, containers: [container.containerId],
  }, owner);
  const { products: revised } = await manager.findOneOrFail(ContainerRevision, {
    where: { containerId: container.containerId, revision: container.revision },
    relations: { products: { product: true } },
  });
  const revisions = new Map(revised.map(({ product, revision }) => [product.id, revision]));

  const target: SaleTarget = {
    pos: { id: pos.pointOfSaleId, revision: pos.revision },
    container: { id: container.containerId, revision: container.revision },
    ownerId: owner.id,
    products: Object.fromEntries(products.map(({ key, cents }) => [key, {
      id: productIds[key], revision: revisions.get(productIds[key]), priceCents: cents,
    }])),
  };
  return {
    owner,
    cashiers,
    buyers,
    container,
    target,
    result: {
      ok: true,
      adminId: admin.id,
      pos: { ...target.pos, name: pos.name, ownerId: owner.id },
      container: target.container,
      products: Object.fromEntries(products.map((product) => [
        product.key, { ...target.products[product.key], name: product.name },
      ])),
      cashiers: describePeople(cashiers),
      buyers: describePeople(buyers),
    },
  };
}

/** `pos/checkout`: a point of sale with products, cashiers and buyers. */
export function register(program: Command): void {
  program
    .command('arrange-checkout')
    .description('Create the point of sale, products, cashiers and buyers of the checkout stories, after a reset')
    .option('--self-service', 'The self-service till "Bar" instead of the staffed till "Borrel"', false)
    .option('--earlier-sales', 'Record sales of the last day, one of them at another point of sale', false)
    .option('--low-balance', 'Give Nora, who may not go into debt, EUR 2.60 instead of EUR 6', false)
    .option('--drinks', 'Add five products to each of the categories Alcoholic and Non-alcoholic, and open tills on them', false)
    .action(async (opts: {
      selfService: boolean; earlierSales: boolean; lowBalance: boolean; drinks: boolean;
    }) => {
      requireTest();
      const till = opts.selfService ? 'Bar' : 'Borrel';
      emitJson(await withBackend(async ({ manager }) => {
        const {
          owner, cashiers, buyers, container, target, result,
        } = await arrangeTill(manager, {
          name: till,
          selfService: opts.selfService,
          people: {
            ...BUYERS,
            nora: { ...BUYERS.nora, balanceCents: opts.lowBalance ? 260 : BUYERS.nora.balanceCents },
          },
          products: opts.drinks ? [...PRODUCTS, ...DRINKS] : PRODUCTS,
        });
        if (opts.drinks) await setOpeningCategories({ before: 'Non-alcoholic', from: 'Alcoholic' });
        if (opts.earlierSales) {
          const elsewhere = await new PointOfSaleService(manager).createPointOfSale({
            ownerId: owner.id, name: `${till} elsewhere`, useAuthentication: false, containers: [container.containerId],
          }, owner);
          for (const sale of EARLIER_SALES) {
            const at = sale.elsewhere
              ? { ...target, pos: { id: elsewhere.pointOfSaleId, revision: elsewhere.revision } } : target;
            await arrangePastSale(manager, at, buyers[sale.buyer], cashiers[sale.cashier], sale);
          }
          const ids = [owner, ...Object.values(buyers)].map(({ id }) => id);
          await new BalanceService(manager).updateBalances({ ids });
        }

        return result;
      }));
    });

  program
    .command('arrange-checkout-members')
    .description('Fill the organ of a point of sale with members in order, then let some of them leave')
    .requiredOption('--pos-id <id>', 'The staffed point of sale', (value) => parseInt(value, 10))
    .requiredOption('--keep <id>', 'The member who comes last and can open the till', (value) => parseInt(value, 10))
    .requiredOption('--count <count>', 'How many members the organ gets', (value) => parseInt(value, 10))
    .option('--left <indexes>', 'The indexes of the members who leave, for example 4,9', '')
    .action(async (opts: { posId: number; keep: number; count: number; left: string }) => {
      requireTest();
      const left = new Set(opts.left.split(',').filter(Boolean).map(Number));
      emitJson(await withBackend(async ({ manager }) => {
        const admin = await findScenarioActor(manager);
        const { owner } = await manager.findOneOrFail(PointOfSale, {
          where: { id: opts.posId }, relations: { owner: true },
        });
        const members: User[] = [];
        for (let index = 0; index < opts.count - 1; index += 1) {
          members.push(await arrangeOrganMember(manager, index, admin));
        }
        members.push(await manager.findOneOrFail(User, { where: { id: opts.keep } }));

        const authentication = new AuthenticationService(manager);
        await authentication.setMemberAuthenticator([], owner, admin);
        await authentication.setMemberAuthenticator(members, owner, admin);
        await authentication.setMemberAuthenticator(members.filter((_, index) => !left.has(index)), owner, admin);
        return { ok: true };
      }));
    });
}
