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
 * @module users
 */

import { In } from 'typeorm';
import WithManager from '../database/with-manager';
import User, { BuyerUserTypes, TermsOfServiceStatus } from '../entity/user/user';
import Transaction from '../entity/transactions/transaction';
import { PaginationParameters } from '../helpers/pagination';
import { toMySQLString, utcToDate } from '../helpers/timestamps';
import {
  activityWindowStart, PurchaseActivity, scoreActivity, scoreNameMatch, toSearchWords, USER_SEARCH_WEIGHTS,
} from '../helpers/user-search-ranking';
import {
  UserSearchProductResponse, UserSearchResponse, UserSearchTransactionResponse,
} from '../controller/response/user-response';
import UserService from './user-service';
import { sumSubTransactionRows } from './transaction-service';

export interface UserSearchParameters {
  /** Every word has to match a name or the member number. Empty to list recent buyers. */
  search?: string;
  /** Rank by the purchases at this point of sale, and return the latest one of each user. */
  pointOfSaleId?: number;
}

export interface UserSearchOptions {
  /** Without a point of sale, rank by the purchases at all of them instead of by name only. */
  rankByAllPurchases?: boolean;
}

export interface UserSearchResult {
  user: User;
  /** The latest purchase at the given point of sale, however long ago. */
  latestTransaction?: Transaction;
}

/**
 * Finds the person who is buying at a till: matches names and member numbers, and puts the most
 * likely buyer first. The matching happens here instead of in SQL, because MariaDB and SQLite
 * differ in how they compare accents and have no shared way to find typos.
 */
export default class UserSearchService extends WithManager {
  public static asUserSearchResponse(
    { user, latestTransaction }: UserSearchResult, acceptedToS: TermsOfServiceStatus,
  ): UserSearchResponse {
    return {
      ...UserService.asBaseUserResponse(user, false),
      memberId: user.memberUser?.memberId,
      ofAge: user.ofAge,
      acceptedToS,
      latestTransaction: latestTransaction
        ? UserSearchService.asUserSearchTransactionResponse(latestTransaction)
        : undefined,
    };
  }

  private static asUserSearchTransactionResponse(transaction: Transaction): UserSearchTransactionResponse {
    const rows = transaction.subTransactions.flatMap((sub) => sub.subTransactionRows);
    return {
      id: transaction.id,
      createdAt: transaction.createdAt.toISOString(),
      createdBy: UserService.asBaseUserResponse(transaction.createdBy, false),
      products: rows.map((row): UserSearchProductResponse => ({ name: row.product.name, amount: row.amount })),
      totalPriceInclVat: sumSubTransactionRows(rows).toObject(),
    };
  }

  /**
   * Searches the active users that can buy something.
   * With a search text, users are ordered by how well their name matches combined with how recently
   * and often they bought something. Without one, the recent buyers at the point of sale are
   * returned, latest purchase first.
   * @param params - What to search for.
   * @param pagination - The page of results to return.
   * @param options - Which purchases the ranking may use.
   * @returns The page of results, and the number of users found.
   */
  public async searchUsers(
    params: UserSearchParameters,
    { take, skip = 0 }: PaginationParameters = {},
    { rankByAllPurchases = false }: UserSearchOptions = {},
  ): Promise<[UserSearchResult[], number]> {
    const { search = '', pointOfSaleId } = params;
    const now = new Date();
    const [buyers, activity] = await Promise.all([
      this.getBuyers(),
      pointOfSaleId !== undefined || rankByAllPurchases
        ? this.getPurchaseActivity(activityWindowStart(now), pointOfSaleId)
        : new Map<number, PurchaseActivity>(),
    ]);

    const ranked = search.trim() === ''
      ? UserSearchService.rankByLatestPurchase(buyers, activity)
      : UserSearchService.rankByName(buyers, search, activity, now);
    const page = ranked.slice(skip, take === undefined ? undefined : skip + take);

    const latest = pointOfSaleId === undefined
      ? new Map<number, Transaction>()
      : await this.getLatestTransactions(page.map((user) => user.id), pointOfSaleId);
    return [page.map((user) => ({ user, latestTransaction: latest.get(user.id) })), ranked.length];
  }

