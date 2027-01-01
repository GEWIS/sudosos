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
import { FineReports1798900000003 } from '../../src/migrations/1798900000003-fine-reports';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Fine reports migration', () => {
  const migration = new FineReports1798900000003();
  const synchronize = process.env.TYPEORM_SYNCHRONIZE;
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
    process.env.TYPEORM_SYNCHRONIZE = 'false';
    db = await Database.initialize();
    // MariaDB test databases are already migrated in CI; only SQLite starts empty.
    if (process.env.TYPEORM_CONNECTION === 'better-sqlite3') {
      await db.runMigrations({ transaction: 'all' });
    }
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!(await runner.hasTable('fine_report'))
      || !(await runner.hasColumn('transfer', 'fineGroupId'))) {
      await runMigration(() => migration.up(runner));
    }
    await runner.release();
    process.env.TYPEORM_SYNCHRONIZE = synchronize;
    await finishTestDB(db);
  });

  it('adds fineGroupId, backfills it from waivedTransferId, and creates the report tables', async () => {
    await runMigration(() => migration.down(runner));
    expect(await runner.hasColumn('transfer', 'fineGroupId')).to.be.false;
    expect(await runner.hasColumn('user_fine_group', 'waivedTransferId')).to.be.true;
    expect(await runner.hasTable('fine_report')).to.be.false;
    expect(await runner.hasTable('fine_report_pdf')).to.be.false;

    await runner.query(
      'INSERT INTO `user` (`id`, `firstName`, `type`, `version`) VALUES (1, ?, ?, 1)',
      ['Treasurer', 'LOCAL_ADMIN'],
    );
    await runner.query(
      'INSERT INTO `transfer` (`id`, `fromId`, `toId`, `amountInclVat`, `description`, `version`) VALUES '
      + '(10, 1, NULL, 100, ?, 1), (11, 1, NULL, 200, ?, 1), (12, 1, NULL, 300, ?, 1)',
      ['Waiver A', 'Waiver B', 'Manual transfer'],
    );
    await runner.query(
      'INSERT INTO `user_fine_group` (`id`, `userId`, `waivedTransferId`, `version`) VALUES '
      + '(100, 1, 10, 1), (101, 1, 11, 1)',
    );

    await runMigration(() => migration.up(runner));

    const transfers = await runner.query(
      'SELECT `id`, `fineGroupId` FROM `transfer` WHERE `id` IN (10, 11, 12) ORDER BY `id`',
    );
    expect(transfers).to.deep.equal([
      { id: 10, fineGroupId: 100 },
      { id: 11, fineGroupId: 101 },
      { id: 12, fineGroupId: null },
    ]);
    expect(await runner.hasColumn('user_fine_group', 'waivedTransferId')).to.be.false;

    const transferTable = await runner.getTable('transfer');
    const fineGroupForeignKey = transferTable.foreignKeys.find(
      (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'fineGroupId',
    );
    expect(fineGroupForeignKey).to.not.be.undefined;
    expect(fineGroupForeignKey.referencedTableName).to.equal('user_fine_group');
    expect(fineGroupForeignKey.onDelete).to.equal('SET NULL');
    const fineGroupIndex = transferTable.indices.find(
      (index) => index.name === 'IDX_transfer_fineGroupId',
    );
    expect(fineGroupIndex).to.not.be.undefined;
    expect(fineGroupIndex.columnNames).to.deep.equal(['fineGroupId']);

    expect(await runner.hasTable('fine_report')).to.be.true;
    expect(await runner.hasTable('fine_report_pdf')).to.be.true;

    const reportTable = await runner.getTable('fine_report');
    expect(reportTable.columns.map((column) => column.name)).to.include.members([
      'id', 'createdAt', 'updatedAt', 'version', 'fromDate', 'toDate', 'reference',
      'cancelledAt', 'createdById', 'totalInclVat', 'totalExclVat', 'vatAmount',
      'vatPercentage', 'count', 'handedOut', 'waivedCount', 'waivedAmount',
    ]);
    const cancelledAtColumn = reportTable.columns.find((column) => column.name === 'cancelledAt');
    expect(cancelledAtColumn).to.not.be.undefined;
    expect(cancelledAtColumn.isNullable).to.be.true;
    expect(reportTable.indices.map((index) => index.name)).to.include('IDX_fine_report_period');
    const reportCreatorForeignKey = reportTable.foreignKeys.find(
      (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'createdById',
    );
    expect(reportCreatorForeignKey).to.not.be.undefined;
    expect(reportCreatorForeignKey.referencedTableName).to.equal('user');

    const pdfTable = await runner.getTable('fine_report_pdf');
    expect(pdfTable.columns.map((column) => column.name)).to.include.members([
      'id', 'createdAt', 'updatedAt', 'version', 'hash', 'downloadName',
      'location', 'documentVersion', 'createdById', 'fineReportId',
    ]);
    const pdfReportForeignKey = pdfTable.foreignKeys.find(
      (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'fineReportId',
    );
    expect(pdfReportForeignKey).to.not.be.undefined;
    expect(pdfReportForeignKey.referencedTableName).to.equal('fine_report');
    expect(pdfReportForeignKey.onDelete).to.equal('RESTRICT');
  });

  it('can run up again when the fine report tables and foreign keys already exist', async () => {
    await runMigration(() => migration.up(runner));

    const foreignKeysOn = async (tableName: string, columnName: string) => {
      const table = await runner.getTable(tableName);
      return (table?.foreignKeys ?? []).filter(
        (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === columnName,
      );
    };

    expect(await foreignKeysOn('fine_report', 'createdById')).to.have.lengthOf(1);
    expect(await foreignKeysOn('fine_report_pdf', 'createdById')).to.have.lengthOf(1);
    expect(await foreignKeysOn('fine_report_pdf', 'fineReportId')).to.have.lengthOf(1);
    expect(await foreignKeysOn('transfer', 'fineGroupId')).to.have.lengthOf(1);
  });

  it('refuses to drop shared waiver links and restores waivedTransferId once each group has one', async () => {
    await runner.query(
      'INSERT INTO `transfer` (`id`, `fromId`, `toId`, `amountInclVat`, `description`, `fineGroupId`, `version`) '
      + 'VALUES (13, 1, NULL, 50, ?, 100, 1)',
      ['Later waiver'],
    );
    await runner.query(
      'INSERT INTO `fine_report` (`id`, `fromDate`, `toDate`, `reference`, `createdById`, '
      + '`totalInclVat`, `totalExclVat`, `vatAmount`, `vatPercentage`, `count`, `handedOut`, `waivedCount`, `waivedAmount`, `version`) VALUES '
      + "(20, '2026-01-01 00:00:00', '2026-02-01 00:00:00', 'Q1', 1, 0, 0, 0, 21, 0, 0, 0, 0, 1)",
    );
    await runner.query(
      'INSERT INTO `fine_report_pdf` (`id`, `hash`, `downloadName`, `location`, `documentVersion`, '
      + '`createdById`, `fineReportId`, `version`) VALUES '
      + "(30, 'hash', 'report.pdf', '/reports/report.pdf', 1, 1, 20, 1)",
    );

    await expect(runMigration(() => migration.down(runner)))
      .to.eventually.be.rejectedWith('would lose the link of 1 waivers');

    expect(await runner.hasTable('fine_report')).to.be.true;
    expect(await runner.hasTable('fine_report_pdf')).to.be.true;
    expect(await runner.hasColumn('transfer', 'fineGroupId')).to.be.true;
    const links = await runner.query(
      'SELECT `id`, `fineGroupId` FROM `transfer` WHERE `id` IN (10, 11, 13) ORDER BY `id`',
    );
    expect(links).to.deep.equal([
      { id: 10, fineGroupId: 100 },
      { id: 11, fineGroupId: 101 },
      { id: 13, fineGroupId: 100 },
    ]);

    await runner.query('UPDATE `transfer` SET `fineGroupId` = NULL WHERE `id` = 13');
    await runMigration(() => migration.down(runner));

    expect(await runner.hasTable('fine_report')).to.be.false;
    expect(await runner.hasTable('fine_report_pdf')).to.be.false;
    expect(await runner.hasColumn('transfer', 'fineGroupId')).to.be.false;
    expect(await runner.hasColumn('user_fine_group', 'waivedTransferId')).to.be.true;

    const groups = await runner.query(
      'SELECT `id`, `waivedTransferId` FROM `user_fine_group` ORDER BY `id`',
    );
    expect(groups).to.deep.equal([
      { id: 100, waivedTransferId: 10 },
      { id: 101, waivedTransferId: 11 },
    ]);

    const userFineGroupTable = await runner.getTable('user_fine_group');
    const waivedTransferForeignKey = userFineGroupTable.foreignKeys.find(
      (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'waivedTransferId',
    );
    expect(waivedTransferForeignKey).to.not.be.undefined;
    expect(waivedTransferForeignKey.referencedTableName).to.equal('transfer');
    expect(waivedTransferForeignKey.onDelete).to.equal('SET NULL');

    await runMigration(() => migration.up(runner));
    const restored = await runner.query(
      'SELECT `id`, `fineGroupId` FROM `transfer` WHERE `id` IN (10, 11, 13) ORDER BY `id`',
    );
    expect(restored).to.deep.equal([
      { id: 10, fineGroupId: 100 },
      { id: 11, fineGroupId: 101 },
      { id: 13, fineGroupId: null },
    ]);
  });
});
