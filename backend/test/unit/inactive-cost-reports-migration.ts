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
import { InactiveCostReports1798900000005 } from '../../src/migrations/1798900000005-inactive-cost-reports';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Inactive administrative cost reports migration', () => {
  const migration = new InactiveCostReports1798900000005();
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
    if (!(await runner.hasTable('inactive_administrative_cost_report'))
      || !(await runner.hasTable('inactive_administrative_cost_report_pdf'))) {
      await runMigration(() => migration.up(runner));
    }
    await runner.release();
    process.env.TYPEORM_SYNCHRONIZE = synchronize;
    await finishTestDB(db);
  });

  it('creates the inactive administrative cost report tables on up', async () => {
    await runMigration(() => migration.down(runner));
    expect(await runner.hasTable('inactive_administrative_cost_report')).to.be.false;
    expect(await runner.hasTable('inactive_administrative_cost_report_pdf')).to.be.false;

    await runner.query(
      'INSERT INTO `user` (`id`, `firstName`, `type`, `version`) VALUES (1, ?, ?, 1)',
      ['Treasurer', 'LOCAL_ADMIN'],
    );

    await runMigration(() => migration.up(runner));

    expect(await runner.hasTable('inactive_administrative_cost_report')).to.be.true;
    expect(await runner.hasTable('inactive_administrative_cost_report_pdf')).to.be.true;

    const reportTable = await runner.getTable('inactive_administrative_cost_report');
    expect(reportTable.columns.map((column) => column.name)).to.include.members([
      'id', 'createdAt', 'updatedAt', 'version', 'fromDate', 'toDate', 'reference',
      'createdById', 'totalInclVat', 'totalExclVat', 'vatAmount', 'vatPercentage', 'count',
      'cancelledAt',
    ]);
    expect(reportTable.columns.find((column) => column.name === 'cancelledAt').isNullable).to.be.true;
    expect(reportTable.indices.map((index) => index.name))
      .to.include('IDX_inactive_administrative_cost_report_period');
    const reportCreatorForeignKey = reportTable.foreignKeys.find(
      (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'createdById',
    );
    expect(reportCreatorForeignKey).to.not.be.undefined;
    expect(reportCreatorForeignKey.referencedTableName).to.equal('user');

    const pdfTable = await runner.getTable('inactive_administrative_cost_report_pdf');
    expect(pdfTable.columns.map((column) => column.name)).to.include.members([
      'id', 'createdAt', 'updatedAt', 'version', 'downloadName', 'location', 'hash',
      'documentVersion', 'createdById', 'inactiveAdministrativeCostReportId',
    ]);
    const pdfReportForeignKey = pdfTable.foreignKeys.find(
      (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'inactiveAdministrativeCostReportId',
    );
    expect(pdfReportForeignKey).to.not.be.undefined;
    expect(pdfReportForeignKey.referencedTableName).to.equal('inactive_administrative_cost_report');
    expect(pdfReportForeignKey.onDelete).to.equal('RESTRICT');
    const pdfCreatorForeignKey = pdfTable.foreignKeys.find(
      (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === 'createdById',
    );
    expect(pdfCreatorForeignKey).to.not.be.undefined;
    expect(pdfCreatorForeignKey.referencedTableName).to.equal('user');
  });

  it('can run up again when the tables and foreign keys already exist', async () => {
    await runMigration(() => migration.up(runner));

    const reportTable = await runner.getTable('inactive_administrative_cost_report');
    expect(reportTable.foreignKeys.map((fk) => fk.columnNames)).to.deep.equal([['createdById']]);
    const pdfTable = await runner.getTable('inactive_administrative_cost_report_pdf');
    expect(pdfTable.foreignKeys.map((fk) => fk.columnNames)).to.have.deep.members([
      ['createdById'], ['inactiveAdministrativeCostReportId'],
    ]);
  });

  it('drops the report tables on down even when they contain rows', async () => {
    await runner.query(
      'INSERT INTO `inactive_administrative_cost_report` (`id`, `fromDate`, `toDate`, `reference`, '
      + '`createdById`, `totalInclVat`, `totalExclVat`, `vatAmount`, `vatPercentage`, `count`, `version`) VALUES '
      + "(20, '2026-01-01 00:00:00', '2026-02-01 00:00:00', 'Q1 costs', 1, 0, 0, 0, 21, 0, 1)",
    );
    await runner.query(
      'INSERT INTO `inactive_administrative_cost_report_pdf` (`id`, `downloadName`, `location`, `hash`, '
      + '`documentVersion`, `createdById`, `inactiveAdministrativeCostReportId`, `version`) VALUES '
      + "(30, 'report.pdf', '/reports/report.pdf', 'hash', 1, 1, 20, 1)",
    );

    await runMigration(() => migration.down(runner));

    expect(await runner.hasTable('inactive_administrative_cost_report')).to.be.false;
    expect(await runner.hasTable('inactive_administrative_cost_report_pdf')).to.be.false;
  });
});
