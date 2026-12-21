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

const TABLE = 'deleted_invoice_entry';
const JUNCTION = 'inv_sub_tra_row_del_inv_sub_tra_row';

/**
 * Replaces the junction between deleted invoices and their former rows with
 * copies of those rows. The junction cascaded on row deletion, so correcting or
 * deleting a purchase erased it from every deleted invoice it was on.
 */
export class DeletedInvoiceEntry1798500000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(new Table({
      name: TABLE,
      engine: 'InnoDB',
      columns: [
        { name: 'createdAt', type: timestampType, default: timestampDefault, isNullable: false },
        { name: 'updatedAt', type: timestampType, default: timestampDefault, onUpdate: timestampDefault, isNullable: false },
        { name: 'version', type: 'int', isNullable: false },
        { name: 'id', type: isSqlite ? 'integer' : 'int', isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
        { name: 'amount', type: 'int', isNullable: false },
        { name: 'invoiceId', type: 'int', isNullable: false },
        { name: 'productProductId', type: 'int', isNullable: false },
        { name: 'productRevision', type: 'int', isNullable: false },
        { name: 'subTransactionRowId', type: 'int', isNullable: false },
      ],
      indices: [
        { name: 'IDX_33fc1263274b49e54b8353af5a', columnNames: ['createdAt'] },
      ],
    }), true);

    await queryRunner.createForeignKeys(TABLE, [
      new TableForeignKey({
        name: 'FK_c0efdc48fc64bda9eea48c4fd7d',
        columnNames: ['invoiceId'],
        referencedTableName: 'invoice',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
        onUpdate: 'NO ACTION',
      }),
      new TableForeignKey({
        name: 'FK_aedc5a1621d48ca9e1a1a002c55',
        columnNames: ['productProductId', 'productRevision'],
        referencedTableName: 'product_revision',
        referencedColumnNames: ['productId', 'revision'],
        onDelete: 'NO ACTION',
        onUpdate: 'NO ACTION',
      }),
    ]);

    await queryRunner.query(
      `INSERT INTO \`${TABLE}\` (\`version\`, \`amount\`, \`invoiceId\`, \`productProductId\`, \`productRevision\`, \`subTransactionRowId\`) `
      + 'SELECT 1, `row`.`amount`, `junction`.`invoiceId`, `row`.`productProductId`, `row`.`productRevision`, `row`.`id` '
      + `FROM \`${JUNCTION}\` \`junction\` `
      + 'INNER JOIN `sub_transaction_row` `row` ON `row`.`id` = `junction`.`subTransactionRowId`',
    );

    await queryRunner.dropTable(JUNCTION, true, true);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.createTable(new Table({
      name: JUNCTION,
      engine: 'InnoDB',
      columns: [
        { name: 'invoiceId', type: 'int', isPrimary: true },
        { name: 'subTransactionRowId', type: 'int', isPrimary: true },
      ],
    }), true);
    await queryRunner.createForeignKeys(JUNCTION, [
      new TableForeignKey({
        name: 'FK_d9eda7c96531aa0fa3d8a6faf4e',
        columnNames: ['invoiceId'],
        referencedTableName: 'invoice',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      }),
      new TableForeignKey({
        name: 'FK_4de5e0dbf807e44ea9a27b78640',
        columnNames: ['subTransactionRowId'],
        referencedTableName: 'sub_transaction_row',
        referencedColumnNames: ['id'],
        onDelete: 'CASCADE',
        onUpdate: 'CASCADE',
      }),
    ]);

    // Entries whose row is gone cannot be linked again, so they are lost.
    await queryRunner.query(
      `INSERT INTO \`${JUNCTION}\` (\`invoiceId\`, \`subTransactionRowId\`) `
      + 'SELECT DISTINCT `entry`.`invoiceId`, `entry`.`subTransactionRowId` '
      + `FROM \`${TABLE}\` \`entry\` `
      + 'INNER JOIN `sub_transaction_row` `row` ON `row`.`id` = `entry`.`subTransactionRowId`',
    );

    await queryRunner.dropTable(TABLE, true, true);
  }
}
