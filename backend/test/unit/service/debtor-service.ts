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

import { DataSource } from 'typeorm';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import { toMySQLString } from '../../../src/helpers/timestamps';
import Transaction from '../../../src/entity/transactions/transaction';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import Transfer from '../../../src/entity/transactions/transfer';
import DebtorService, { WaiveFinesParams } from '../../../src/service/debtor-service';
import { expect } from 'chai';
import { addTransfer } from '../../helpers/transaction-helpers';
import BalanceService from '../../../src/service/balance-service';
import Fine from '../../../src/entity/fine/fine';
import { parseFineDescriptionBalance } from '../../../src/migrations/1797900000000-fine-reference-balance';
import UserFineGroup from '../../../src/entity/fine/userFineGroup';
import { calculateBalance, calculateFine } from '../../helpers/balance';
import FineHandoutEvent from '../../../src/entity/fine/fineHandoutEvent';
import sinon, { SinonSandbox, SinonSpy } from 'sinon';
import Mailer from '../../../src/mailer';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import dinero from 'dinero.js';
import TransferService from '../../../src/service/transfer-service';
import { FineSeeder, TransactionSeeder, TransferSeeder, UserSeeder } from '../../seed';
import { rootStubs } from '../../root-hooks';
import Notifier from '../../../src/notifications';
import { NotificationTypes } from '../../../src/notifications/notification-types';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import VatGroup from '../../../src/entity/vat-group';
import FineReport from '../../../src/entity/report/fine-report';
import { splitVat } from '../../../src/helpers/vat';
import {
  ConflictError,
  HighVatGroupNotConfiguredError,
  InvalidInputError,
  ReportedWaiverError,
} from '../../../src/errors';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import FineReportPdfService from '../../../src/service/pdf/fine-report-pdf-service';
import FineReportPdf from '../../../src/entity/file/fine-report-pdf';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { FINE_REPORT_PDF_LOCATION } from '../../../src/files/storage';
import Config from '../../../src/config';
import fs from 'fs';

