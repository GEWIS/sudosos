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

interface Match {
  writeOffId: number;
  transferId: number;
}

/**
 * Links write-offs without a transfer to the credit that was posted for them.
 *
 * A write-off used to be saved in separate steps. Without a high VAT group in the server
 * settings it stopped after posting the credit, so neither the link nor the VAT group was saved.
 *
 * It links only when one write-off matches one credit, and never creates, removes or changes the
 * amount of a transfer. Write-offs it cannot match keep no transfer.
 */
export class LinkWriteOffTransfers1798900000017 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const matches: Match[] = await queryRunner.query(
      'SELECT `write_off`.`id` AS `writeOffId`, `transfer`.`id` AS `transferId` '
      + 'FROM `write_off` INNER JOIN `transfer` '
      + 'ON `transfer`.`toId` = `write_off`.`toId` '
      + 'AND `transfer`.`amountInclVat` = `write_off`.`amount` '
      + 'AND `transfer`.`createdAt` >= `write_off`.`createdAt` '
      + 'WHERE `write_off`.`transferId` IS NULL '
      + 'AND `transfer`.`fromId` IS NULL '
      + "AND `transfer`.`description` = 'Write off' "
      + 'AND `transfer`.`reversesId` IS NULL '
      + 'AND NOT EXISTS (SELECT 1 FROM `transfer` `reversal` WHERE `reversal`.`reversesId` = `transfer`.`id`) '
      + 'AND NOT EXISTS (SELECT 1 FROM `write_off` `linked` WHERE `linked`.`transferId` = `transfer`.`id`)',
    );
    const unambiguous = matches.filter((match) => matches.every((other) => other === match
      || (other.writeOffId !== match.writeOffId && other.transferId !== match.transferId)));
    if (unambiguous.length === 0) return;

    const vatGroupId = await this.getHighVatGroupId(queryRunner);
    for (const { writeOffId, transferId } of unambiguous) {
      await queryRunner.query(
        'UPDATE `write_off` SET `transferId` = ?, `updatedAt` = `updatedAt` WHERE `id` = ?',
        [transferId, writeOffId],
      );
      if (vatGroupId === undefined) continue;
      await queryRunner.query(
        'UPDATE `transfer` SET `vatId` = ?, `updatedAt` = `updatedAt` WHERE `id` = ? AND `vatId` IS NULL',
        [vatGroupId, transferId],
      );
    }
  }

  public async down(): Promise<void> {
    // Nothing to undo: the links are correct for the earlier schema too.
  }

  private async getHighVatGroupId(queryRunner: QueryRunner): Promise<number | undefined> {
    const [setting] = await queryRunner.query(
      "SELECT `value` FROM `server_setting` WHERE `key` = 'highVatGroupId'",
    );
    if (!setting) return undefined;
    const [vatGroup] = await queryRunner.query(
      'SELECT `id` FROM `vat_group` WHERE `id` = ? AND `deleted` = 0',
      [JSON.parse(setting.value)],
    );
    return vatGroup?.id;
  }
}
