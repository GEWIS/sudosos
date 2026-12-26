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
  TableColumn,
  TableForeignKey,
  TableIndex,
} from 'typeorm';

const TRANSFER = 'transfer';
const USER_FINE_GROUP = 'user_fine_group';
const FINE_REPORT = 'fine_report';
const FINE_REPORT_PDF = 'fine_report_pdf';
const FINE_GROUP_COLUMN = 'fineGroupId';
const WAIVED_TRANSFER_COLUMN = 'waivedTransferId';

async function ensureForeignKey(
  queryRunner: QueryRunner,
  tableName: string,
  foreignKey: TableForeignKey,
): Promise<void> {
  // A MariaDB migration that failed halfway keeps the DDL it already ran,
  // so only add the foreign key when the column does not have one yet.
  const table = await queryRunner.getTable(tableName);
  const exists = table?.foreignKeys.some(
    (fk) => fk.columnNames.length === 1
      && fk.columnNames[0] === foreignKey.columnNames[0],
  );
  if (!exists) {
    await queryRunner.createForeignKey(tableName, foreignKey);
  }
}

/**
 * Stores issued fine reports and lets several waiver transfers belong to one fine group.
 */
export class FineReports1798900000003 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const idType = isSqlite ? 'integer' : 'int';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    if (!(await queryRunner.hasColumn(TRANSFER, FINE_GROUP_COLUMN))) {
      if (isSqlite) {
        await queryRunner.query(
          `ALTER TABLE \`${TRANSFER}\` ADD COLUMN \`${FINE_GROUP_COLUMN}\` integer `
          + `REFERENCES \`${USER_FINE_GROUP}\`(\`id\`) ON DELETE SET NULL ON UPDATE NO ACTION`,
        );
      } else {
        await queryRunner.addColumn(TRANSFER, new TableColumn({
          name: FINE_GROUP_COLUMN,
          type: idType,
          isNullable: true,
        }));
      }
    }

    if (await queryRunner.hasColumn(USER_FINE_GROUP, WAIVED_TRANSFER_COLUMN)) {
      await queryRunner.query(
        `UPDATE \`${TRANSFER}\` SET \`${FINE_GROUP_COLUMN}\` = (`
        + `SELECT MIN(\`group\`.\`id\`) FROM \`${USER_FINE_GROUP}\` \`group\` `
        + `WHERE \`group\`.\`${WAIVED_TRANSFER_COLUMN}\` = \`${TRANSFER}\`.\`id\`), `
        + '`updatedAt` = `updatedAt` '
        + `WHERE EXISTS (SELECT 1 FROM \`${USER_FINE_GROUP}\` \`group\` `
        + `WHERE \`group\`.\`${WAIVED_TRANSFER_COLUMN}\` = \`${TRANSFER}\`.\`id\`)`,
      );
    }

    const transfer = await queryRunner.getTable(TRANSFER);
    const hasFineGroupIndex = transfer?.indices.some(
      (index) => index.name === 'IDX_transfer_fineGroupId',
    );
    if (!hasFineGroupIndex) {
      await queryRunner.createIndex(TRANSFER, new TableIndex({
        name: 'IDX_transfer_fineGroupId',
        columnNames: [FINE_GROUP_COLUMN],
      }));
    }

    await ensureForeignKey(queryRunner, TRANSFER, new TableForeignKey({
      name: 'FK_transfer_fineGroupId',
      columnNames: [FINE_GROUP_COLUMN],
      referencedTableName: USER_FINE_GROUP,
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
      onUpdate: 'NO ACTION',
    }));

    if (await queryRunner.hasColumn(USER_FINE_GROUP, WAIVED_TRANSFER_COLUMN)) {
      const userFineGroup = await queryRunner.getTable(USER_FINE_GROUP);
      const foreignKey = userFineGroup?.foreignKeys.find(
        (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === WAIVED_TRANSFER_COLUMN,
      );
      if (foreignKey) {
        await queryRunner.dropForeignKey(USER_FINE_GROUP, foreignKey);
      }
      await queryRunner.dropColumn(USER_FINE_GROUP, WAIVED_TRANSFER_COLUMN);
    }

    await queryRunner.createTable(new Table({
      name: FINE_REPORT,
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
        { name: 'handedOut', type: 'int', isNullable: false },
        { name: 'waivedCount', type: 'int', isNullable: false },
        { name: 'waivedAmount', type: 'int', isNullable: false },
        { name: 'cancelledAt', type: timestampType, isNullable: true },
      ],
      indices: [
        { name: 'IDX_fine_report_createdAt', columnNames: ['createdAt'] },
        { name: 'IDX_fine_report_period', columnNames: ['fromDate', 'toDate'] },
      ],
    }), true);
    await ensureForeignKey(queryRunner, FINE_REPORT, new TableForeignKey({
      name: 'FK_fine_report_createdById',
      columnNames: ['createdById'],
      referencedTableName: 'user',
      referencedColumnNames: ['id'],
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));

    await queryRunner.createTable(new Table({
      name: FINE_REPORT_PDF,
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
        { name: 'hash', type: 'varchar', length: '255', isNullable: false },
        { name: 'downloadName', type: 'varchar', length: '255', isNullable: false },
        { name: 'location', type: 'varchar', length: '255', isNullable: false },
        { name: 'documentVersion', type: 'int', isNullable: false, default: 0 },
        { name: 'createdById', type: 'int', isNullable: false },
        { name: 'fineReportId', type: 'int', isNullable: true },
      ],
      indices: [
        { name: 'IDX_fine_report_pdf_createdAt', columnNames: ['createdAt'] },
      ],
    }), true);
    await ensureForeignKey(queryRunner, FINE_REPORT_PDF, new TableForeignKey({
      name: 'FK_fine_report_pdf_createdById',
      columnNames: ['createdById'],
      referencedTableName: 'user',
      referencedColumnNames: ['id'],
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));
    await ensureForeignKey(queryRunner, FINE_REPORT_PDF, new TableForeignKey({
      name: 'FK_fine_report_pdf_fineReportId',
      columnNames: ['fineReportId'],
      referencedTableName: FINE_REPORT,
      referencedColumnNames: ['id'],
      onDelete: 'RESTRICT',
      onUpdate: 'NO ACTION',
    }));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';

    if (await queryRunner.hasColumn(TRANSFER, FINE_GROUP_COLUMN)) {
      const sharedGroups: { fineGroupId: number, count: number | string }[] = await queryRunner.query(
        `SELECT \`${FINE_GROUP_COLUMN}\` AS \`fineGroupId\`, COUNT(*) AS \`count\` `
        + `FROM \`${TRANSFER}\` WHERE \`${FINE_GROUP_COLUMN}\` IS NOT NULL `
        + `GROUP BY \`${FINE_GROUP_COLUMN}\` HAVING COUNT(*) > 1`,
      );
      const lostLinks = sharedGroups.reduce(
        (total, group) => total + Number(group.count) - 1,
        0,
      );
      if (lostLinks > 0) {
        throw new Error(
          'Rolling back fine reports would lose the link of '
          + `${lostLinks} waivers. Nothing was changed.`,
        );
      }
    }

    await queryRunner.dropTable(FINE_REPORT_PDF, true, true);
    await queryRunner.dropTable(FINE_REPORT, true, true);

    if (!(await queryRunner.hasColumn(USER_FINE_GROUP, WAIVED_TRANSFER_COLUMN))) {
      await queryRunner.addColumn(USER_FINE_GROUP, new TableColumn({
        name: WAIVED_TRANSFER_COLUMN,
        type: 'int',
        isNullable: true,
      }));
    }

    if (await queryRunner.hasColumn(TRANSFER, FINE_GROUP_COLUMN)) {
      await queryRunner.query(
        `UPDATE \`${USER_FINE_GROUP}\` SET \`${WAIVED_TRANSFER_COLUMN}\` = (`
        + `SELECT MAX(\`transfer\`.\`id\`) FROM \`${TRANSFER}\` \`transfer\` `
        + `WHERE \`transfer\`.\`${FINE_GROUP_COLUMN}\` = \`${USER_FINE_GROUP}\`.\`id\`), `
        + '`updatedAt` = `updatedAt` '
        + `WHERE EXISTS (SELECT 1 FROM \`${TRANSFER}\` \`transfer\` `
        + `WHERE \`transfer\`.\`${FINE_GROUP_COLUMN}\` = \`${USER_FINE_GROUP}\`.\`id\`)`,
      );
    }

    await ensureForeignKey(queryRunner, USER_FINE_GROUP, new TableForeignKey({
      name: 'FK_user_fine_group_waivedTransferId',
      columnNames: [WAIVED_TRANSFER_COLUMN],
      referencedTableName: TRANSFER,
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
      onUpdate: 'NO ACTION',
    }));

    if (await queryRunner.hasColumn(TRANSFER, FINE_GROUP_COLUMN)) {
      if (!isSqlite) {
        const transfer = await queryRunner.getTable(TRANSFER);
        const foreignKey = transfer?.foreignKeys.find(
          (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === FINE_GROUP_COLUMN,
        );
        if (foreignKey) {
          await queryRunner.dropForeignKey(TRANSFER, foreignKey);
        }
      }
      const withIndex = await queryRunner.getTable(TRANSFER);
      const index = withIndex?.indices.find(
        (candidate) => candidate.name === 'IDX_transfer_fineGroupId',
      );
      if (index) {
        await queryRunner.dropIndex(TRANSFER, index);
      }
      if (isSqlite) {
        await queryRunner.query(
          `ALTER TABLE \`${TRANSFER}\` DROP COLUMN \`${FINE_GROUP_COLUMN}\``,
        );
      } else {
        await queryRunner.dropColumn(TRANSFER, FINE_GROUP_COLUMN);
      }
    }
  }
}