  private static rankByLatestPurchase(buyers: User[], activity: Map<number, PurchaseActivity>): User[] {
    const latest = (user: User) => activity.get(user.id).latest.getTime();
    return buyers
      .filter((user) => activity.has(user.id))
      .sort((a, b) => latest(b) - latest(a) || b.id - a.id);
  }

  private static rankByName(
    buyers: User[], search: string, activity: Map<number, PurchaseActivity>, now: Date,
  ): User[] {
    const words = toSearchWords(search);
    const { maxBonus } = USER_SEARCH_WEIGHTS.activity;
    return buyers
      .map((user) => ({
        user,
        match: scoreNameMatch(words, { ...user, memberId: user.memberUser?.memberId }),
        bonus: maxBonus * scoreActivity(activity.get(user.id), now),
      }))
      .filter(({ match }) => match > 0)
      .sort((a, b) => (b.match + b.bonus) - (a.match + a.bonus) || b.user.id - a.user.id)
      .map(({ user }) => user);
  }

  private async getBuyers(): Promise<User[]> {
    return this.manager.find(User, {
      ...UserService.getOptions({ type: BuyerUserTypes, active: true }),
      relations: { memberUser: true },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        nickname: true,
        type: true,
        ofAge: true,
        tosRequired: true,
        memberUser: { userId: true, memberId: true },
      },
    });
  }

  /** Counts the purchases of every buyer since the given date, at one point of sale or at all of them. */
  private async getPurchaseActivity(
    since: Date, pointOfSaleId?: number,
  ): Promise<Map<number, PurchaseActivity>> {
    const query = this.manager.createQueryBuilder(Transaction, 'transaction')
      .select('transaction.fromId', 'userId')
      .addSelect('COUNT(*)', 'count')
      .addSelect('MAX(transaction.createdAt)', 'latest')
      .where('transaction.createdAt >= :since', { since: toMySQLString(since) })
      .groupBy('transaction.fromId');
    if (pointOfSaleId !== undefined) {
      query.andWhere('transaction.pointOfSalePointOfSaleId = :pointOfSaleId', { pointOfSaleId });
    }
    const rows = await query.getRawMany<{ userId: number, count: number | string, latest: string | Date }>();
    return new Map(rows.map((row) => [
      row.userId, { count: Number(row.count), latest: utcToDate(row.latest) },
    ]));
  }

  /** The latest purchase of each user at the point of sale, with its products and creator, by user ID. */
  private async getLatestTransactions(
    userIds: number[], pointOfSaleId: number,
  ): Promise<Map<number, Transaction>> {
    if (userIds.length === 0) return new Map();

    const latest = await this.manager.createQueryBuilder()
      .select('ranked.id', 'id')
      .from((query) => query
        .select('transaction.id', 'id')
        .addSelect(
          'ROW_NUMBER() OVER (PARTITION BY transaction.fromId ORDER BY transaction.createdAt DESC, transaction.id DESC)',
          'position',
        )
        .from(Transaction, 'transaction')
        .where('transaction.fromId IN (:...userIds)', { userIds })
        .andWhere('transaction.pointOfSalePointOfSaleId = :pointOfSaleId', { pointOfSaleId }), 'ranked')
      .where('ranked.position = 1')
      .getRawMany<{ id: number }>();

    if (latest.length === 0) return new Map();

    const transactions = await this.manager.find(Transaction, {
      where: { id: In(latest.map((row) => row.id)) },
      relations: { from: true, createdBy: true, subTransactions: { subTransactionRows: { product: true } } },
      order: { subTransactions: { id: 'ASC', subTransactionRows: { id: 'ASC' } } },
      // A product revision would load its product, with the owner and image.
      loadEagerRelations: false,
    });
    return new Map(transactions.map((transaction) => [transaction.from.id, transaction]));
  }
}
