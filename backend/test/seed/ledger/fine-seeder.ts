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

import WithManager from '../../../src/database/with-manager';
import User, { UserType } from '../../../src/entity/user/user';
import Transaction from '../../../src/entity/transactions/transaction';
import Transfer from '../../../src/entity/transactions/transfer';
import UserFineGroup from '../../../src/entity/fine/userFineGroup';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import { calculateBalance } from '../../helpers/balance';
import FineHandoutEvent from '../../../src/entity/fine/fineHandoutEvent';
import dinero from 'dinero.js';
import Fine from '../../../src/entity/fine/fine';

export default class FineSeeder extends WithManager {
  /**
   * Creates a single fine for dev seeding.
   * A FineHandoutEvent is created and the given user receives a EUR 5.00 fine.
   *
   * @param user - The user to fine (bob).
   * @param admin - The user handing out the fine (admin).
   */
  public async init(user: User, admin: User): Promise<{ fineHandoutEvent: FineHandoutEvent; fine: Fine; fineTransfer: Transfer }> {
    const amountInclVat = dinero({ amount: 500 });

    const fineHandoutEvent = await this.manager.save(FineHandoutEvent, {
      referenceDate: new Date(),
      createdBy: admin,
    });

    const userFineGroup = await this.manager.save(UserFineGroup, {
      user,
      userId: user.id,
    });

    const fineTransfer = await this.manager.save(Transfer, {
      from: user,
      fromId: user.id,
      amountInclVat,
      description: 'Dev seed fine',
    });

    const fine = await this.manager.save(Fine, {
      fineHandoutEvent,
      userFineGroup,
      transfer: fineTransfer,
      amount: amountInclVat,
      referenceBalance: dinero({ amount: -2500 }),
    });
    fineTransfer.fine = fine;

    return { fineHandoutEvent, fine, fineTransfer };
  }

  /**
   * Creates a single fine for dev seeding, then immediately waives it.
   * Produces both a fine transfer and a waived-fine transfer for the given user.
   *
   * @param user - The user to fine and waive.
   * @param admin - The user handing out the fine (admin).
   */
  public async initWaived(user: User, admin: User): Promise<{
    fineHandoutEvent: FineHandoutEvent; fine: Fine; fineTransfer: Transfer; waivedTransfer: Transfer;
  }> {
    const amountInclVat = dinero({ amount: 500 });

    const fineHandoutEvent = await this.manager.save(FineHandoutEvent, {
      referenceDate: new Date(),
      createdBy: admin,
    });

    const userFineGroup = await this.manager.save(UserFineGroup, {
      user,
      userId: user.id,
    });

    const fineTransfer = await this.manager.save(Transfer, {
      from: user,
      fromId: user.id,
      amountInclVat,
      description: 'Dev seed fine (waived)',
    });

    const fine = await this.manager.save(Fine, {
      fineHandoutEvent,
      userFineGroup,
      transfer: fineTransfer,
      amount: amountInclVat,
      referenceBalance: dinero({ amount: -2500 }),
    });
    fineTransfer.fine = fine;

    const waivedTransfer = await this.manager.save(Transfer, {
      to: user,
      toId: user.id,
      amountInclVat,
      description: 'Dev seed waived fine',
      waivedFines: userFineGroup,
    });
    userFineGroup.waivedTransfers = [...(userFineGroup.waivedTransfers ?? []), waivedTransfer];

    return { fineHandoutEvent, fine, fineTransfer, waivedTransfer };
  }

  /**
   * Fines every second user whose balance at the reference date is below EUR 5.00,
   * reusing any provided user fine groups. The first local admin among the users hands out the fines.
   */
  public async seedSingleFines(
    users: User[],
    transactions: Transaction[],
    subTransactions: SubTransaction[],
    transfers: Transfer[],
    userFineGroups: UserFineGroup[] = [],
    firstReferenceDate: Date = new Date(),
  ) {
    // Only users whose balance is below EUR 5.00 are candidates for a fine.
    const debtors = users.filter((u) =>
      calculateBalance(u, transactions, subTransactions, transfers, firstReferenceDate).amount.getAmount() < 500);

    const userFineGroupMap = new Map<User, UserFineGroup>();
    userFineGroups.forEach((g) => userFineGroupMap.set(g.user, g));

    let i = 0;

    const fineHandoutEvent = await this.manager.save(FineHandoutEvent, {
      referenceDate: firstReferenceDate,
      createdBy: users.find((u) => u.type === UserType.LOCAL_ADMIN),
    });

    const fineTransfers: Transfer[] = [];
    const fines = await Promise.all(debtors.map(async (u) => {
      i++;
      if (i % 2 === 0) return;

      let userFineGroup = userFineGroupMap.get(u);
      if (userFineGroup === undefined) {
        userFineGroup = await this.manager.save(UserFineGroup, {
          user: u,
          userId: u.id,
        });
        userFineGroupMap.set(u, userFineGroup);
      }

      // The seeded fine is EUR 5.00 per user.
      const amountInclVat = dinero({ amount: 500 });
      const transfer = await this.manager.save(Transfer, {
        from: u,
        fromId: u.id,
        amountInclVat,
        description: 'Seeded fine',
      });
      const fine = await this.manager.save(Fine, {
        fineHandoutEvent,
        userFineGroup,
        transfer,
        amount: amountInclVat,
        referenceBalance: calculateBalance(u, transactions, subTransactions, transfers, firstReferenceDate).amount,
      });
      transfer.fine = fine;
      fineTransfers.push(transfer);
      return fine;
    }));

    return {
      fines: fines.filter((f) => f !== undefined),
      fineTransfers,
      fineHandoutEvent,
      userFineGroups: Array.from(userFineGroupMap.values()),
    };
  }

