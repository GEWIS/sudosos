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

/**
 * A user's `balance` is the net of every transaction and {@link transfers!Transfer | Transfer}
 * on their account. Positive means SudoSOS owes them; negative means they owe SudoSOS and
 * need to top up.
 *
 * ### Computed, not stored
 * The source of truth is {@link transactions!Transaction | Transaction} and
 * {@link transfers!Transfer | Transfer} history. {@link BalanceService.getBalances | getBalances}
 * computes every balance from it, at any moment in time.
 *
 * ### Balance periods
 * So that a read does not have to sum the whole history, `balance_period` holds each user's net
 * change per closed day and per closed month. A balance at time T is the sum of
 * - the months before T's month,
 * - the days of T's month before T's day,
 * - the ledger from the start of T's day up to and including T.
 *
 * {@link BalancePeriodState} records up to when days are closed and which rows have been summed.
 * Later days, and backdated rows that arrived since, are read from the ledger. A read is
 * therefore always exact, and it never writes. The nightly
 * {@link BalanceService.updateBalances | updateBalances} closes days to keep reads fast.
 *
 * ### Changing or deleting history
 * A changed or deleted transaction or transfer cannot be detected on read. The service that does
 * it must call {@link BalanceService.clearBalanceCache | clearBalanceCache} with the users and
 * the `createdAt` of the event, which rebuilds that day and month.
 *
 * ### What moves a balance
 * Sub-transaction rows debit the
 * {@link transactions/sub-transactions!SubTransaction | SubTransaction} buyer (`fromId`) and
 * credit the seller (`toId`, the container owner). Prices are pinned by the
 * {@link catalogue/products!ProductRevision | ProductRevision} in effect at the time, so
 * editing a product later does not retroactively shift balances.
 *
 * Transfers are the explicit movements outside a transaction: Stripe deposits, fine handouts,
 * fine waivers, payout requests, seller payouts, write-offs, invoices.
 *
 * Reversing a manual transfer adds an opposite transfer. Correcting a purchase replaces its rows.
 *
 * ### Fines on the response
 * {@link BalanceResponse} carries the user's outstanding fine amount, the timestamp of the
 * first fine, the number of fines, and any waived amount. These are "now" values, not
 * historical -- ignore them when `date` is in the past.
 *
 * ### Total balances
 * `GET /balances/summary` adds up positive and negative balances across the database, broken
 * down by {@link users!UserType | UserType}. Treasurers use it to reconcile SudoSOS against
 * the bank account.
 *
 * ### POS users
 * {@link users!UserType.POINT_OF_SALE | POS users} do not hold balances of their own. Their
 * sub-transactions credit the container owner, and balance queries filter POS users out at
 * the SQL level, so they never show up in {@link PaginatedBalanceResponse} or
 * {@link TotalBalanceResponse}.
 *
 * @module balance
 * @mergeTarget
 */

import {
  BaseEntity, Column, Entity, Index, PrimaryColumn,
} from 'typeorm';

/**
 * One user's net balance change over one closed day or month, in cents. A transaction row counts
 * at the `createdAt` of its transaction. The index covers the read of all users.
 */
@Entity()
@Index('IDX_balance_period_grain_periodStart', ['grain', 'periodStart', 'userId', 'net', 'lastTransactionId', 'lastTransferId'])
export default class BalancePeriod extends BaseEntity {
  @PrimaryColumn({ type: 'integer' })
  public userId: number;

  /** `M` for a month, `D` for a day. */
  @PrimaryColumn({ type: 'varchar', length: 1 })
  public grain: string;

  @PrimaryColumn({ type: 'datetime' })
  public periodStart: Date;

  @Column({ type: 'bigint' })
  public net: string;

  @Column({ type: 'integer', nullable: true })
  public lastTransactionId: number | null;

  @Column({ type: 'integer', nullable: true })
  public lastTransferId: number | null;
}
