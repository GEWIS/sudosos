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

import Transaction from '../../../src/entity/transactions/transaction';
import Transfer from '../../../src/entity/transactions/transfer';
import SellerPayout from '../../../src/entity/transactions/payout/seller-payout';
import User, { UserType } from '../../../src/entity/user/user';
import { calculateBalance } from '../../helpers/balance';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import dinero from 'dinero.js';
import { Dinero } from 'dinero.js';
import WithManager from '../../../src/database/with-manager';
import { In } from 'typeorm';
import { toMySQLString } from '../../../src/helpers/timestamps';

export default class SellerPayoutSeeder extends WithManager {
  /**
   * Creates a single seller payout for dev seeding.
   * GEWIS extracts a fixed amount of revenue as a payout.
   *
   * @param organ - The ORGAN user requesting the payout (gewis).
   * @param amount - The payout amount in dinero.
   * @param reference - The payout reference (defaults to 'DEV-001').
   */
  public async init(organ: User, amount: Dinero, reference = 'DEV-001'): Promise<SellerPayout> {
    const now = new Date();
    const startDate = new Date('2020-01-01');
    startDate.setMilliseconds(0);
    now.setMilliseconds(0);

    const transfer = await this.manager.save(Transfer, {
      from: organ,
      amountInclVat: amount,
      description: `Dev seed seller payout for ${organ.firstName}`,
    });

    const sellerPayout = await this.manager.save(SellerPayout, {
      requestedBy: organ,
      transfer,
      amount,
      startDate,
      endDate: now,
      reference,
    });

    const rows = await this.manager.createQueryBuilder(SubTransaction, 'subTransaction')
      .innerJoin('subTransaction.transaction', 'transaction')
      .select('subTransaction.id', 'id')
      .where('subTransaction.toId = :toId', { toId: organ.id })
      .andWhere('transaction.createdAt >= :fromDate', { fromDate: toMySQLString(startDate) })
      .andWhere('transaction.createdAt < :tillDate', { tillDate: toMySQLString(now) })
      .getRawMany<{ id: number }>();
    const ids = rows.map((row) => Number(row.id));
    if (ids.length > 0) {
      await this.manager.update(SubTransaction, { id: In(ids) }, { sellerPayoutId: sellerPayout.id });
    }

    return sellerPayout;
  }

  public async seed(
    users: User[],
    transactions: Transaction[],
    subTransactions: SubTransaction[],
    transfers: Transfer[],
  ): Promise<{ sellerPayouts: SellerPayout[], transfers: Transfer[] }> {
    const organs = users.filter((u) => u.type === UserType.ORGAN);

    const sellerPayouts: SellerPayout[] = [];
    for (let i = 0; i < organs.length; i++) {
      if (i % 3 !== 1) continue;

      const organ = organs[i];
      const balance = calculateBalance(organ, transactions, subTransactions, transfers);
      if (balance.amount.getAmount() <= 0) continue;

      // Random startDate between epoch and 2020
      const startDate = new Date(Math.round(Math.random() * new Date('2020-01-01').getTime()));
      // Get the greatest end date
      const endDate = balance.lastTransaction?.createdAt && balance.lastTransfer?.createdAt
        ? (balance.lastTransaction.createdAt > balance.lastTransfer.createdAt
          ? balance.lastTransaction.createdAt
          : balance.lastTransfer.createdAt)
        : (balance.lastTransaction?.createdAt || balance.lastTransfer?.createdAt);
      endDate.setSeconds(endDate.getSeconds() + 1);

      startDate.setMilliseconds(0);
      endDate.setMilliseconds(0);

      const incomingTransactions = subTransactions.filter((s) => s.to.id === organ.id);
      const rows = incomingTransactions.map((s) => s.subTransactionRows).flat();
      // Calculate the total value of all incoming transactions
      const sellerPayoutValue = rows.reduce((total, r) => total.add(r.product.priceInclVat.multiply(r.amount)), dinero({ amount: 0 }));

      const transfer = await this.manager.save(Transfer, {
        from: organ,
        amountInclVat: sellerPayoutValue,
      });
      const sellerPayout = await this.manager.save(SellerPayout, {
        createdAt: endDate,
        requestedBy: organ,
        transfer,
        amount: sellerPayoutValue,
        startDate,
        endDate,
        reference: '',
      });
      const incomingIds = incomingTransactions.map((s) => s.id);
      if (incomingIds.length > 0) {
        await this.manager.update(SubTransaction, { id: In(incomingIds) }, { sellerPayoutId: sellerPayout.id });
      }
      incomingTransactions.forEach((s) => { s.sellerPayoutId = sellerPayout.id; });
      sellerPayouts.push(sellerPayout);
    }

    return { sellerPayouts, transfers: sellerPayouts.map((s) => s.transfer) };
  }
}
