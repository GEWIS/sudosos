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

import fs from 'fs';
import { setTimeout as delay } from 'timers/promises';
import { DataSource, In } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import User, { UserType } from '../../../src/entity/user/user';
import Transfer from '../../../src/entity/transactions/transfer';
import Transaction from '../../../src/entity/transactions/transaction';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import {
  ContainerSeeder,
  PointOfSaleSeeder,
  ProductSeeder,
  TransactionSeeder,
  TransferSeeder,
  UserSeeder,
} from '../../seed';
import Swagger from '../../../src/start/swagger';
import { finishTestDB } from '../../helpers/test-helpers';
import InactiveAdministrativeCost from '../../../src/entity/transactions/inactive-administrative-cost';
import InactiveAdministrativeCostSeeder from '../../seed/ledger/inactive-administrative-cost-seeder';
import InactiveAdministrativeCostService from '../../../src/service/inactive-administrative-cost-service';
import { expect } from 'chai';
import {
  BaseInactiveAdministrativeCostResponse,
  InactiveAdministrativeCostResponse,
} from '../../../src/controller/response/inactive-administrative-cost-response';
import BalanceService from '../../../src/service/balance-service';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import {
  CreateInactiveAdministrativeCostRequest,
} from '../../../src/controller/request/inactive-administrative-cost-request';
import TransferService from '../../../src/service/transfer-service';
import dinero from 'dinero.js';
import { AppDataSource } from '../../../src/database/app-data-source';
import TransferRequest from '../../../src/controller/request/transfer-request';
import ContainerRevision from '../../../src/entity/container/container-revision';
import ProductRevision from '../../../src/entity/product/product-revision';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import sinon, { SinonSandbox } from 'sinon';
import { rootStubs } from '../../root-hooks';
import Mailer from '../../../src/mailer';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import VatGroup from '../../../src/entity/vat-group';
import QueryFilter from '../../../src/helpers/query-filter';
import {
  ConflictError, HighVatGroupNotConfiguredError, InsufficientBalanceError, InvalidInputError,
} from '../../../src/errors';
import { runInSerialTransaction } from '../../../src/database/with-manager';
import { toMySQLString } from '../../../src/helpers/timestamps';
import Redis from 'ioredis';
import Notifier from '../../../src/notifications/notifier';
import { NotificationTypes } from '../../../src/notifications/notification-types';
import {
  InactiveAdministrativeCostNotificationOptions,
  UserGotInactiveAdministrativeCostOptions,
} from '../../../src/notifications/notification-options';
import { InactiveAdministrativeCostReport } from '../../../src/entity/report/inactive-administrative-cost-report';
import { splitVat } from '../../../src/helpers/vat';
import InactiveAdministrativeCostReportPdf from '../../../src/entity/file/inactive-administrative-cost-report-pdf';
import InactiveAdministrativeCostReportPdfService from '../../../src/service/pdf/inactive-administrative-cost-report-pdf-service';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF_LOCATION } from '../../../src/files/storage';
import AuditService from '../../../src/service/audit-service';

function keyMapping(inactiveAdministrativeCost: BaseInactiveAdministrativeCostResponse | InactiveAdministrativeCostResponse | InactiveAdministrativeCost) {
  return {
    id: inactiveAdministrativeCost.id,
    fromId: inactiveAdministrativeCost.from.id,
  };
}

export type T = BaseInactiveAdministrativeCostResponse | InactiveAdministrativeCostResponse | InactiveAdministrativeCost;

function returnsAll(response: T[], superset: InactiveAdministrativeCost[], mapping: any) {
  expect(response.map(mapping)).to.deep.equalInAnyOrder(superset.map(mapping));
}

// Inactive for 2.5 years: can be warned, but not charged.
const NOTIFY_INACTIVE_MONTHS = 30;
// Inactive for 3.5 years: can be charged when warned at least a year ago.
const HANDOUT_INACTIVE_MONTHS = 42;
const HANDOUT_WARNED_MONTHS = 13;

function monthsAgo(months: number): Date {
  const date = new Date();
  date.setMonth(date.getMonth() - months);
  return date;
}

/**
 * Creates a fresh user whose only (and therefore last) activity is a deposit made
 * `monthsInactive` months ago, leaving them with a positive balance.
 */
async function createUserInactiveFor(monthsInactive: number, depositAmount = 1000): Promise<User> {
  const [user] = await (await UserFactory()).clone(1);

  const depositReq: TransferRequest = {
    amount: {
      amount: depositAmount,
      precision: dinero.defaultPrecision,
      currency: dinero.defaultCurrency,
    },
    description: `deposit ${monthsInactive} months ago`,
    fromId: 0,
    toId: user.id,
    createdAt: monthsAgo(monthsInactive).toString(),
  };
  await new TransferService().createTransfer(depositReq);

  return user;
}

/**
 * Creates a user that a handout may charge: inactive for more than 3 years and warned more than a year ago.
 */
async function createChargeableUser(depositAmount = 1000): Promise<User> {
  const user = await createUserInactiveFor(HANDOUT_INACTIVE_MONTHS, depositAmount);
  await User.update(user.id, { inactiveNotificationSentAt: monthsAgo(HANDOUT_WARNED_MONTHS) });
  return user;
}

async function backdateCost(cost: InactiveAdministrativeCost, months: number): Promise<void> {
  // Raw queries, because TypeORM never updates a creation date.
  const createdAt = toMySQLString(monthsAgo(months));
  await AppDataSource.query('UPDATE `inactive_administrative_cost` SET `createdAt` = ? WHERE `id` = ?', [createdAt, cost.id]);
  await AppDataSource.query('UPDATE `transfer` SET `createdAt` = ? WHERE `id` = ?', [createdAt, cost.transfer.id]);
}

async function getWarnedAt(user: User): Promise<Date | null> {
  return (await User.findOneByOrFail({ id: user.id })).inactiveNotificationSentAt;
}


