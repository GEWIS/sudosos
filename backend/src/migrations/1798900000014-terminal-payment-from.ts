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

/**
 * @module
 * @hidden
 */

import { MigrationInterface, QueryRunner, TableColumn, TableForeignKey } from 'typeorm';

const TABLE = 'terminal_payment';
const COLUMN = 'fromId';
const FOREIGN_KEY = 'FK_a89fb317a720a9f6f6e99ea6eb2';

/**
 * Stores the account a terminal payment is booked on. Open payments get it from their temporary
 * transaction and paid ones from their transfer, because the buyer of a final transaction can be
 * corrected afterwards. Payments that are already cancelled have neither and stay without one.
 */
export class TerminalPaymentFrom1798900000014 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn(TABLE, new TableColumn({
      name: COLUMN,
      type: 'int',
      isNullable: true,
    }));
    await queryRunner.createForeignKey(TABLE, new TableForeignKey({
      name: FOREIGN_KEY,
      columnNames: [COLUMN],
      referencedTableName: 'user',
      referencedColumnNames: ['id'],
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));

    await queryRunner.query(
      'UPDATE `terminal_payment` SET `updatedAt` = `updatedAt`, `fromId` = COALESCE('
      + '(SELECT `tmp_transaction`.`fromId` FROM `tmp_transaction` '
      + 'WHERE `tmp_transaction`.`id` = `terminal_payment`.`temporaryTransactionId`), '
      + '(SELECT `transfer`.`toId` FROM `transfer` '
      + 'WHERE `transfer`.`id` = `terminal_payment`.`transferId`))',
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropForeignKey(TABLE, FOREIGN_KEY);
    await queryRunner.dropColumn(TABLE, COLUMN);
  }
}
