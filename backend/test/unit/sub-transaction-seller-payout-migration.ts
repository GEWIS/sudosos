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
import {
  SubTransactionSellerPayout1798810000000,
} from '../../src/migrations/1798810000000-sub-transaction-seller-payout';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Sub-transaction seller payout migration', () => {
  const migration = new SubTransactionSellerPayout1798810000000();
  let db: DataSource;
  let runner: QueryRunner;

  const runMigration = async (step: () => Promise<void>) => {
    await runner.beforeMigration();
    try {
      await step();
    } finally {
      await runner.afterMigration();
    }
  };

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!(await runner.hasColumn('sub_transaction', 'sellerPayoutId'))
      || !(await runner.hasColumn('tmp_sub_transaction', 'sellerPayoutId'))) {
      await runMigration(() => migration.up(runner));
    }
    await runner.release();
    await finishTestDB(db);
  });

  it('links each sale to the lowest payout of its seller whose window contains it', async () => {
    await runMigration(() => migration.down(runner));
    expect(await runner.hasColumn('sub_transaction', 'sellerPayoutId')).to.be.false;
    expect(await runner.hasColumn('tmp_sub_transaction', 'sellerPayoutId')).to.be.false;

    await runner.query(
      'INSERT INTO `user` (`id`, `firstName`, `type`, `version`) VALUES '
      + "(1, 'Seller A', 'ORGAN', 1), (2, 'Seller B', 'ORGAN', 1), (3, 'Buyer', 'MEMBER', 1)",
    );
    await runner.query('INSERT INTO `container` (`id`, `ownerId`, `version`) VALUES (1, 1, 1)');
    await runner.query(
      "INSERT INTO `container_revision` (`containerId`, `revision`, `name`, `version`) VALUES (1, 1, 'Crate', 1)",
    );
    await runner.query(
      'INSERT INTO `seller_payout` (`id`, `requestedById`, `amount`, `startDate`, `endDate`, `reference`, `version`) VALUES '
      + "(10, 1, 0, '2026-02-01 00:00:00', '2026-03-01 00:00:00', 'A-10', 1), "
      + "(11, 1, 0, '2026-02-01 00:00:00', '2026-03-01 00:00:00', 'A-11', 1)",
    );
    await runner.query(
      'INSERT INTO `transaction` (`id`, `fromId`, `createdById`, `createdAt`, `version`) VALUES '
      + "(1, 3, 3, '2026-02-15 10:00:00', 1), "
      + "(2, 3, 3, '2026-02-01 00:00:00', 1), "
      + "(3, 3, 3, '2026-03-01 00:00:00', 1), "
      + "(4, 3, 3, '2026-02-15 10:00:00', 1)",
    );
    await runner.query(
      'INSERT INTO `sub_transaction` (`id`, `toId`, `containerContainerId`, `containerRevision`, `transactionId`, `version`) VALUES '
      + '(1, 1, 1, 1, 1, 1), '
      + '(2, 1, 1, 1, 2, 1), '
      + '(3, 1, 1, 1, 3, 1), '
      + '(4, 2, 1, 1, 4, 1)',
    );
    await runner.query(
      'INSERT INTO `tmp_transaction` (`id`, `fromId`, `createdById`, `version`) VALUES (1, 3, 3, 1)',
    );
    await runner.query(
      'INSERT INTO `tmp_sub_transaction` (`id`, `toId`, `containerContainerId`, `containerRevision`, `transactionId`, `version`) '
      + 'VALUES (1, 1, 1, 1, 1, 1)',
    );

    await runMigration(() => migration.up(runner));

    const linked = await runner.query('SELECT `id`, `sellerPayoutId` FROM `sub_transaction` ORDER BY `id`');
    expect(linked).to.deep.equal([
      { id: 1, sellerPayoutId: 10 },
      { id: 2, sellerPayoutId: 10 },
      { id: 3, sellerPayoutId: null },
      { id: 4, sellerPayoutId: null },
    ]);
    expect(await runner.query('SELECT `sellerPayoutId` FROM `tmp_sub_transaction`'))
      .to.deep.equal([{ sellerPayoutId: null }]);

    for (const tableName of ['sub_transaction', 'tmp_sub_transaction']) {
      const table = await runner.getTable(tableName);
      const foreignKey = table.foreignKeys.find(
        (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'sellerPayoutId',
      );
      expect(foreignKey, tableName).to.not.be.undefined;
      expect(foreignKey.referencedTableName).to.equal('seller_payout');
      expect(foreignKey.onDelete).to.equal('RESTRICT');
    }
  });
});