  /**
   * Waives half the total fine amount of every fifth user fine group, starting at
   * index 1.
   */
  public async seedWaivers(userFineGroups: UserFineGroup[]) {
    const transfers: Transfer[] = [];
    const newUserFineGroups: UserFineGroup[] = [];

    for (let i = 0; i < userFineGroups.length; i++) {
      const userFineGroup = userFineGroups[i];
      if (i % 5 !== 1) {
        newUserFineGroups.push(userFineGroup);
        continue;
      }

      const { user } = userFineGroup;
      let amountToWaive = userFineGroup.fines
        .reduce((total, f) => total.add(f.amount), dinero())
        .divide(2);

      const transfer = await this.manager.save(Transfer, {
        to: user,
        toId: user.id,
        amountInclVat: amountToWaive,
        description: 'Seeded waiver',
        waivedFines: userFineGroup,
      });
      transfers.push(transfer);

      userFineGroup.waivedTransfers = [...(userFineGroup.waivedTransfers ?? []), transfer];
      newUserFineGroups.push(userFineGroup);
    }

    return {
      waiveFineTransfers: transfers,
      userFineGroups: newUserFineGroups,
    };
  }

  /**
   * Add two fineHandoutEvents to the database, one on 2021-01-01 and the other at the current time.
   * With `addCurrentFines`, users with a user fine group whose balance is still negative get
   * `currentFines` set to that group. With `waiveFines`, some of the fines are waived.
   */
  public async seed(users: User[], transactions: Transaction[], transfers: Transfer[], addCurrentFines = false, waiveFines = false) {
    const subTransactions: SubTransaction[] = Array.prototype.concat(...transactions
      .map((t) => t.subTransactions));

    let newUsers = users;

    const {
      fines: fines1,
      fineTransfers: fineTransfers1,
      userFineGroups: userFineGroups1,
      fineHandoutEvent: fineHandoutEvent1,
    } = await this.seedSingleFines(users, transactions, subTransactions, transfers, [], new Date('2021-01-01'));

    const {
      fines: fines2,
      fineTransfers: fineTransfers2,
      userFineGroups: userFineGroups2,
      fineHandoutEvent: fineHandoutEvent2,
    } = await this.seedSingleFines(users, transactions, subTransactions, [...transfers, ...fineTransfers1], userFineGroups1);

    let userFineGroups = [...userFineGroups1, ...userFineGroups2]
      .filter((g, i, groups) => groups.findIndex((g2) => g2.id === g.id) === i);
    const fines = [...fines1, ...fines2];

    fines.forEach((f) => {
      const i = userFineGroups.findIndex((g) => g.id === f.userFineGroup.id);
      if (userFineGroups[i].fines === undefined) userFineGroups[i].fines = [];
      userFineGroups[i].fines.push(f);
    });

    let waiveTransfers: Transfer[] = [];
    if (waiveFines) {
      const result = await this.seedWaivers(userFineGroups);
      waiveTransfers = result.waiveFineTransfers;
      userFineGroups = result.userFineGroups;
    }

    const fineTransfers = [...fineTransfers1, ...fineTransfers2, ...waiveTransfers];

    if (addCurrentFines) {
      newUsers = [];
      for (let user of users) {
        const userFineGroup = userFineGroups.find((g) => user.id === g.userId);
        const currentBalance = calculateBalance(user, transactions, subTransactions, [...transfers, ...fineTransfers]);
        if (userFineGroup && currentBalance.amount.getAmount() < 0) {
          user.currentFines = userFineGroup;
          await this.manager.save(User, user);
        }
        newUsers.push(user);
      }
    }

    return {
      fines,
      fineTransfers,
      userFineGroups,
      fineHandoutEvents: [fineHandoutEvent1, fineHandoutEvent2],
      users: newUsers,
    };
  }
}
