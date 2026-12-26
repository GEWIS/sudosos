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
 * Stores till pairing sessions: a till without a token starts one, a signed-in user approves it
 * with its code, and the till claims its point-of-sale token with its device secret.
 */
export class TillPairingSession1798900000008 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const idType = isSqlite ? 'integer' : 'int';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(new Table({
      name: 'till_pairing_session',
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
        { name: 'version', type: 'int', isNullable: false, default: 1 },
        { name: 'sessionId', type: 'varchar', length: '36', isPrimary: true, isNullable: false },
        { name: 'deviceSecretHash', type: 'varchar', length: '64', isNullable: false },
        { name: 'code', type: 'varchar', length: '6', isNullable: true },
        { name: 'failedAttempts', type: 'int', isNullable: false, default: 0 },
        { name: 'expiresAt', type: timestampType, isNullable: false },
        { name: 'approvedAt', type: timestampType, isNullable: true },
        { name: 'closedAt', type: timestampType, isNullable: true },
        { name: 'pointOfSaleId', type: idType, isNullable: true },
        { name: 'approvedById', type: idType, isNullable: true },
      ],
      indices: [
        { name: 'IDX_till_pairing_session_createdAt', columnNames: ['createdAt'] },
        { name: 'IDX_till_pairing_session_expiresAt', columnNames: ['expiresAt'] },
        { name: 'IDX_till_pairing_session_pointOfSaleId', columnNames: ['pointOfSaleId'] },
        { name: 'IDX_till_pairing_session_approvedById', columnNames: ['approvedById'] },
        { name: 'IDX_till_pairing_session_code', columnNames: ['code'], isUnique: true },
      ],
    }), true);

    await queryRunner.createForeignKey('till_pairing_session', new TableForeignKey({
      name: 'FK_till_pairing_session_pointOfSaleId',
      columnNames: ['pointOfSaleId'],
      referencedColumnNames: ['id'],
      referencedTableName: 'point_of_sale',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));

    await queryRunner.createForeignKey('till_pairing_session', new TableForeignKey({
      name: 'FK_till_pairing_session_approvedById',
      columnNames: ['approvedById'],
      referencedColumnNames: ['id'],
      referencedTableName: 'user',
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('till_pairing_session', true, true);
  }
}
