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
import { ConflictError } from '../../../src/errors';
import AuditLogEntry, { AuditAction } from '../../../src/entity/audit/audit-log-entry';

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
    };
  });

  beforeEach(() => {
    // Restore the default stub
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

      // Fix state
      ctx.userFineGroups.splice(userFineGroupIndex, 1);
      ctx.fines.filter((f) => f.id !== fine.id);
      ctx.transfers.filter((t) => !t.fine || t.fine.id !== fine.id);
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

      // Fix state
      ctx.userFineGroups[userFineGroupIndex].fines.splice(0, 1);
      ctx.fines.filter((f) => f.id !== fine.id);
      ctx.transfers.filter((t) => !t.fine || t.fine.id !== fine.id);
    });

    /**
     * Covers the use case explained at https://github.com/GEWIS/sudosos-backend/pull/188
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

      // Fix state
      ctx.userFineGroups[userFineGroupIndex].fines.splice(0, 1);
      ctx.fines.filter((f) => f.id !== fine.id);
      ctx.transfers.filter((t) => !t.fine || t.fine.id !== fine.id);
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

      // Collect transfer ids associated with the created fines
      const transferIds = dbEvent!.fines.map((f) => (f.transfer ? f.transfer.id : null)).filter((id) => id != null) as number[];
      expect(transferIds.length).to.be.greaterThan(0);

      // Call the service to delete the handout event
      await debtorService.deleteFineHandout(eventId, actor);

      // Event should be removed
      const dbEventAfter = await FineHandoutEvent.findOne({ where: { id: eventId } });
      expect(dbEventAfter).to.be.null;

      // All fines that belonged to the event should be removed
      const fines = await Fine.find({ where: { fineHandoutEvent: { id: eventId } } });
      expect(fines.length).to.equal(0);

      // Transfers that were created for those fines should also be removed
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
        relations: { fines: true, waivedTransfer: true, user: { currentFines: true } },
      });
      const amount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);

      // Sanity checks
      expect(dbUserFineGroupOld.waivedTransfer).to.be.null;
      expect(dbUserFineGroupOld.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupOld.user.currentFines.id).to.equal(dbUserFineGroupOld.id);
      expect(dbUserFineGroupOld.fines.length).to.be.greaterThan(0);

      await new DebtorService().waiveFines(userFineGroup.userId, { amount: { amount, currency: 'EUR', precision: 2 } }, ctx.actor);

      const dbUserFineGroupNew = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfer: true, user: { currentFines: true } },
      });
      expect(dbUserFineGroupNew.waivedTransfer).to.not.be.null;
      expect(dbUserFineGroupNew.waivedTransfer.amountInclVat.getAmount()).to.equal(amount);
      expect(dbUserFineGroupNew.user.currentFines).to.be.null;

      // Cleanup
      const transfer = dbUserFineGroupNew.waivedTransfer;
      dbUserFineGroupNew.waivedTransfer = null;
      await dbUserFineGroupNew.save();
      await Transfer.remove(transfer);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should waive fines partially and remove current fines if positive balance', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfer: true, user: { currentFines: true } },
      });
      const amount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);
      // Do not waive fifty cents
      const amountToWaive = amount - 50;
      const balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines);
      // Balance is negative and fine amount is positive. Also add 75 cents just
      const topupToGoOutOfDebt = -1 * (balance.amount.getAmount() + amountToWaive) + 75;

      // Sanity checks
      expect(dbUserFineGroupOld.waivedTransfer).to.be.null;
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
        relations: { fines: true, waivedTransfer: { to: true }, user: { currentFines: true } },
      });
      expect(dbUserFineGroupNew.waivedTransfer).to.not.be.null;
      expect(dbUserFineGroupNew.waivedTransfer.amountInclVat.getAmount()).to.equal(amountToWaive);
      const newBalance = calculateBalance(
        user,
        ctx.transactions,
        ctx.subTransactions,
        [...ctx.transfersInclFines, topUpTransfer, dbUserFineGroupNew.waivedTransfer],
      );
      expect(newBalance.amount.getAmount()).to.be.greaterThan(0);
      expect(dbUserFineGroupNew.user.currentFines).to.be.null;

      // Cleanup
      const transfer = dbUserFineGroupNew.waivedTransfer;
      dbUserFineGroupNew.waivedTransfer = null;
      await dbUserFineGroupNew.save();
      await Transfer.remove([transfer, topUpTransfer]);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should waive fines partially and keep current fines if still negative balance', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfer: true, user: { currentFines: true } },
      });
      const amount = dbUserFineGroupOld.fines.reduce((sum, f) => sum + f.amount.getAmount(), 0);
      // Do not waive fifty cents
      const amountToWaive = amount - 50;
      const balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines);
      // Balance is negative and fine amount is positive. Also subtract 25 cents so the user will not go out of debt
      const topupToGoOutOfDebt = -1 * (balance.amount.getAmount() + amountToWaive) - 25;

      // Sanity checks
      expect(dbUserFineGroupOld.waivedTransfer).to.be.null;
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
        relations: { fines: true, waivedTransfer: { to: true }, user: { currentFines: true } },
      });
      expect(dbUserFineGroupNew.waivedTransfer).to.not.be.null;
      expect(dbUserFineGroupNew.waivedTransfer.amountInclVat.getAmount()).to.equal(amountToWaive);
      const newBalance = calculateBalance(
        user,
        ctx.transactions,
        ctx.subTransactions,
        [...ctx.transfersInclFines, topUpTransfer, dbUserFineGroupNew.waivedTransfer],
      );
      expect(newBalance.amount.getAmount()).to.be.lessThan(0);
      expect(dbUserFineGroupNew.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupNew.user.currentFines.id).to.equal(dbUserFineGroupNew.id);

      // Cleanup
      const transfer = dbUserFineGroupNew.waivedTransfer;
      dbUserFineGroupNew.waivedTransfer = null;
      await dbUserFineGroupNew.save();
      await Transfer.remove([transfer, topUpTransfer]);
      await User.save(dbUserFineGroupOld.user);
    });
    it('should throw if amount to waive is more than the total fine amount', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfer: true, user: { currentFines: true } },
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
    it('should replace old waive transfer is new is created', async () => {
      const userFineGroupIndex = ctx.userFineGroups.findIndex((g) => g.fines.length > 1);
      const userFineGroup = ctx.userFineGroups[userFineGroupIndex];
      const { user } = userFineGroup;
      const dbUserFineGroupOld = await UserFineGroup.findOne({
        where: { id: userFineGroup.id },
        relations: { fines: true, waivedTransfer: true, user: { currentFines: true } },
      });

      // Sanity checks
      expect(dbUserFineGroupOld.waivedTransfer).to.be.null;
      expect(dbUserFineGroupOld.user.currentFines).to.not.be.null;
      expect(dbUserFineGroupOld.user.currentFines.id).to.equal(dbUserFineGroupOld.id);
      expect(dbUserFineGroupOld.fines.length).to.be.greaterThan(0);

      const fineGroup1 = await new DebtorService().waiveFines(user.id, { amount: { amount: 100, currency: 'EUR', precision: 2 } }, ctx.actor);
      const fineGroup2 = await new DebtorService().waiveFines(user.id, { amount: { amount: 200, currency: 'EUR', precision: 2 } }, ctx.actor);
      const dbUser = await User.findOne({ where: { id: user.id }, relations: { currentFines: { waivedTransfer: true } } });

      expect(fineGroup1.waivedTransfer).to.not.be.undefined;
      expect(fineGroup2.waivedTransfer).to.not.be.undefined;
      expect(fineGroup1.waivedTransfer.id).to.not.equal(fineGroup2.waivedTransfer.id);
      expect(await Transfer.findOne({ where: { id: fineGroup1.waivedTransfer.id } })).to.be.null;
      expect(await Transfer.findOne({ where: { id: fineGroup2.waivedTransfer.id } })).to.not.be.null;
      expect(dbUser.currentFines).to.not.be.null;
      expect(dbUser.currentFines.waivedTransfer).to.not.be.null;
      expect(dbUser.currentFines.waivedTransfer.id).to.equal(fineGroup2.waivedTransfer.id);
      expect(dbUser.currentFines.waivedTransfer.amountInclVat.getAmount()).to.equal(200);

      // Cleanup
      const transfer = fineGroup2.waivedTransfer;
      await Transfer.remove(transfer);
      await User.save(user);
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
    const fines = await Fine.find({ relations: {
      transfer: true,
    } });
    const fineTransfers = fines.map((f) => f.transfer);

    await Fine.clear();
    await Transfer.remove(fineTransfers);
    // A handout that is left behind blocks every later one with an earlier reference date.
    await FineHandoutEvent.createQueryBuilder().delete().execute();
  }

  /**
   * This function should be tested last, because it requires an empty Fines
   * table. It therefore destroys the initial state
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

      // Cleanup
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
      // Sanity checks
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

      // Cleanup
      await deleteFineHandoutEvent(fineHandoutEvent1.id);
      await deleteFineHandoutEvent(fineHandoutEvent2.id);
    });
    it('should create no fines if empty list of userIds is given', async function () {
      const fineHandoutEvent = await new DebtorService().handOutFines({ userIds: [], referenceDate: new Date() }, ctx.actor);

      expect(fineHandoutEvent.fines.length).to.equal(0);
      expect(await Fine.count()).to.equal(0);

      // Cleanup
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

      // Cleanup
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

      // Cleanup
      await deleteFineHandoutEvent(fineHandoutEvent.id);
    });

    describe('checks at the moment of the handout', () => {
      const referenceDate = new Date('2021-01-30');

      /** Create a user whose balance changed by the given cents before and after the reference date. */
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

  describe('getFineReport', () => {

    beforeAll(async () => {
      await clearFines();
    });

    afterEach(async () => {
      await clearFines();
    });

    async function makeFines(): Promise<FineHandoutEvent> {
      const referenceDate = new Date('2021-01-30');
      const debtorService = new DebtorService();

      const usersToFine = await debtorService.calculateFinesOnDate({
        referenceDates: [referenceDate],
      });

      return debtorService.handOutFines({
        userIds: usersToFine.map((u) => u.id),
        referenceDate,
      }, ctx.actor);
    }

    it('should return correct report', async () => {
      const fineHandoutEvent = await makeFines();
      const fromDate = new Date(fineHandoutEvent.createdAt);
      fromDate.setTime(fromDate.getTime() - 1000);
      const endDate = new Date();
      endDate.setTime(endDate.getTime() + 1000);
      const report = await new DebtorService().getFineReport(fromDate, endDate);

      expect(report.fromDate.toISOString()).to.equal(fromDate.toISOString());
      expect(report.toDate.toISOString()).to.equal(endDate.toISOString());
      expect(report.count).to.equal(fineHandoutEvent.fines.length);

      const handedOut = fineHandoutEvent.fines.reduce((sum, u) => sum + u.amount.getAmount(), 0);
      expect(report.handedOut.getAmount()).to.equal(handedOut);
      expect(report.waivedAmount.getAmount()).to.equal(0);
    });

    it('should be empty if endDate is before fines', async () => {
      await makeFines();
      const fromDate = new Date('2020-01-01');
      const endDate = new Date('2021-01-01');
      const report = await new DebtorService().getFineReport(fromDate, endDate);

      expect(report.fromDate.toISOString()).to.equal(fromDate.toISOString());
      expect(report.toDate.toISOString()).to.equal(endDate.toISOString());
      expect(report.count).to.equal(0);
      expect(report.handedOut.getAmount()).to.equal(0);
      expect(report.waivedAmount.getAmount()).to.equal(0);
    });

    it('should be empty if endDate is after fines', async () => {
      await makeFines();
      const fromDate = new Date('3020-01-01');
      const endDate = new Date('3021-01-01');
      const report = await new DebtorService().getFineReport(fromDate, endDate);

      expect(report.fromDate.toISOString()).to.equal(fromDate.toISOString());
      expect(report.toDate.toISOString()).to.equal(endDate.toISOString());
      expect(report.count).to.equal(0);
      expect(report.handedOut.getAmount()).to.equal(0);
      expect(report.waivedAmount.getAmount()).to.equal(0);
    });

    it( 'should return error if transfer has fine and waivedFine', async () => {
      const fineHandoutEvent = await makeFines();
      const debtorService = new DebtorService();
      await debtorService.waiveFines(fineHandoutEvent.fines[0].userFineGroup.userId, ctx.waiveFinesParams, ctx.actor);

      const transfer = await Transfer.findOne({ where: { waivedFines: { userId: fineHandoutEvent.fines[0].userFineGroup.userId } }, relations: {
        fine: true,
        waivedFines: true,
      } });
      transfer.fine = await Fine.create({
        userFineGroup: await UserFineGroup.findOne({ where: { userId: fineHandoutEvent.fines[0].userFineGroup.userId } }),
        fineHandoutEvent: await FineHandoutEvent.findOne({ where: { id: fineHandoutEvent.id } }),
        amount: dinero({ amount: 100 }),
        transfer: transfer,
      }).save();
      await transfer.save();
      const date = new Date(fineHandoutEvent.createdAt);
      date.setTime(date.getTime() - 1000);
      const tillDate = new Date();
      tillDate.setTime(tillDate.getTime() + 1000);
      // Expect to error
      await expect(debtorService.getFineReport(date, tillDate)).to.eventually.rejectedWith('Transfer has both fine and waived fine');
    });

    it('should deal with waived fines', async () => {
      const fineHandoutEvent = await makeFines();
      const date = new Date(fineHandoutEvent.createdAt);
      date.setTime(date.getTime() - 1000);
      const tillDate = new Date();
      tillDate.setTime(tillDate.getTime() + 1000);

      await new DebtorService().waiveFines(fineHandoutEvent.fines[0].userFineGroup.userId, ctx.waiveFinesParams, ctx.actor);
      const report = await new DebtorService().getFineReport(date, tillDate);

      expect(report.fromDate.toISOString()).to.equal(date.toISOString());
      expect(report.toDate.toISOString()).to.equal(tillDate.toISOString());
      expect(report.count).to.equal(fineHandoutEvent.fines.length);
      expect(report.waivedCount).to.equal(1);

      const handedOut = fineHandoutEvent.fines.reduce((sum, u) => sum + u.amount.getAmount(), 0);
      expect(report.handedOut.getAmount()).to.equal(handedOut);
      expect(report.waivedAmount.getAmount()).to.equal(ctx.waiveFinesParams.amount.amount);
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
     * Creates a user in debt, hands out the given number of 5 euro fines, and waives part of them.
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
      return { user, fines, events, groupId: group.id, waiverId: group.waivedTransfer.id };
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
      const group = await UserFineGroup.findOne({ where: { id: groupId }, relations: { waivedTransfer: true } });
      // Same transfer, so it keeps its date and past balances stay right.
      expect(group.waivedTransfer.id).to.equal(waiverId);
      expect(group.waivedTransfer.amountInclVat.getAmount()).to.equal(FINE);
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