describe('InactiveAdministrativeCostService', () => {
  let ctx: {
    connection: DataSource;
    app: Application;
    validAdminCostRequest: CreateInactiveAdministrativeCostRequest;
    specification: SwaggerSpecification;
    transactions: Transaction[];
    subTransactions: SubTransaction[];
    users: User[];
    transfers: Transfer[];
    inactiveAdministrativeCosts: InactiveAdministrativeCost[];
    pointsOfSale: PointOfSaleRevision[];
    containers: ContainerRevision[];
    products: ProductRevision[];
    mailer: Mailer;
    actor: User;
  };

  let sandbox: SinonSandbox;
  let redis: Redis;

  beforeAll(async function test(): Promise<void> {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const begin = new Date(2020, 1);
    const end = new Date(2021, 1);

    const users = await new UserSeeder().seed();
    const { productRevisions } = await new ProductSeeder().seed(users);
    const transfers = await new TransferSeeder().seed(users, begin, end);
    const { inactiveAdministrativeCosts, inactiveAdministrativeCostsTransfers } = await new InactiveAdministrativeCostSeeder().seed(users, begin, end);
    const { containerRevisions } = await new ContainerSeeder().seed(users, productRevisions);
    const { pointOfSaleRevisions } = await new PointOfSaleSeeder().seed(users, containerRevisions);
    const transfersUpdated = transfers.concat(inactiveAdministrativeCostsTransfers);

    const validAdminCostRequest: CreateInactiveAdministrativeCostRequest = {
      forId: users[0].id,
    };
    // Only users with a balance can be charged.
    await new TransferService().createTransfer({
      amount: dinero({ amount: 10000 }).toObject(), description: 'top-up', fromId: undefined, toId: users[0].id,
    });
    const user = User.create({
      firstName: 'John',
      lastName: 'Doe',
      type: UserType.LOCAL_USER,
    });
    const newUser = await user.save();
    const updatedUser = users.concat(newUser);

    const pos = pointOfSaleRevisions.filter((p) => p.pointOfSale.deletedAt == null);
    const { subTransactions, transactions } = await new TransactionSeeder().seed(users, pos, begin, end);

    await ServerSettingsStore.getInstance().initialize();

    const highVatGroup = await VatGroup.create({
      percentage: 21,
      deleted: false,
      hidden: false,
      name: 'High VAT',
    }).save();
    await ServerSettingsStore.getInstance().setSetting('highVatGroupId', highVatGroup.id);

    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(express.json());

    redis = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT) || 6379,
      maxRetriesPerRequest: null,
    });

    const mailer = new Mailer(redis);

    ctx = {
      connection,
      app,
      validAdminCostRequest,
      transactions,
      subTransactions,
      specification,
      containers: containerRevisions,
      products: productRevisions,
      users: updatedUser,
      transfers: transfersUpdated,
      pointsOfSale: pointOfSaleRevisions,
      inactiveAdministrativeCosts,
      mailer,
      actor: users[0],
    };
  });

  beforeEach(() => {
    rootStubs?.mail.restore();

    try {
      Mailer.getInstance();
    } catch (e) {
      new Mailer(redis);
    }

    sandbox = sinon.createSandbox();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);

    Mailer.reset();
    if (redis) await redis.quit();

    sandbox.restore();
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe('getInactiveAdministrativeCosts', async (): Promise<void> => {
    it('should return all administrative costs entities', async () => {
      const res = await new InactiveAdministrativeCostService().getInactiveAdministrativeCosts();
      returnsAll(res, ctx.inactiveAdministrativeCosts, keyMapping);
    });
    it('should return administrative cost for certain user', async () => {
      const user = ctx.users[0];

      const res = await new InactiveAdministrativeCostService().getInactiveAdministrativeCosts({ fromId: user.id });
      await new BalanceService().updateBalances({});

      expect(res[0].fromId).to.be.eq(user.id);
    });
    it('should return administrative cost for a certain id', async () => {
      const inactiveAdministrativeCostId = ctx.inactiveAdministrativeCosts[0].id;

      const res = await new InactiveAdministrativeCostService().getInactiveAdministrativeCosts({ inactiveAdministrativeCostId });

      expect(res[0].id).to.be.eq(inactiveAdministrativeCostId);
    });
  });
  
  describe('createInactiveAdministrativeCost', async (): Promise<void> => {
    it('should create inactive administrative cost for certain user', async () => {
      const user = ctx.users[0];
      const previousBalance = (await new BalanceService().getBalance(user.id)).amount.amount;

      const res = await new InactiveAdministrativeCostService().createInactiveAdministrativeCost(ctx.validAdminCostRequest, ctx.users[0]);
      await new BalanceService().updateBalances({});
      const newBalance = (await new BalanceService().getBalance(user.id)).amount.amount;

      const inactiveAdministrativeCosts: InactiveAdministrativeCost[] = await new InactiveAdministrativeCostService().getInactiveAdministrativeCosts();
      const lastEntry = inactiveAdministrativeCosts.reduce((prev, curr) => (prev.id < curr.id ? curr : prev));
      const transfer = await Transfer.findOne({
        where: { id: lastEntry.transfer.id },
        relations: { inactiveAdministrativeCost: true },
      });

      expect(lastEntry.id).to.be.eq(res.id);
      expect(newBalance).to.be.eq(previousBalance - res.amount.getAmount());
      expect(transfer.fromId).to.be.eq(lastEntry.fromId);
      expect(transfer.inactiveAdministrativeCost).not.be.null;
    });
    it('should refuse to charge a user without a balance', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        await expect(new InactiveAdministrativeCostService().createInactiveAdministrativeCost({ forId: user.id }, ctx.users[0]))
          .to.be.rejectedWith(InsufficientBalanceError);

        expect(await InactiveAdministrativeCost.count({ where: { fromId: user.id } })).to.equal(0);
      });
    });
  });

  describe('deleteInactiveAdministrativeCost', async (): Promise<void> => {
    it('should delete a given inactive administrative cost', async () => {
      const createdInactiveAdministrativeCost = await new InactiveAdministrativeCostService().createInactiveAdministrativeCost(ctx.validAdminCostRequest, ctx.users[0]);
      const transferId = createdInactiveAdministrativeCost.transfer.id;

      await new InactiveAdministrativeCostService().deleteInactiveAdministrativeCost(createdInactiveAdministrativeCost.id, ctx.users[0]);

      const deletedCost = await InactiveAdministrativeCost.findOne({ where: { id: createdInactiveAdministrativeCost.id } });
      expect(deletedCost).to.be.null;

      const deletedTransfer = await Transfer.findOne({ where: { id: transferId } });
      expect(deletedTransfer).to.be.null;
    });
    it('should return void when entity does not exist', async () => {
      const lastId = ctx.inactiveAdministrativeCosts.length;
      // Method should complete without throwing when entity does not exist
      await new InactiveAdministrativeCostService().deleteInactiveAdministrativeCost(lastId + 1, ctx.users[0]);
    });
    it('should restore the user\'s balance when an inactive administrative cost is deleted', async () => {
      const [balanceRecords] = await new BalanceService().getBalances({});
      const user = balanceRecords.find(x => x.amount.amount > 100);

      const before = (await new BalanceService().getBalance(user.id)).amount.amount;

      const created = await new InactiveAdministrativeCostService().createInactiveAdministrativeCost({ forId: user.id }, ctx.users[0]);
      const transferId = created.transfer.id;
      await new BalanceService().updateBalances({});
      const afterDeduction = (await new BalanceService().getBalance(user.id)).amount.amount;

      await new InactiveAdministrativeCostService().deleteInactiveAdministrativeCost(created.id, ctx.users[0]);
      await new BalanceService().updateBalances({});
      const afterRefund = (await new BalanceService().getBalance(user.id)).amount.amount;

      const deletedCost = await InactiveAdministrativeCost.findOne({ where: { id: created.id } });
      expect(deletedCost).to.be.null;

      const deletedTransfer = await Transfer.findOne({ where: { id: transferId } });
      expect(deletedTransfer).to.be.null;

      expect(afterDeduction).to.be.lessThan(before);
      expect(afterRefund).to.be.closeTo(before, 1);
    });
    it('should refund the balance when it was cached after a later transfer', async () => {
      const user = await createUserInactiveFor(HANDOUT_INACTIVE_MONTHS, 9000);
      const cost = await new InactiveAdministrativeCostService().createInactiveAdministrativeCost({ forId: user.id }, ctx.users[0]);
      expect(cost.amount.getAmount()).to.be.greaterThan(0);
      await new TransferService().createTransfer({
        amount: { amount: 1000, precision: dinero.defaultPrecision, currency: dinero.defaultCurrency },
        description: 'later deposit',
        fromId: 0,
        toId: user.id,
      });
      await new BalanceService().updateBalances({ ids: [user.id] });
      expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(10000 - cost.amount.getAmount());

      await new InactiveAdministrativeCostService().deleteInactiveAdministrativeCost(cost.id, ctx.users[0]);

      expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(10000);
    });
  });
  
  describe('checkInactiveUsers', async (): Promise<void> => {
    it('should warn after 2 years, and charge after 3 years with a warning and last charge of at least a year ago', async () => {
      const cases: { inactive: number, warned?: number, charged?: number, notification: boolean, handout: boolean }[] = [
        // Never warned: only on the list to warn, however long ago the last activity was.
        { inactive: 23, notification: false, handout: false },
        { inactive: 24, notification: true, handout: false },
        { inactive: 37, notification: true, handout: false },
        { inactive: 60, notification: true, handout: false },
        // Warned since the last activity.
        { inactive: 30, warned: 3, notification: false, handout: false },
        { inactive: 36, warned: 11, notification: false, handout: false },
        { inactive: 36, warned: 12, notification: false, handout: true },
        { inactive: 35, warned: 13, notification: false, handout: false },
        // Charged before: the next charge is a year later, without a new warning.
        { inactive: 60, warned: 36, charged: 11, notification: false, handout: false },
        { inactive: 60, warned: 36, charged: 12, notification: false, handout: true },
        // Activity after the warning or charge starts the cycle over.
        { inactive: 12, warned: 24, notification: false, handout: false },
        { inactive: 40, warned: 50, charged: 45, notification: true, handout: false },
      ];

      // Create sequentially: UserFactory derives ids from User.count(), so parallel creation collides.
      const users: User[] = [];
      for (const c of cases) {
        const user = await createUserInactiveFor(c.inactive, 3000);
        users.push(user);
        if (c.charged !== undefined) {
          await backdateCost(await new InactiveAdministrativeCostService()
            .createInactiveAdministrativeCost({ forId: user.id }, ctx.users[0]), c.charged);
        }
        if (c.warned !== undefined) await User.update(user.id, { inactiveNotificationSentAt: monthsAgo(c.warned) });
      }

      await inUserContext(users, async () => {
        await new BalanceService().updateBalances({});

        const service = new InactiveAdministrativeCostService();
        const notifyIds = (await service.checkInactiveUsers({ notification: true })).map((eligible) => eligible.user.id);
        const handoutIds = (await service.checkInactiveUsers({ notification: false })).map(({ user }) => user.id);

        cases.forEach((c, i) => {
          expect(notifyIds.includes(users[i].id), `notification for ${JSON.stringify(c)}`).to.eq(c.notification);
          expect(handoutIds.includes(users[i].id), `handout for ${JSON.stringify(c)}`).to.eq(c.handout);
        });
      });
    });
    it('should not return users with balance <= 0', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // Create an old transfer that gives user a negative balance and makes them eligible by date
        const oldTransferReq: TransferRequest = {
          amount: {
            amount: 100,
            precision: dinero.defaultPrecision,
            currency: dinero.defaultCurrency,
          },
          description: 'old transfer creating negative balance',
          fromId: user.id,
          toId: 0,
          createdAt: monthsAgo(NOTIFY_INACTIVE_MONTHS).toString(),
        };
        await new TransferService().createTransfer(oldTransferReq);
        await new BalanceService().updateBalances({});

        const finalBalance = await new BalanceService().getBalance(user.id);
        expect(finalBalance.amount.amount).to.be.at.most(0);

        const users = await new InactiveAdministrativeCostService().checkInactiveUsers({ notification: true });

        const userIds = users.map((eligible) => eligible.user.id);
        expect(userIds).to.not.include(user.id);
      });
    });
    it('should not count a transfer and its reversal as activity', async () => {
      const user = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);
      const mistake = await new TransferService().createTransfer({
        amount: { amount: 500, precision: dinero.defaultPrecision, currency: dinero.defaultCurrency },
        description: 'wrong user',
        fromId: 0,
        toId: user.id,
      });
      const eligibleIds = async () => (
        await new InactiveAdministrativeCostService().checkInactiveUsers({ notification: true })).map((eligible) => eligible.user.id);
      expect(await eligibleIds()).to.not.include(user.id);

      await new TransferService().deleteTransfer(mistake.id, user);

      expect(await eligibleIds()).to.include(user.id);
    });
    it('should not return users whose only recent activity is an incoming top-up', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // A Stripe top-up is a transfer with no fromId (money enters from outside SudoSOS)
        // and toId equal to the user being credited.
        const topUpReq: TransferRequest = {
          amount: {
            amount: 1000,
            precision: dinero.defaultPrecision,
            currency: dinero.defaultCurrency,
          },
          description: 'recent top-up',
          fromId: undefined,
          toId: user.id,
        };
        await new TransferService().createTransfer(topUpReq);
        await new BalanceService().updateBalances({});

        const finalBalance = await new BalanceService().getBalance(user.id);
        expect(finalBalance.amount.amount).to.be.greaterThan(0);

        const users = await new InactiveAdministrativeCostService().checkInactiveUsers({ notification: true });

        const userIds = users.map((eligible) => eligible.user.id);
        expect(userIds).to.not.include(user.id);
      });
    });
    it('should report the balance, last activity and the fee capped to the balance', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const rich = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS, administrativeCostValue + 500);
      const low = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS, Math.floor(administrativeCostValue / 2));
      const withPurchase = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS + 5, administrativeCostValue + 500);
      const transactionDate = monthsAgo(NOTIFY_INACTIVE_MONTHS + 1);
      await AppDataSource.manager.save(Transaction, Object.assign(new Transaction(), {
        createdAt: transactionDate,
        from: withPurchase,
        createdBy: withPurchase,
        pointOfSale: ctx.pointsOfSale[0],
      }));

      await inUserContext([rich, low, withPurchase], async () => {
        await new BalanceService().updateBalances({ ids: [rich.id, low.id, withPurchase.id] });
        const eligible = await new InactiveAdministrativeCostService().checkInactiveUsers({ notification: true });
        const responses = new Map(eligible.map((entry) => [
          entry.user.id,
          InactiveAdministrativeCostService.asUserToInactiveAdministrativeCostResponse(entry),
        ]));

        const richResponse = responses.get(rich.id);
        expect(richResponse.balance).to.deep.equal(dinero({ amount: administrativeCostValue + 500 }).toObject());
        expect(richResponse.chargeAmount).to.deep.equal(dinero({ amount: administrativeCostValue }).toObject());

        const lowResponse = responses.get(low.id);
        expect(lowResponse.balance).to.deep.equal(dinero({ amount: Math.floor(administrativeCostValue / 2) }).toObject());
        expect(lowResponse.chargeAmount).to.deep.equal(lowResponse.balance);

        const purchaseResponse = responses.get(withPurchase.id);
        expect(Math.abs(new Date(purchaseResponse.lastActivityAt).getTime() - transactionDate.getTime()))
          .to.be.lessThan(1000);
      });
    });
    it('should ignore an earlier inactivity fee and a reversal in the reported last activity', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const user = await createUserInactiveFor(HANDOUT_INACTIVE_MONTHS, administrativeCostValue * 2);
      await User.update(user.id, { inactiveNotificationSentAt: monthsAgo(HANDOUT_WARNED_MONTHS) });
      await new BalanceService().updateBalances({ ids: [user.id] });
      const cost = await new InactiveAdministrativeCostService()
        .createInactiveAdministrativeCost({ forId: user.id }, ctx.users[0]);
      await backdateCost(cost, HANDOUT_WARNED_MONTHS);
      const reversed = await new TransferService().createTransfer({
        amount: { amount: 100, precision: dinero.defaultPrecision, currency: dinero.defaultCurrency },
        description: 'reversed',
        fromId: 0,
        toId: user.id,
      });
      await new TransferService().deleteTransfer(reversed.id, user);
      await new BalanceService().updateBalances({ ids: [user.id] });

      await inUserContext([user], async () => {
        const eligible = await new InactiveAdministrativeCostService().checkInactiveUsers({ notification: false });
        const entry = eligible.find(({ user: eligibleUser }) => eligibleUser.id === user.id);
        expect(entry).to.not.be.undefined;
        expect(entry.lastActivityAt.getTime()).to.be.lessThan(monthsAgo(40).getTime());
      });
    });
  });

  describe('handOutInactiveAdministrativeCost', async (): Promise<void> => {
    it('should charge and mail only the given users that are eligible', async () => {
      const chargeable = await createChargeableUser();
      const notWarned = await createUserInactiveFor(HANDOUT_INACTIVE_MONTHS);
      const active = await createUserInactiveFor(1);
      const broke = await createChargeableUser(0);
      const organ = await createChargeableUser();
      await User.update(organ.id, { type: UserType.ORGAN });
      const users = [chargeable, notWarned, active, broke, organ];

      await inUserContext(users, async () => {
        const costs = await new InactiveAdministrativeCostService()
          .handOutInactiveAdministrativeCost({ userIds: users.map((u) => u.id) }, ctx.users[0]);

        expect(costs.map((c) => c.fromId)).to.deep.equal([chargeable.id]);
        expect(rootStubs.queueAdd.callCount).to.equal(1);
      });
    });
    it('should charge once a year until the balance is 0, after a single warning', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const user = await createChargeableUser(administrativeCostValue + 400);

      await inUserContext([user], async () => {
        const warnedAt = await getWarnedAt(user);
        const handOut = () => new InactiveAdministrativeCostService()
          .handOutInactiveAdministrativeCost({ userIds: [user.id] }, ctx.users[0]);

        const [first] = await handOut();
        expect(first.amount.getAmount()).to.equal(administrativeCostValue);
        expect(await handOut()).to.be.empty;
        expect((await getWarnedAt(user)).getTime()).to.equal(warnedAt.getTime());

        await backdateCost(first, 12);
        const [second] = await handOut();
        expect(second.amount.getAmount()).to.equal(400);

        await backdateCost(second, 12);
        expect(await handOut()).to.be.empty;
        expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(0);
      });
    });
    it('should charge once when two handouts run at the same time', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const user = await createChargeableUser(administrativeCostValue * 3);

      await inUserContext([user], async () => {
        const handOut = () => new InactiveAdministrativeCostService()
          .handOutInactiveAdministrativeCost({ userIds: [user.id] }, ctx.users[0]);

        const costs = (await Promise.all([handOut(), handOut()])).flat();

        expect(costs).to.have.length(1);
        expect(await InactiveAdministrativeCost.count({ where: { fromId: user.id } })).to.equal(1);
      });
    });
    it('should charge a user listed twice only once, and audit the cost', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const user = await createChargeableUser(administrativeCostValue * 3);

      await inUserContext([user], async () => {
        const costs = await new InactiveAdministrativeCostService()
          .handOutInactiveAdministrativeCost({ userIds: [user.id, user.id] }, ctx.users[0]);

        expect(costs).to.have.length(1);
        expect(await InactiveAdministrativeCost.count({ where: { fromId: user.id } })).to.equal(1);
        expect(await AuditLogEntry.count({ where: {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_CREATE, entityId: String(costs[0].id),
        } })).to.equal(1);
      });
    });
    it('should hand out nothing and notify nobody when one of the costs fails', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const first = await createChargeableUser(administrativeCostValue * 3);
      const second = await createChargeableUser(administrativeCostValue * 3);

      await inUserContext([first, second], async () => {
        const notifySpy = sandbox.spy(Notifier.getInstance(), 'notify');
        const createTransfer = sandbox.stub(TransferService.prototype, 'createTransfer');
        createTransfer.callThrough();
        createTransfer.onSecondCall().rejects(new Error('Transfer failed'));

        await expect(new InactiveAdministrativeCostService()
          .handOutInactiveAdministrativeCost({ userIds: [first.id, second.id] }, ctx.users[0]))
          .to.eventually.be.rejectedWith('Transfer failed');
        // Give any write still running for the other user the chance to land.
        await new Promise((resolve) => setTimeout(resolve, 50));

        expect(await InactiveAdministrativeCost.count({ where: { fromId: In([first.id, second.id]) } })).to.equal(0);
        expect((await new BalanceService().getBalance(first.id)).amount.amount).to.equal(administrativeCostValue * 3);
        expect(notifySpy).to.not.have.been.called;
      });
    });
    it('should notify with the deducted amount and the balance after deduction', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const startBalance = administrativeCostValue * 3;
      const expectedBalance = startBalance - administrativeCostValue;
      const user = await createChargeableUser(startBalance);

      await inUserContext([user], async () => {
        const notifySpy = sandbox.spy(Notifier.getInstance(), 'notify');

        await new InactiveAdministrativeCostService().handOutInactiveAdministrativeCost({ userIds: [user.id] }, ctx.users[0]);

        const payload = notifySpy.getCalls().find((c) => c.args[0].userId === user.id).args[0];
        const params = payload.params as UserGotInactiveAdministrativeCostOptions;
        expect(payload.type).to.eq(NotificationTypes.UserGotInactiveAdministrativeCost);
        expect(params.amount.getAmount()).to.eq(administrativeCostValue);
        expect(params.currentUserBalance.getAmount()).to.eq(expectedBalance);

        const mailOptions = rootStubs.queueAdd.lastCall.args[1];
        expect(mailOptions.to).to.eq(user.email);
        expect(mailOptions.html).to.include(dinero({ amount: administrativeCostValue }).toFormat());
        expect(mailOptions.html).to.include(dinero({ amount: expectedBalance }).toFormat());
        expect(mailOptions.text).to.include(dinero({ amount: expectedBalance }).toFormat());
      });
    });
    it('should tell a charged user with an inactive account to ask for a payout', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const user = await createChargeableUser(administrativeCostValue * 3);

      await inUserContext([user], async () => {
        await User.update(user.id, { active: false });
        await new InactiveAdministrativeCostService().handOutInactiveAdministrativeCost({ userIds: [user.id] }, ctx.users[0]);

        const mailOptions = rootStubs.queueAdd.lastCall.args[1];
        expect(mailOptions.to).to.eq(user.email);
        expect(mailOptions.text).to.include('Ask the Treasurer of the BAr Committee');
      });
    });
    it('should notify with the amount that was actually deducted, capped to the user\'s balance', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const lowBalance = Math.floor(administrativeCostValue / 2);
      const user = await createChargeableUser(lowBalance);

      await inUserContext([user], async () => {
        const balance = await new BalanceService().getBalance(user.id);
        expect(balance.amount.amount).to.be.eq(lowBalance);
        expect(balance.amount.amount).to.be.lessThan(administrativeCostValue);

        const notifySpy = sandbox.spy(Notifier.getInstance(), 'notify');

        await new InactiveAdministrativeCostService().handOutInactiveAdministrativeCost({ userIds: [user.id] }, ctx.users[0]);

        const payload = notifySpy.getCalls().find((c) => c.args[0].userId === user.id).args[0];
        const params = payload.params as UserGotInactiveAdministrativeCostOptions;
        expect(params.amount.getAmount()).to.eq(lowBalance);
        // The whole balance is deducted, so nothing is left.
        expect(params.currentUserBalance.getAmount()).to.eq(0);

        const mailOptions = rootStubs.queueAdd.lastCall.args[1];
        expect(mailOptions.html).to.include(dinero({ amount: lowBalance }).toFormat());
        expect(mailOptions.html).to.not.include(dinero({ amount: administrativeCostValue }).toFormat());
        // Nothing is left, so the email uses the past tense and has no "avoid further costs" line.
        expect(mailOptions.html).to.include('You still had money in your SudoSOS account.');
        expect(mailOptions.html).to.not.include('Want to avoid further administrative costs?');
      });
    });
  });

  describe('sendInactiveNotification', async (): Promise<void> => {
    it('should warn the given users that are eligible once, and store when', async () => {
      const eligible = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);
      const longInactive = await createUserInactiveFor(HANDOUT_INACTIVE_MONTHS);
      const active = await createUserInactiveFor(1);
      const broke = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS, 0);
      const users = [eligible, longInactive, active, broke];

      await inUserContext(users, async () => {
        const before = Date.now();
        const userIds = users.map((u) => u.id);

        await new InactiveAdministrativeCostService().sendInactiveNotification({ userIds });
        const warnedAt = await getWarnedAt(eligible);
        // A second warning would delay the first charge.
        await new InactiveAdministrativeCostService().sendInactiveNotification({ userIds });

        expect(rootStubs.queueAdd.callCount).to.equal(2);
        // MariaDB may store the date without milliseconds.
        expect(warnedAt.getTime()).to.be.at.least(before - 1000);
        expect((await getWarnedAt(eligible)).getTime()).to.equal(warnedAt.getTime());
        expect(await getWarnedAt(longInactive)).to.not.be.null;
        expect(await getWarnedAt(active)).to.be.null;
        expect(await getWarnedAt(broke)).to.be.null;
      });
    });
    it('should not count a warning that could not be sent', async () => {
      const failing = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);
      const other = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);

      await inUserContext([failing, other], async () => {
        const notify = sandbox.stub(Notifier.getInstance(), 'notify');
        notify.callThrough();
        notify.onFirstCall().rejects(new Error('Notification failed'));

        await new InactiveAdministrativeCostService().sendInactiveNotification({ userIds: [failing.id, other.id] });

        expect(await getWarnedAt(failing)).to.be.null;
        expect(await getWarnedAt(other)).to.not.be.null;
      });
    });
    it('should not count a warning when the mailer fails', async () => {
      const failing = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);
      const other = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);

      await inUserContext([failing, other], async () => {
        // The notifier logs this error and returns false, so it does not throw.
        const send = sandbox.stub(Mailer.prototype, 'send');
        send.callThrough();
        send.onFirstCall().rejects(new Error('Mail server is down'));

        await new InactiveAdministrativeCostService().sendInactiveNotification({ userIds: [failing.id, other.id] });

        expect(await getWarnedAt(failing)).to.be.null;
        expect(await getWarnedAt(other)).to.not.be.null;
      });
    });
    it('should not mark the remaining users as warned when the database fails halfway', async () => {
      const failing = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);
      const other = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS);

      await inUserContext([failing, other], async () => {
        const notify = sandbox.stub(Notifier.getInstance(), 'notify').rejects(new Error('Notification failed'));
        // Only the update outside a transaction fails, the one that clears the date again.
        sandbox.stub(AppDataSource.manager, 'update').rejects(new Error('Database is down'));

        const sending = new InactiveAdministrativeCostService()
          .sendInactiveNotification({ userIds: [failing.id, other.id] });
        await expect(sending).to.eventually.be.rejectedWith('Database is down');

        expect(notify.callCount).to.equal(1);
        expect(await getWarnedAt(other)).to.be.null;
      });
    });
    it('should notify of the upcoming administrative cost with the cost and the current balance', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      // Nothing is deducted yet, so the balance in the email is the balance as deposited.
      const startBalance = administrativeCostValue * 3;
      const user = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS, startBalance);

      await inUserContext([user], async () => {
        const notifySpy = sandbox.spy(Notifier.getInstance(), 'notify');

        await new InactiveAdministrativeCostService().sendInactiveNotification({ userIds: [user.id] });

        const payload = notifySpy.getCalls().find((c) => c.args[0].userId === user.id).args[0];
        const params = payload.params as InactiveAdministrativeCostNotificationOptions;
        expect(payload.type).to.eq(NotificationTypes.InactiveAdministrativeCostNotification);
        expect(params.administrativeCostValue.getAmount()).to.eq(administrativeCostValue);
        expect(params.currentUserBalance.getAmount()).to.eq(startBalance);

        const mailOptions = rootStubs.queueAdd.lastCall.args[1];
        expect(mailOptions.to).to.eq(user.email);
        expect(mailOptions.html).to.include(dinero({ amount: administrativeCostValue }).toFormat());
        expect(mailOptions.html).to.include(dinero({ amount: startBalance }).toFormat());
        expect(mailOptions.text).to.include(dinero({ amount: startBalance }).toFormat());
      });
    });
    it('should tell a warned user with an inactive account to ask for a payout', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const user = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS, administrativeCostValue * 3);

      await inUserContext([user], async () => {
        await User.update(user.id, { active: false });
        await new InactiveAdministrativeCostService().sendInactiveNotification({ userIds: [user.id] });

        const mailOptions = rootStubs.queueAdd.lastCall.args[1];
        expect(mailOptions.to).to.eq(user.email);
        expect(mailOptions.text).to.include('ask the Treasurer of the BAr Committee');
      });
    });
    it('should notify with the amount that will actually be deducted, capped to the user\'s balance', async () => {
      const administrativeCostValue = ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number;
      const lowBalance = Math.floor(administrativeCostValue / 2);
      const user = await createUserInactiveFor(NOTIFY_INACTIVE_MONTHS, lowBalance);

      await inUserContext([user], async () => {
        const balance = await new BalanceService().getBalance(user.id);
        expect(balance.amount.amount).to.be.eq(lowBalance);
        expect(balance.amount.amount).to.be.lessThan(administrativeCostValue);

        const notifySpy = sandbox.spy(Notifier.getInstance(), 'notify');

        await new InactiveAdministrativeCostService().sendInactiveNotification({ userIds: [user.id] });

        const payload = notifySpy.getCalls().find((c) => c.args[0].userId === user.id).args[0];
        const params = payload.params as InactiveAdministrativeCostNotificationOptions;
        expect(params.administrativeCostValue.getAmount()).to.eq(lowBalance);

        const mailOptions = rootStubs.queueAdd.lastCall.args[1];
        expect(mailOptions.html).to.include(dinero({ amount: lowBalance }).toFormat());
        expect(mailOptions.html).to.not.include(dinero({ amount: administrativeCostValue }).toFormat());
      });
    });
  });

  describe('getPaginatedInactiveAdministrativeCosts', async (): Promise<void> => {
    it('should paginate inactive administrative costs correctly', async () => {
      const [costs, count] = await new InactiveAdministrativeCostService()
        .getPaginatedInactiveAdministrativeCosts({}, { take: 2, skip: 1 });

      expect(costs).to.have.lengthOf.at.most(2);
      expect(count).to.be.a('number');
    });
    it('should order costs with the same creation date by id across pages', async () => {
      const user = await createUserInactiveFor(HANDOUT_INACTIVE_MONTHS, 100000);
      const service = new InactiveAdministrativeCostService();
      const ids: number[] = [];
      for (let i = 0; i < 3; i++) {
        ids.push((await service.createInactiveAdministrativeCost({ forId: user.id }, ctx.users[0])).id);
      }
      await ctx.connection.query(
        'UPDATE inactive_administrative_cost SET createdAt = ? WHERE fromId = ?',
        [toMySQLString(new Date()), user.id],
      );

      const paged: number[] = [];
      for (let skip = 0; skip < ids.length; skip++) {
        const [page] = await service.getPaginatedInactiveAdministrativeCosts({ fromId: user.id }, { take: 1, skip });
        paged.push(...page.map((c) => c.id));
      }
      expect(paged).to.deep.equal([...ids].reverse());
    });
  });

  describe('getInactiveAdministrativeCostReport', async (): Promise<void> => {
    it('should return report with correct date range filtering', async () => {
      const fromDate = new Date(2020, 1, 1);
      const toDate = new Date(2021, 1, 1);

      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);

      expect(report.fromDate).to.deep.equal(fromDate);
      expect(report.toDate).to.deep.equal(toDate);
      expect(report).to.have.property('totalInclVat');
      expect(report).to.have.property('totalExclVat');
      expect(report).to.have.property('vatAmount');
      expect(report).to.have.property('vatPercentage');
      expect(report).to.have.property('count');
    });

    it('should correctly sum all amounts within date range', async () => {
      const fromDate = new Date(2020, 1, 1);
      const toDate = new Date(2021, 1, 1);

      const allCosts = await InactiveAdministrativeCost.find({
        relations: { transfer: true },
        where: {
          transfer: {
            createdAt: QueryFilter.createFilterWhereDate(fromDate, toDate),
          },
        },
      });

      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);

      let expectedTotal = dinero({ amount: 0, currency: 'EUR', precision: 2 });
      for (const cost of allCosts) {
        expectedTotal = expectedTotal.add(cost.amount);
      }

      expect(report.totalInclVat.getAmount()).to.equal(expectedTotal.getAmount());
      expect(report.count).to.equal(allCosts.length);
    });

    it('should correctly calculate VAT amounts with total as source of truth', async () => {
      const fromDate = new Date(2020, 1, 1);
      const toDate = new Date(2021, 1, 1);

      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);

      const highVatGroupId = ServerSettingsStore.getInstance().getSetting('highVatGroupId') as number;
      const highVatGroup = await VatGroup.findOne({ where: { id: highVatGroupId } });
      expect(report.vatPercentage).to.equal(highVatGroup.percentage);

      const totalInclVat = report.totalInclVat.getAmount();
      const totalExclVat = report.totalExclVat.getAmount();
      const vatAmount = report.vatAmount.getAmount();

      // Calculate base (excl VAT) from total by dividing by (1 + VAT percentage)
      const expectedExclVat = Math.round(totalInclVat / (1 + report.vatPercentage / 100));
      
      // VAT amount should be calculated as difference to ensure amounts always add up
      const expectedVatAmount = totalInclVat - expectedExclVat;

      expect(totalExclVat).to.equal(expectedExclVat);
      expect(vatAmount).to.equal(expectedVatAmount);
      expect(totalExclVat + vatAmount).to.equal(totalInclVat);
    });

    it('should split the VAT over the total of the period, not per cost', async () => {
      const find = sinon.stub(AppDataSource.manager, 'find')
        .resolves(Array.from({ length: 100 }, () => ({ amount: dinero({ amount: 1000 }) })));
      const findOne = sinon.stub(AppDataSource.manager, 'findOne').resolves({ percentage: 21 });

      try {
        const report = await new InactiveAdministrativeCostService()
          .getInactiveAdministrativeCostReport(new Date('2020-01-01'), new Date('2021-01-01'));

        // 100 costs of EUR 10.00. Rounding per cost would give EUR 174.00 VAT.
        expect(report.totalInclVat.getAmount()).to.equal(100000);
        expect(report.totalExclVat.getAmount()).to.equal(82645);
        expect(report.vatAmount.getAmount()).to.equal(17355);
      } finally {
        find.restore();
        findOne.restore();
      }
    });

    it('should return zero amounts when no costs exist in date range', async () => {
      const fromDate = new Date(2030, 1, 1);
      const toDate = new Date(2031, 1, 1);

      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);

      expect(report.count).to.equal(0);
      expect(report.totalInclVat.getAmount()).to.equal(0);
      expect(report.totalExclVat.getAmount()).to.equal(0);
      expect(report.vatAmount.getAmount()).to.equal(0);
      expect(report.vatPercentage).to.be.a('number');
    });

    it('should filter costs correctly by date range boundaries', async () => {
      const seededCost = ctx.inactiveAdministrativeCosts[0];
      if (!seededCost) {
        return;
      }
      const existingCost = await InactiveAdministrativeCost.findOne({
        where: { id: seededCost.id },
        relations: { transfer: true },
      });
      if (!existingCost) {
        return;
      }

      const costDate = existingCost.transfer.createdAt;

      const fromDate = new Date(costDate.getTime() - 1000);
      const toDate = new Date(costDate.getTime() + 1000);
      const report = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);

      expect(report.count).to.be.greaterThan(0);

      // The start date is inclusive and the end date is exclusive.
      const fromCost = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(costDate, toDate);
      expect(fromCost.count).to.equal(report.count);

      const tillCost = await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, costDate);
      expect(tillCost.count).to.equal(0);
    });

    it('should throw error if high VAT group is not found', async () => {
      const originalVatGroupId = ServerSettingsStore.getInstance().getSetting('highVatGroupId') as number;
      await ServerSettingsStore.getInstance().setSetting('highVatGroupId', -1);

      const fromDate = new Date(2020, 1, 1);
      const toDate = new Date(2021, 1, 1);

      try {
        await new InactiveAdministrativeCostService().getInactiveAdministrativeCostReport(fromDate, toDate);
        expect.fail('Should have thrown an error');
      } catch (error) {
        expect(error.message).to.include('High vat group not found');
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', originalVatGroupId);
      }
    });
  });

  describe('stored inactive administrative cost reports', () => {
    async function clearReports(): Promise<void> {
      await ctx.connection.query('DELETE FROM `inactive_administrative_cost_report_pdf`');
      await ctx.connection.query('DELETE FROM `inactive_administrative_cost_report`');
    }

    async function setTransferCreatedAt(transferId: number, date: Date): Promise<void> {
      await ctx.connection.query(
        'UPDATE `transfer` SET `createdAt` = ? WHERE `id` = ?',
        [toMySQLString(date), transferId],
      );
    }

    async function makeCost(at: Date, amount?: number): Promise<InactiveAdministrativeCost> {
      const expectedAmount = amount
        ?? (ServerSettingsStore.getInstance().getSetting('administrativeCostValue') as number);
      const user = await createUserInactiveFor(HANDOUT_INACTIVE_MONTHS, expectedAmount);
      const cost = await new InactiveAdministrativeCostService()
        .createInactiveAdministrativeCost({ forId: user.id }, ctx.actor);
      expect(cost.amount.getAmount()).to.equal(expectedAmount);
      await setTransferCreatedAt(cost.transfer.id, at);
      return cost;
    }

    beforeAll(async () => {
      await clearReports();
    });

    afterEach(async () => {
      await clearReports();
    });

    it('should store figures, reference, creator and audit entry without creating a transfer or changing balances', async () => {
      const fromDate = new Date('2021-03-01T00:00:00.000Z');
      const toDate = new Date('2021-04-01T00:00:00.000Z');
      const first = await makeCost(new Date('2021-03-05T12:00:00.000Z'), 300);
      await makeCost(new Date('2021-03-20T12:00:00.000Z'), 700);

      const totalInclVat = 1000;
      const expectedSplit = splitVat(totalInclVat, 21);
      const transferCount = await Transfer.count();
      const balanceBefore = await new BalanceService().getBalance(first.fromId);

      const service = new InactiveAdministrativeCostService();
      const report = await service.createInactiveAdministrativeCostReport({
        fromDate,
        toDate,
        reference: 'Q1 inactive costs',
      }, ctx.actor);

      expect(report.id).to.be.a('number');
      expect(report.fromDate.toISOString()).to.equal(fromDate.toISOString());
      expect(report.toDate.toISOString()).to.equal(toDate.toISOString());
      expect(report.reference).to.equal('Q1 inactive costs');
      expect(report.createdBy.id).to.equal(ctx.actor.id);
      expect(report.count).to.equal(2);
      expect(report.totalInclVat.getAmount()).to.equal(totalInclVat);
      expect(report.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
      expect(report.vatAmount.getAmount()).to.equal(expectedSplit.vat);
      expect(report.vatPercentage).to.equal(21);

      expect(await Transfer.count()).to.equal(transferCount);
      const balanceAfter = await new BalanceService().getBalance(first.fromId);
      expect(balanceAfter.amount).to.deep.equal(balanceBefore.amount);

      const stored = await service.getInactiveAdministrativeCostReportById(report.id);
      expect(stored).to.not.be.undefined;
      expect(stored.reference).to.equal('Q1 inactive costs');
      expect(stored.createdBy.id).to.equal(ctx.actor.id);
      expect(stored.count).to.equal(2);
      expect(stored.totalInclVat.getAmount()).to.equal(totalInclVat);
      expect(stored.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
      expect(stored.vatAmount.getAmount()).to.equal(expectedSplit.vat);
      expect(stored.vatPercentage).to.equal(21);

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_CREATE,
          entityId: String(report.id),
        },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT);
      expect(entry.actor.id).to.equal(ctx.actor.id);
    });

    it('should calculate the same figures in the preview and the stored report', async () => {
      const fromDate = new Date('2021-04-01T00:00:00.000Z');
      const toDate = new Date('2021-05-01T00:00:00.000Z');
      await makeCost(new Date('2021-04-10T12:00:00.000Z'), 250);
      await makeCost(new Date('2021-04-20T12:00:00.000Z'), 750);

      const service = new InactiveAdministrativeCostService();
      const preview = await service.getInactiveAdministrativeCostReport(fromDate, toDate);
      const stored = await service.createInactiveAdministrativeCostReport({
        fromDate,
        toDate,
        reference: 'Same period',
      }, ctx.actor);

      expect(stored.fromDate.toISOString()).to.equal(preview.fromDate.toISOString());
      expect(stored.toDate.toISOString()).to.equal(preview.toDate.toISOString());
      expect(stored.count).to.equal(preview.count);
      expect(stored.totalInclVat.toObject()).to.deep.equal(preview.totalInclVat.toObject());
      expect(stored.totalExclVat.toObject()).to.deep.equal(preview.totalExclVat.toObject());
      expect(stored.vatAmount.toObject()).to.deep.equal(preview.vatAmount.toObject());
      expect(stored.vatPercentage).to.equal(preview.vatPercentage);
    });

    it('should keep the stored VAT percentage while the preview uses the current setting', async () => {
      const fromDate = new Date('2021-05-01T00:00:00.000Z');
      const toDate = new Date('2021-06-01T00:00:00.000Z');
      await makeCost(new Date('2021-05-15T12:00:00.000Z'), 500);

      const service = new InactiveAdministrativeCostService();
      const report = await service.createInactiveAdministrativeCostReport({
        fromDate,
        toDate,
        reference: 'VAT snapshot',
      }, ctx.actor);
      const stored = await service.getInactiveAdministrativeCostReportById(report.id);
      const originalHighVatGroupId = ServerSettingsStore.getInstance().getSetting('highVatGroupId') as number;
      const lowVatGroup = await VatGroup.create({
        percentage: 9,
        deleted: false,
        hidden: false,
        name: 'Low VAT inactive report',
      }).save();

      try {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', lowVatGroup.id);

        const reloaded = await service.getInactiveAdministrativeCostReportById(report.id);
        expect(reloaded.vatPercentage).to.equal(21);
        expect(reloaded.totalInclVat.getAmount()).to.equal(stored.totalInclVat.getAmount());
        expect(reloaded.totalExclVat.getAmount()).to.equal(stored.totalExclVat.getAmount());
        expect(reloaded.vatAmount.getAmount()).to.equal(stored.vatAmount.getAmount());

        const preview = await service.getInactiveAdministrativeCostReport(fromDate, toDate);
        expect(preview.vatPercentage).to.equal(9);
        expect(preview.totalInclVat.getAmount()).to.equal(500);
        const expectedSplit = splitVat(500, 9);
        expect(preview.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
        expect(preview.vatAmount.getAmount()).to.equal(expectedSplit.vat);
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', originalHighVatGroupId);
        await VatGroup.remove(lowVatGroup);
      }
    });

    it('should reject an invalid, reversed or future period with InvalidInputError', async () => {
      const service = new InactiveAdministrativeCostService();
      const attempts = [
        {
          fromDate: new Date('not a date'),
          toDate: new Date('2021-07-01T00:00:00.000Z'),
          reference: 'Invalid',
        },
        {
          fromDate: new Date('2021-07-02T00:00:00.000Z'),
          toDate: new Date('2021-07-01T00:00:00.000Z'),
          reference: 'Reversed',
        },
        {
          fromDate: new Date('2021-07-01T00:00:00.000Z'),
          toDate: new Date('2021-07-01T00:00:00.000Z'),
          reference: 'Equal',
        },
        {
          fromDate: new Date(),
          toDate: new Date(Date.now() + 24 * 60 * 60 * 1000),
          reference: 'Future',
        },
      ];

      for (const params of attempts) {
        let error: unknown;
        try {
          await service.createInactiveAdministrativeCostReport(params, ctx.actor);
        } catch (e) {
          error = e;
        }
        expect(error).to.be.instanceOf(InvalidInputError);
      }
      expect(await InactiveAdministrativeCostReport.count()).to.equal(0);
    });

    it('should reject an overlapping report and allow an adjacent period', async () => {
      const fromDate = new Date('2021-06-01T00:00:00.000Z');
      const toDate = new Date('2021-07-01T00:00:00.000Z');
      const service = new InactiveAdministrativeCostService();
      const first = await service.createInactiveAdministrativeCostReport({
        fromDate,
        toDate,
        reference: 'First',
      }, ctx.actor);

      for (const params of [
        {
          fromDate: new Date('2021-06-15T00:00:00.000Z'),
          toDate: new Date('2021-07-15T00:00:00.000Z'),
          reference: 'Overlap end',
        },
        {
          fromDate: new Date('2021-06-10T00:00:00.000Z'),
          toDate: new Date('2021-06-20T00:00:00.000Z'),
          reference: 'Contained',
        },
        {
          fromDate: new Date('2021-05-15T00:00:00.000Z'),
          toDate: new Date('2021-07-15T00:00:00.000Z'),
          reference: 'Containing',
        },
      ]) {
        let error: unknown;
        try {
          await service.createInactiveAdministrativeCostReport(params, ctx.actor);
        } catch (e) {
          error = e;
        }
        expect(error).to.be.instanceOf(ConflictError);
      }

      const adjacent = await service.createInactiveAdministrativeCostReport({
        fromDate: toDate,
        toDate: new Date('2021-08-01T00:00:00.000Z'),
        reference: 'Adjacent',
      }, ctx.actor);
      expect(adjacent.id).to.not.equal(first.id);
      expect(await InactiveAdministrativeCostReport.count()).to.equal(2);
    });

    it('should store only one of two concurrent overlapping reports', async () => {
      const service = new InactiveAdministrativeCostService();
      const results = await Promise.allSettled([
        service.createInactiveAdministrativeCostReport({
          fromDate: new Date('2021-08-01T00:00:00.000Z'),
          toDate: new Date('2021-09-01T00:00:00.000Z'),
          reference: 'Race A',
        }, ctx.actor),
        service.createInactiveAdministrativeCostReport({
          fromDate: new Date('2021-08-15T00:00:00.000Z'),
          toDate: new Date('2021-09-15T00:00:00.000Z'),
          reference: 'Race B',
        }, ctx.actor),
      ]);

      const fulfilled = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');
      expect(fulfilled).to.have.lengthOf(1);
      expect(rejected).to.have.lengthOf(1);
      if (rejected[0].status === 'rejected') {
        expect(rejected[0].reason).to.be.instanceOf(ConflictError);
      }
      expect(await InactiveAdministrativeCostReport.count()).to.equal(1);
    });

    it('should never leave a reported cost deleted when creating a report races deleting the cost', async () => {
      const cost = await makeCost(new Date('2021-09-15T12:00:00.000Z'));
      const service = new InactiveAdministrativeCostService();
      const results = await Promise.allSettled([
        service.createInactiveAdministrativeCostReport({
          fromDate: new Date('2021-09-01T00:00:00.000Z'),
          toDate: new Date('2021-10-01T00:00:00.000Z'),
          reference: 'Race delete',
        }, ctx.actor),
        service.deleteInactiveAdministrativeCost(cost.id, ctx.actor),
      ]);

      const [reportResult, deleteResult] = results;
      if (reportResult.status !== 'fulfilled') throw reportResult.reason;
      const report = reportResult.value;
      const dbCost = await InactiveAdministrativeCost.findOne({ where: { id: cost.id } });

      if (deleteResult.status === 'fulfilled') {
        expect(dbCost).to.be.null;
        expect(report.count).to.equal(0);
      } else {
        expect(deleteResult.reason).to.be.instanceOf(ConflictError);
        expect(dbCost).to.not.be.null;
        expect(report.count).to.equal(1);
      }
    });

    describe('while a charge is not committed yet', () => {
      // Creates a report while the transaction that charges a user inside its period is still open.
      async function reportDuringCharge(
        month: string,
        charge: (service: InactiveAdministrativeCostService, userId: number) => Promise<InactiveAdministrativeCost>,
      ) {
        const user = await createChargeableUser(500);
        let reportPromise: Promise<InactiveAdministrativeCostReport>;
        const cost = await runInSerialTransaction(undefined, async (manager) => {
          const created = await charge(new InactiveAdministrativeCostService(manager), user.id);
          await manager.query(
            'UPDATE `transfer` SET `createdAt` = ? WHERE `id` = ?',
            [toMySQLString(new Date(`${month}-15T12:00:00.000Z`)), created.transfer.id],
          );
          reportPromise = new InactiveAdministrativeCostService().createInactiveAdministrativeCostReport({
            fromDate: new Date(`${month}-01T00:00:00.000Z`),
            toDate: new Date(`${month}-28T00:00:00.000Z`),
            reference: 'During a charge',
          }, ctx.actor);
          // Gives the report time to finish, which it must not do before this transaction does.
          await delay(300);
          return created;
        });
        const report = await reportPromise;
        expect(report.count).to.equal(1);
        expect(report.totalInclVat.getAmount()).to.equal(cost.amount.getAmount());
      }

      it('should wait for a single charge and include it', async () => {
        await reportDuringCharge('2022-05', (service, forId) => service.createInactiveAdministrativeCost({ forId }, ctx.actor));
      });

      it('should wait for a handout and include it', async () => {
        // The handout mails after its own commit, which here is still inside the open transaction.
        sandbox.stub(Notifier.getInstance(), 'notify').resolves();
        await reportDuringCharge('2022-06', async (service, userId) => {
          const costs = await service.handOutInactiveAdministrativeCost({ userIds: [userId] }, ctx.actor);
          expect(costs).to.have.lengthOf(1);
          return costs[0];
        });
      });
    });

    it('should cancel a report, keep its figures in the audit log and free its costs and period', async () => {
      const period = {
        fromDate: new Date('2022-07-01T00:00:00.000Z'),
        toDate: new Date('2022-08-01T00:00:00.000Z'),
      };
      const cost = await makeCost(new Date('2022-07-15T12:00:00.000Z'), 400);
      const service = new InactiveAdministrativeCostService();
      const wrong = await service.createInactiveAdministrativeCostReport({ ...period, reference: 'Wrong' }, ctx.actor);

      expect(wrong.cancelledAt).to.be.null;
      const [reported] = await service.getInactiveAdministrativeCosts({ inactiveAdministrativeCostId: cost.id });
      expect(reported.reported).to.be.true;

      const cancelled = await service.deleteInactiveAdministrativeCostReport(wrong.id, ctx.actor);
      expect(cancelled.cancelledAt).to.be.instanceOf(Date);
      expect(cancelled.version).to.be.greaterThan(wrong.version);
      expect(cancelled.createdBy.id).to.equal(ctx.actor.id);

      const stored = await service.getInactiveAdministrativeCostReportById(wrong.id);
      expect(stored.cancelledAt.getTime()).to.equal(cancelled.cancelledAt.getTime());
      expect(stored.version).to.equal(cancelled.version);
      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_DELETE,
          entityId: String(wrong.id),
        },
        order: { id: 'DESC' },
      });
      expect(entry.entityType).to.equal(AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT);
      expect(entry.actor.id).to.equal(ctx.actor.id);
      expect(entry.changes).to.deep.equal({
        fromDate: period.fromDate.toISOString(),
        toDate: period.toDate.toISOString(),
        reference: 'Wrong',
        count: 1,
        totalInclVat: wrong.totalInclVat.toObject(),
        totalExclVat: wrong.totalExclVat.toObject(),
        vatAmount: wrong.vatAmount.toObject(),
        vatPercentage: 21,
      });

      const [freed] = await service.getInactiveAdministrativeCosts({ inactiveAdministrativeCostId: cost.id });
      expect(freed.reported).to.be.false;
      const right = await service.createInactiveAdministrativeCostReport({ ...period, reference: 'Right' }, ctx.actor);
      expect(right.count).to.equal(1);
      expect(right.id).to.be.greaterThan(wrong.id);

      await service.deleteInactiveAdministrativeCostReport(right.id, ctx.actor);
      await service.deleteInactiveAdministrativeCost(cost.id, ctx.actor);
      expect(await InactiveAdministrativeCost.findOne({ where: { id: cost.id } })).to.be.null;
    });

    describe('changing and cancelling a stored report', () => {
      const period = {
        fromDate: new Date('2020-05-01T00:00:00.000Z'),
        toDate: new Date('2020-06-01T00:00:00.000Z'),
      };
      let service: InactiveAdministrativeCostService;
      let pdfService: InactiveAdministrativeCostReportPdfService;
      let htmls: string[];

      beforeEach(() => {
        service = new InactiveAdministrativeCostService();
        pdfService = new InactiveAdministrativeCostReportPdfService();
        fs.mkdirSync(INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF_LOCATION, { recursive: true });
        htmls = [];
        // Every compiled PDF has its own bytes, so a test sees which version it reads.
        sandbox.stub(PdfCompiler, 'compile').callsFake(async (html: string): Promise<Buffer> => {
          htmls.push(html);
          return Buffer.from(`PDF version ${htmls.length}`);
        });
      });

      afterEach(async () => {
        for (const pdf of await InactiveAdministrativeCostReportPdf.find()) {
          fs.rmSync(pdf.location, { force: true });
        }
      });

      async function storeReport(reference: string): Promise<InactiveAdministrativeCostReport> {
        const report = await service.createInactiveAdministrativeCostReport({ ...period, reference }, ctx.actor);
        await pdfService.storeIssued(report);
        return report;
      }

      function countEntries(action: AuditAction, id: number): Promise<number> {
        return AuditLogEntry.count({ where: { action, entityId: String(id) } });
      }

      it('should add a PDF version and audit entry when the reference changes, and keep the figures and first PDF', async () => {
        const cost = await makeCost(new Date('2020-05-15T12:00:00.000Z'), 400);
        const report = await storeReport('Original');
        expect(report.count).to.equal(1);
        const [firstPdf] = await pdfService.getVersions(report.id);

        const updated = await service.updateInactiveAdministrativeCostReport(report.id, { reference: 'Edited' }, ctx.actor);
        await pdfService.storeIssued(updated);

        expect(updated.reference).to.equal('Edited');
        expect(updated.createdBy.id).to.equal(ctx.actor.id);
        expect(updated.version).to.be.greaterThan(report.version);
        const figures = (r: InactiveAdministrativeCostReport) => ({
          fromDate: r.fromDate.getTime(),
          toDate: r.toDate.getTime(),
          count: r.count,
          totalInclVat: r.totalInclVat.toObject(),
          totalExclVat: r.totalExclVat.toObject(),
          vatAmount: r.vatAmount.toObject(),
          vatPercentage: r.vatPercentage,
          cancelledAt: r.cancelledAt,
        });
        expect(figures(updated)).to.deep.equal(figures(report));

        const versions = await pdfService.getVersions(report.id);
        expect(versions).to.have.lengthOf(2);
        const [newer, older] = versions;
        expect(older.id).to.equal(firstPdf.id);
        expect(older.location).to.equal(firstPdf.location);
        expect(older.documentVersion).to.equal(firstPdf.documentVersion);
        expect(newer.documentVersion).to.equal(updated.version);
        expect((await pdfService.readVersion(older)).toString()).to.equal('PDF version 1');
        expect((await pdfService.readVersion(newer)).toString()).to.equal('PDF version 2');

        const entry = await AuditLogEntry.findOneOrFail({
          where: {
            action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_UPDATE,
            entityId: String(report.id),
          },
        });
        expect(entry.entityType).to.equal(AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT);
        expect(entry.actor.id).to.equal(ctx.actor.id);
        expect(entry.changes).to.deep.equal({ reference: { before: 'Original', after: 'Edited' } });

        // The edited report still covers its costs.
        await expect(service.deleteInactiveAdministrativeCost(cost.id, ctx.actor)).to.be.rejectedWith(ConflictError);
      });

      it('should write nothing when the reference is unchanged', async () => {
        const report = await storeReport('Same');

        const updated = await service.updateInactiveAdministrativeCostReport(report.id, { reference: 'Same' }, ctx.actor);
        await pdfService.storeIssued(updated);

        expect(updated.version).to.equal(report.version);
        expect(updated.createdBy.id).to.equal(ctx.actor.id);
        expect(await pdfService.getVersions(report.id)).to.have.lengthOf(1);
        expect(htmls).to.have.lengthOf(1);
        expect(await countEntries(AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_UPDATE, report.id)).to.equal(0);
      });

      it('should keep the PDFs of a cancelled report and add a CANCELLED version', async () => {
        const report = await storeReport('Cancel me');
        const [firstPdf] = await pdfService.getVersions(report.id);

        await pdfService.storeIssued(await service.deleteInactiveAdministrativeCostReport(report.id, ctx.actor));

        const versions = await pdfService.getVersions(report.id);
        expect(versions).to.have.lengthOf(2);
        expect(versions[1].id).to.equal(firstPdf.id);
        expect((await pdfService.readVersion(versions[1])).toString()).to.equal('PDF version 1');
        expect((await pdfService.readVersion(versions[0])).toString()).to.equal('PDF version 2');
        expect(htmls[0]).to.not.include('class="watermark"');
        expect(htmls[1]).to.include('>CANCELLED<');
      });

      it('should return undefined for an unknown report', async () => {
        expect(await service.updateInactiveAdministrativeCostReport(9999999, { reference: 'Missing' }, ctx.actor)).to.be.undefined;
        expect(await service.deleteInactiveAdministrativeCostReport(9999999, ctx.actor)).to.be.undefined;
      });

      it('should refuse to change or cancel a cancelled report', async () => {
        const report = await storeReport('Final');
        const cancelled = await service.deleteInactiveAdministrativeCostReport(report.id, ctx.actor);

        // The same reference conflicts too: a cancelled report is final.
        for (const reference of ['Changed', 'Final']) {
          await expect(service.updateInactiveAdministrativeCostReport(report.id, { reference }, ctx.actor))
            .to.be.rejectedWith(ConflictError);
        }
        await expect(service.deleteInactiveAdministrativeCostReport(report.id, ctx.actor)).to.be.rejectedWith(ConflictError);

        const stored = await service.getInactiveAdministrativeCostReportById(report.id);
        expect(stored.reference).to.equal('Final');
        expect(stored.cancelledAt.getTime()).to.equal(cancelled.cancelledAt.getTime());
        expect(stored.version).to.equal(cancelled.version);
      });

      it('should roll back a change or cancel when the audit entry cannot be written', async () => {
        const report = await storeReport('Before failure');
        const [pdf] = await pdfService.getVersions(report.id);
        sandbox.stub(AuditService.prototype, 'log').rejects(new Error('audit insert failed'));

        await expect(service.updateInactiveAdministrativeCostReport(report.id, { reference: 'After failure' }, ctx.actor))
          .to.be.rejectedWith('audit insert failed');
        await expect(service.deleteInactiveAdministrativeCostReport(report.id, ctx.actor))
          .to.be.rejectedWith('audit insert failed');

        const stored = await service.getInactiveAdministrativeCostReportById(report.id);
        expect(stored.reference).to.equal('Before failure');
        expect(stored.cancelledAt).to.be.null;
        expect(stored.version).to.equal(report.version);
        expect((await pdfService.getVersions(report.id)).map(({ id }) => id)).to.deep.equal([pdf.id]);
        expect(fs.existsSync(pdf.location)).to.be.true;
      });

      it('should cancel a report once when two cancels run at the same time', async () => {
        const report = await storeReport('Concurrent cancel');

        const results = await Promise.allSettled([
          service.deleteInactiveAdministrativeCostReport(report.id, ctx.actor),
          service.deleteInactiveAdministrativeCostReport(report.id, ctx.actor),
        ]);

        expect(results.filter((result) => result.status === 'fulfilled')).to.have.lengthOf(1);
        const rejected = results.filter((result) => result.status === 'rejected');
        expect(rejected).to.have.lengthOf(1);
        expect(rejected[0].reason).to.be.instanceOf(ConflictError);
        expect(await countEntries(AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_DELETE, report.id)).to.equal(1);
      });
    });

    it('should refuse to store a report when the high VAT group is not set', async () => {
      const settings = ServerSettingsStore.getInstance();
      const vatGroupId = settings.getSetting('highVatGroupId') as number;
      await settings.setSetting('highVatGroupId', -1);
      let error: unknown;
      try {
        await new InactiveAdministrativeCostService().createInactiveAdministrativeCostReport({
          fromDate: new Date('2022-09-01T00:00:00.000Z'),
          toDate: new Date('2022-10-01T00:00:00.000Z'),
          reference: 'No VAT group',
        }, ctx.actor);
      } catch (e) {
        error = e;
      } finally {
        await settings.setSetting('highVatGroupId', vatGroupId);
      }
      expect(error).to.be.instanceOf(HighVatGroupNotConfiguredError);
      expect(await InactiveAdministrativeCostReport.count()).to.equal(0);
    });

    it('should reject deleting a reported cost but still delete an unreported cost', async () => {
      const fromDate = new Date('2021-10-01T00:00:00.000Z');
      const toDate = new Date('2021-11-01T00:00:00.000Z');
      const covered = await makeCost(new Date('2021-10-15T12:00:00.000Z'), 400);
      const uncovered = await makeCost(new Date('2021-11-15T12:00:00.000Z'), 600);
      const service = new InactiveAdministrativeCostService();
      await service.createInactiveAdministrativeCostReport({
        fromDate,
        toDate,
        reference: 'Covered period',
      }, ctx.actor);

      let deleteError: unknown;
      try {
        await service.deleteInactiveAdministrativeCost(covered.id, ctx.actor);
      } catch (e) {
        deleteError = e;
      }
      expect(deleteError).to.be.instanceOf(ConflictError);
      expect(await InactiveAdministrativeCost.findOne({ where: { id: covered.id } })).to.not.be.null;
      expect(await Transfer.findOne({ where: { id: covered.transfer.id } })).to.not.be.null;

      await service.deleteInactiveAdministrativeCost(uncovered.id, ctx.actor);
      expect(await InactiveAdministrativeCost.findOne({ where: { id: uncovered.id } })).to.be.null;
      expect(await Transfer.findOne({ where: { id: uncovered.transfer.id } })).to.be.null;
    });

    it('should include the start transfer date and exclude the end transfer date', async () => {
      const fromDate = new Date('2021-12-01T00:00:00.000Z');
      const toDate = new Date('2022-01-01T00:00:00.000Z');
      await makeCost(new Date('2021-11-30T23:59:59.999Z'), 100);
      await makeCost(new Date('2021-12-01T00:00:00.000Z'), 200);
      await makeCost(new Date('2021-12-15T12:00:00.000Z'), 300);
      await makeCost(new Date('2021-12-31T23:59:59.999Z'), 400);
      await makeCost(new Date('2022-01-01T00:00:00.000Z'), 500);

      const service = new InactiveAdministrativeCostService();
      const preview = await service.getInactiveAdministrativeCostReport(fromDate, toDate);
      expect(preview.count).to.equal(3);
      expect(preview.totalInclVat.getAmount()).to.equal(900);

      const stored = await service.createInactiveAdministrativeCostReport({
        fromDate,
        toDate,
        reference: 'Boundaries',
      }, ctx.actor);
      expect(stored.count).to.equal(3);
      expect(stored.totalInclVat.getAmount()).to.equal(900);
      const expectedSplit = splitVat(900, 21);
      expect(stored.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
      expect(stored.vatAmount.getAmount()).to.equal(expectedSplit.vat);
    });

    it('should list stored reports newest first, paginate, and load the creator by id', async () => {
      const service = new InactiveAdministrativeCostService();
      const first = await service.createInactiveAdministrativeCostReport({
        fromDate: new Date('2022-01-01T00:00:00.000Z'),
        toDate: new Date('2022-02-01T00:00:00.000Z'),
        reference: 'Older',
      }, ctx.actor);
      const second = await service.createInactiveAdministrativeCostReport({
        fromDate: new Date('2022-02-01T00:00:00.000Z'),
        toDate: new Date('2022-03-01T00:00:00.000Z'),
        reference: 'Newer',
      }, ctx.actor);

      await ctx.connection.query(
        'UPDATE `inactive_administrative_cost_report` SET `createdAt` = ? WHERE `id` = ?',
        [toMySQLString(new Date('2022-03-02T00:00:00.000Z')), first.id],
      );
      await ctx.connection.query(
        'UPDATE `inactive_administrative_cost_report` SET `createdAt` = ? WHERE `id` = ?',
        [toMySQLString(new Date('2022-03-03T00:00:00.000Z')), second.id],
      );

      const [reports, count] = await service.getInactiveAdministrativeCostReports();
      expect(count).to.equal(2);
      expect(reports.map((report) => report.id)).to.deep.equal([second.id, first.id]);
      expect(reports.every((report) => report.createdBy.id === ctx.actor.id)).to.be.true;

      const [page, pageCount] = await service.getInactiveAdministrativeCostReports({ take: 1, skip: 1 });
      expect(pageCount).to.equal(2);
      expect(page).to.have.lengthOf(1);
      expect(page[0].id).to.equal(first.id);
      expect(page[0].createdBy.id).to.equal(ctx.actor.id);

      const stored = await service.getInactiveAdministrativeCostReportById(first.id);
      expect(stored.reference).to.equal('Older');
      expect(stored.createdBy.id).to.equal(ctx.actor.id);
      expect(await service.getInactiveAdministrativeCostReportById(9999999)).to.be.undefined;
    });

    it('should expose whether each cost is reported through the list and single cost APIs', async () => {
      const covered = await makeCost(new Date('2022-03-15T12:00:00.000Z'), 500);
      const uncovered = await makeCost(new Date('2022-04-15T12:00:00.000Z'), 500);
      const service = new InactiveAdministrativeCostService();

      expect(covered.reported).to.be.false;
      const [beforeCovered] = await service.getInactiveAdministrativeCosts({
        inactiveAdministrativeCostId: covered.id,
      });
      expect(beforeCovered.reported).to.be.false;
      expect(InactiveAdministrativeCostService.asBaseInactiveAdministrativeCostResponse(beforeCovered).reported)
        .to.be.false;
      expect(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(beforeCovered).reported)
        .to.be.false;

      await service.createInactiveAdministrativeCostReport({
        fromDate: new Date('2022-03-01T00:00:00.000Z'),
        toDate: new Date('2022-04-01T00:00:00.000Z'),
        reference: 'Reported flags',
      }, ctx.actor);

      const [afterCovered] = await service.getInactiveAdministrativeCosts({
        inactiveAdministrativeCostId: covered.id,
      });
      expect(afterCovered.reported).to.be.true;
      expect(InactiveAdministrativeCostService.asBaseInactiveAdministrativeCostResponse(afterCovered).reported)
        .to.be.true;
      expect(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(afterCovered).reported)
        .to.be.true;

      const [afterUncovered] = await service.getInactiveAdministrativeCosts({
        inactiveAdministrativeCostId: uncovered.id,
      });
      expect(afterUncovered.reported).to.be.false;
      expect(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(afterUncovered).reported)
        .to.be.false;

      const [page] = await service.getPaginatedInactiveAdministrativeCosts({
        inactiveAdministrativeCostId: covered.id,
      }, { take: 10, skip: 0 });
      expect(page).to.have.lengthOf(1);
      expect(page[0].reported).to.be.true;
      expect(InactiveAdministrativeCostService.asInactiveAdministrativeCostResponse(page[0]).reported)
        .to.be.true;

      const [uncoveredPage] = await service.getPaginatedInactiveAdministrativeCosts({
        inactiveAdministrativeCostId: uncovered.id,
      }, { take: 10, skip: 0 });
      expect(uncoveredPage).to.have.lengthOf(1);
      expect(uncoveredPage[0].reported).to.be.false;
    });
  });
});
