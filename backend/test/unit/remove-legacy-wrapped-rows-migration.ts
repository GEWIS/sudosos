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
import { DataSource, QueryRunner } from 'typeorm';
import Database from '../../src/database/database';
import { RemoveLegacyWrappedRows1798900000010 } from '../../src/migrations/1798900000010-remove-legacy-wrapped-rows';
import User, { UserType } from '../../src/entity/user/user';
import Wrapped from '../../src/entity/wrapped';
import WrappedOrganMember from '../../src/entity/wrapped/wrapped-organ-member';
import WrappedService from '../../src/service/wrapped-service';
import DineroTransformer from '../../src/entity/transformer/dinero-transformer';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Remove legacy Wrapped rows migration', () => {
  const migration = new RemoveLegacyWrappedRows1798900000010();
  const zero = DineroTransformer.Instance.from(0);
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    await runner.release();
    await finishTestDB(db);
  });

  const createUser = (firstName: string, type = UserType.MEMBER) => User.save({
    firstName, type, active: true, extensiveDataProcessing: true,
  } as User);

  const createWrapped = (userId: number, year: number, transactionCount: number, hourHistogram: number[]) => (
    Wrapped.save({
      userId,
      year,
      transactionCount,
      previousTransactionCount: 0,
      transactionPercentile: 0,
      transactionMaxAmount: 0,
      transactionHeatmap: [],
      hourHistogram,
      totalSpent: zero,
      previousTotalSpent: zero,
      borrelSpent: zero,
      spentPercentile: 0,
      topProducts: [],
      categories: [],
      itemCount: 0,
      alcoholicItemCount: 0,
      distinctProducts: 0,
      biggestRoundItems: 0,
      biggestRoundSpent: zero,
      topUpCount: 0,
      topUpTotal: zero,
      fineCount: 0,
      fineTotal: zero,
    } as Wrapped)
  );

  it('removes only the legacy rows and their organ rows', async () => {
    const organ = await createUser('Organ', UserType.ORGAN);
    const veteran = await createUser('Veteran');
    const buyer = await createUser('Buyer');
    const idle = await createUser('Idle');
    const hours = new Array(24).fill(0);
    hours[21] = 3;

    await createWrapped(veteran.id, 2025, 3, []);
    await createWrapped(veteran.id, 2026, 3, hours);
    await createWrapped(buyer.id, 2025, 3, hours);
    await new WrappedService().updateWrapped({ ids: [idle.id], year: 2025 });

    const kept = [
      { userId: veteran.id, year: 2026 },
      { userId: buyer.id, year: 2025 },
      { userId: idle.id, year: 2025 },
    ];
    await WrappedOrganMember.save([{ userId: veteran.id, year: 2025 }, ...kept].map((key) => (
      { ...key, organId: organ.id, turnoverCreated: zero } as WrappedOrganMember
    )));

    await migration.up(runner);

    const keys = (rows: { userId: number, year: number }[]) => rows.map(({ userId, year }) => ({ userId, year }));
    expect(keys(await Wrapped.find())).to.have.deep.members(kept);
    expect(keys(await WrappedOrganMember.find())).to.have.deep.members(kept);
  });
});
