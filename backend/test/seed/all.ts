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

import User, { UserType } from '../../src/entity/user/user';
import ProductCategory from '../../src/entity/product/product-category';
import VatGroup from '../../src/entity/vat-group';
import Product from '../../src/entity/product/product';
import ProductRevision from '../../src/entity/product/product-revision';
import Container from '../../src/entity/container/container';
import ContainerRevision from '../../src/entity/container/container-revision';
import PointOfSale from '../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../src/entity/point-of-sale/point-of-sale-revision';
import Transaction from '../../src/entity/transactions/transaction';
import Transfer from '../../src/entity/transactions/transfer';
import Fine from '../../src/entity/fine/fine';
import UserFineGroup from '../../src/entity/fine/userFineGroup';
import PayoutRequest from '../../src/entity/transactions/payout/payout-request';
import StripeDeposit from '../../src/entity/stripe/stripe-deposit';
import Invoice from '../../src/entity/invoices/invoice';
import Banner from '../../src/entity/banner';
import MemberUser from '../../src/entity/user/member-user';
import PinAuthenticator from '../../src/entity/authenticator/pin-authenticator';
import LocalAuthenticator from '../../src/entity/authenticator/local-authenticator';
import WriteOff from '../../src/entity/transactions/write-off';
import Role from '../../src/entity/rbac/role';
import AssignedRole from '../../src/entity/rbac/assigned-role';
import {
  ContainerSeeder, DepositSeeder, FineSeeder, InvoiceSeeder, PayoutRequestSeeder,
  PointOfSaleSeeder,
  ProductCategorySeeder, RbacSeeder,
  ProductSeeder, TransactionSeeder, TransferSeeder,
  UserSeeder,
  VatGroupSeeder, WriteOffSeeder, UserNotificationSeeder,
} from './index';
import { seedMemberUsers } from './user-seeder';
import BannerSeeder from './banner-seeder';
import QRAuthenticatorSeeder from './qr-authenticator-seeder';
import QRAuthenticator from '../../src/entity/authenticator/qr-authenticator';
import InactiveAdministrativeCost from '../../src/entity/transactions/inactive-administrative-cost';
import InactiveAdministrativeCostSeeder from './ledger/inactive-administrative-cost-seeder';
import UserNotificationPreference from '../../src/entity/notifications/user-notification-preference';
import { PermissionDefinition } from '../../src/rbac/role-definitions';

export interface DatabaseContent {
  users: User[],
  roles: Role[],
  roleAssignments: AssignedRole[],
  categories: ProductCategory[],
  vatGroups: VatGroup[],
  products: Product[],
  productRevisions: ProductRevision[],
  containers: Container[],
  containerRevisions: ContainerRevision[],
  pointsOfSale: PointOfSale[],
  pointOfSaleRevisions: PointOfSaleRevision[],
  transactions: Transaction[],
  transfers: Transfer[],
  fines: Fine[],
  inactiveAdministrativeCosts: InactiveAdministrativeCost[],
  userFineGroups: UserFineGroup[],
  payoutRequests: PayoutRequest[],
  stripeDeposits: StripeDeposit[],
  invoices: Invoice[],
  banners: Banner[],
  gewisUsers: MemberUser[],
  pinUsers: PinAuthenticator[],
  localUsers: LocalAuthenticator[],
  writeOffs: WriteOff[],
  qrAuthenticators: QRAuthenticator[],
  userNotificationPreferences: UserNotificationPreference[],
}

/**
 * Seeds custom (non-system) roles and assigns one of them to two thirds of the users,
 * so a seeded database has role data for the RBAC screens.
 */
async function seedCustomRoles(users: User[]): Promise<{ roles: Role[], roleAssignments: AssignedRole[] }> {
  const star = new Set(['*']);
  const seededRoles = await new RbacSeeder().seed(['BAC', 'BAC feut', 'BAC PM', 'Bestuur', 'Kasco']
    .map((name) => {
      const permissions: PermissionDefinition = name === 'BAC PM' ? {
        ServiceMessage: {
          get: { all: star },
          create: { all: star },
          update: { all: star },
          delete: { all: star },
        },
      } : {};
      return { name, permissions, assignmentCheck: async () => true };
    }));

  const roleAssignments: AssignedRole[] = [];
  for (let i = 0; i < users.length; i += 1) {
    if (i % 3 === 0) continue;
    roleAssignments.push(await new RbacSeeder().assignRole(users[i], seededRoles[i % seededRoles.length]));
  }

  return { roles: seededRoles.map((r) => r.role), roleAssignments };
}

export default async function seedDatabase(beginDate?: Date, endDate?: Date): Promise<DatabaseContent> {
  const users = await new UserSeeder().seed();
  await new UserSeeder().seedMemberAuthenticators(
    users.filter((u) => u.type !== UserType.ORGAN),
    [users.filter((u) => u.type === UserType.ORGAN)[0]],
  );
  const [pinUsers, localUsers] = await Promise.all([
    new UserSeeder().seedHashAuthenticator(users, PinAuthenticator),
    new UserSeeder().seedHashAuthenticator(users, LocalAuthenticator),
  ]);
  const gewisUsers = await seedMemberUsers(users);
  const categories = await new ProductCategorySeeder().seed();
  const vatGroups = await new VatGroupSeeder().seed();
  const {
    products, productRevisions,
  } = await new ProductSeeder().seed(users, categories, vatGroups);
  const { containers, containerRevisions } = await new ContainerSeeder().seed(
    users, productRevisions,
  );
  const { pointsOfSale, pointOfSaleRevisions } = await new PointOfSaleSeeder().seed(
    users, containerRevisions,
  );
  const { roles, roleAssignments } = await seedCustomRoles(users);
  const { transactions } = await new TransactionSeeder().seed(users, pointOfSaleRevisions, beginDate, endDate);
  const transfers = await new TransferSeeder().seed(users, beginDate, endDate);
  const { fines, fineTransfers, userFineGroups } = await new FineSeeder().seed(users, transactions, transfers);
  const { inactiveAdministrativeCosts, inactiveAdministrativeCostsTransfers } = await  new InactiveAdministrativeCostSeeder().seed(users, beginDate, endDate);
  const { payoutRequests, payoutRequestTransfers } = await new PayoutRequestSeeder().seed(users);
  const { invoices, invoiceTransfers } = await new InvoiceSeeder().seed(users, transactions);
  const { stripeDeposits, stripeDepositTransfers } = await new DepositSeeder().seed(users);
  const writeOffs = await new WriteOffSeeder().seed();
  const { banners } = await new BannerSeeder().seed(users);
  const qrAuthenticators = await new QRAuthenticatorSeeder().seed(pointsOfSale, users);
  const userNotificationPreferences = await new UserNotificationSeeder().seed(users);

  return {
    users,
    roles,
    roleAssignments,
    categories,
    vatGroups,
    products,
    productRevisions,
    containers,
    containerRevisions,
    pointsOfSale,
    pointOfSaleRevisions,
    transactions,
    stripeDeposits,
    invoices,
    transfers: transfers.concat(fineTransfers).concat(payoutRequestTransfers).concat(invoiceTransfers).concat(stripeDepositTransfers).concat(inactiveAdministrativeCostsTransfers),
    fines,
    inactiveAdministrativeCosts,
    userFineGroups,
    payoutRequests,
    banners,
    gewisUsers,
    pinUsers,
    localUsers,
    writeOffs,
    qrAuthenticators,
    userNotificationPreferences,
  };
}
