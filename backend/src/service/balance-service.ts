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
 * @module balance
 */

import BalanceResponse, {
  TotalBalanceResponse,
  UserTypeTotalBalanceResponse,
} from '../controller/response/balance-response';
import DineroTransformer from '../entity/transformer/dinero-transformer';
import { Dinero } from 'dinero.js';
import { OrderingDirection } from '../helpers/ordering';
import { defaultPagination, PaginationParameters } from '../helpers/pagination';
import { UserType } from '../entity/user/user';
import WithManager from '../database/with-manager';
import { DineroObject } from '../controller/response/dinero-object';
import Config from '../config';
import { InvalidInputError, InvariantViolationError } from '../errors';
import BalancePeriodService from './balance-period-service';

export enum BalanceOrderColumn {
  ID = 'id',
  AMOUNT = 'amount',
  FINEAMOUNT = 'fine',
  FINESINCE = 'fineSince',
}

export interface UpdateBalanceParameters {
  ids?: number[],
}

export interface GetBalanceParameters extends UpdateBalanceParameters {
  date?: Date;
  minBalance?: Dinero;
  maxBalance?: Dinero;
  hasFine?: boolean;
  minFine?: Dinero;
  maxFine?: Dinero;
  userTypes?: UserType[];
  orderBy?: BalanceOrderColumn;
  orderDirection?: OrderingDirection;
  includeDeleted?: boolean;
  active?: boolean;
}

/**
 * Converts the input to a BalanceOrderColumn.
 * @throws InvalidInputError if the input is not a valid BalanceOrderColumn.
 * @returns the matching BalanceOrderColumn, or `undefined` if no input is given.
 */
export function asBalanceOrderColumn(input: any): BalanceOrderColumn | undefined {
  if (!input) return undefined;
  if (!Object.values(BalanceOrderColumn).includes(input)) {
    throw new InvalidInputError(`Input '${input}' is not a valid BalanceOrderColumn.`);
  }
  return input;
}

/**
 * A row count for LIMIT or OFFSET, which some drivers cannot bind as a parameter.
 * @throws TypeError when the value is not a non-negative integer
 */
function asSqlCount(value: unknown): number {
  const n = Number(value);
  if (!Number.isInteger(n) || n < 0) throw new TypeError(`Invalid row count '${value}'.`);
  return n;
}

/** A piece of SQL with the values of its `?` placeholders, in order. */
interface SqlFragment {
  sql: string;
  params: unknown[];
}

/**
 * Joins pieces of SQL in order, so every value stays with its placeholder.
 * @param parts - fragments, or plain strings for SQL without placeholders
 */
function joinSql(...parts: (string | SqlFragment)[]): SqlFragment {
  return {
    sql: parts.map((part) => (typeof part === 'string' ? part : part.sql)).join(''),
    params: parts.flatMap((part) => (typeof part === 'string' ? [] : part.params)),
  };
}

function whereIds(column: string, ids?: number[]): SqlFragment {
  if (ids === undefined) return { sql: '', params: [] };
  return { sql: `AND ${column} IN (${ids.map(() => '?').join(',')}) `, params: ids };
}

/** The unpaid fines of each user, and how much of them was waived. */
const CURRENT_FINES_SQL = 'select fine_sum.id as id, fine_sum.fine as fine, fine_sum.fineSince as fineSince, '
  + 'waiver_sum.fineWaived as fineWaived, fine_sum.nrFines as nrFines '
  + 'from ( '
    + 'select user.id as id, user_fine_group.id as groupId, '
    + 'sum(fine.amount) as fine, max(user_fine_group.createdAt) as fineSince, count(fine.id) as nrFines '
    + 'from fine '
    + 'inner join `user_fine_group` on fine.userFineGroupId = user_fine_group.id '
    + 'inner join `user` on user_fine_group.userId = user.id '
    + 'where user.currentFinesId = user_fine_group.id '
    + 'group by user.id, user_fine_group.id '
  + ') as fine_sum '
  + 'left join ( '
    + 'select fineGroupId, sum(amountInclVat) as fineWaived '
    + 'from `transfer` '
    + 'where fineGroupId is not null '
    + 'group by fineGroupId '
  + ') as waiver_sum on waiver_sum.fineGroupId = fine_sum.groupId ';

function userFilters({ ids, userTypes, includeDeleted, active }: GetBalanceParameters): SqlFragment {
  const filters: (string | SqlFragment)[] = [whereIds('u.id', ids)];
  if (userTypes !== undefined) {
    filters.push({ sql: `AND u.type IN (${userTypes.map(() => '?').join(',')}) `, params: userTypes });
  }
  if (!includeDeleted) filters.push('AND u.deleted = 0 ');
  if (active !== undefined) filters.push({ sql: 'AND u.active = ? ', params: [active ? 1 : 0] });
  return joinSql(...filters);
}

