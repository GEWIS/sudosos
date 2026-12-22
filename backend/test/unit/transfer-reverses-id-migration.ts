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
import { TransferReversesId1798900000000 } from '../../src/migrations/1798900000000-transfer-reverses-id';
import User, { UserType } from '../../src/entity/user/user';
import Transfer from '../../src/entity/transactions/transfer';
import BalanceService from '../../src/service/balance-service';
import TransferService from '../../src/service/transfer-service';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Transfer reversesId migration', () => {
  const migration = new TransferReversesId1798900000000();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
    // CI uses either a migrated schema or a synchronized one with generated key names.
    const table = (await runner.getTable('transfer'))!;
    const isReversesId = (key: { columnNames: string[] }) => key.columnNames.includes('reversesId');
    await runner.dropForeignKey('transfer', table.foreignKeys.find(isReversesId)!);
    const unique = table.uniques.find(isReversesId);
    if (unique) await runner.dropUniqueConstraint('transfer', unique);
    const index = table.indices.find(isReversesId);
    if (index) await runner.dropIndex('transfer', index);
    await runner.dropColumn('transfer', 'reversesId');
  });

  afterAll(async () => {
    if (!await runner.hasColumn('transfer', 'reversesId')) await migration.up(runner);
    await runner.release();
    await finishTestDB(db);
  });

  it('allows one reversal per transfer, and keeps reversals and balances on rollback', async () => {
    const user = await User.save({ firstName: 'Member', type: UserType.MEMBER, active: true });
    await runner.query('INSERT INTO transfer (id, toId, amountInclVat, description, version) VALUES (1, ?, 700, ?, 1)', [user.id, 'correction']);
    const readLedger = () => runner.query('SELECT id, fromId, toId, amountInclVat, description, updatedAt FROM transfer ORDER BY id');
    const before = await readLedger();

    await migration.up(runner);

    expect(await readLedger()).to.deep.equal(before);
    await new TransferService().deleteTransfer(1, user);
    await expect(Transfer.insert({ fromId: user.id, amountInclVat: (await Transfer.findOneByOrFail({ id: 1 })).amountInclVat, reversesId: 1 }))
      .to.be.rejected;
    const reversed = await readLedger();
    expect(reversed).to.have.length(2);

    await migration.down(runner);

    expect(await runner.hasColumn('transfer', 'reversesId')).to.be.false;
    expect(await readLedger()).to.deep.equal(reversed);
    expect((await new BalanceService().getBalance(user.id)).amount.amount).to.equal(0);
  });
});
