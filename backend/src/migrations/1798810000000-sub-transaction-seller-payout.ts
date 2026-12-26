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
import { MigrationInterface, QueryRunner, TableColumn, TableForeignKey } from 'typeorm';

const SUB_TRANSACTION = 'sub_transaction';
const TMP_SUB_TRANSACTION = 'tmp_sub_transaction';
const COLUMN = 'sellerPayoutId';

/**
 * Links every sub-transaction to the seller payout that paid its sale out, so a paid-out
 * sale cannot be updated or deleted while its payout exists.
 */
export class SubTransactionSellerPayout1798810000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const tableName of [SUB_TRANSACTION, TMP_SUB_TRANSACTION]) {
      if (!(await queryRunner.hasColumn(tableName, COLUMN))) {
        await queryRunner.addColumn(tableName, new TableColumn({
          name: COLUMN,
          type: 'int',
          isNullable: true,
        }));
      }

      const table = await queryRunner.getTable(tableName);
      const hasForeignKey = table?.foreignKeys.some(
        (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === COLUMN,
      );
      if (!hasForeignKey) {
        await queryRunner.createForeignKey(tableName, new TableForeignKey({
          name: `FK_${tableName}_${COLUMN}`,
          columnNames: [COLUMN],
          referencedTableName: 'seller_payout',
          referencedColumnNames: ['id'],
          onDelete: 'RESTRICT',
          onUpdate: 'NO ACTION',
        }));
      }
    }

    await queryRunner.query(
      `UPDATE \`${SUB_TRANSACTION}\` SET \`${COLUMN}\` = (`
      + 'SELECT MIN(`payout`.`id`) '
      + 'FROM `seller_payout` `payout`, `transaction` `transaction` '
      + `WHERE \`transaction\`.\`id\` = \`${SUB_TRANSACTION}\`.\`transactionId\` `
      + `AND \`payout\`.\`requestedById\` = \`${SUB_TRANSACTION}\`.\`toId\` `
      + 'AND `payout`.`startDate` <= `transaction`.`createdAt` '
      + 'AND `payout`.`endDate` > `transaction`.`createdAt`) '
      + `WHERE \`${COLUMN}\` IS NULL`,
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    for (const tableName of [SUB_TRANSACTION, TMP_SUB_TRANSACTION]) {
      if (!(await queryRunner.hasColumn(tableName, COLUMN))) continue;

      const table = await queryRunner.getTable(tableName);
      const foreignKey = table?.foreignKeys.find(
        (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === COLUMN,
      );
      if (foreignKey) await queryRunner.dropForeignKey(tableName, foreignKey);
      await queryRunner.dropColumn(tableName, COLUMN);
    }
  }
}