function balanceFilters({ minBalance, maxBalance, hasFine, minFine, maxFine }: GetBalanceParameters): SqlFragment {
  const filters: (string | SqlFragment)[] = [];
  if (minBalance !== undefined) filters.push({ sql: 'AND q.amount >= ? ', params: [minBalance.getAmount()] });
  if (maxBalance !== undefined) filters.push({ sql: 'AND q.amount <= ? ', params: [maxBalance.getAmount()] });
  if (hasFine === false) filters.push('AND q.fine IS NULL ');
  if (hasFine === true) filters.push('AND q.fine IS NOT NULL ');
  if (minFine !== undefined) filters.push({ sql: 'AND q.fine >= ? ', params: [minFine.getAmount()] });
  if (maxFine !== undefined) filters.push({ sql: 'AND q.fine <= ? ', params: [maxFine.getAmount()] });
  return joinSql(...filters);
}

/**
 * Column and direction names cannot be bound as parameters, so only known values get in.
 * @throws TypeError when the column or direction is unknown
 */
function balanceOrder({ orderBy, orderDirection }: GetBalanceParameters): string {
  // Always end on the unique id, so rows with equal values keep their place across pages.
  if (orderBy === undefined) return 'ORDER BY q.id ';
  if (!Object.values(BalanceOrderColumn).includes(orderBy)) throw new TypeError(`Invalid order column '${orderBy}'.`);
  const direction = orderDirection?.toUpperCase();
  if (direction !== undefined && direction !== 'ASC' && direction !== 'DESC') {
    throw new TypeError(`Invalid order direction '${orderDirection}'.`);
  }
  return `ORDER BY q.${orderBy} ${direction ?? ''}, q.id `;
}

/** The query for all balances that match the filters, without ordering or pagination. */
function balancesQuery(params: GetBalanceParameters, balance: SqlFragment): SqlFragment {
  const inner = joinSql(
    'SELECT u.id AS id, u.firstName AS firstName, u.lastName AS lastName, u.nickname AS nickname, '
      + 'u.type AS type, u.active AS active, u.deleted AS deleted, '
      + 'COALESCE(b.amount, 0) AS amount, COALESCE(b.lastTransactionId, -1) AS lastTransactionId, '
      + 'COALESCE(b.lastTransferId, -1) AS lastTransferId, lt.createdAt AS lastTransactionDate, '
      + 'f.fine AS fine, f.fineSince AS fineSince, f.fineWaived AS fineWaived, f.nrFines AS nrFines, '
      + 'mu.memberId AS memberId '
      + 'FROM `user` u LEFT JOIN (', balance, ') b ON b.userId = u.id '
      + 'LEFT JOIN `transaction` lt ON lt.id = b.lastTransactionId '
      + `LEFT JOIN ( ${CURRENT_FINES_SQL}) f ON f.id = u.id `
      + 'LEFT JOIN member_user mu ON mu.userId = u.id '
      + `WHERE u.type NOT IN ('${UserType.POINT_OF_SALE}', '${UserType.API_KEY}') `,
    userFilters(params),
  );
  return joinSql('SELECT * FROM (', inner, ') q WHERE 1 = 1 ', balanceFilters(params));
}

export default class BalanceService extends WithManager {
  /**
   * Parse the given SQL date to a ISO date. This custom conversion is necessary, because
   * SQLite returns timestamps in UTC, while MariaDB/MySQL returns timestamps in the local timezone.
   * @private
   */
  private static sqlTimeToISOTime(rawDate: any): string | null {
    let date = null;
    if (rawDate) {
      const dateSinceUtc = Config.get().database.isSqlite ? rawDate + 'Z' : rawDate;
      date = new Date(dateSinceUtc).toISOString();
    }
    return date;
  }

  private static asBalanceResponse(rawBalance: any, date: Date): BalanceResponse {
    return {
      id: rawBalance.id,
      firstName: rawBalance.firstName,
      lastName: rawBalance.lastName,
      nickname: rawBalance.nickname,
      type: rawBalance.type,
      active: Boolean(rawBalance.active),
      deleted: Boolean(rawBalance.deleted),
      date: date.toISOString(),
      amount: DineroTransformer.Instance.from(Number(rawBalance.amount)).toObject(),
      lastTransactionId: Number(rawBalance.lastTransactionId),
      lastTransactionDate: this.sqlTimeToISOTime(rawBalance.lastTransactionDate),
      lastTransferId: Number(rawBalance.lastTransferId),
      fine: rawBalance.fine ? DineroTransformer.Instance.from(rawBalance.fine).toObject() : null,
      fineSince: this.sqlTimeToISOTime(rawBalance.fineSince),
      fineWaived: rawBalance.fine && rawBalance.fineWaived
        ? DineroTransformer.Instance.from(rawBalance.fineWaived).toObject() : null,
      nrFines: Number(rawBalance.nrFines) ?? 0,
      memberId: rawBalance.memberId ?? null,
    };
  }

