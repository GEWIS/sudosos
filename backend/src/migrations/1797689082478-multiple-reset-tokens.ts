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
import { MigrationInterface, QueryRunner, Table, TableForeignKey, TableIndex } from 'typeorm';

/**
 * Gives `reset_token` its own auto-increment primary key so multiple reset links can stay
 * valid per user until one is consumed or expires.
 *
 * Existing reset tokens are preserved during the upgrade.
 */
export class MultipleResetTokens1797689082478 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(
      new Table({
        name: 'reset_token_new',
        columns: [
          {
            name: 'id',
            type: 'integer',
            isPrimary: true,
            isGenerated: true,
            generationStrategy: 'increment',
          },
          {
            name: 'createdAt',
            type: 'datetime(6)',
            default: timestampDefault,
            isNullable: false,
          },
          {
            name: 'updatedAt',
            type: 'datetime(6)',
            default: timestampDefault,
            onUpdate: timestampDefault,
            isNullable: false,
          },
          {
            name: 'version',
            type: 'int',
            isNullable: false,
          },
          {
            name: 'userId',
            type: 'integer',
            isNullable: false,
          },
          {
            name: 'hash',
            type: 'varchar',
            length: '128',
            isNullable: false,
          },
          {
            name: 'expires',
            type: 'datetime',
            default: 'CURRENT_TIMESTAMP',
            isNullable: false,
          },
        ],
      }),
      true,
    );

    await queryRunner.query(`
      INSERT INTO reset_token_new (userId, hash, expires, createdAt, updatedAt, version)
      SELECT userId, hash, expires, createdAt, updatedAt, version FROM reset_token
    `);

    const oldTable = await queryRunner.getTable('reset_token');
    if (oldTable) {
      await queryRunner.dropTable(oldTable, true);
    }
    if (isSqlite) {
      await queryRunner.query('ALTER TABLE reset_token_new RENAME TO reset_token');
    } else {
      await queryRunner.query('RENAME TABLE reset_token_new TO reset_token');
    }

    const newTable = await queryRunner.getTable('reset_token');
    await queryRunner.createIndex(newTable!, new TableIndex({
      name: 'IDX_reset_token_createdAt',
      columnNames: ['createdAt'],
    }));
    await queryRunner.createIndex(newTable!, new TableIndex({
      name: 'IDX_reset_token_userId',
      columnNames: ['userId'],
    }));
    await queryRunner.createForeignKey(newTable!, new TableForeignKey({
      name: 'FK_reset_token_userId',
      columnNames: ['userId'],
      referencedColumnNames: ['id'],
      referencedTableName: 'user',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(
      new Table({
        name: 'reset_token_old',
        columns: [
          {
            name: 'createdAt',
            type: 'datetime(6)',
            default: timestampDefault,
            isNullable: false,
          },
          {
            name: 'updatedAt',
            type: 'datetime(6)',
            default: timestampDefault,
            onUpdate: timestampDefault,
            isNullable: false,
          },
          {
            name: 'version',
            type: 'int',
            isNullable: false,
          },
          {
            name: 'userId',
            type: 'integer',
            isPrimary: true,
            isNullable: false,
          },
          {
            name: 'hash',
            type: 'varchar',
            length: '128',
            isNullable: false,
          },
          {
            name: 'expires',
            type: 'datetime',
            default: 'CURRENT_TIMESTAMP',
            isNullable: false,
          },
        ],
      }),
      true,
    );

    // Keep only the newest token per user when collapsing back to userId as primary key.
    await queryRunner.query(`
      INSERT INTO reset_token_old (userId, hash, expires, createdAt, updatedAt, version)
      SELECT t.userId, t.hash, t.expires, t.createdAt, t.updatedAt, t.version
      FROM reset_token t
      WHERE t.id = (SELECT MAX(id) FROM reset_token WHERE userId = t.userId)
    `);

    const currentTable = await queryRunner.getTable('reset_token');
    if (currentTable) {
      await queryRunner.dropTable(currentTable, true);
    }
    if (isSqlite) {
      await queryRunner.query('ALTER TABLE reset_token_old RENAME TO reset_token');
    } else {
      await queryRunner.query('RENAME TABLE reset_token_old TO reset_token');
    }

    const restoredTable = await queryRunner.getTable('reset_token');
    await queryRunner.createIndex(restoredTable!, new TableIndex({
      name: 'IDX_6a6b2774850a62749860e15e5b',
      columnNames: ['createdAt'],
    }));
    await queryRunner.createForeignKey(restoredTable!, new TableForeignKey({
      name: 'FK_1d61419c157e5325204cbee7a28',
      columnNames: ['userId'],
      referencedColumnNames: ['id'],
      referencedTableName: 'user',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));
  }
}
