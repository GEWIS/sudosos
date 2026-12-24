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
import ContainerRevision from '../../src/entity/container/container-revision';
import User, { UserType } from '../../src/entity/user/user';
import VatGroup from '../../src/entity/vat-group';
import AuthenticationService from '../../src/service/authentication-service';
import BalanceService from '../../src/service/balance-service';
import ContainerService from '../../src/service/container-service';
import PointOfSaleService from '../../src/service/point-of-sale-service';
import ProductCategoryService from '../../src/service/product-category-service';
import ProductService from '../../src/service/product-service';
import TermsOfServiceService from '../../src/service/terms-of-service-service';
import TransferService from '../../src/service/transfer-service';
import UserService, { AcceptTosResult } from '../../src/service/user-service';
import { findOrCreateCatalogOrgan } from './backoffice-catalog';
import { emitJson, findScenarioActor, withBackend } from './core';

const PIN = '2468';

const PRODUCTS = [
  { key: 'cola', name: 'Cola', cents: 110, alcohol: 0, category: 'Soft Drinks' },
  { key: 'colaZero', name: 'Cola Zero', cents: 110, alcohol: 0, category: 'Soft Drinks' },
  { key: 'appleJuice', name: 'Apple Juice', cents: 155, alcohol: 0, category: 'Soft Drinks' },
  { key: 'blond', name: 'Blond', cents: 225, alcohol: 6.6, category: 'Beer' },
  { key: 'weizen', name: 'Weizen', cents: 200, alcohol: 5, category: 'Beer', featured: true },
  { key: 'bitterballen', name: 'Bitterballen', cents: 425, alcohol: 0, category: 'Snacks' },
  { key: 'toastie', name: 'Toastie', cents: 250, alcohol: 0, category: 'Snacks' },
] as const;

interface Person {
  firstName: string;
  lastName: string;
  balanceCents?: number;
  canGoIntoDebt?: boolean;
  ofAge?: boolean;
  active?: boolean;
  emailName?: string;
}

const CASHIERS: Record<string, Person> = {
  alice: { firstName: 'Alice', lastName: 'Cashier' },
  bob: { firstName: 'Bob', lastName: 'Cashier' },
};

const BUYERS: Record<string, Person> = {
  elias: { firstName: 'Elias', lastName: 'de Wit', balanceCents: 2000 },
  mila: { firstName: 'Mila', lastName: 'Visser', balanceCents: 1000 },
  nora: { firstName: 'Nora', lastName: 'Bos', balanceCents: 600, canGoIntoDebt: false },
  robin: { firstName: 'Robin', lastName: 'Smit', balanceCents: 1000, ofAge: false },
  zoe: { firstName: 'Zoë', lastName: 'Jansen' },
  zoeJanssens: { firstName: 'Zoe', lastName: 'Janssens' },
  anna: { firstName: 'Anna', lastName: 'de Jong', emailName: 'anna-zoe' },
  zoran: { firstName: 'Zoran', lastName: 'Mulder', active: false },
};

function requireTest(): void {
  if (!Config.get().app.isTest) {
    throw new Error('Checkout fixtures require NODE_ENV=test');
  }
}

