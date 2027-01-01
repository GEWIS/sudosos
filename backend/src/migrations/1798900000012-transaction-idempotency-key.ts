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
 * Stores the purchase each `Idempotency-Key` created at a point of sale. A repeated
 * `POST /transactions` with the same key and order returns that sale; another order is refused.
 * The unique index leads with the key, so InnoDB does not bind the point-of-sale foreign key to it.
 */
export class TransactionIdempotencyKey1798900000012 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const idType = isSqlite ? 'integer' : 'int';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(new Table({
      name: 'transaction_idempotency_key',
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
        {
          name: 'id',
          type: idType,
          isPrimary: true,
          isGenerated: true,
          generationStrategy: 'increment',
        },
        { name: 'pointOfSaleId', type: idType, isNullable: false },
        { name: 'idempotencyKey', type: 'varchar', length: '255', isNullable: false },
        { name: 'requestFingerprint', type: 'varchar', length: '64', isNullable: false },
        { name: 'transactionId', type: idType, isNullable: true },
      ],
      indices: [
        { name: 'IDX_transaction_idempotency_key_createdAt', columnNames: ['createdAt'] },
        {
          name: 'IDX_transaction_idempotency_key_idempotencyKey_pointOfSaleId',
          columnNames: ['idempotencyKey', 'pointOfSaleId'],
          isUnique: true,
        },
      ],
    }), true);

    await queryRunner.createForeignKey('transaction_idempotency_key', new TableForeignKey({
      name: 'FK_transaction_idempotency_key_pointOfSaleId',
      columnNames: ['pointOfSaleId'],
      referencedTableName: 'point_of_sale',
      referencedColumnNames: ['id'],
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));

    await queryRunner.createForeignKey('transaction_idempotency_key', new TableForeignKey({
      name: 'FK_transaction_idempotency_key_transactionId',
      columnNames: ['transactionId'],
      referencedTableName: 'transaction',
      referencedColumnNames: ['id'],
      onDelete: 'SET NULL',
      onUpdate: 'NO ACTION',
    }));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('transaction_idempotency_key', true, true);
  }
}
