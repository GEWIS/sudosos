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
import { MigrationInterface, QueryRunner, TableColumn } from 'typeorm';

const TABLE = 'deleted_invoice_entry';

/**
 * Keeps the source transaction on copied invoice entries, so deleted invoice entries
 * stay linked to their transaction after the sub-transaction row is deleted.
 */
export class DeletedInvoiceEntryTransactionId1798600000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    if (!(await queryRunner.hasColumn(TABLE, 'transactionId'))) {
      await queryRunner.addColumn(TABLE, new TableColumn({
        name: 'transactionId',
        type: 'int',
        isNullable: true,
      }));
    }

    await queryRunner.query(
      `UPDATE \`${TABLE}\` SET \`transactionId\` = (`
      + 'SELECT `st`.`transactionId` FROM `sub_transaction_row` `str` '
      + 'INNER JOIN `sub_transaction` `st` ON `st`.`id` = `str`.`subTransactionId` '
      + `WHERE \`str\`.\`id\` = \`${TABLE}\`.\`subTransactionRowId\`) `
      + 'WHERE `transactionId` IS NULL',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (await queryRunner.hasColumn(TABLE, 'transactionId')) {
      await queryRunner.dropColumn(TABLE, 'transactionId');
    }
  }
}
