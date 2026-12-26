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

import { expect } from 'chai';
import { DataSource, FindOptionsWhereProperty } from 'typeorm';
import Database from '../../../src/database/database';
import User, { UserType } from '../../../src/entity/user/user';
import QueryFilter from '../../../src/helpers/query-filter';
import { toMySQLString } from '../../../src/helpers/timestamps';
import BalanceService, { BalanceOrderColumn } from '../../../src/service/balance-service';
import { OrderingDirection } from '../../../src/helpers/ordering';
import PayoutRequestService from '../../../src/service/payout-request-service';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';

describe('SQL built from filter values', () => {
  let connection: DataSource;
  let users: User[];

  beforeAll(async () => {
    connection = await Database.initialize();
    await truncateAllTables(connection);
    users = await User.save([
      { firstName: 'Alice', type: UserType.MEMBER, active: true },
      { firstName: 'Bob', type: UserType.MEMBER, active: true },
    ] as User[]);
  });

  afterAll(async () => {
    await finishTestDB(connection);
  });

  describe('QueryFilter.applyFilter', () => {
    const find = (firstName: string[]) => QueryFilter.applyFilter(
      User.createQueryBuilder('user'), { firstName: 'user.firstName' }, { firstName },
    ).getMany();

    it('should match array values as data, not SQL', async () => {
      expect(await find(['x") OR ("1"="1'])).to.be.empty;
      expect((await find(['Alice', 'Bob'])).map((u) => u.id)).to.have.members(users.map((u) => u.id));
    });

    it('should match nothing for an empty array', async () => {
      expect(await find([])).to.be.empty;
    });
  });

  describe('QueryFilter.createFilterWhereDate', () => {
    const fromDate = new Date(2025, 0, 15, 12, 0, 0);
    const middleDate = new Date(2025, 0, 15, 12, 30, 0);
    const tillDate = new Date(2025, 0, 15, 13, 0, 0);
    let rows: User[];

    beforeAll(async () => {
      rows = await User.save([
        { firstName: 'BoundaryFrom', type: UserType.MEMBER, active: true },
        { firstName: 'BoundaryMiddle', type: UserType.MEMBER, active: true },
        { firstName: 'BoundaryTill', type: UserType.MEMBER, active: true },
      ] as User[]);
    });

    const setCreatedAt = async (user: User, date: Date, withMilliseconds: boolean) => {
      const value = toMySQLString(date);
      const stored = withMilliseconds ? value : value.slice(0, 19);
      const table = connection.driver.escape('user');
      const column = connection.driver.escape('createdAt');
      await connection.query(`UPDATE ${table} SET ${column} = ? WHERE id = ?`, [stored, user.id]);
    };

    const matchingRows = async (where: NonNullable<FindOptionsWhereProperty<Date>>) => {
      const found = await User.find({ where: { createdAt: where } });
      return rows.filter((row) => found.some((user) => user.id === row.id)).map((row) => row.firstName);
    };

    describe.each([
      { stored: 'without milliseconds', withMilliseconds: false },
      { stored: 'with milliseconds', withMilliseconds: true },
    ])('stored $stored', ({ withMilliseconds }) => {
      beforeEach(async () => {
        await setCreatedAt(rows[0], fromDate, withMilliseconds);
        await setCreatedAt(rows[1], middleDate, withMilliseconds);
        await setCreatedAt(rows[2], tillDate, withMilliseconds);
      });

      it('should include fromDate and exclude tillDate when both are given', async () => {
        const where = QueryFilter.createFilterWhereDate(fromDate, tillDate)!;
        expect(await matchingRows(where)).to.deep.equal(['BoundaryFrom', 'BoundaryMiddle']);
      });

      it('should include fromDate when only fromDate is given', async () => {
        const where = QueryFilter.createFilterWhereDate(fromDate)!;
        expect(await matchingRows(where)).to.deep.equal(['BoundaryFrom', 'BoundaryMiddle', 'BoundaryTill']);
      });

      it('should exclude tillDate when only tillDate is given', async () => {
        const where = QueryFilter.createFilterWhereDate(undefined, tillDate)!;
        expect(await matchingRows(where)).to.deep.equal(['BoundaryFrom', 'BoundaryMiddle']);
      });
    });
  });

  describe('PayoutRequestService.getPayoutRequests', () => {
    it('should return nothing for an empty status list', async () => {
      const [requests, count] = await new PayoutRequestService().getPayoutRequests({ status: [] });
      expect(requests).to.be.empty;
      expect(count).to.equal(0);
    });
  });

  describe('BalanceService.getBalances', () => {
    it('should reject an order column outside the known columns', async () => {
      await expect(new BalanceService().getBalances({ orderBy: 'id; DROP TABLE user' as BalanceOrderColumn }))
        .to.eventually.be.rejectedWith(TypeError);
    });

    it('should reject an order direction other than ascending or descending', async () => {
      await expect(new BalanceService().getBalances({
        orderBy: BalanceOrderColumn.ID, orderDirection: 'ASC, (SELECT 1)' as OrderingDirection,
      })).to.eventually.be.rejectedWith(TypeError);
    });

    it('should reject a row count that is not a whole number', async () => {
      await expect(new BalanceService().getBalances({}, { take: '1; --' as unknown as number }))
        .to.eventually.be.rejectedWith(TypeError);
    });

    it('should treat user types as data and return nothing for an empty list', async () => {
      const [injected] = await new BalanceService().getBalances({ userTypes: ["MEMBER') OR ('1'='1" as UserType] });
      expect(injected).to.be.empty;
      const [none, count] = await new BalanceService().getBalances({ userTypes: [] });
      expect(none).to.be.empty;
      expect(count).to.equal(0);
      const [members] = await new BalanceService().getBalances({ userTypes: [UserType.MEMBER] });
      expect(members.map((b) => b.id)).to.include.members(users.map((u) => u.id));
    });
  });
});
