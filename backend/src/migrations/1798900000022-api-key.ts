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

import { MigrationInterface, QueryRunner, Table, TableColumn, TableForeignKey } from 'typeorm';

/**
 * Stores system-wide API keys, and marks the private role that holds the scopes of each key.
 */
export class ApiKey1798900000022 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const idType = isSqlite ? 'integer' : 'int';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.addColumn('role', new TableColumn({
      name: 'apiKey', type: isSqlite ? 'boolean' : 'tinyint', isNullable: false, default: 0,
    }));

    await queryRunner.createTable(new Table({
      name: 'api_key',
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
        { name: 'id', type: idType, isPrimary: true, isNullable: false },
        { name: 'name', type: 'varchar', length: '64', isNullable: false },
        { name: 'secretHash', type: 'varchar', length: '64', isNullable: false },
        { name: 'prefix', type: 'varchar', length: '16', isNullable: false },
        { name: 'expiresOn', type: 'varchar', length: '10', isNullable: true },
        { name: 'lastUsedAt', type: 'datetime', isNullable: true },
        { name: 'revision', type: 'int', isNullable: false, default: 1 },
        { name: 'roleId', type: idType, isNullable: false },
        { name: 'createdById', type: idType, isNullable: false },
      ],
      indices: [
        { name: 'IDX_api_key_createdAt', columnNames: ['createdAt'] },
        { name: 'IDX_api_key_name', columnNames: ['name'], isUnique: true },
        { name: 'IDX_api_key_secretHash', columnNames: ['secretHash'], isUnique: true },
        { name: 'IDX_api_key_roleId', columnNames: ['roleId'], isUnique: true },
        { name: 'IDX_api_key_createdById', columnNames: ['createdById'] },
      ],
    }), true);

    await queryRunner.createForeignKeys('api_key', [
      { column: 'id', table: 'user' },
      { column: 'roleId', table: 'role' },
      { column: 'createdById', table: 'user' },
    ].map(({ column, table }) => new TableForeignKey({
      name: `FK_api_key_${column}`,
      columnNames: [column],
      referencedColumnNames: ['id'],
      referencedTableName: table,
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    })));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('api_key', true, true);
    // Without the column these would be ordinary roles that someone can edit and assign.
    await queryRunner.query('DELETE FROM permission WHERE roleId IN (SELECT id FROM role WHERE apiKey = 1)');
    await queryRunner.query('DELETE FROM role WHERE apiKey = 1');
    await queryRunner.dropColumn('role', 'apiKey');
    // Older code does not hide these accounts, so do not leave any that are open.
    await queryRunner.query('UPDATE `user` SET deleted = 1, active = 0, updatedAt = updatedAt WHERE type = \'API_KEY\'');
  }
}
