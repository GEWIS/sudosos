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
  MigrationInterface, QueryRunner, Table, TableForeignKey, TableIndex,
} from 'typeorm';

export class QuickBuySpots1798900000023 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const idType = isSqlite ? 'integer' : 'int';

    await queryRunner.createTable(new Table({
      name: 'quick_buy_spot',
      engine: 'InnoDB',
      columns: [
        { name: 'id', type: idType, isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
        { name: 'pointOfSaleId', type: idType, isNullable: false },
        { name: 'userId', type: idType, isNullable: true },
        { name: 'productId', type: idType, isNullable: false },
        { name: 'spot', type: idType, isNullable: false },
        { name: 'onDock', type: 'tinyint', isNullable: false },
      ],
    }));
    await queryRunner.createIndex('quick_buy_spot', new TableIndex({
      name: 'IDX_quick_buy_spot_user_point_of_sale_product',
      columnNames: ['userId', 'pointOfSaleId', 'productId'],
      isUnique: true,
    }));
    await queryRunner.createForeignKeys('quick_buy_spot', [
      new TableForeignKey({
        name: 'FK_quick_buy_spot_point_of_sale',
        columnNames: ['pointOfSaleId'],
        referencedTableName: 'point_of_sale',
        referencedColumnNames: ['id'],
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
      }),
      new TableForeignKey({
        name: 'FK_quick_buy_spot_user',
        columnNames: ['userId'],
        referencedTableName: 'user',
        referencedColumnNames: ['id'],
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
      }),
      new TableForeignKey({
        name: 'FK_quick_buy_spot_product',
        columnNames: ['productId'],
        referencedTableName: 'product',
        referencedColumnNames: ['id'],
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
      }),
    ]);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('quick_buy_spot', true, true);
  }
}