describe('DebtorService', (): void => {
  let ctx: {
    connection: DataSource,
    users: User[],
    transactions: Transaction[],
    subTransactions: SubTransaction[],
    transfers: Transfer[],
    transfersInclFines: Transfer[],
    fines: Fine[],
    userFineGroups: UserFineGroup[],
    actor: User,
    waiveFinesParams: WaiveFinesParams,
    highVatGroup: VatGroup,
  };

  let sandbox: SinonSandbox;
  let sendNotifyFake: SinonSpy;

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { transactions } = await new TransactionSeeder().seed(users, undefined, new Date('2020-02-12'), new Date('2021-11-30'), 10);
    const transfers = await new TransferSeeder().seed(users, new Date('2020-02-12'), new Date('2021-11-30'));
    const subTransactions: SubTransaction[] = Array.prototype.concat(...transactions
      .map((t) => t.subTransactions));
    const {
      fines,
      fineTransfers,
      userFineGroups,
      users: usersWithFines,
    } = await new FineSeeder().seed(users, transactions, transfers, true);

    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();
    const highVatGroup = await VatGroup.create({
      percentage: 21,
      deleted: false,
      hidden: false,
      name: 'High VAT',
    }).save();
    await ServerSettingsStore.getInstance().setSetting('highVatGroupId', highVatGroup.id);

    ctx = {
      connection,
      users: usersWithFines,
      transactions,
      subTransactions,
      transfers,
      transfersInclFines: transfers.concat(fineTransfers),
      fines,
      userFineGroups,
      actor: usersWithFines[0],
      waiveFinesParams: {
        amount: { amount: 100, currency: 'EUR', precision: 2 },
      },
      highVatGroup,
    };
  });

  beforeEach(() => {
    rootStubs?.mail.restore();

    // Reset the mailer, because it was created with an old, expired stub
    Mailer.reset();

    sandbox = sinon.createSandbox();
    sendNotifyFake = sandbox.spy();
    sandbox.stub(Notifier, 'getInstance').returns({
      notify: sendNotifyFake,
    } as any);
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe('calculateFinesOnDate', () => {
    it('should return everyone who should get fined', async () => {
      const now = new Date();
      const calculatedFines = await new DebtorService().calculateFinesOnDate({
        referenceDates: [now],
      });
      const usersToFine = ctx.users
        .map((u) => calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines))
        .filter((b) => b.amount.getAmount() <= -500);
      expect(calculatedFines.length).to.equal(usersToFine.length);

      calculatedFines.forEach((f) => {
        const u = usersToFine.find((b) => b.user.id === f.id);
        expect(u).to.not.be.undefined;
        expect(f.fineAmount.amount).to.equal(calculateFine(u.amount.getAmount()));
        expect(f.balances.length).to.equal(1);
        expect(f.balances[0].date).to.equal(now.toISOString());
        expect(f.balances[0].amount.amount).to.equal(u.amount.getAmount());
      });
    });

    it('should only return users from given userTypes', async () => {
      const userTypes = [UserType.LOCAL_USER, UserType.INVOICE];
      const calculatedFines = await new DebtorService().calculateFinesOnDate({
        userTypes,
        referenceDates: [new Date()],
      });
      const usersToFine = ctx.users
        .filter((u) => userTypes.includes(u.type))
        .map((u) => calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines))
        .filter((b) => b.amount.getAmount() <= -500);
      expect(calculatedFines.length).to.equal(usersToFine.length);

      calculatedFines.forEach((f) => {
        const u = usersToFine.find((b) => b.user.id === f.id);
        expect(u).to.not.be.undefined;
        expect(userTypes).to.include(u.user.type);
        expect(f.fineAmount.amount).to.equal(calculateFine(u.amount.getAmount()));
      });
    });

    it('should only return users that have more than 5 euros debt now and on reference date', async () => {
      const referenceDates = [new Date('2021-02-12'), new Date()];
      const calculatedFines = await new DebtorService().calculateFinesOnDate({
        referenceDates,
      });
      const usersToFine = ctx.users
        .map((u) => calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines, referenceDates[0]))
        .filter((b) => b.amount.getAmount() <= -500)
        .filter((b) => calculateBalance(b.user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines, referenceDates[1]).amount.getAmount() <= -500);
      expect(calculatedFines.length).to.equal(usersToFine.length);

      calculatedFines.forEach((f) => {
        const u = usersToFine.find((b) => b.user.id === f.id);
        expect(u).to.not.be.undefined;
        expect(f.fineAmount.amount).to.equal(calculateFine(u.amount.getAmount()));
        expect(f.balances.length).to.equal(referenceDates.length);

        const [firstBalance, ...balances] = f.balances;
        expect(firstBalance.amount.amount).to.equal(u.amount.getAmount());
        expect(firstBalance.date).to.equal(referenceDates[0].toISOString());
        balances.forEach((b, index) => {
          const actualBalance = calculateBalance(u.user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines, new Date(b.date));
          expect(b.amount.amount).to.equal(actualBalance.amount.getAmount());
          expect(b.date).to.equal(referenceDates[index + 1].toISOString());
        });

      });
    });
    it('should return 1 euro fine with a balance of exactly -5 euros', async () => {
      let newUser = Object.assign(new User(), {
        firstName: 'TestUser',
        type: UserType.LOCAL_USER,
        ofAge: true,
        active: true,
        tosRequired: true,
      });
      newUser = await newUser.save();
      const { transfer } = await addTransfer(newUser, ctx.users, false, undefined, 500);

      const balance = await new BalanceService().getBalance(newUser.id);
      expect(balance.amount.amount).to.equal(-500);

      const fines = await new DebtorService().calculateFinesOnDate({
        referenceDates: [new Date()],
      });
      const fineForUser = fines.find((f) => f.id === newUser.id);
      expect(fineForUser).to.not.be.undefined;
      expect(fineForUser.fineAmount.amount).to.equal(100);

      await Transfer.remove(transfer);
      await User.remove(newUser);
    });
  });

  describe('sendFineWarnings', () => {
    it('should notify all given users', async () => {
      const users = ctx.users.slice(8);
      const usersWithDebt = users.filter((u) => calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines).amount.getAmount() <= -500);
      const userIds = usersWithDebt.map((u) => u.id);

      await new DebtorService().sendFineWarnings({ referenceDate: new Date(), userIds });

      expect(sendNotifyFake.callCount).to.equal(usersWithDebt.length);
    });
    it('should notify all given users based on reference date', async () => {
      const referenceDate = new Date('2021-01-01');
      const users = ctx.users.slice(8);
      const usersWithDebt = users.filter((u) =>
        calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfers, referenceDate).amount.getAmount() <= -500
        && calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfers).amount.getAmount() <= -500);
      const userIds = usersWithDebt.map((u) => u.id);
      expect(userIds.length).to.be.at.least(0);

      await new DebtorService().sendFineWarnings({ referenceDate, userIds });

      expect(sendNotifyFake.callCount).to.equal(usersWithDebt.length);
    });
  });

  describe('sendDebtNotifications', () => {
    it('should only remind given users that are in debt', async () => {
      const balances = ctx.users
        .map((u) => calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines));
      const debtors = balances.filter((b) => b.amount.getAmount() < 0);
      const nonDebtors = balances.filter((b) => b.amount.getAmount() >= 0);
      expect(debtors.length).to.be.at.least(1);
      expect(nonDebtors.length).to.be.at.least(1);

      const userIds = [...debtors, ...nonDebtors].map((b) => b.user.id);
      await new DebtorService().sendDebtNotifications({ userIds });

      expect(sendNotifyFake.callCount).to.equal(debtors.length);
      const notifiedIds = sendNotifyFake.getCalls().map((c) => c.args[0].userId);
      expect(notifiedIds).to.have.members(debtors.map((b) => b.user.id));
      sendNotifyFake.getCalls().forEach((c) => {
        expect(c.args[0].type).to.equal(NotificationTypes.UserDebtReminder);
        const debtor = debtors.find((b) => b.user.id === c.args[0].userId);
        expect(c.args[0].params.balance.getAmount()).to.equal(debtor.amount.getAmount());
      });
    });
    it('should not notify anyone if no user ids are given', async () => {
      await new DebtorService().sendDebtNotifications({ userIds: [] });
      expect(sendNotifyFake.callCount).to.equal(0);
    });
  });

  describe('deleteFine', () => {
    it('should correctly delete a single fine', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length === 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      let dbUserFineGroup = await UserFineGroup.findOne({ where: { id: userFineGroup.id }, relations: {
        fines: {
          transfer: true,
        },
      } });
      expect(dbUserFineGroup).to.not.be.null;
      expect(dbUserFineGroup.fines.length).to.equal(1);

      const fine = dbUserFineGroup.fines[0];
      expect(await new DebtorService().deleteFine(fine.id, ctx.actor)).to.not.throw;

      const dbFine = await Fine.findOne({ where: { id: fine.id } });
      expect(dbFine).to.be.null;
      const dbTransfer = await Transfer.findOne({ where: { id: fine.transfer.id } });
      expect(dbTransfer).to.be.null;
      dbUserFineGroup = await UserFineGroup.findOne({ where: { id: userFineGroup.id } });
      expect(dbUserFineGroup).to.be.null;

      // Remove the deleted group from the shared context so later tests do not see it.
      ctx.userFineGroups.splice(userFineGroupIndex, 1);
      ctx.fines = ctx.fines.filter((f) => f.id !== fine.id);
      ctx.transfersInclFines = ctx.transfersInclFines.filter((t) => t.id !== fine.transfer.id);
    });
    it('should correctly delete a single fine in a larger fineUserGroup', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      let dbUserFineGroup = await UserFineGroup.findOne({ where: { id: userFineGroup.id }, relations: {
        fines: {
          transfer: true,
        },
      } });
      expect(dbUserFineGroup).to.not.be.null;
      expect(dbUserFineGroup.fines.length).to.be.greaterThan(1);

      const fine = dbUserFineGroup.fines[0];
      expect(await new DebtorService().deleteFine(fine.id, ctx.actor)).to.not.throw;

      const dbFine = await Fine.findOne({ where: { id: fine.id } });
      expect(dbFine).to.be.null;
      const dbTransfer = await Transfer.findOne({ where: { id: fine.transfer.id } });
      expect(dbTransfer).to.be.null;
      dbUserFineGroup = await UserFineGroup.findOne({ where: { id: userFineGroup.id } });
      expect(dbUserFineGroup).to.not.be.null;

      // Remove the deleted fine from its group in the shared context so later tests do not see it.
      ctx.userFineGroups[userFineGroupIndex].fines.splice(0, 1);
      ctx.fines = ctx.fines.filter((f) => f.id !== fine.id);
      ctx.transfersInclFines = ctx.transfersInclFines.filter((t) => t.id !== fine.transfer.id);
    });

    /**
     * Tops up a user to a balance of -1 cent and checks that deleteFine clears currentFines.
     * @param deleteFine - deletes the fine with the given id.
     */
    async function expectCurrentFinesClearedAfterTopUp(deleteFine: (id: number) => Promise<unknown>) {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1 && calculateBalance(g.user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines).amount.getAmount() < 0);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      let dbUserFineGroup = await UserFineGroup.findOne({ where: { id: userFineGroup.id }, relations: {
        fines: {
          transfer: true,
        },
      } });
      expect(dbUserFineGroup).to.not.be.null;
      expect(dbUserFineGroup.fines.length).to.be.greaterThan(1);
      const fine = dbUserFineGroup.fines[0];
      expect(fine.amount.getAmount()).to.be.greaterThan(0);

      const balance = calculateBalance(userFineGroup.user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines);
      expect(balance.amount.getAmount()).to.be.lessThan(0);
      const toTopUp = balance.amount.multiply(-1).subtract(dinero({ amount: 1 }));
      const transfer = await new TransferService().createTransfer({
        amount: toTopUp.toObject(),
        toId: userFineGroup.userId,
        description: 'Fake top up to barely negative balance',
        fromId: -1,
      });
      ctx.transfers.push(transfer);
      ctx.transfersInclFines.push(transfer);
      const newBalance = calculateBalance(userFineGroup.user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines);
      expect(newBalance.amount.getAmount()).to.equal(-1);

      let dbUser = await User.findOne({ where: { id: userFineGroup.userId }, relations: { currentFines: true } });
      expect(dbUser.currentFines).to.not.be.null;
      let dbBalance = await new BalanceService().getBalance(userFineGroup.userId);
      expect(dbBalance.amount.amount).to.be.lessThan(0);
      expect(dbBalance.fine).to.not.be.undefined;
      expect(dbBalance.fineSince).to.not.be.undefined;

      // Warm the balance cache, as the nightly cron does, so deleting the fine must clear it.
      await new BalanceService().updateBalances({ ids: [userFineGroup.userId] });

      await deleteFine(fine.id);

      const dbFine = await Fine.findOne({ where: { id: fine.id } });
      expect(dbFine).to.be.null;
      const dbTransfer = await Transfer.findOne({ where: { id: fine.transfer.id } });
      expect(dbTransfer).to.be.null;
      dbUserFineGroup = await UserFineGroup.findOne({ where: { id: userFineGroup.id } });
      expect(dbUserFineGroup).to.be.not.null;
      dbUser = await User.findOne({ where: { id: userFineGroup.userId }, relations: { currentFines: true } });
      expect(dbUser.currentFines).to.be.null;

      dbBalance = await new BalanceService().getBalance(userFineGroup.userId);
      expect(dbBalance.amount.amount).to.be.greaterThan(0);
      expect(dbBalance.fine).to.be.null;
      expect(dbBalance.fineSince).to.be.null;

      // Remove the deleted fine from its group in the shared context so later tests do not see it.
      ctx.userFineGroups[userFineGroupIndex].fines.splice(0, 1);
      ctx.fines = ctx.fines.filter((f) => f.id !== fine.id);
      ctx.transfersInclFines = ctx.transfersInclFines.filter((t) => t.id !== fine.transfer.id);
    }

    it('should correctly delete currentFines reference when user tops up after being fined the second time', async () => {
      await expectCurrentFinesClearedAfterTopUp((id) => new DebtorService().deleteFine(id, ctx.actor));
    });
    it('should read the balance inside the caller\'s transaction when clearing currentFines', async () => {
      // On MariaDB a balance read on another connection would still see the deleted fine.
      await expectCurrentFinesClearedAfterTopUp((id) => ctx.connection.transaction(
        async (manager) => new DebtorService(manager).deleteFine(id, ctx.actor),
      ));
    });
    it('should not do anything when fine does not exist', async () => {
      const id = 9999999;
      const fine = await Fine.findOne({ where: { id } });
      expect(fine).to.be.null;
      expect(await new DebtorService().deleteFine(id, ctx.actor)).to.not.throw;
    });
  });

  describe('deleteFineHandout', () => {
    it('removes fine handout event and associated fines/transfers', async () => {
      const debtorService = new DebtorService();
      const referenceDate = new Date();

      const usersToFine = await debtorService.calculateFinesOnDate({ referenceDates: [referenceDate] });
      expect(usersToFine.length).to.be.greaterThan(0);

      const actor = (await ctx.connection.getRepository('User').findOne({ where: { id: 1 } })) as any;
      const handoutEvent = await debtorService.handOutFines({
        userIds: usersToFine.map((u) => u.id),
        referenceDate,
      }, actor);

      const eventId = handoutEvent.id;
      const dbEvent = await FineHandoutEvent.findOne({ where: { id: eventId }, relations: {
        fines: {
          transfer: true,
        },
      } });
      expect(dbEvent).to.not.be.undefined;
      expect(dbEvent!.fines.length).to.equal(handoutEvent.fines.length);

      const transferIds = dbEvent!.fines.map((f) => (f.transfer ? f.transfer.id : null)).filter((id) => id != null) as number[];
      expect(transferIds.length).to.be.greaterThan(0);

      await debtorService.deleteFineHandout(eventId, actor);

      const dbEventAfter = await FineHandoutEvent.findOne({ where: { id: eventId } });
      expect(dbEventAfter).to.be.null;

      const fines = await Fine.find({ where: { fineHandoutEvent: { id: eventId } } });
      expect(fines.length).to.equal(0);

      for (const tId of transferIds) {
        const t = await Transfer.findOne({ where: { id: tId } });
        expect(t).to.be.null;
      }
    });

    it('returns undefined when the handout does not exist', async () => {
      expect(await new DebtorService().deleteFineHandout(9999999, ctx.actor)).to.be.undefined;
    });
  });

  describe('waiveFines', () => {
    it('should correctly waive all fines', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: true, user: { currentFines: true } },
      });
      const amount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);

      expect(dbUserFineGroupOld.waivedTransfers).to.have.lengthOf(0);
      expect(dbUserFineGroupOld.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupOld.user.currentFines.id).to.equal(dbUserFineGroupOld.id);
      expect(dbUserFineGroupOld.fines.length).to.be.greaterThan(0);

      await new DebtorService().waiveFines(userFineGroup.userId, { amount: { amount, currency: 'EUR', precision: 2 } }, ctx.actor);

      const dbUserFineGroupNew = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: true, user: { currentFines: true } },
      });
      expect(dbUserFineGroupNew.waivedTransfers).to.have.lengthOf(1);
      expect(dbUserFineGroupNew.waivedTransfers[0].amountInclVat.getAmount()).to.equal(amount);
      expect(dbUserFineGroupNew.user.currentFines).to.be.null;

      await Transfer.remove(dbUserFineGroupNew.waivedTransfers);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should waive fines partially and remove current fines if positive balance', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: true, user: { currentFines: true } },
      });
      const amount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);
      // Do not waive fifty cents
      const amountToWaive = amount - 50;
      const balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines);
      // Balance is negative and the waiver positive; add 75 cents so the balance ends positive after waiving.
      const topupToGoOutOfDebt = -1 * (balance.amount.getAmount() + amountToWaive) + 75;

      expect(dbUserFineGroupOld.waivedTransfers).to.have.lengthOf(0);
      expect(dbUserFineGroupOld.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupOld.user.currentFines.id).to.equal(dbUserFineGroupOld.id);
      expect(dbUserFineGroupOld.fines.length).to.be.greaterThan(0);
      expect(topupToGoOutOfDebt).to.be.greaterThan(0);
      expect(balance.amount.getAmount() + topupToGoOutOfDebt).to.be.lessThan(0);
      expect(balance.amount.getAmount() + topupToGoOutOfDebt + amountToWaive).to.be.greaterThan(0);

      const topUpTransfer = await new TransferService().createTransfer({
        fromId: -1,
        toId: user.id,
        amount: { amount: topupToGoOutOfDebt, precision: 2, currency: 'EUR' },
        description: 'Some money <3',
      });
      await new DebtorService().waiveFines(user.id, { amount: { amount: amountToWaive, currency: 'EUR', precision: 2 } }, ctx.actor);

      const dbUserFineGroupNew = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: { to: true }, user: { currentFines: true } },
      });
      expect(dbUserFineGroupNew.waivedTransfers).to.have.lengthOf(1);
      expect(dbUserFineGroupNew.waivedTransfers[0].amountInclVat.getAmount()).to.equal(amountToWaive);
      const newBalance = calculateBalance(
        user,
        ctx.transactions,
        ctx.subTransactions,
        [...ctx.transfersInclFines, topUpTransfer, ...dbUserFineGroupNew.waivedTransfers],
      );
      expect(newBalance.amount.getAmount()).to.be.greaterThan(0);
      expect(dbUserFineGroupNew.user.currentFines).to.be.null;

      await Transfer.remove([...dbUserFineGroupNew.waivedTransfers, topUpTransfer]);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should waive fines partially and keep current fines if still negative balance', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: true, user: { currentFines: true } },
      });
      const amount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);
      // Do not waive fifty cents
      const amountToWaive = amount - 50;
      const balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines);
      // Balance is negative and the waiver positive; subtract 25 cents so the user stays in debt.
      const topupToGoOutOfDebt = -1 * (balance.amount.getAmount() + amountToWaive) - 25;

      expect(dbUserFineGroupOld.waivedTransfers).to.have.lengthOf(0);
      expect(dbUserFineGroupOld.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupOld.user.currentFines.id).to.equal(dbUserFineGroupOld.id);
      expect(dbUserFineGroupOld.fines.length).to.be.greaterThan(0);
      expect(topupToGoOutOfDebt).to.be.greaterThan(0);
      expect(balance.amount.getAmount() + topupToGoOutOfDebt).to.be.lessThan(0);
      expect(balance.amount.getAmount() + topupToGoOutOfDebt + amountToWaive).to.be.lessThan(0);

      const topUpTransfer = await new TransferService().createTransfer({
        fromId: -1,
        toId: user.id,
        amount: { amount: topupToGoOutOfDebt, precision: 2, currency: 'EUR' },
        description: 'Some money <3',
      });
      await new DebtorService().waiveFines(user.id, { amount: { amount: amountToWaive, currency: 'EUR', precision: 2 } }, ctx.actor);

      const dbUserFineGroupNew = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: { to: true }, user: { currentFines: true } },
      });
      expect(dbUserFineGroupNew.waivedTransfers).to.have.lengthOf(1);
      expect(dbUserFineGroupNew.waivedTransfers[0].amountInclVat.getAmount()).to.equal(amountToWaive);
      const newBalance = calculateBalance(
        user,
        ctx.transactions,
        ctx.subTransactions,
        [...ctx.transfersInclFines, topUpTransfer, ...dbUserFineGroupNew.waivedTransfers],
      );
      expect(newBalance.amount.getAmount()).to.be.lessThan(0);
      expect(dbUserFineGroupNew.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupNew.user.currentFines.id).to.equal(dbUserFineGroupNew.id);

      await Transfer.remove([...dbUserFineGroupNew.waivedTransfers, topUpTransfer]);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should throw if amount to waive is more than the total fine amount', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: true, user: { currentFines: true } },
      });
      const totalFineAmount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);

      await expect(new DebtorService().waiveFines(user.id, { amount: { amount: totalFineAmount + 1, currency: 'EUR', precision: 2 } }, ctx.actor))
        .to.eventually.be.rejectedWith('Amount to waive cannot be greater than the total amount of fines.');
    });
    it('should throw if amount to waive is zero', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;

      await expect(new DebtorService().waiveFines(user.id, { amount: { amount: 0, currency: 'EUR', precision: 2 } }, ctx.actor))
        .to.eventually.be.rejectedWith('Amount to waive cannot be zero or negative.');
    });
    it('should throw if amount to waive is negative', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;

      await expect(new DebtorService().waiveFines(user.id, { amount: { amount: -100, currency: 'EUR', precision: 2 } }, ctx.actor))
        .to.eventually.be.rejectedWith('Amount to waive cannot be zero or negative.');
    });
    it('should keep the existing waiver and add a transfer for the increase, summing them in the balance', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: true, user: { currentFines: true } },
      });

      expect(dbUserFineGroupOld.waivedTransfers).to.have.lengthOf(0);
      expect(dbUserFineGroupOld.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupOld.user.currentFines.id).to.equal(dbUserFineGroupOld.id);
      expect(dbUserFineGroupOld.fines.length).to.be.greaterThan(0);

      await new DebtorService().waiveFines(user.id, { amount: { amount: 100, currency: 'EUR', precision: 2 } }, ctx.actor);
      const firstGroup = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { waivedTransfers: true },
      });
      expect(firstGroup.waivedTransfers).to.have.lengthOf(1);
      const firstTransferId = firstGroup.waivedTransfers[0].id;

      await new DebtorService().waiveFines(user.id, { amount: { amount: 200, currency: 'EUR', precision: 2 } }, ctx.actor);
      const dbUserFineGroupNew = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { waivedTransfers: true },
      });
      const dbUser = await User.findOne({
        where: { id: user.id },
        relations: { currentFines: { waivedTransfers: true } },
      });

      expect(dbUserFineGroupNew.waivedTransfers).to.have.lengthOf(2);
      expect(dbUserFineGroupNew.waivedTransfers.map((t) => t.amountInclVat.getAmount()))
        .to.have.members([100, 100]);
      expect(dbUserFineGroupNew.waivedTransfers.map((t) => t.id)).to.include(firstTransferId);
      expect(dbUser.currentFines).to.not.be.null;
      expect(dbUser.currentFines.waivedTransfers).to.have.lengthOf(2);
      expect(dbUser.currentFines.waivedTransfers.reduce((sum, t) => sum + t.amountInclVat.getAmount(), 0))
        .to.equal(200);

      const balance = await new BalanceService().getBalance(user.id);
      expect(balance.fineWaived).to.not.be.null;
      expect(balance.fineWaived.amount).to.equal(200);

      await Transfer.remove(dbUserFineGroupNew.waivedTransfers);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should remove unreported waivers and create the lowered remainder', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfers: true, user: { currentFines: true } },
      });
      const totalFineAmount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);
      const highAmount = Math.min(200, totalFineAmount - 50);
      const lowAmount = Math.floor(highAmount / 2);
      expect(lowAmount).to.be.greaterThan(0);
      expect(lowAmount).to.be.lessThan(highAmount);

      await new DebtorService().waiveFines(user.id, { amount: { amount: highAmount, currency: 'EUR', precision: 2 } }, ctx.actor);
      const before = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { waivedTransfers: true },
      });
      expect(before.waivedTransfers).to.have.lengthOf(1);
      const oldTransferId = before.waivedTransfers[0].id;

      await new DebtorService().waiveFines(user.id, { amount: { amount: lowAmount, currency: 'EUR', precision: 2 } }, ctx.actor);
      const after = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { waivedTransfers: true },
      });
      expect(after.waivedTransfers).to.have.lengthOf(1);
      expect(after.waivedTransfers[0].amountInclVat.getAmount()).to.equal(lowAmount);
      const remainingTransfer = await Transfer.findOne({ where: { id: oldTransferId } });
      if (remainingTransfer) {
        // SQLite may reuse the deleted row's id for the replacement transfer.
        expect(remainingTransfer.amountInclVat.getAmount()).to.equal(lowAmount);
      }

      await Transfer.remove(after.waivedTransfers);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should throw error when user does not exist', async () => {
      const id = 999999;
      const user = await User.findOne({ where: { id } });
      expect(user).to.be.null;

      await expect(new DebtorService().waiveFines(id, ctx.waiveFinesParams, ctx.actor)).to.eventually.rejectedWith(`User with ID ${id} does not exist`);
    });
    it('should not do anything when user does not have fines', async () => {
      const user = ctx.users.find((u) => u.currentFines == null);
      expect(user).to.not.be.null;
      const nrTransfers = await Transfer.count();

      await new DebtorService().waiveFines(user.id, ctx.waiveFinesParams, ctx.actor);
      expect(await Transfer.count()).to.equal(nrTransfers);
    });
  });

  describe('getFineHandoutEvents', () => {
    it('should return all fine handout events in descending order', async () => {
      const [events, count] = await new DebtorService().getFineHandoutEvents();

      expect(events.length).to.be.greaterThan(0);
      expect(count).to.be.greaterThan(0);

      for (let i = 0; i < events.length - 1; i++) {
        expect(events[i].createdAt.getTime()).to.be.at.least(events[i + 1].createdAt.getTime());
      }

      events.forEach(event => {
        expect(event).to.have.property('id');
        expect(event).to.have.property('createdAt');
        expect(event).to.have.property('updatedAt');
        expect(event).to.have.property('referenceDate');
        expect(event).to.have.property('fines');
      });
    });

    it('should respect pagination take', async () => {
      const take = 2;
      const [events] = await new DebtorService().getFineHandoutEvents({ take });

      expect(events.length).to.be.at.most(take);
    });

    it('should respect pagination skip', async () => {
      const take = 1;
      const skip = 1;
      const [allEvents] = await new DebtorService().getFineHandoutEvents();
      const [events] = await new DebtorService().getFineHandoutEvents({ take, skip });

      expect(events.length).to.equal(Math.max(0, allEvents.length - skip));
    });

    it('should order events with the same creation date by id across pages', async () => {
      const ids = (await FineHandoutEvent.find()).map((e) => e.id).sort((a, b) => b - a);
      expect(ids.length).to.be.greaterThan(1);
      await ctx.connection.query('UPDATE fine_handout_event SET createdAt = ?', [toMySQLString(new Date())]);

      const paged: number[] = [];
      for (let skip = 0; skip < ids.length; skip++) {
        const [page] = await new DebtorService().getFineHandoutEvents({ take: 1, skip });
        paged.push(...page.map((e) => e.id));
      }
      expect(paged).to.deep.equal(ids);
    });

    it('should return correct count', async () => {
      const [, count] = await new DebtorService().getFineHandoutEvents();
      const totalCount = await FineHandoutEvent.count();

      expect(count).to.equal(totalCount);
    });
  });

  async function clearFines() {
    await ctx.connection.query('DELETE FROM `fine_report_pdf`');
    await ctx.connection.query('DELETE FROM `fine_report`');
    const fines = await Fine.find({ relations: {
      transfer: true,
    } });
    const fineTransfers = fines.map((f) => f.transfer);
    const waiverTransfers = (await Transfer.find({ relations: {
      waivedFines: true,
    } })).filter((t) => t.waivedFines != null);

    await Fine.clear();
    await Transfer.remove([...fineTransfers, ...waiverTransfers]);
    await ctx.connection.query('UPDATE `user` SET `currentFinesId` = NULL WHERE `currentFinesId` IS NOT NULL');
    // MariaDB refuses TRUNCATE on a table referenced by a foreign key.
    await UserFineGroup.createQueryBuilder().delete().execute();
    // A handout that is left behind blocks every later one with an earlier reference date.
    await FineHandoutEvent.createQueryBuilder().delete().execute();
  }

  /**
   * Must be tested last because it requires an empty Fines table and destroys the initial state.
   */
  describe('handOutFines', async () => {
    beforeAll(async () => {
      await clearFines();
      const fineTransfers = (await Transfer.find({ relations: {
        fine: true,
      } })).filter((t) => t.fine != null);
      expect(fineTransfers.length).to.equal(0);
    });

    afterEach(async () => {
      await clearFines();
    });

    // Delete a fine handout event to clean after each test case
    async function deleteFineHandoutEvent(id: number) {
      const dbFineHandoutEvent = await FineHandoutEvent.findOne({
        where: { id },
        relations: { fines: { userFineGroup: { fines: true } } },
      });
      for (let fine of dbFineHandoutEvent.fines) {
        await Fine.remove(fine);
        if (fine.userFineGroup.fines.length === 1) {
          await UserFineGroup.remove(fine.userFineGroup);
        }
      }
      await FineHandoutEvent.remove(dbFineHandoutEvent);
    }

    async function checkCorrectNewBalance(fines: Fine[]) {
      const [balanceRecords] = await new BalanceService().getBalances({});
      balanceRecords.map((b) => {
        const user = ctx.users.find((u) => u.id === b.id);
        expect(user).to.not.be.undefined;
        const fine = fines.find((f) => f.userFineGroup.userId === b.id);

        let balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfers).amount.getAmount();

        if (fine) balance = balance - fine.amount.getAmount();
        expect(b.amount.amount).to.equal(balance);
      });
    }

    async function checkFine(f: Fine, date: Date, fineGroup: FineHandoutEvent) {
      const user = ctx.users.find((u) => u.id === f.userFineGroup.userId);
      expect(user).to.not.be.undefined;
      const b = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfers, date);

      expect(f.userFineGroup).to.not.be.undefined;
      if (f.amount.getAmount() > 0) {
        expect((await User.findOne({
          where: { id: f.userFineGroup.userId },
          relations: {
            currentFines: true,
          },
        })).currentFines.id).to.equal(f.userFineGroup.id);
      }
      expect(f.fineHandoutEvent.id).to.equal(fineGroup.id);
      expect(f.transfer).to.not.be.null;
      expect(f.transfer).to.not.be.undefined;
      expect(f.transfer.from.id).to.equal(f.userFineGroup.userId);
      expect(f.transfer.to).to.be.undefined;
      expect(f.transfer.amountInclVat.getAmount()).to.equal(f.amount.getAmount());
      const balString = '-€' + (b.amount.getAmount() / 100).toFixed(2).substring(1);
      expect(f.transfer.description).to.equal(`Fine for balance of ${balString} on ${date.toLocaleDateString()}.`);
      expect(f.referenceBalance.getAmount()).to.equal(b.amount.getAmount());
      // The migration backfills older fines from this description, so it must read it back exactly
      expect(parseFineDescriptionBalance(f.transfer.description)).to.equal(b.amount.getAmount());
    }

    it('should correctly create fines with reference date', async () => {
      const referenceDate = new Date('2021-01-30');
      const debtorService = new DebtorService();
      const usersToFine = await debtorService.calculateFinesOnDate({
        referenceDates: [referenceDate, new Date()],
      });
      const fineHandoutEvent = await debtorService.handOutFines({
        userIds: usersToFine.map((u) => u.id),
        referenceDate,
      }, ctx.actor);
      expect(fineHandoutEvent.fines.length).to.equal(usersToFine.length);
      expect(fineHandoutEvent.referenceDate.toISOString()).to.equal(referenceDate.toISOString());
      expect(fineHandoutEvent.createdBy.id).to.equal(ctx.actor.id);

      const fines = await Promise.all(fineHandoutEvent.fines.map((f) => Fine
        .findOne({ where: { id: f.id }, relations: {
          transfer: {
            from: true,
          },

          fineHandoutEvent: true,

          userFineGroup: {
            user: true,
          },
        } })));

      await Promise.all(fines.map(async (f) => {
        const preCalcedFine = usersToFine.find((u) => u.id === f.userFineGroup.userId);
        expect(preCalcedFine).to.not.be.undefined;
        expect(f.amount.getAmount()).to.equal(preCalcedFine.fineAmount.amount);
        expect(fineHandoutEvent.referenceDate.getTime()).to.equal(referenceDate.getTime());
        await checkFine(f, referenceDate, fineHandoutEvent);
      }));

      await checkCorrectNewBalance(fines);

      await deleteFineHandoutEvent(fineHandoutEvent.id);
    });
    it('should correctly put two fines in same userFineGroup', async () => {
      const referenceDate = new Date('2021-01-30');
      const debtorService = new DebtorService();
      const usersToFine = await debtorService.calculateFinesOnDate({
        referenceDates: [referenceDate, new Date()],
      });
      const usersWithoutFines = ctx.users.filter((u) => !ctx.userFineGroups.some((g) => g.userId === u.id));
      const user = usersToFine.find((u) => usersWithoutFines.find((u2) => u2.id === u.id));
      expect(user).to.not.be.undefined;
      let userFineGroups = await UserFineGroup.find({
        where: { userId: user.id },
        relations: {
          fines: true,
        },
      });
      expect(userFineGroups).to.be.length(0);

      const fineHandoutEvent1 = await debtorService.handOutFines({
        userIds: [user.id],
        referenceDate,
      }, ctx.actor);
      const fineHandoutEvent2 = await debtorService.handOutFines({
        userIds: [user.id],
        referenceDate: new Date(),
      }, ctx.actor);

      expect(fineHandoutEvent1.fines.length).to.equal(1);
      expect(fineHandoutEvent2.fines.length).to.equal(1);
      expect(fineHandoutEvent1.fines[0].userFineGroup.userId).to.equal(user.id);
      expect(fineHandoutEvent2.fines[0].userFineGroup.userId).to.equal(user.id);
      expect(fineHandoutEvent1.fines[0].userFineGroup.userId).to.equal(fineHandoutEvent2.fines[0].userFineGroup.userId);
      userFineGroups = await UserFineGroup.find({
        where: { userId: user.id },
        relations: {
          fines: true,
        },
      });
      expect(userFineGroups.length).to.equal(1);
      const collection = userFineGroups[0];
      const ids = collection.fines.map((f) => f.id);
      expect(collection.fines.length).to.equal(2);
      expect(ids).to.include(fineHandoutEvent1.fines[0].id);
      expect(ids).to.include(fineHandoutEvent2.fines[0].id);

      await deleteFineHandoutEvent(fineHandoutEvent1.id);
      await deleteFineHandoutEvent(fineHandoutEvent2.id);
    });
    it('should create no fines if empty list of userIds is given', async function () {
      const fineHandoutEvent = await new DebtorService().handOutFines({ userIds: [], referenceDate: new Date() }, ctx.actor);

      expect(fineHandoutEvent.fines.length).to.equal(0);
      expect(await Fine.count()).to.equal(0);

      await deleteFineHandoutEvent(fineHandoutEvent.id);
    });
    it('should not fine, notify or set User.currentFines when user would get a 0.00 fine', async () => {
      const user = ctx.users.find((u) => calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines).amount.getAmount() > 0);
      let dbUser = await User.findOne({ where: { id: user.id }, relations: {
        currentFines: true,
      } });
      expect(dbUser.currentFines).to.be.null;
      const transferCount = await Transfer.count();

      const fineHandoutEvent = await new DebtorService().handOutFines({ userIds: [user.id], referenceDate: new Date() }, ctx.actor);
      expect(fineHandoutEvent.fines.length).to.equal(0);
      expect(await Fine.count()).to.equal(0);
      expect(await Transfer.count()).to.equal(transferCount);
      expect(await UserFineGroup.count({ where: { userId: user.id } })).to.equal(0);
      expect(sendNotifyFake).to.not.be.called;

      dbUser = await User.findOne({ where: { id: user.id }, relations: {
        currentFines: true,
      } });
      expect(dbUser.currentFines).to.be.null;

      await deleteFineHandoutEvent(fineHandoutEvent.id);
    });
    it('should correctly send email', async () => {
      const referenceDate = new Date();
      const debtorService = new DebtorService();
      const usersToFine = await debtorService.calculateFinesOnDate({
        referenceDates: [referenceDate],
      });
      const user = usersToFine[0];
      expect(user).to.not.be.undefined;

      const balance = await new BalanceService().getBalance(user.id, referenceDate);
      const dbUser = await User.findOne({ where: { id: user.id }, relations: { currentFines: { fines: true } } });
      const previousFines = dbUser.currentFines?.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0) ?? 0;

      const fineHandoutEvent = await debtorService.handOutFines({
        userIds: [user.id],
        referenceDate,
      }, ctx.actor);

      expect(sendNotifyFake).to.be.calledOnce;
      const { params } = sendNotifyFake.firstCall.args[0];
      const fineAmount = fineHandoutEvent.fines[0].amount.getAmount();
      expect(params.fine.getAmount()).to.equal(fineAmount);
      expect(params.balance.getAmount()).to.equal(balance.amount.amount);
      expect(params.totalFine.getAmount()).to.equal(previousFines + fineAmount);

      await deleteFineHandoutEvent(fineHandoutEvent.id);
    });

    describe('checks at the moment of the handout', () => {
      const referenceDate = new Date('2021-01-30');

      /** Creates a user whose balance changes by the given cents before and after the reference date. */
      async function createUserWithBalance(before: number, after: number): Promise<User> {
        const user = await Object.assign(new User(), {
          firstName: 'FineRound', type: UserType.LOCAL_USER, active: true, ofAge: true, tosRequired: true,
        }).save();
        if (before !== 0) await addTransfer(user, [], before > 0, new Date('2021-01-10'), Math.abs(before));
        if (after !== 0) await addTransfer(user, [], after > 0, new Date('2021-02-20'), Math.abs(after));
        return user;
      }

      it('should skip users who are not in debt on both moments', async () => {
        const stayedInDebt = await createUserWithBalance(-1000, 0);
        const paidSince = await createUserWithBalance(-1000, 501);
        const newInDebt = await createUserWithBalance(-499, -1000);

        const event = await new DebtorService().handOutFines({
          userIds: [paidSince.id, newInDebt.id, stayedInDebt.id], referenceDate,
        }, ctx.actor);

        expect(event.fines.map((f) => f.userFineGroup.userId)).to.deep.equal([stayedInDebt.id]);
        expect(event.fines[0].amount.getAmount()).to.equal(200);
        expect((await new BalanceService().getBalance(stayedInDebt.id)).amount.amount).to.equal(-1200);
        expect((await new BalanceService().getBalance(paidSince.id)).amount.amount).to.equal(-499);
        expect((await new BalanceService().getBalance(newInDebt.id)).amount.amount).to.equal(-1499);
        expect(sendNotifyFake).to.be.calledOnce;
        expect(sendNotifyFake.firstCall.args[0].userId).to.equal(stayedInDebt.id);

        const entry = await AuditLogEntry.findOneOrFail({
          where: { action: AuditAction.FINE_HANDOUT, entityId: String(event.id) },
          order: { id: 'DESC' },
        });
        expect(entry.changes.userIds).to.deep.equal([stayedInDebt.id]);
      });

      it('should refuse a second handout for the same period until the first is deleted', async () => {
        const user = await createUserWithBalance(-1000, 0);
        const service = new DebtorService();
        const first = await service.handOutFines({ userIds: [user.id], referenceDate }, ctx.actor);

        await expect(service.handOutFines({ userIds: [user.id], referenceDate }, ctx.actor))
          .to.eventually.be.rejectedWith(ConflictError);
        expect(await FineHandoutEvent.count()).to.equal(1);
        expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(-1200);
        expect(sendNotifyFake).to.be.calledOnce;

        await service.deleteFineHandout(first.id, ctx.actor);
        const again = await service.handOutFines({ userIds: [user.id], referenceDate }, ctx.actor);
        expect(again.fines.length).to.equal(1);
        expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(-1200);
      });

      async function expectOneHandout(handouts: Promise<FineHandoutEvent>[]) {
        const results = await Promise.allSettled(handouts);
        const refused = results.filter((r) => r.status === 'rejected');
        expect(refused.length).to.equal(handouts.length - 1);
        refused.forEach((r) => expect(r.reason).to.be.instanceOf(ConflictError));
        expect(await FineHandoutEvent.count()).to.equal(1);
      }

      it('should fine once when two admins hand out fines at the same time', async () => {
        const user = await createUserWithBalance(-1000, 0);

        await expectOneHandout(ctx.users.slice(0, 2).map((admin) => new DebtorService()
          .handOutFines({ userIds: [user.id], referenceDate }, admin)));

        expect(await Fine.count()).to.equal(1);
        expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(-1200);
      });

      it('should record a round without fines once when it is submitted twice', async () => {
        await expectOneHandout([1, 2].map(() => new DebtorService()
          .handOutFines({ userIds: [], referenceDate }, ctx.actor)));
      });
    });
  });

  async function setTransferCreatedAt(transferId: number, date: Date): Promise<void> {
    await ctx.connection.query(
      'UPDATE `transfer` SET `createdAt` = ? WHERE `id` = ?',
      [toMySQLString(date), transferId],
    );
  }

  async function makeFines(at = new Date('2021-01-15T12:00:00.000Z')): Promise<FineHandoutEvent> {
    const referenceDate = new Date('2021-01-30');
    const debtorService = new DebtorService();

    const usersToFine = await debtorService.calculateFinesOnDate({
      referenceDates: [referenceDate],
    });

    await ctx.connection.query(
      'UPDATE `fine_handout_event` SET `createdAt` = ?',
      [toMySQLString(new Date('2020-01-01'))],
    );
    const event = await debtorService.handOutFines({
      userIds: usersToFine.map((u) => u.id),
      referenceDate,
    }, ctx.actor);
    const fines = await Fine.find({
      where: { fineHandoutEvent: { id: event.id } },
      relations: { transfer: true, userFineGroup: true },
    });
    for (const fine of fines) {
      await setTransferCreatedAt(fine.transfer.id, at);
    }
    event.fines = fines;
    return event;
  }

  async function makeSingleFine(at = new Date('2021-01-15T12:00:00.000Z')): Promise<{
    event: FineHandoutEvent;
    fine: Fine;
    userId: number;
  }> {
    const referenceDate = new Date('2021-01-30');
    const debtorService = new DebtorService();
    // A handout skips users who are no longer in debt now.
    const usersToFine = await debtorService.calculateFinesOnDate({
      referenceDates: [referenceDate, new Date()],
    });
    expect(usersToFine.length).to.be.greaterThan(0);
    const userId = usersToFine[0].id;
    await ctx.connection.query(
      'UPDATE `fine_handout_event` SET `createdAt` = ?',
      [toMySQLString(new Date('2020-01-01'))],
    );
    const event = await debtorService.handOutFines({
      userIds: [userId],
      referenceDate,
    }, ctx.actor);
    expect(event.fines).to.have.lengthOf(1);
    const fine = await Fine.findOne({
      where: { id: event.fines[0].id },
      relations: { transfer: true, userFineGroup: true },
    });
    expect(fine).to.not.be.null;
    await setTransferCreatedAt(fine.transfer.id, at);
    event.fines = [fine];
    return { event, fine, userId };
  }

  async function groupWaivers(userId: number): Promise<Transfer[]> {
    const user = await User.findOne({
      where: { id: userId },
      relations: { currentFines: { waivedTransfers: true } },
    });
    if (user?.currentFines?.waivedTransfers != null) return user.currentFines.waivedTransfers;
    const group = await UserFineGroup.findOne({
      where: { userId },
      relations: { waivedTransfers: true },
      order: { id: 'DESC' },
    });
    return group?.waivedTransfers ?? [];
  }

  describe('getFineReport', () => {

    beforeAll(async () => {
      await clearFines();
    });

    afterEach(async () => {
      await clearFines();
    });

    const fromDate = new Date('2021-01-01T00:00:00.000Z');
    const toDate = new Date('2021-02-01T00:00:00.000Z');

    it('should return correct report', async () => {
      const fineHandoutEvent = await makeFines();
      const report = await new DebtorService().getFineReport(fromDate, toDate);

      expect(report.fromDate.toISOString()).to.equal(fromDate.toISOString());
      expect(report.toDate.toISOString()).to.equal(toDate.toISOString());
      expect(report.count).to.equal(fineHandoutEvent.fines.length);

      const handedOut = fineHandoutEvent.fines.reduce((sum, u) => sum + u.amount.getAmount(), 0);
      expect(report.handedOut.getAmount()).to.equal(handedOut);
      expect(report.waivedAmount.getAmount()).to.equal(0);
      expect(report.waivedCount).to.equal(0);
      expect(report.totalInclVat.getAmount()).to.equal(handedOut);
      const expectedSplit = splitVat(handedOut, 21);
      expect(report.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
      expect(report.vatAmount.getAmount()).to.equal(expectedSplit.vat);
      expect(report.vatPercentage).to.equal(21);
    });

    it('should be empty if endDate is before fines', async () => {
      await makeFines();
      const emptyFrom = new Date('2020-01-01');
      const emptyTo = new Date('2021-01-01');
      const report = await new DebtorService().getFineReport(emptyFrom, emptyTo);

      expect(report.fromDate.toISOString()).to.equal(emptyFrom.toISOString());
      expect(report.toDate.toISOString()).to.equal(emptyTo.toISOString());
      expect(report.count).to.equal(0);
      expect(report.handedOut.getAmount()).to.equal(0);
      expect(report.waivedAmount.getAmount()).to.equal(0);
      expect(report.totalInclVat.getAmount()).to.equal(0);
      expect(report.totalExclVat.getAmount()).to.equal(0);
      expect(report.vatAmount.getAmount()).to.equal(0);
      expect(report.vatPercentage).to.equal(21);
    });

    it('should be empty if endDate is after fines', async () => {
      await makeFines();
      const emptyFrom = new Date('3020-01-01');
      const emptyTo = new Date('3021-01-01');
      const report = await new DebtorService().getFineReport(emptyFrom, emptyTo);

      expect(report.fromDate.toISOString()).to.equal(emptyFrom.toISOString());
      expect(report.toDate.toISOString()).to.equal(emptyTo.toISOString());
      expect(report.count).to.equal(0);
      expect(report.handedOut.getAmount()).to.equal(0);
      expect(report.waivedAmount.getAmount()).to.equal(0);
      expect(report.totalInclVat.getAmount()).to.equal(0);
      expect(report.totalExclVat.getAmount()).to.equal(0);
      expect(report.vatAmount.getAmount()).to.equal(0);
    });

    it('should return error if transfer has fine and waivedFine', async () => {
      const fineHandoutEvent = await makeFines();
      const debtorService = new DebtorService();
      await debtorService.waiveFines(fineHandoutEvent.fines[0].userFineGroup.userId, ctx.waiveFinesParams, ctx.actor);
      const waivers = await groupWaivers(fineHandoutEvent.fines[0].userFineGroup.userId);
      expect(waivers).to.have.lengthOf(1);
      await setTransferCreatedAt(waivers[0].id, new Date('2021-01-20T12:00:00.000Z'));

      const transfer = await Transfer.findOne({
        where: { waivedFines: { userId: fineHandoutEvent.fines[0].userFineGroup.userId } },
        relations: { fine: true, waivedFines: true },
      });
      transfer.fine = await Fine.create({
        userFineGroup: await UserFineGroup.findOne({ where: { userId: fineHandoutEvent.fines[0].userFineGroup.userId } }),
        fineHandoutEvent: await FineHandoutEvent.findOne({ where: { id: fineHandoutEvent.id } }),
        amount: dinero({ amount: 100 }),
        transfer,
      }).save();
      await transfer.save();
      await expect(debtorService.getFineReport(fromDate, toDate)).to.eventually.rejectedWith('Transfer has both fine and waived fine');
    });

    it('should deal with waived fines', async () => {
      const fineHandoutEvent = await makeFines();
      await new DebtorService().waiveFines(
        fineHandoutEvent.fines[0].userFineGroup.userId,
        ctx.waiveFinesParams,
        ctx.actor,
      );
      const waivers = await groupWaivers(fineHandoutEvent.fines[0].userFineGroup.userId);
      expect(waivers).to.have.lengthOf(1);
      await setTransferCreatedAt(waivers[0].id, new Date('2021-01-20T12:00:00.000Z'));

      const report = await new DebtorService().getFineReport(fromDate, toDate);

      expect(report.fromDate.toISOString()).to.equal(fromDate.toISOString());
      expect(report.toDate.toISOString()).to.equal(toDate.toISOString());
      expect(report.count).to.equal(fineHandoutEvent.fines.length);
      expect(report.waivedCount).to.equal(1);

      const handedOut = fineHandoutEvent.fines.reduce((sum, u) => sum + u.amount.getAmount(), 0);
      expect(report.handedOut.getAmount()).to.equal(handedOut);
      expect(report.waivedAmount.getAmount()).to.equal(ctx.waiveFinesParams.amount.amount);
      expect(report.totalInclVat.getAmount()).to.equal(handedOut - ctx.waiveFinesParams.amount.amount);
      const expectedSplit = splitVat(handedOut - ctx.waiveFinesParams.amount.amount, 21);
      expect(report.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
      expect(report.vatAmount.getAmount()).to.equal(expectedSplit.vat);
      expect(report.vatPercentage).to.equal(21);
    });

    it('should use the current high VAT setting for the preview', async () => {
      await makeFines();
      const lowVatGroup = await VatGroup.create({
        percentage: 9,
        deleted: false,
        hidden: false,
        name: 'Low VAT',
      }).save();
      try {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', lowVatGroup.id);
        const report = await new DebtorService().getFineReport(fromDate, toDate);
        expect(report.vatPercentage).to.equal(9);
        const expectedSplit = splitVat(report.totalInclVat.getAmount(), 9);
        expect(report.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
        expect(report.vatAmount.getAmount()).to.equal(expectedSplit.vat);
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', ctx.highVatGroup.id);
        await VatGroup.remove(lowVatGroup);
      }
    });
  });

  describe('stored fine reports', () => {
    const fromDate = new Date('2021-01-01T00:00:00.000Z');
    const toDate = new Date('2021-02-01T00:00:00.000Z');

    async function setFineAmount(fine: Fine, amount: number): Promise<void> {
      await ctx.connection.query('UPDATE `fine` SET `amount` = ? WHERE `id` = ?', [amount, fine.id]);
      await ctx.connection.query('UPDATE `transfer` SET `amountInclVat` = ? WHERE `id` = ?', [amount, fine.transfer.id]);
    }

    async function removeStoredPdfFiles(reportId: number): Promise<void> {
      const pdfs = await FineReportPdf.find({ where: { fineReport: { id: reportId } } });
      for (const pdf of pdfs) {
        if (fs.existsSync(pdf.location)) fs.rmSync(pdf.location, { force: true });
      }
    }

    beforeAll(async () => {
      await clearFines();
    });

    afterEach(async () => {
      await clearFines();
    });

    it('should store the figures, VAT rate, reference and creator without changing balances', async () => {
      const event = await makeFines();
      const userId = event.fines[0].userFineGroup.userId;
      const waivedAmount = 50;
      await new DebtorService().waiveFines(userId, {
        amount: { amount: waivedAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const waivers = await groupWaivers(userId);
      expect(waivers).to.have.lengthOf(1);
      await setTransferCreatedAt(waivers[0].id, new Date('2021-01-20T12:00:00.000Z'));

      const transferCount = await Transfer.count();
      const balanceBefore = await new BalanceService().getBalance(userId);
      const report = await new DebtorService().createFineReport({
        fromDate,
        toDate,
        reference: 'Q1 fines',
      }, ctx.actor);

      const handedOut = event.fines.reduce((sum, fine) => sum + fine.amount.getAmount(), 0);
      const totalInclVat = handedOut - waivedAmount;
      const { exclVat, vat } = splitVat(totalInclVat, 21);

      expect(report.id).to.be.a('number');
      expect(report.fromDate.toISOString()).to.equal(fromDate.toISOString());
      expect(report.toDate.toISOString()).to.equal(toDate.toISOString());
      expect(report.reference).to.equal('Q1 fines');
      expect(report.createdBy.id).to.equal(ctx.actor.id);
      expect(report.count).to.equal(event.fines.length);
      expect(report.handedOut.getAmount()).to.equal(handedOut);
      expect(report.waivedCount).to.equal(1);
      expect(report.waivedAmount.getAmount()).to.equal(waivedAmount);
      expect(report.totalInclVat.getAmount()).to.equal(totalInclVat);
      expect(report.totalExclVat.getAmount()).to.equal(exclVat);
      expect(report.vatAmount.getAmount()).to.equal(vat);
      expect(report.vatPercentage).to.equal(21);

      const stored = await new DebtorService().getFineReportById(report.id);
      expect(stored).to.not.be.undefined;
      expect(stored.reference).to.equal('Q1 fines');
      expect(stored.createdBy.id).to.equal(ctx.actor.id);
      expect(stored.vatPercentage).to.equal(21);
      expect(stored.totalInclVat.getAmount()).to.equal(totalInclVat);
      expect(stored.totalExclVat.getAmount()).to.equal(exclVat);
      expect(stored.vatAmount.getAmount()).to.equal(vat);

      expect(await Transfer.count()).to.equal(transferCount);
      const balanceAfter = await new BalanceService().getBalance(userId);
      expect(balanceAfter.amount).to.deep.equal(balanceBefore.amount);
      expect(balanceAfter.fineWaived).to.deep.equal(balanceBefore.fineWaived);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.FINE_REPORT_CREATE, entityId: String(report.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.FINE_REPORT);
      expect(entry.actor.id).to.equal(ctx.actor.id);

      const storedEvent = await new DebtorService().getSingleFineHandoutEvent(event.id);
      expect(storedEvent.reported).to.be.true;
      expect(storedEvent.fines.every((fine) => fine.reported)).to.be.true;
    });

    it('should calculate the same figures in the preview and the stored report', async () => {
      const event = await makeFines();
      const userId = event.fines[0].userFineGroup.userId;
      await new DebtorService().waiveFines(userId, {
        amount: { amount: 50, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const waivers = await groupWaivers(userId);
      await setTransferCreatedAt(waivers[0].id, new Date('2021-01-20T12:00:00.000Z'));

      const service = new DebtorService();
      const preview = await service.getFineReport(fromDate, toDate);
      const stored = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'Same period',
      }, ctx.actor);

      expect(stored.fromDate.toISOString()).to.equal(preview.fromDate.toISOString());
      expect(stored.toDate.toISOString()).to.equal(preview.toDate.toISOString());
      expect(stored.count).to.equal(preview.count);
      expect(stored.handedOut.toObject()).to.deep.equal(preview.handedOut.toObject());
      expect(stored.waivedCount).to.equal(preview.waivedCount);
      expect(stored.waivedAmount.toObject()).to.deep.equal(preview.waivedAmount.toObject());
      expect(stored.totalInclVat.toObject()).to.deep.equal(preview.totalInclVat.toObject());
      expect(stored.totalExclVat.toObject()).to.deep.equal(preview.totalExclVat.toObject());
      expect(stored.vatAmount.toObject()).to.deep.equal(preview.vatAmount.toObject());
      expect(stored.vatPercentage).to.equal(preview.vatPercentage);
    });

    it('should allow a negative total when waived exceeds handed out', async () => {
      const { fine, userId } = await makeSingleFine();
      const fineAmount = fine.amount.getAmount();
      const waivedAmount = Math.max(1, Math.floor(fineAmount / 2));
      await new DebtorService().waiveFines(userId, {
        amount: { amount: waivedAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const waivers = await groupWaivers(userId);
      expect(waivers).to.have.lengthOf(1);
      const waiver = waivers[0];
      await setTransferCreatedAt(waiver.id, new Date('2021-02-15T12:00:00.000Z'));

      const nextFrom = new Date('2021-03-01T00:00:00.000Z');
      const report = await new DebtorService().createFineReport({
        fromDate: new Date('2021-02-01T00:00:00.000Z'),
        toDate: nextFrom,
        reference: 'Waiver only',
      }, ctx.actor);

      expect(report.count).to.equal(0);
      expect(report.handedOut.getAmount()).to.equal(0);
      expect(report.waivedCount).to.equal(1);
      expect(report.waivedAmount.getAmount()).to.equal(waivedAmount);
      expect(report.totalInclVat.getAmount()).to.equal(-waivedAmount);
      const expectedSplit = splitVat(-waivedAmount, 21);
      expect(report.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
      expect(report.vatAmount.getAmount()).to.equal(expectedSplit.vat);
    });

    it('should store the VAT rate from the setting and keep the stored report and PDF unchanged after a setting change', async () => {
      await makeFines();
      const report = await new DebtorService().createFineReport({
        fromDate,
        toDate,
        reference: 'VAT snapshot',
      }, ctx.actor);
      const stored = await new DebtorService().getFineReportById(report.id);
      const pdfBefore = await new FineReportPdfService().getParameters(stored);

      const lowVatGroup = await VatGroup.create({
        percentage: 9,
        deleted: false,
        hidden: false,
        name: 'Low VAT stored',
      }).save();
      try {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', lowVatGroup.id);

        const reloaded = await new DebtorService().getFineReportById(report.id);
        expect(reloaded.vatPercentage).to.equal(21);
        expect(reloaded.totalInclVat.getAmount()).to.equal(stored.totalInclVat.getAmount());
        expect(reloaded.totalExclVat.getAmount()).to.equal(stored.totalExclVat.getAmount());
        expect(reloaded.vatAmount.getAmount()).to.equal(stored.vatAmount.getAmount());

        const pdfAfter = await new FineReportPdfService().getParameters(reloaded);
        expect(pdfAfter).to.deep.equal(pdfBefore);
        expect(pdfAfter.vatPercentage).to.equal(21);
        expect(pdfAfter.number).to.equal(`SDS-FR-${String(report.id).padStart(4, '0')}`);
        expect(pdfAfter.reference).to.equal('VAT snapshot');

        const preview = await new DebtorService().getFineReport(fromDate, toDate);
        expect(preview.vatPercentage).to.equal(9);
        const expectedSplit = splitVat(preview.totalInclVat.getAmount(), 9);
        expect(preview.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
        expect(preview.vatAmount.getAmount()).to.equal(expectedSplit.vat);
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', ctx.highVatGroup.id);
        await VatGroup.remove(lowVatGroup);
      }
    });

    it('should reject an overlapping report and allow adjacent periods', async () => {
      const service = new DebtorService();
      const first = await service.createFineReport({ fromDate, toDate, reference: 'First' }, ctx.actor);

      let overlapError: unknown;
      try {
        await service.createFineReport({
          fromDate: new Date('2021-01-15T00:00:00.000Z'),
          toDate: new Date('2021-02-15T00:00:00.000Z'),
          reference: 'Overlap',
        }, ctx.actor);
      } catch (error) {
        overlapError = error;
      }
      expect(overlapError).to.be.instanceOf(ConflictError);

      let containingError: unknown;
      try {
        await service.createFineReport({
          fromDate: new Date('2021-01-10T00:00:00.000Z'),
          toDate: new Date('2021-01-20T00:00:00.000Z'),
          reference: 'Contained',
        }, ctx.actor);
      } catch (error) {
        containingError = error;
      }
      expect(containingError).to.be.instanceOf(ConflictError);

      let enclosingError: unknown;
      try {
        await service.createFineReport({
          fromDate: new Date('2020-12-01T00:00:00.000Z'),
          toDate: new Date('2021-03-01T00:00:00.000Z'),
          reference: 'Enclosing',
        }, ctx.actor);
      } catch (error) {
        enclosingError = error;
      }
      expect(enclosingError).to.be.instanceOf(ConflictError);

      const adjacent = await service.createFineReport({
        fromDate: toDate,
        toDate: new Date('2021-03-01T00:00:00.000Z'),
        reference: 'Adjacent',
      }, ctx.actor);
      expect(adjacent.id).to.not.equal(first.id);
      expect(await FineReport.count()).to.equal(2);
    });

    it('should reject a future or invalid period with InvalidInputError', async () => {
      const service = new DebtorService();
      const future = new Date();
      future.setDate(future.getDate() + 1);

      let futureError: unknown;
      try {
        await service.createFineReport({
          fromDate: new Date(),
          toDate: future,
          reference: 'Future',
        }, ctx.actor);
      } catch (error) {
        futureError = error;
      }
      expect(futureError).to.be.instanceOf(InvalidInputError);

      let invalidError: unknown;
      try {
        await service.createFineReport({
          fromDate: toDate,
          toDate: fromDate,
          reference: 'Reversed',
        }, ctx.actor);
      } catch (error) {
        invalidError = error;
      }
      expect(invalidError).to.be.instanceOf(InvalidInputError);
    });

    it('should create only one of two concurrent overlapping reports', async () => {
      const service = new DebtorService();
      const results = await Promise.allSettled([
        service.createFineReport({ fromDate, toDate, reference: 'Race A' }, ctx.actor),
        service.createFineReport({
          fromDate: new Date('2021-01-15T00:00:00.000Z'),
          toDate: new Date('2021-02-15T00:00:00.000Z'),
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
      expect(await FineReport.count()).to.equal(1);
    });

    it('should never delete a fine that a concurrent report covers', async () => {
      const { fine } = await makeSingleFine();
      const service = new DebtorService();
      const results = await Promise.allSettled([
        service.createFineReport({ fromDate, toDate, reference: 'Race delete' }, ctx.actor),
        service.deleteFine(fine.id, ctx.actor),
      ]);
      const [reportResult, deleteResult] = results;
      if (reportResult.status !== 'fulfilled') throw reportResult.reason;
      const report = reportResult.value;
      const dbFine = await Fine.findOne({ where: { id: fine.id } });

      if (deleteResult.status === 'fulfilled') {
        expect(dbFine).to.be.null;
        expect(report.count).to.equal(0);
      } else {
        expect(deleteResult.reason).to.be.instanceOf(ConflictError);
        expect(dbFine).to.not.be.null;
        expect(report.count).to.equal(1);
      }
    });

    it('should reject deleting a reported fine or handout but still delete unreported ones', async () => {
      const reportedEvent = await makeFines(new Date('2021-01-15T12:00:00.000Z'));
      const unreportedEvent = await makeFines(new Date('2021-03-15T12:00:00.000Z'));
      const service = new DebtorService();
      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'Reported period',
      }, ctx.actor);
      const reportedFine = reportedEvent.fines[0];
      const unreportedFine = unreportedEvent.fines[0];

      let fineError: unknown;
      try {
        await service.deleteFine(reportedFine.id, ctx.actor);
      } catch (error) {
        fineError = error;
      }
      expect(fineError).to.be.instanceOf(ConflictError);
      expect(await Fine.findOne({ where: { id: reportedFine.id } })).to.not.be.null;

      let handoutError: unknown;
      try {
        await service.deleteFineHandout(reportedEvent.id, ctx.actor);
      } catch (error) {
        handoutError = error;
      }
      expect(handoutError).to.be.instanceOf(ConflictError);
      expect(await FineHandoutEvent.findOne({ where: { id: reportedEvent.id } })).to.not.be.null;

      const reloaded = await service.getFineReportById(report.id);
      expect(reloaded.count).to.equal(reportedEvent.fines.length);
      expect(reloaded.handedOut.getAmount())
        .to.equal(reportedEvent.fines.reduce((sum, fine) => sum + fine.amount.getAmount(), 0));

      const storedUnreported = await service.getSingleFineHandoutEvent(unreportedEvent.id);
      expect(storedUnreported.reported).to.be.false;
      expect(storedUnreported.fines.every((fine) => fine.reported)).to.be.false;

      expect(await service.deleteFine(unreportedFine.id, ctx.actor)).to.not.be.undefined;
      expect(await Fine.findOne({ where: { id: unreportedFine.id } })).to.be.null;
      expect(await service.deleteFineHandout(unreportedEvent.id, ctx.actor)).to.not.be.undefined;
      expect(await FineHandoutEvent.findOne({ where: { id: unreportedEvent.id } })).to.be.null;
    });

    it('should keep a reported waiver and add the increase, leaving the stored report unchanged', async () => {
      const { fine, userId } = await makeSingleFine();
      const total = fine.amount.getAmount();
      const firstAmount = Math.max(1, Math.floor(total / 4));
      const raisedAmount = Math.max(firstAmount + 1, Math.floor(total / 2));
      expect(raisedAmount).to.be.lessThan(total);

      const service = new DebtorService();
      await service.waiveFines(userId, {
        amount: { amount: firstAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const firstWaivers = await groupWaivers(userId);
      expect(firstWaivers).to.have.lengthOf(1);
      const firstWaiverId = firstWaivers[0].id;
      await setTransferCreatedAt(firstWaiverId, new Date('2021-01-20T12:00:00.000Z'));

      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'First report',
      }, ctx.actor);

      await service.waiveFines(userId, {
        amount: { amount: raisedAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const waivers = await groupWaivers(userId);
      expect(waivers).to.have.lengthOf(2);
      const firstWaiver = waivers.find((transfer) => transfer.id === firstWaiverId);
      expect(firstWaiver).to.not.be.undefined;
      expect(firstWaiver.amountInclVat.getAmount()).to.equal(firstAmount);
      const addedWaiver = waivers.find((transfer) => transfer.id !== firstWaiverId);
      expect(addedWaiver.amountInclVat.getAmount()).to.equal(raisedAmount - firstAmount);
      expect(waivers.reduce((sum, transfer) => sum + transfer.amountInclVat.getAmount(), 0))
        .to.equal(raisedAmount);

      const balance = await new BalanceService().getBalance(userId);
      expect(balance.fineWaived.amount).to.equal(raisedAmount);

      const reloaded = await service.getFineReportById(report.id);
      expect(reloaded.waivedCount).to.equal(1);
      expect(reloaded.waivedAmount.getAmount()).to.equal(firstAmount);
      expect(reloaded.totalInclVat.getAmount()).to.equal(total - firstAmount);
      expect(reloaded.vatAmount.getAmount()).to.equal(splitVat(total - firstAmount, 21).vat);
      const pdfBefore = await new FineReportPdfService().getParameters(reloaded);
      expect(pdfBefore.waivedAmount).to.equal(
        DineroTransformer.Instance.from(firstAmount).toFormat(),
      );
      expect(pdfBefore.totalInclVat).to.equal(
        DineroTransformer.Instance.from(total - firstAmount).toFormat(),
      );

      await setTransferCreatedAt(addedWaiver.id, new Date('2021-02-15T12:00:00.000Z'));
      const nextReport = await service.createFineReport({
        fromDate: toDate,
        toDate: new Date('2021-03-01T00:00:00.000Z'),
        reference: 'Next report',
      }, ctx.actor);
      expect(nextReport.handedOut.getAmount()).to.equal(0);
      expect(nextReport.waivedCount).to.equal(1);
      expect(nextReport.waivedAmount.getAmount()).to.equal(raisedAmount - firstAmount);
      expect(nextReport.totalInclVat.getAmount()).to.equal(-(raisedAmount - firstAmount));
      const expectedSplit = splitVat(-(raisedAmount - firstAmount), 21);
      expect(nextReport.totalExclVat.getAmount()).to.equal(expectedSplit.exclVat);
      expect(nextReport.vatAmount.getAmount()).to.equal(expectedSplit.vat);
    });

    it('should reject lowering a waiver below the reported amount and keep unreported waivers replaceable', async () => {
      const { fine, userId } = await makeSingleFine();
      const total = fine.amount.getAmount();
      const reportedAmount = Math.max(1, Math.floor(total / 4));
      const raisedAmount = Math.max(reportedAmount + 1, Math.floor(total / 2));
      expect(raisedAmount).to.be.lessThan(total);

      const service = new DebtorService();
      await service.waiveFines(userId, {
        amount: { amount: reportedAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const firstWaivers = await groupWaivers(userId);
      expect(firstWaivers).to.have.lengthOf(1);
      const reportedWaiverId = firstWaivers[0].id;
      await setTransferCreatedAt(reportedWaiverId, new Date('2021-01-20T12:00:00.000Z'));

      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'Reported waiver',
      }, ctx.actor);

      const lowAmount = Math.max(1, Math.floor(reportedAmount / 2));
      expect(lowAmount).to.be.lessThan(reportedAmount);
      let loweringError: unknown;
      try {
        await service.waiveFines(userId, {
          amount: { amount: lowAmount, currency: 'EUR', precision: 2 },
        }, ctx.actor);
      } catch (error) {
        loweringError = error;
      }
      expect(loweringError).to.be.instanceOf(ReportedWaiverError);
      const afterConflict = await groupWaivers(userId);
      expect(afterConflict).to.have.lengthOf(1);
      expect(afterConflict[0].id).to.equal(reportedWaiverId);
      expect(afterConflict[0].amountInclVat.getAmount()).to.equal(reportedAmount);

      await service.waiveFines(userId, {
        amount: { amount: raisedAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const raisedWaivers = await groupWaivers(userId);
      expect(raisedWaivers).to.have.lengthOf(2);
      const unreportedAmount = raisedAmount - reportedAmount;
      const intermediateAmount = reportedAmount
        + Math.max(1, Math.floor((raisedAmount - reportedAmount) / 2));
      expect(intermediateAmount).to.be.greaterThan(reportedAmount);
      expect(intermediateAmount).to.be.lessThan(raisedAmount);

      await service.waiveFines(userId, {
        amount: { amount: intermediateAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const loweredWaivers = await groupWaivers(userId);
      expect(loweredWaivers).to.have.lengthOf(2);
      expect(loweredWaivers.some((transfer) => transfer.id === reportedWaiverId)).to.be.true;
      const remainingWaivers = loweredWaivers.filter((transfer) => transfer.id !== reportedWaiverId);
      expect(remainingWaivers).to.have.lengthOf(1);
      expect(remainingWaivers[0].amountInclVat.getAmount())
        .to.equal(intermediateAmount - reportedAmount);
      expect(loweredWaivers.reduce((sum, transfer) => sum + transfer.amountInclVat.getAmount(), 0))
        .to.equal(intermediateAmount);

      const balance = await new BalanceService().getBalance(userId);
      expect(balance.fineWaived.amount).to.equal(intermediateAmount);

      expect(loweredWaivers.every((transfer) => transfer.amountInclVat.getAmount() !== unreportedAmount
        || transfer.id === reportedWaiverId)).to.be.true;

      const reloaded = await service.getFineReportById(report.id);
      expect(reloaded.waivedCount).to.equal(1);
      expect(reloaded.waivedAmount.getAmount()).to.equal(reportedAmount);
    });

    it('should list stored reports newest first, paginate, and find by id', async () => {
      const service = new DebtorService();
      const first = await service.createFineReport({ fromDate, toDate, reference: 'Older' }, ctx.actor);
      const second = await service.createFineReport({
        fromDate: toDate,
        toDate: new Date('2021-03-01T00:00:00.000Z'),
        reference: 'Newer',
      }, ctx.actor);

      const [reports, count] = await service.getFineReports();
      expect(count).to.equal(2);
      expect(reports.map((report) => report.id)).to.deep.equal([second.id, first.id]);
      expect(reports.every((report) => report.createdBy.id === ctx.actor.id)).to.be.true;

      const [page, pageCount] = await service.getFineReports({ take: 1, skip: 1 });
      expect(pageCount).to.equal(2);
      expect(page).to.have.lengthOf(1);
      expect(page[0].id).to.equal(first.id);

      expect((await service.getFineReportById(first.id)).reference).to.equal('Older');
      expect(await service.getFineReportById(9999999)).to.be.undefined;
    });

    it('should include a fine dated exactly on fromDate and exclude one dated exactly on toDate', async () => {
      const from = await makeSingleFine(fromDate);
      const to = await makeSingleFine(toDate);
      const service = new DebtorService();
      const report = await service.createFineReport({ fromDate, toDate, reference: 'Boundaries' }, ctx.actor);

      expect(report.count).to.equal(1);
      expect(report.handedOut.getAmount()).to.equal(from.fine.amount.getAmount());
      expect((await service.getSingleFineHandoutEvent(from.event.id)).fines[0].reported).to.be.true;
      expect((await service.getSingleFineHandoutEvent(to.event.id)).fines[0].reported).to.be.false;
    });

    it('should compare timestamps without fractional seconds at the period boundaries', async () => {
      const setRaw = async (transferId: number, date: Date): Promise<void> => {
        if (Config.get().database.isSqlite) {
          await ctx.connection.query(
            'UPDATE `transfer` SET `createdAt` = ? WHERE `id` = ?',
            [toMySQLString(date).slice(0, 19), transferId],
          );
        } else {
          await setTransferCreatedAt(transferId, date);
        }
      };
      const from = await makeSingleFine(fromDate);
      const to = await makeSingleFine(toDate);
      await setRaw(from.fine.transfer.id, fromDate);
      await setRaw(to.fine.transfer.id, toDate);

      const service = new DebtorService();
      const report = await service.createFineReport({ fromDate, toDate, reference: 'No fraction' }, ctx.actor);

      expect(report.count).to.equal(1);
      expect((await service.getSingleFineHandoutEvent(from.event.id)).fines[0].reported).to.be.true;
      expect((await service.getSingleFineHandoutEvent(to.event.id)).fines[0].reported).to.be.false;
    });

    it('should split VAT over the period total rather than per fine', async () => {
      const amount = 500;
      for (let i = 0; i < 5; i += 1) {
        const { fine } = await makeSingleFine();
        await setFineAmount(fine, amount);
      }

      const report = await new DebtorService().createFineReport({
        fromDate,
        toDate,
        reference: 'VAT split',
      }, ctx.actor);
      const total = splitVat(amount * 5, 21);
      const perFineSplit = splitVat(amount, 21);
      const perFine = {
        exclVat: perFineSplit.exclVat * 5,
        vat: perFineSplit.vat * 5,
      };

      expect(perFine.exclVat).to.not.equal(total.exclVat);
      expect(perFine.vat).to.not.equal(total.vat);
      expect(report.count).to.equal(5);
      expect(report.handedOut.getAmount()).to.equal(amount * 5);
      expect(report.totalInclVat.getAmount()).to.equal(amount * 5);
      expect(report.totalExclVat.getAmount()).to.equal(2066);
      expect(report.vatAmount.getAmount()).to.equal(434);
      expect(report.totalExclVat.getAmount()).to.equal(total.exclVat);
      expect(report.vatAmount.getAmount()).to.equal(total.vat);
    });

    it('should count one fine group once when multiple waiver transfers fall in the period', async () => {
      const { fine, userId } = await makeSingleFine();
      const total = fine.amount.getAmount();
      const firstAmount = Math.max(1, Math.floor(total / 4));
      const raisedAmount = Math.max(firstAmount + 1, Math.floor(total / 2));
      expect(raisedAmount).to.be.lessThan(total);

      const service = new DebtorService();
      await service.waiveFines(userId, {
        amount: { amount: firstAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const firstWaivers = await groupWaivers(userId);
      expect(firstWaivers).to.have.lengthOf(1);
      await setTransferCreatedAt(firstWaivers[0].id, new Date('2021-01-20T12:00:00.000Z'));

      await service.waiveFines(userId, {
        amount: { amount: raisedAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const waivers = await groupWaivers(userId);
      expect(waivers).to.have.lengthOf(2);
      const added = waivers.find((transfer) => transfer.id !== firstWaivers[0].id);
      expect(added).to.not.be.undefined;
      await setTransferCreatedAt(added.id, new Date('2021-01-21T12:00:00.000Z'));

      const preview = await service.getFineReport(fromDate, toDate);
      expect(preview.waivedCount).to.equal(1);
      expect(preview.waivedAmount.getAmount()).to.equal(raisedAmount);

      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'One group',
      }, ctx.actor);
      expect(report.waivedCount).to.equal(1);
      expect(report.waivedAmount.getAmount()).to.equal(raisedAmount);
      expect(report.totalInclVat.getAmount()).to.equal(fine.amount.getAmount() - raisedAmount);
      const totalSplit = splitVat(report.totalInclVat.getAmount(), 21);
      expect(report.totalExclVat.getAmount()).to.equal(totalSplit.exclVat);
      expect(report.vatAmount.getAmount()).to.equal(totalSplit.vat);
    });

    it('should include fines of a handout that is still in progress when the report is created', async () => {
      const referenceDate = new Date('2021-01-30');
      const service = new DebtorService();
      const usersToFine = await service.calculateFinesOnDate({ referenceDates: [referenceDate, new Date()] });
      expect(usersToFine.length).to.be.greaterThan(0);
      // The handout locks its own actor and the fined users. A report by one of them would wait
      // for the handout anyway, so somebody else has to make it.
      const reporter = ctx.users.find((user) => (
        user.id !== ctx.actor.id && !usersToFine.some(({ id }) => id === user.id)
      ));
      expect(reporter).to.not.be.undefined;
      await ctx.connection.query(
        'UPDATE `fine_handout_event` SET `createdAt` = ?',
        [toMySQLString(new Date('2020-01-01'))],
      );

      let handoutReachedLog!: () => void;
      const reachedLog = new Promise<void>((resolve) => { handoutReachedLog = resolve; });
      let releaseHandout!: () => void;
      const handoutReleased = new Promise<void>((resolve) => { releaseHandout = resolve; });
      const originalLog = AuditService.prototype.log;
      sandbox.stub(AuditService.prototype, 'log').callsFake(async function (this: AuditService, actor, event): Promise<AuditLogEntry> {
        if (event.action === AuditAction.FINE_HANDOUT) {
          handoutReachedLog();
          await handoutReleased;
        }
        return originalLog.call(this, actor, event);
      });

      let handoutPromise: Promise<FineHandoutEvent> | undefined;
      try {
        handoutPromise = service.handOutFines({
          userIds: usersToFine.map((user) => user.id),
          referenceDate,
        }, ctx.actor);
        await reachedLog;
        await new Promise((resolve) => setTimeout(resolve, 10));
        const reportPromise = service.createFineReport({
          fromDate: new Date('2021-01-01T00:00:00.000Z'),
          toDate: new Date(),
          reference: 'During handout',
        }, reporter);
        await new Promise((resolve) => setTimeout(resolve, 50));
        releaseHandout();
        const [event, report] = await Promise.all([handoutPromise, reportPromise]);

        expect(event.fines).to.not.be.empty;
        expect(report.count).to.equal(event.fines.length);
        expect(report.handedOut.getAmount()).to.equal(
          event.fines.reduce((sum, fine) => sum + fine.amount.getAmount(), 0),
        );
        const storedEvent = await service.getSingleFineHandoutEvent(event.id);
        expect(storedEvent.fines.every((fine) => fine.reported)).to.be.true;
      } finally {
        releaseHandout();
        await Promise.allSettled([handoutPromise]);
      }
    });

    it('should cancel a report, keep its PDFs and files, record it, and free its fines and period', async () => {
      let reportId: number | undefined;
      try {
        const { event, fine } = await makeSingleFine();
        const service = new DebtorService();
        expect(await service.deleteFineReport(9999999, ctx.actor)).to.be.undefined;

        const report = await service.createFineReport({
          fromDate,
          toDate,
          reference: 'Cancel me',
        }, ctx.actor);
        reportId = report.id;
        expect(report.cancelledAt).to.be.null;
        expect((await service.getSingleFineHandoutEvent(event.id)).fines[0].reported).to.be.true;

        fs.mkdirSync(FINE_REPORT_PDF_LOCATION, { recursive: true });
        sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
        await new FineReportPdfService().storeIssued(report);
        const pdf = await FineReportPdf.findOneOrFail({ where: { fineReport: { id: report.id } } });
        expect(fs.existsSync(pdf.location)).to.be.true;

        const cancelled = await service.deleteFineReport(report.id, ctx.actor);
        expect(cancelled).to.not.be.undefined;
        expect(cancelled.id).to.equal(report.id);
        expect(cancelled.reference).to.equal('Cancel me');
        expect(cancelled.cancelledAt).to.be.instanceOf(Date);
        expect(cancelled.version).to.be.greaterThan(report.version);
        expect(cancelled.createdBy.id).to.equal(ctx.actor.id);

        const stored = await FineReport.findOne({ where: { id: report.id } });
        expect(stored).to.not.be.null;
        expect(stored.cancelledAt).to.be.instanceOf(Date);
        expect(stored.cancelledAt.getTime()).to.equal(cancelled.cancelledAt.getTime());
        expect(stored.version).to.equal(cancelled.version);
        expect(await FineReportPdf.findOne({ where: { id: pdf.id } })).to.not.be.null;
        await new Promise((resolve) => setImmediate(resolve));
        expect(fs.existsSync(pdf.location)).to.be.true;

        const entry = await AuditLogEntry.findOne({
          where: { action: AuditAction.FINE_REPORT_DELETE, entityId: String(report.id) },
          order: { id: 'DESC' },
        });
        expect(entry).to.not.be.null;
        expect(entry.entityType).to.equal(AuditEntityType.FINE_REPORT);
        expect(entry.actor.id).to.equal(ctx.actor.id);
        expect(entry.changes).to.deep.equal({
          fromDate: report.fromDate.toISOString(),
          toDate: report.toDate.toISOString(),
          reference: report.reference,
          count: report.count,
          handedOut: report.handedOut.toObject(),
          waivedCount: report.waivedCount,
          waivedAmount: report.waivedAmount.toObject(),
          totalInclVat: report.totalInclVat.toObject(),
          totalExclVat: report.totalExclVat.toObject(),
          vatAmount: report.vatAmount.toObject(),
          vatPercentage: report.vatPercentage,
        });

        const storedEvent = await service.getSingleFineHandoutEvent(event.id);
        expect(storedEvent.reported).to.be.false;
        expect(storedEvent.fines[0].reported).to.be.false;

        const replacement = await service.createFineReport({
          fromDate,
          toDate,
          reference: 'Replacement',
        }, ctx.actor);
        expect(replacement.id).to.be.greaterThan(report.id);
        expect(replacement.count).to.equal(1);

        await service.deleteFineReport(replacement.id, ctx.actor);
        expect(await service.deleteFine(fine.id, ctx.actor)).to.not.be.undefined;
        expect(await Fine.findOne({ where: { id: fine.id } })).to.be.null;
      } finally {
        if (reportId !== undefined) await removeStoredPdfFiles(reportId);
      }
    });

    it('should keep the report, its PDF row and its file when the audit entry cannot be written', async () => {
      let reportId: number | undefined;
      try {
        const service = new DebtorService();
        const report = await service.createFineReport({
          fromDate,
          toDate,
          reference: 'Keep me',
        }, ctx.actor);
        reportId = report.id;
        fs.mkdirSync(FINE_REPORT_PDF_LOCATION, { recursive: true });
        sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
        await new FineReportPdfService().storeIssued(report);
        const pdf = await FineReportPdf.findOneOrFail({ where: { fineReport: { id: report.id } } });
        expect(fs.existsSync(pdf.location)).to.be.true;

        sandbox.stub(AuditService.prototype, 'log').rejects(new Error('audit insert failed'));
        await expect(service.deleteFineReport(report.id, ctx.actor)).to.be.rejectedWith('audit insert failed');
        await new Promise((resolve) => setImmediate(resolve));

        const stored = await FineReport.findOne({ where: { id: report.id } });
        expect(stored).to.not.be.null;
        expect(stored.cancelledAt).to.be.null;
        expect(stored.version).to.equal(report.version);
        expect(await FineReportPdf.findOne({ where: { id: pdf.id } })).to.not.be.null;
        expect(fs.existsSync(pdf.location)).to.be.true;
        expect(await AuditLogEntry.count({
          where: { action: AuditAction.FINE_REPORT_DELETE, entityId: String(report.id) },
        })).to.equal(0);
      } finally {
        if (reportId !== undefined) await removeStoredPdfFiles(reportId);
      }
    });

    it('should add a PDF version and audit entry when the reference is edited, leaving the totals, counts, period and VAT percentage unchanged', async () => {
      let reportId: number | undefined;
      try {
        const { fine } = await makeSingleFine();
        fs.mkdirSync(FINE_REPORT_PDF_LOCATION, { recursive: true });
        const bytes = [Buffer.from('PDF version A'), Buffer.from('PDF version B')];
        const compile = sandbox.stub(PdfCompiler, 'compile');
        compile.onCall(0).resolves(bytes[0]);
        compile.onCall(1).resolves(bytes[1]);

        const service = new DebtorService();
        const pdfService = new FineReportPdfService();
        const report = await service.createFineReport({
          fromDate,
          toDate,
          reference: 'Original reference',
        }, ctx.actor);
        reportId = report.id;
        expect(report.count).to.equal(1);
        expect(report.handedOut.getAmount()).to.equal(fine.amount.getAmount());
        await pdfService.storeIssued(report);
        const [firstPdf] = await pdfService.getVersions(report.id);
        expect(firstPdf).to.not.be.undefined;

        const updated = await service.updateFineReport(report.id, {
          reference: 'Edited reference',
        }, ctx.actor);
        expect(updated).to.not.be.undefined;
        expect(updated.reference).to.equal('Edited reference');
        await pdfService.storeIssued(updated);

        const versions = await pdfService.getVersions(report.id);
        expect(versions).to.have.lengthOf(2);
        expect(versions[0].id).to.not.equal(versions[1].id);
        expect(versions[0].hash).to.not.equal(versions[1].hash);
        expect(versions[0].documentVersion).to.be.greaterThan(versions[1].documentVersion);
        const oldVersion = versions.find((version) => version.id === firstPdf.id);
        expect(oldVersion).to.not.be.undefined;
        const newVersion = versions.find((version) => version.id !== firstPdf.id);
        expect(newVersion).to.not.be.undefined;
        expect(oldVersion.location).to.equal(firstPdf.location);
        expect(oldVersion.documentVersion).to.equal(firstPdf.documentVersion);
        expect(versions.map((version) => version.id)).to.deep.equal([newVersion.id, oldVersion.id]);
        expect((await pdfService.readVersion(oldVersion)).toString()).to.equal(bytes[0].toString());
        expect((await pdfService.readVersion(newVersion)).toString()).to.equal(bytes[1].toString());

        expect(updated.fromDate.getTime()).to.equal(report.fromDate.getTime());
        expect(updated.toDate.getTime()).to.equal(report.toDate.getTime());
        expect(updated.count).to.equal(report.count);
        expect(updated.handedOut.toObject()).to.deep.equal(report.handedOut.toObject());
        expect(updated.waivedCount).to.equal(report.waivedCount);
        expect(updated.waivedAmount.toObject()).to.deep.equal(report.waivedAmount.toObject());
        expect(updated.totalInclVat.toObject()).to.deep.equal(report.totalInclVat.toObject());
        expect(updated.totalExclVat.toObject()).to.deep.equal(report.totalExclVat.toObject());
        expect(updated.vatAmount.toObject()).to.deep.equal(report.vatAmount.toObject());
        expect(updated.vatPercentage).to.equal(report.vatPercentage);

        const entry = await AuditLogEntry.findOne({
          where: { action: AuditAction.FINE_REPORT_UPDATE, entityId: String(report.id) },
          order: { id: 'DESC' },
        });
        expect(entry).to.not.be.null;
        expect(entry.entityType).to.equal(AuditEntityType.FINE_REPORT);
        expect(entry.actor.id).to.equal(ctx.actor.id);
        expect(entry.changes).to.deep.equal({
          reference: { before: 'Original reference', after: 'Edited reference' },
        });
      } finally {
        if (reportId !== undefined) await removeStoredPdfFiles(reportId);
      }
    });

    it('should add a CANCELLED PDF version when a report is cancelled', async () => {
      let reportId: number | undefined;
      try {
        fs.mkdirSync(FINE_REPORT_PDF_LOCATION, { recursive: true });
        const htmls: string[] = [];
        sandbox.stub(PdfCompiler, 'compile').callsFake(async (html: string): Promise<Buffer> => {
          htmls.push(html);
          return Buffer.from(`PDF version ${htmls.length}`);
        });

        const service = new DebtorService();
        const pdfService = new FineReportPdfService();
        const report = await service.createFineReport({
          fromDate,
          toDate,
          reference: 'Cancel with PDF',
        }, ctx.actor);
        reportId = report.id;
        await pdfService.storeIssued(report);

        const cancelled = await service.deleteFineReport(report.id, ctx.actor);
        expect(cancelled).to.not.be.undefined;
        await pdfService.storeIssued(cancelled);

        const versions = await pdfService.getVersions(report.id);
        expect(versions).to.have.lengthOf(2);
        expect(versions[0].id).to.not.equal(versions[1].id);
        expect(versions[0].documentVersion).to.be.greaterThan(versions[1].documentVersion);
        expect(htmls).to.have.lengthOf(2);
        expect(htmls[0]).to.not.include('class="watermark"');
        expect(htmls[1]).to.include('class="watermark"');
        expect(htmls[1]).to.include('CANCELLED');
      } finally {
        if (reportId !== undefined) await removeStoredPdfFiles(reportId);
      }
    });

    it('should write nothing when the reference is unchanged, keeping the version and adding no PDF version', async () => {
      let reportId: number | undefined;
      try {
        fs.mkdirSync(FINE_REPORT_PDF_LOCATION, { recursive: true });
        const compile = sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

        const service = new DebtorService();
        const pdfService = new FineReportPdfService();
        const report = await service.createFineReport({
          fromDate,
          toDate,
          reference: 'Same reference',
        }, ctx.actor);
        reportId = report.id;
        await pdfService.storeIssued(report);
        const versionsBefore = await pdfService.getVersions(report.id);
        expect(versionsBefore).to.have.lengthOf(1);

        const updated = await service.updateFineReport(report.id, {
          reference: 'Same reference',
        }, ctx.actor);
        expect(updated).to.not.be.undefined;
        expect(updated.reference).to.equal('Same reference');
        expect(updated.cancelledAt).to.be.null;
        expect(updated.version).to.equal(report.version);
        expect(updated.createdBy.id).to.equal(ctx.actor.id);

        const stored = await FineReport.findOne({ where: { id: report.id } });
        expect(stored.version).to.equal(report.version);
        expect(await AuditLogEntry.count({
          where: { action: AuditAction.FINE_REPORT_UPDATE, entityId: String(report.id) },
        })).to.equal(0);

        await pdfService.storeIssued(updated);
        const versionsAfter = await pdfService.getVersions(report.id);
        expect(versionsAfter).to.have.lengthOf(1);
        expect(versionsAfter[0].id).to.equal(versionsBefore[0].id);
        expect(compile.callCount).to.equal(1);
      } finally {
        if (reportId !== undefined) await removeStoredPdfFiles(reportId);
      }
    });

    it('should return undefined for an unknown report and conflict on a cancelled report without changing it', async () => {
      const service = new DebtorService();
      expect(await service.updateFineReport(9999999, { reference: 'Missing' }, ctx.actor)).to.be.undefined;

      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'Cancelled once',
      }, ctx.actor);
      const cancelled = await service.deleteFineReport(report.id, ctx.actor);
      expect(cancelled).to.not.be.undefined;
      expect(cancelled.cancelledAt).to.be.instanceOf(Date);
      const cancelledAt = cancelled.cancelledAt.getTime();
      const version = cancelled.version;

      await expect(service.updateFineReport(report.id, {
        reference: 'Changed after cancel',
      }, ctx.actor)).to.be.rejectedWith(ConflictError);
      await expect(service.deleteFineReport(report.id, ctx.actor)).to.be.rejectedWith(ConflictError);

      const stored = await FineReport.findOne({ where: { id: report.id } });
      expect(stored.reference).to.equal('Cancelled once');
      expect(stored.cancelledAt).to.be.instanceOf(Date);
      expect(stored.cancelledAt.getTime()).to.equal(cancelledAt);
      expect(stored.version).to.equal(version);
    });

    it('should roll back an update when the audit entry cannot be written', async () => {
      const service = new DebtorService();
      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'Before failure',
      }, ctx.actor);

      sandbox.stub(AuditService.prototype, 'log').rejects(new Error('audit insert failed'));
      await expect(service.updateFineReport(report.id, {
        reference: 'After failure',
      }, ctx.actor)).to.be.rejectedWith('audit insert failed');

      const stored = await FineReport.findOne({ where: { id: report.id } });
      expect(stored.reference).to.equal('Before failure');
      expect(stored.cancelledAt).to.be.null;
      expect(stored.version).to.equal(report.version);
      expect(await AuditLogEntry.count({
        where: { action: AuditAction.FINE_REPORT_UPDATE, entityId: String(report.id) },
      })).to.equal(0);
    });

    it('should cancel a report once when two deletes run simultaneously', async () => {
      const service = new DebtorService();
      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'Concurrent cancel',
      }, ctx.actor);

      const results = await Promise.allSettled([
        service.deleteFineReport(report.id, ctx.actor),
        service.deleteFineReport(report.id, ctx.actor),
      ]);

      const fulfilled = results.filter((result) => result.status === 'fulfilled');
      const rejected = results.filter((result) => result.status === 'rejected');
      expect(fulfilled).to.have.lengthOf(1);
      expect(rejected).to.have.lengthOf(1);
      if (rejected[0].status === 'rejected') {
        expect(rejected[0].reason).to.be.instanceOf(ConflictError);
      }
      expect(await AuditLogEntry.count({
        where: { action: AuditAction.FINE_REPORT_DELETE, entityId: String(report.id) },
      })).to.equal(1);
      const stored = await FineReport.findOne({ where: { id: report.id } });
      expect(stored.cancelledAt).to.be.instanceOf(Date);
    });

    it('should reject lowering a reported waiver until the report is cancelled', async () => {
      const { fine, userId } = await makeSingleFine();
      const total = fine.amount.getAmount();
      const reportedAmount = Math.max(1, Math.floor(total / 4));
      const lowAmount = Math.max(1, Math.floor(reportedAmount / 2));
      expect(lowAmount).to.be.lessThan(reportedAmount);

      const service = new DebtorService();
      await service.waiveFines(userId, {
        amount: { amount: reportedAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const firstWaivers = await groupWaivers(userId);
      expect(firstWaivers).to.have.lengthOf(1);
      const reportedWaiverId = firstWaivers[0].id;
      await setTransferCreatedAt(reportedWaiverId, new Date('2021-01-20T12:00:00.000Z'));

      const report = await service.createFineReport({
        fromDate,
        toDate,
        reference: 'Reported waiver',
      }, ctx.actor);

      await expect(service.waiveFines(userId, {
        amount: { amount: lowAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor)).to.be.rejectedWith(ReportedWaiverError);
      const afterConflict = await groupWaivers(userId);
      expect(afterConflict).to.have.lengthOf(1);
      expect(afterConflict[0].id).to.equal(reportedWaiverId);
      expect(afterConflict[0].amountInclVat.getAmount()).to.equal(reportedAmount);

      const cancelled = await service.deleteFineReport(report.id, ctx.actor);
      expect(cancelled).to.not.be.undefined;

      await service.waiveFines(userId, {
        amount: { amount: lowAmount, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const lowered = await groupWaivers(userId);
      expect(lowered).to.have.lengthOf(1);
      expect(lowered[0].amountInclVat.getAmount()).to.equal(lowAmount);
      const balance = await new BalanceService().getBalance(userId);
      expect(balance.fineWaived.amount).to.equal(lowAmount);
    });

    it('should throw HighVatGroupNotConfiguredError for preview and create when the VAT group is missing', async () => {
      const service = new DebtorService();
      await ServerSettingsStore.getInstance().setSetting('highVatGroupId', 999999999);
      try {
        await expect(service.getFineReport(fromDate, toDate))
          .to.be.rejectedWith(HighVatGroupNotConfiguredError);
        await expect(service.createFineReport({
          fromDate,
          toDate,
          reference: 'Missing VAT',
        }, ctx.actor)).to.be.rejectedWith(HighVatGroupNotConfiguredError);
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', ctx.highVatGroup.id);
      }
    });

    it('should lower or remove an unreported waiver when deleting an unreported fine', async () => {
      const unreportedDate = new Date('2021-03-15T12:00:00.000Z');
      const first = await makeSingleFine(unreportedDate);
      const second = await makeSingleFine(unreportedDate);
      expect(second.userId).to.equal(first.userId);
      await setFineAmount(first.fine, 500);
      await setFineAmount(second.fine, 500);

      const service = new DebtorService();
      await service.waiveFines(first.userId, {
        amount: { amount: 300, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const firstWaivers = await groupWaivers(first.userId);
      expect(firstWaivers).to.have.lengthOf(1);
      const reportedWaiverId = firstWaivers[0].id;
      await setTransferCreatedAt(reportedWaiverId, new Date('2021-01-20T12:00:00.000Z'));
      await service.createFineReport({ fromDate, toDate, reference: 'Reported waiver' }, ctx.actor);

      await service.waiveFines(first.userId, {
        amount: { amount: 600, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const raisedWaivers = await groupWaivers(first.userId);
      expect(raisedWaivers).to.have.lengthOf(2);
      const added = raisedWaivers.find((transfer) => transfer.id !== reportedWaiverId);
      expect(added).to.not.be.undefined;
      await setTransferCreatedAt(added.id, new Date('2021-02-15T12:00:00.000Z'));

      expect(await service.deleteFine(first.fine.id, ctx.actor)).to.not.be.undefined;
      expect(await Fine.findOne({ where: { id: first.fine.id } })).to.be.null;

      const waivers = await groupWaivers(first.userId);
      const reported = waivers.find((transfer) => transfer.id === reportedWaiverId);
      expect(reported).to.not.be.undefined;
      expect(reported.amountInclVat.getAmount()).to.equal(300);
      const unreported = waivers.filter((transfer) => transfer.id !== reportedWaiverId);
      expect(unreported).to.have.lengthOf(1);
      expect(unreported[0].amountInclVat.getAmount()).to.equal(200);
    });

    it('should throw ReportedWaiverError and keep everything when deleting an unreported fine leaves too little for a reported waiver', async () => {
      const unreportedDate = new Date('2021-03-15T12:00:00.000Z');
      const first = await makeSingleFine(unreportedDate);
      const second = await makeSingleFine(unreportedDate);
      expect(second.userId).to.equal(first.userId);
      await setFineAmount(first.fine, 500);
      await setFineAmount(second.fine, 500);

      const service = new DebtorService();
      await service.waiveFines(first.userId, {
        amount: { amount: 600, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const firstWaivers = await groupWaivers(first.userId);
      expect(firstWaivers).to.have.lengthOf(1);
      const reportedWaiverId = firstWaivers[0].id;
      await setTransferCreatedAt(reportedWaiverId, new Date('2021-01-20T12:00:00.000Z'));
      await service.createFineReport({ fromDate, toDate, reference: 'Reported waiver' }, ctx.actor);

      await service.waiveFines(first.userId, {
        amount: { amount: 700, currency: 'EUR', precision: 2 },
      }, ctx.actor);
      const waiversBefore = await groupWaivers(first.userId);
      expect(waiversBefore).to.have.lengthOf(2);
      const added = waiversBefore.find((transfer) => transfer.id !== reportedWaiverId);
      expect(added).to.not.be.undefined;
      await setTransferCreatedAt(added.id, new Date('2021-02-15T12:00:00.000Z'));
      const currentFinesBefore = (await User.findOne({
        where: { id: first.userId },
        relations: { currentFines: true },
      })).currentFines?.id;

      await expect(service.deleteFine(first.fine.id, ctx.actor)).to.be.rejectedWith(ReportedWaiverError);

      expect(await Fine.findOne({ where: { id: first.fine.id } })).to.not.be.null;
      expect(await Transfer.findOne({ where: { id: first.fine.transfer.id } })).to.not.be.null;
      const waiversAfter = await groupWaivers(first.userId);
      expect(waiversAfter.map((transfer) => transfer.id).sort())
        .to.deep.equal(waiversBefore.map((transfer) => transfer.id).sort());
      expect(waiversAfter.find((transfer) => transfer.id === reportedWaiverId).amountInclVat.getAmount())
        .to.equal(600);
      expect(waiversAfter.find((transfer) => transfer.id === added.id).amountInclVat.getAmount())
        .to.equal(100);
      const currentFinesAfter = (await User.findOne({
        where: { id: first.userId },
        relations: { currentFines: true },
      })).currentFines?.id;
      expect(currentFinesAfter).to.equal(currentFinesBefore);
    });

    it('should never delete a handout that a concurrent report covers', async () => {
      const { event } = await makeSingleFine();
      const service = new DebtorService();
      const results = await Promise.allSettled([
        service.createFineReport({ fromDate, toDate, reference: 'Race handout delete' }, ctx.actor),
        service.deleteFineHandout(event.id, ctx.actor),
      ]);
      const [reportResult, deleteResult] = results;
      if (reportResult.status !== 'fulfilled') throw reportResult.reason;
      const report = reportResult.value;
      const storedEvent = await FineHandoutEvent.findOne({ where: { id: event.id } });

      if (deleteResult.status === 'fulfilled') {
        expect(storedEvent).to.be.null;
        expect(report.count).to.equal(0);
      } else {
        expect(deleteResult.reason).to.be.instanceOf(ConflictError);
        expect(storedEvent).to.not.be.null;
        expect(report.count).to.equal(1);
      }
    });
  });

  describe('asFineResponse', () => {
    it('should include fineHandoutEventId and referenceDate when the event is present', () => {
      const fine = ctx.fines[0];
      const response = DebtorService.asFineResponse(fine);
      expect(response.fineHandoutEventId).to.equal(fine.fineHandoutEvent.id);
      expect(response.referenceDate).to.equal(fine.fineHandoutEvent.referenceDate.toISOString());

      const fallbackEvent = {
        id: 77,
        referenceDate: new Date('2025-03-15T00:00:00Z'),
      } as any;
      const fineWithoutEvent = Object.assign(new Fine(), fine, { fineHandoutEvent: undefined });
      const fallbackResponse = DebtorService.asFineResponse(fineWithoutEvent, fallbackEvent);
      expect(fallbackResponse.fineHandoutEventId).to.equal(77);
      expect(fallbackResponse.referenceDate).to.equal('2025-03-15T00:00:00.000Z');
    });
    it('should include referenceBalance only when it is known', () => {
      const fine = ctx.fines[0];
      const withBalance = Object.assign(new Fine(), fine, { referenceBalance: dinero({ amount: -2750 }) });
      expect(DebtorService.asFineResponse(withBalance).referenceBalance)
        .to.deep.equal(dinero({ amount: -2750 }).toObject());

      const zeroBalance = Object.assign(new Fine(), fine, { referenceBalance: dinero({ amount: 0 }) });
      expect(DebtorService.asFineResponse(zeroBalance).referenceBalance)
        .to.deep.equal(dinero({ amount: 0 }).toObject());

      const withoutBalance = Object.assign(new Fine(), fine, { referenceBalance: null });
      expect(DebtorService.asFineResponse(withoutBalance)).to.not.have.property('referenceBalance');
    });
    it('should sum the fines of a handout', () => {
      const event = ctx.fines[0].fineHandoutEvent;
      const fines = [500, 300].map((amount) => Object.assign(new Fine(), { amount: dinero({ amount }) }));

      const response = DebtorService.asBaseFineHandoutEventResponse(Object.assign(new FineHandoutEvent(), event, { fines }));
      expect(response.count).to.equal(2);
      expect(response.totalAmount).to.deep.equal(dinero({ amount: 800 }).toObject());

      const empty = DebtorService.asBaseFineHandoutEventResponse(Object.assign(new FineHandoutEvent(), event, { fines: [] }));
      expect(empty.totalAmount).to.deep.equal(dinero({ amount: 0 }).toObject());
    });
    it('should expose whether the fine and its handout are reported', () => {
      const fine = ctx.fines[0];
      expect(DebtorService.asFineResponse(Object.assign(new Fine(), fine, { reported: false })).reported).to.be.false;
      expect(DebtorService.asFineResponse(Object.assign(new Fine(), fine, { reported: true })).reported).to.be.true;

      const event = fine.fineHandoutEvent;
      expect(DebtorService.asBaseFineHandoutEventResponse(
        Object.assign(new FineHandoutEvent(), event, { reported: false }),
      ).reported).to.be.false;
      expect(DebtorService.asBaseFineHandoutEventResponse(
        Object.assign(new FineHandoutEvent(), event, { reported: true }),
      ).reported).to.be.true;
    });
  });

  describe('deleting waived fines', () => {
    const DEBT = 2500;
    const FINE = 500;

    async function handOut(user: User) {
      const event = await new DebtorService().handOutFines({ userIds: [user.id], referenceDate: new Date() }, ctx.actor);
      expect(event.fines.map((f) => f.amount.getAmount())).to.deep.equal([FINE]);
      return event;
    }

    async function getBalance(user: User) {
      return (await new BalanceService().getBalance(user.id)).amount.amount;
    }

    /**
     * Creates a user in debt, hands out the given number of 5 euro fines, and waives the given amount.
     */
    async function setup(nrFines: number, waived: number) {
      const user = await User.save({ firstName: 'Waived', type: UserType.LOCAL_USER, active: true } as User);
      await Transfer.save({
        fromId: user.id,
        amountInclVat: dinero({ amount: DEBT }),
        description: 'Debt',
        createdAt: new Date('2022-01-01'),
      } as Transfer);

      const fines: Fine[] = [];
      const events: FineHandoutEvent[] = [];
      for (let i = 0; i < nrFines; i++) {
        const event = await handOut(user);
        events.push(event);
        fines.push(event.fines[0]);
      }
      const group = await new DebtorService().waiveFines(user.id, { amount: dinero({ amount: waived }).toObject() }, ctx.actor);
      expect(await getBalance(user)).to.equal(-DEBT - nrFines * FINE + waived);

      // Warm the balance cache, as the nightly cron does, so deleting a fine must clear it.
      await new BalanceService().updateBalances({ ids: [user.id] });
      return { user, fines, events, groupId: group.id, waiverId: group.waivedTransfers![0].id };
    }

    async function getCurrentFinesId(user: User) {
      return (await User.findOne({ where: { id: user.id }, relations: { currentFines: true } })).currentFines?.id;
    }

    async function getAuditChanges(action: AuditAction, entityId: number) {
      return (await AuditLogEntry.findOne({ where: { action, entityId: String(entityId) }, order: { id: 'DESC' } })).changes;
    }

    it('should delete the waiver together with the last fine', async () => {
      const { user, fines, groupId, waiverId } = await setup(1, FINE);

      await new DebtorService().deleteFine(fines[0].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT);
      expect(await Transfer.findOne({ where: { id: waiverId } })).to.be.null;
      expect(await UserFineGroup.findOne({ where: { id: groupId } })).to.be.null;
      expect((await getAuditChanges(AuditAction.FINE_DELETE, fines[0].id)).waivedAmount).to.deep.equal({
        before: dinero({ amount: FINE }).toObject(),
        after: dinero({ amount: 0 }).toObject(),
      });
    });
    it('should delete a partial waiver together with the last fine', async () => {
      const { user, fines, waiverId } = await setup(1, 200);

      await new DebtorService().deleteFine(fines[0].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT);
      expect(await Transfer.findOne({ where: { id: waiverId } })).to.be.null;
      expect(await getCurrentFinesId(user)).to.be.undefined;
    });
    it('should lower a waiver that exceeds the remaining fines in place', async () => {
      const { user, fines, groupId, waiverId } = await setup(2, 800);
      expect(await getCurrentFinesId(user)).to.equal(groupId);

      await new DebtorService().deleteFine(fines[0].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT);
      const group = await UserFineGroup.findOne({ where: { id: groupId }, relations: { waivedTransfers: true } });
      // Same transfer, so it keeps its date and past balances stay right.
      expect(group.waivedTransfers).to.have.lengthOf(1);
      expect(group.waivedTransfers[0].id).to.equal(waiverId);
      expect(group.waivedTransfers[0].amountInclVat.getAmount()).to.equal(FINE);
      // The remaining fine is waived in full, so the user owes no fines anymore.
      expect(await getCurrentFinesId(user)).to.be.undefined;
      expect((await getAuditChanges(AuditAction.FINE_DELETE, fines[0].id)).waivedAmount).to.deep.equal({
        before: dinero({ amount: 800 }).toObject(),
        after: dinero({ amount: FINE }).toObject(),
      });
    });
    it('should keep a waiver that equals the remaining fines and clear currentFines', async () => {
      const { user, fines, waiverId } = await setup(2, FINE);

      await new DebtorService().deleteFine(fines[0].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT);
      expect((await Transfer.findOne({ where: { id: waiverId } })).amountInclVat.getAmount()).to.equal(FINE);
      expect(await getCurrentFinesId(user)).to.be.undefined;
      expect(await getAuditChanges(AuditAction.FINE_DELETE, fines[0].id)).to.not.have.property('waivedAmount');
    });
    it('should keep a waiver smaller than the remaining fines and keep currentFines', async () => {
      const { user, fines, groupId, waiverId } = await setup(2, 200);

      await new DebtorService().deleteFine(fines[0].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT - FINE + 200);
      expect((await Transfer.findOne({ where: { id: waiverId } })).amountInclVat.getAmount()).to.equal(200);
      expect(await getCurrentFinesId(user)).to.equal(groupId);
    });
    it('should keep a newer fine group open when deleting a fine from a waived group', async () => {
      const { user, fines, groupId } = await setup(2, 2 * FINE);
      await handOut(user);
      const newGroupId = await getCurrentFinesId(user);
      expect(newGroupId).to.be.a('number').and.not.equal(groupId);

      await new DebtorService().deleteFine(fines[0].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT - FINE);
      expect(await getCurrentFinesId(user)).to.equal(newGroupId);
    });
    it('should lower and then delete the waiver when deleting fine handouts', async () => {
      const { user, events, groupId, waiverId } = await setup(2, 2 * FINE);

      await new DebtorService().deleteFineHandout(events[0].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT);
      expect((await Transfer.findOne({ where: { id: waiverId } })).amountInclVat.getAmount()).to.equal(FINE);
      const changes = await getAuditChanges(AuditAction.FINE_HANDOUT_DELETE, events[0].id);
      expect((changes.fines as { waivedAmount: unknown }[])[0].waivedAmount).to.deep.equal({
        before: dinero({ amount: 2 * FINE }).toObject(),
        after: dinero({ amount: FINE }).toObject(),
      });

      await new DebtorService().deleteFineHandout(events[1].id, ctx.actor);

      expect(await getBalance(user)).to.equal(-DEBT);
      expect(await Transfer.findOne({ where: { id: waiverId } })).to.be.null;
      expect(await UserFineGroup.findOne({ where: { id: groupId } })).to.be.null;
    });
  });

});