async function arrangePerson(manager: EntityManager, key: string, till: string, person: Person): Promise<User> {
  const actor = await findScenarioActor(manager);
  const {
    firstName, lastName, balanceCents = 0, canGoIntoDebt = true, ofAge = true, active = true, emailName = key,
  } = person;
  const users = new UserService(manager);
  const created = await users.createUser({
    firstName,
    lastName,
    email: `checkout-${till.toLowerCase()}-${emailName.toLowerCase()}@sudosos.test`,
    type: UserType.MEMBER,
    ofAge,
    canGoIntoDebt,
  }, actor);
  const user = await users.updateUser(created.id, { active }, actor);
  await new AuthenticationService(manager).setUserAuthenticationHash(user, PIN, PinAuthenticator, actor);
  if (user.tosRequired) {
    const version = await TermsOfServiceService.getCurrentVersion();
    const result = await users.acceptToS(user.id, { version, extensiveDataProcessing: true });
    if (result !== AcceptTosResult.SUCCESS) throw new Error(`Could not accept the terms for ${key}`);
  }
  if (balanceCents > 0) {
    await new TransferService(manager).createTransfer({
      fromId: undefined,
      toId: user.id,
      amount: dinero({ amount: balanceCents }).toObject(),
      description: 'Scenario starting balance',
    });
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

async function arrangeProducts(manager: EntityManager, owner: User): Promise<Record<string, number>> {
  const vat = await manager.findOneOrFail(VatGroup, { where: { deleted: false } });
  const categories = new ProductCategoryService(manager);
  const categoryIds = new Map<string, number>();
  for (const name of new Set(PRODUCTS.map(({ category }) => category))) {
    const [existing] = (await categories.getProductCategories({ name }))[0];
    categoryIds.set(name, (existing ?? await categories.postProductCategory({ name }, owner)).id);
  }
  const productIds: Record<string, number> = {};
  for (const product of PRODUCTS) {
    const created = await new ProductService(manager).createProduct({
      ownerId: owner.id,
      name: product.name,
      priceInclVat: dinero({ amount: product.cents }).toObject(),
      vat: vat.id,
      category: categoryIds.get(product.category),
      alcoholPercentage: product.alcohol,
      featured: 'featured' in product,
    }, owner);
    productIds[product.key] = created.productId;
  }
  return productIds;
}

function describePeople(people: Record<string, User>) {
  return Object.fromEntries(Object.entries(people).map(([key, user]) => [
    key, { id: user.id, name: User.fullName(user), pin: PIN },
  ]));
}

/** `pos/checkout`: a point of sale with products, cashiers and buyers. */
export function register(program: Command): void {
  program
    .command('arrange-checkout')
    .description('Create the point of sale, products, cashiers and buyers of the checkout stories, after a reset')
    .option('--self-service', 'The self-service till "Bar" instead of the staffed till "Borrel"', false)
    .action(async (opts: { selfService: boolean }) => {
      requireTest();
      const till = opts.selfService ? 'Bar' : 'Borrel';
      emitJson(await withBackend(async ({ manager }) => {
        const admin = await findScenarioActor(manager);
        const owner = await findOrCreateCatalogOrgan(manager, `${till}commissie`, false, false);
        const cashiers = await arrangePeople(manager, till, CASHIERS);
        await new AuthenticationService(manager).setMemberAuthenticator(Object.values(cashiers), owner, admin);
        const buyers = await arrangePeople(manager, till, BUYERS);

        const productIds = await arrangeProducts(manager, owner);
        const container = await new ContainerService(manager).createContainer({
          ownerId: owner.id, name: `${till} fridge`, public: false, products: Object.values(productIds),
        }, owner);
        const pos = await new PointOfSaleService(manager).createPointOfSale({
          ownerId: owner.id, name: till, useAuthentication: opts.selfService, containers: [container.containerId],
        }, owner);
        const { products } = await manager.findOneOrFail(ContainerRevision, {
          where: { containerId: container.containerId, revision: container.revision },
          relations: { products: { product: true } },
        });
        const revisions = new Map(products.map(({ product, revision }) => [product.id, revision]));

        return {
          ok: true,
          adminId: admin.id,
          pos: { id: pos.pointOfSaleId, revision: pos.revision, name: pos.name, ownerId: owner.id },
          container: { id: container.containerId, revision: container.revision },
          products: Object.fromEntries(PRODUCTS.map(({ key, name, cents }) => [key, {
            id: productIds[key], revision: revisions.get(productIds[key]), name, priceCents: cents,
          }])),
          cashiers: describePeople(cashiers),
          buyers: describePeople(buyers),
        };
      }));
    });
}
