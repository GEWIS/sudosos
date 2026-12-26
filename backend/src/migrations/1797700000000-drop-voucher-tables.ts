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
import { MigrationInterface, QueryRunner, Table, TableForeignKey } from 'typeorm';

/**
 * Drops the deprecated `user_voucher_group` and `voucher_group` tables and
 * cleans up RBAC rows for the removed `VoucherGroup` entity and `VOUCHER` user type.
 *
 * Historical `audit_log_entry` enum values are intentionally preserved so
 * existing audit rows stay readable.
 */
export class DropVoucherTables1797700000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('user_voucher_group', true, true);
    await queryRunner.dropTable('voucher_group', true);
    await queryRunner.query('DELETE FROM `permission` WHERE `entity` = ?', ['VoucherGroup']);
    await queryRunner.query('DELETE FROM `role_user_type` WHERE `userType` = ?', ['VOUCHER']);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(new Table({
      name: 'voucher_group',
      engine: 'InnoDB',
      columns: [
        { name: 'createdAt', type: timestampType, default: timestampDefault, isNullable: false },
        { name: 'updatedAt', type: timestampType, default: timestampDefault, onUpdate: timestampDefault, isNullable: false },
        { name: 'version', type: 'int', isNullable: false },
        { name: 'id', type: isSqlite ? 'integer' : 'int', isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
        { name: 'name', type: 'varchar', length: '64', isNullable: false },
        { name: 'activeStartDate', type: 'datetime', default: 'CURRENT_TIMESTAMP', isNullable: false },
        { name: 'activeEndDate', type: 'datetime', isNullable: false },
        { name: 'amount', type: 'int', isNullable: false },
        { name: 'balance', type: 'int', isNullable: false },
      ],
      uniques: [
        { name: 'IDX_afb774509fb3d1c802647d86f7', columnNames: ['name'] },
      ],
      indices: [
        { name: 'IDX_392326af17f0b4115bea11e749', columnNames: ['createdAt'] },
      ],
    }), true);

    await queryRunner.createTable(new Table({
      name: 'user_voucher_group',
      engine: 'InnoDB',
      columns: [
        { name: 'userId', type: 'int', isPrimary: true },
        { name: 'voucherGroupId', type: 'int', isNullable: false },
      ],
      uniques: [
        { name: 'REL_e8a6a3a59081155d48fcb8e854', columnNames: ['userId'] },
      ],
    }), true);

    await queryRunner.createForeignKeys('user_voucher_group', [
      new TableForeignKey({
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
        name: 'FK_e8a6a3a59081155d48fcb8e8540',
        columnNames: ['userId'],
        referencedTableName: 'user',
        referencedColumnNames: ['id'],
      }),
      new TableForeignKey({
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
        name: 'FK_17f2cfbf1f58c50f2bf43315b22',
        columnNames: ['voucherGroupId'],
        referencedTableName: 'voucher_group',
        referencedColumnNames: ['id'],
      }),
    ]);
  }
}
