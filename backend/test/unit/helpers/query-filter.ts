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
import { DataSource } from 'typeorm';
import Database from '../../../src/database/database';
import User, { UserType } from '../../../src/entity/user/user';
import QueryFilter from '../../../src/helpers/query-filter';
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