  /**
   * Bring the balance periods up to date, which keeps reads fast. Reads are exact without it.
   * @param params - with `ids`, also rebuild the whole history of those users.
   */
  public async updateBalances(params: UpdateBalanceParameters): Promise<void> {
    const periods = new BalancePeriodService(this.manager);
    await periods.update();
    if (params.ids) await periods.rebuild(params.ids);
  }

  /**
   * Rebuild balance periods after transactions or transfers were changed or deleted. Inserts,
   * also backdated ones, need no call.
   * @param ids - the users whose balance changed; everyone when omitted.
   * @param at - `createdAt` of the changed transaction or transfer. Only its day and month are
   * rebuilt; without it, the whole history is.
   */
  public async clearBalanceCache(ids?: number | number[], at?: Date): Promise<void> {
    const periods = new BalancePeriodService(this.manager);
    if (ids === undefined) await periods.rebuildAll();
    else await periods.rebuild([...new Set([ids].flat())], at);
  }

  /**
   * Get balance of users matching the given filters.
   *
   * See {@link GetBalanceParameters} for the full list of filter fields.
   *
   * @returns the balances and the total count.
   */
  public async getBalances(
    params: GetBalanceParameters, pagination: PaginationParameters = {},
  ): Promise<[BalanceResponse[], number]> {
    if (params.ids?.length === 0 || params.userTypes?.length === 0) {
      return [[], 0];
    }

    const balance = await new BalancePeriodService(this.manager).getBalancesSql(params.date, params.ids);
    const query = balancesQuery(params, balance);

    const take = pagination.skip || pagination.take ? pagination.take || defaultPagination() : pagination.take;
    const skip = pagination.skip;

    let recordsSql = `${query.sql}${balanceOrder(params)}`;
    if (take) recordsSql += `LIMIT ${asSqlCount(take)} `;
    if (skip) recordsSql += `OFFSET ${asSqlCount(skip)} `;

    // Query through the manager, not its connection, so a caller inside a database
    // transaction sees its own uncommitted transfers and transactions.
    const balances = await this.manager.query(recordsSql, query.params);
    if (balances.length > 0 && balances[0].amount === undefined) {
      throw new InvariantViolationError('No balance returned');
    }
    const count = take || skip
      ? Number((await this.manager.query(`SELECT COUNT(*) AS c FROM (${query.sql}) cq`, query.params))[0].c)
      : balances.length;

    return [
      balances.map((b: object) => BalanceService.asBalanceResponse(b, params.date ?? new Date())),
      count,
    ];
  }

  /**
   * Get the balance of a single user at the given date, including deleted users.
   * @returns the balance, or undefined when the user does not exist.
   */
  public async getBalance(id: number, date?: Date): Promise<BalanceResponse | undefined> {
    return (await this.getBalances({ ids: [id], includeDeleted: true, date }))[0][0];
  }

  /**
   * Get the positive and negative balance totals of SudoSOS, overall and per user type.
   * @param date - Date to check the balances for
   * @param includeDeleted - allow balances of deleted users to be returned
   */
  public async calculateTotalBalances(date: Date, includeDeleted?: boolean): Promise<TotalBalanceResponse> {
    const getBalancesResponse = await this.getBalances({ date, includeDeleted });
    const allBalanceResponses = getBalancesResponse[0];

    const posBalanceRes = allBalanceResponses.filter((response) => response.amount.amount >= 0);
    const negBalanceRes = allBalanceResponses.filter((response) => response.amount.amount < 0);

    const totalPos =  BalanceService.calculateTotal(posBalanceRes);
    const totalNeg = BalanceService.calculateTotal(negBalanceRes);

    const typeTotals: UserTypeTotalBalanceResponse[] = [];
    const userTypes = Object.values(UserType);

    userTypes.forEach((type) => {
      const typesPosBalanceResponse = allBalanceResponses.filter((response) => response.type === type && response.amount.amount >= 0);
      const typesNegBalanceResponse = allBalanceResponses.filter((response) => response.type === type && response.amount.amount < 0);
      const totalTypedPos = BalanceService.calculateTotal(typesPosBalanceResponse);
      const totalTypedNeg = BalanceService.calculateTotal(typesNegBalanceResponse);

      typeTotals.push({
        userType: type,
        totalPositive: totalTypedPos,
        totalNegative: totalTypedNeg,
      });
    });

    return {
      date: date.toISOString(),
      totalPositive: totalPos,
      totalNegative: totalNeg,
      userTypeBalances: typeTotals,
    };
  }

  private static calculateTotal(balanceResponse: BalanceResponse[]): DineroObject {
    return DineroTransformer.Instance.from(balanceResponse.reduce((sum, value) => sum + value.amount.amount, 0)).toObject();
  }
}

