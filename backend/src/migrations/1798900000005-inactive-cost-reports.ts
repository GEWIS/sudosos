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

import {
  MigrationInterface,
  QueryRunner,
  Table,
  TableForeignKey,
} from 'typeorm';

const INACTIVE_ADMINISTRATIVE_COST_REPORT = 'inactive_administrative_cost_report';
const INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF = 'inactive_administrative_cost_report_pdf';

/**
 * Adds the foreign keys that are missing. MariaDB keeps the tables of a migration that failed
 * halfway, so a retry can find some of them in place.
 */
async function createMissingForeignKeys(
  queryRunner: QueryRunner, tableName: string, foreignKeys: TableForeignKey[],
): Promise<void> {
  const table = await queryRunner.getTable(tableName);
  const missing = foreignKeys.filter((foreignKey) => !table?.foreignKeys.some(
    (existing) => existing.columnNames.length === 1 && existing.columnNames[0] === foreignKey.columnNames[0],
  ));
  if (missing.length > 0) await queryRunner.createForeignKeys(tableName, missing);
}

/**
 * Stores issued inactive administrative cost reports and the PDFs rendered for them.
 */
export class InactiveCostReports1798900000005 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const idType = isSqlite ? 'integer' : 'int';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(new Table({
      name: INACTIVE_ADMINISTRATIVE_COST_REPORT,
      engine: 'InnoDB',
      columns: [
        { name: 'createdAt', type: timestampType, default: timestampDefault, isNullable: false },
        {
          name: 'updatedAt',
          type: timestampType,
          default: timestampDefault,
          onUpdate: timestampDefault,
          isNullable: false,
        },
        { name: 'version', type: 'int', isNullable: false },
        { name: 'id', type: idType, isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
        { name: 'fromDate', type: timestampType, isNullable: false },
        { name: 'toDate', type: timestampType, isNullable: false },
        { name: 'reference', type: 'varchar', length: '255', isNullable: false },
        { name: 'createdById', type: 'int', isNullable: false },
        { name: 'totalInclVat', type: 'int', isNullable: false },
        { name: 'totalExclVat', type: 'int', isNullable: false },
        { name: 'vatAmount', type: 'int', isNullable: false },
        { name: 'vatPercentage', type: 'double', isNullable: false },
        { name: 'count', type: 'int', isNullable: false },
        { name: 'cancelledAt', type: timestampType, isNullable: true },
      ],
      indices: [
        { name: 'IDX_inactive_administrative_cost_report_createdAt', columnNames: ['createdAt'] },
        { name: 'IDX_inactive_administrative_cost_report_period', columnNames: ['fromDate', 'toDate'] },
      ],
    }), true);
    await createMissingForeignKeys(queryRunner, INACTIVE_ADMINISTRATIVE_COST_REPORT, [
      new TableForeignKey({
        name: 'FK_inactive_administrative_cost_report_createdById',
        columnNames: ['createdById'],
        referencedTableName: 'user',
        referencedColumnNames: ['id'],
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
      }),
    ]);

    await queryRunner.createTable(new Table({
      name: INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF,
      engine: 'InnoDB',
      columns: [
        { name: 'createdAt', type: timestampType, default: timestampDefault, isNullable: false },
        {
          name: 'updatedAt',
          type: timestampType,
          default: timestampDefault,
          onUpdate: timestampDefault,
          isNullable: false,
        },
        { name: 'version', type: 'int', isNullable: false },
        { name: 'id', type: idType, isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
        { name: 'downloadName', type: 'varchar', length: '255', isNullable: false },
        { name: 'location', type: 'varchar', length: '255', isNullable: false },
        { name: 'hash', type: 'varchar', length: '255', isNullable: false },
        { name: 'documentVersion', type: 'int', isNullable: false, default: 0 },
        { name: 'createdById', type: 'int', isNullable: false },
        { name: 'inactiveAdministrativeCostReportId', type: 'int', isNullable: true },
      ],
      indices: [
        { name: 'IDX_inactive_administrative_cost_report_pdf_createdAt', columnNames: ['createdAt'] },
      ],
    }), true);
    await createMissingForeignKeys(queryRunner, INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF, [
      new TableForeignKey({
        name: 'FK_inactive_administrative_cost_report_pdf_createdById',
        columnNames: ['createdById'],
        referencedTableName: 'user',
        referencedColumnNames: ['id'],
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
      }),
      new TableForeignKey({
        // MariaDB allows at most 64 characters, so this does not hold the full column name.
        name: 'FK_inactive_administrative_cost_report_pdf_reportId',
        columnNames: ['inactiveAdministrativeCostReportId'],
        referencedTableName: INACTIVE_ADMINISTRATIVE_COST_REPORT,
        referencedColumnNames: ['id'],
        onDelete: 'RESTRICT',
        onUpdate: 'NO ACTION',
      }),
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable(INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF, true, true);
    await queryRunner.dropTable(INACTIVE_ADMINISTRATIVE_COST_REPORT, true, true);
  }
}
