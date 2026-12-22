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

import { MigrationInterface, QueryRunner } from 'typeorm';

/**
 * Links a transfer to the transfer it reverses. The unique index allows one reversal per
 * transfer. Rolling back keeps the reversals as ordinary transfers, so balances stay the same.
 */
export class TransferReversesId1798900000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    if (queryRunner.dataSource.options.type === 'better-sqlite3') {
      // Native ADD COLUMN preserves the ledger and all incoming foreign keys.
      await queryRunner.query('ALTER TABLE transfer ADD COLUMN reversesId integer REFERENCES transfer(id) ON DELETE RESTRICT ON UPDATE NO ACTION');
      await queryRunner.query('CREATE UNIQUE INDEX IDX_transfer_reversesId ON transfer(reversesId)');
    } else {
      await queryRunner.query(`ALTER TABLE transfer
        ADD COLUMN reversesId int NULL,
        ADD UNIQUE INDEX IDX_transfer_reversesId (reversesId),
        ADD CONSTRAINT FK_transfer_reverses FOREIGN KEY (reversesId) REFERENCES transfer(id) ON DELETE RESTRICT ON UPDATE NO ACTION`);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    if (queryRunner.dataSource.options.type === 'better-sqlite3') {
      await queryRunner.query('DROP INDEX IDX_transfer_reversesId');
      await queryRunner.query('ALTER TABLE transfer DROP COLUMN reversesId');
    } else {
      await queryRunner.query(`ALTER TABLE transfer DROP FOREIGN KEY FK_transfer_reverses,
        DROP INDEX IDX_transfer_reversesId, DROP COLUMN reversesId`);
    }
  }
}
