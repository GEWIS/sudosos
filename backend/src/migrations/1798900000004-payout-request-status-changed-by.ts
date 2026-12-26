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

const TABLE = 'payout_request_status';
const COLUMN = 'changedById';
const FOREIGN_KEY = 'FK_97aceb5a8044744199e78c68067';

/**
 * Stores who set each status of a payout request. Existing statuses get the actor of their audit
 * log entry. Approvals from before the audit log get the approver of the request; other statuses
 * from that time stay without a user.
 */
export class PayoutRequestStatusChangedBy1798900000004 implements MigrationInterface {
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
      'UPDATE `payout_request_status` SET `updatedAt` = `updatedAt`, `changedById` = ('
      + 'SELECT `payout_request`.`approvedById` FROM `payout_request` '
      + 'WHERE `payout_request`.`id` = `payout_request_status`.`payoutRequestId`) '
      + "WHERE `state` = 'APPROVED'",
    );

    // Matched here instead of in SQL: `entityId` is a string and `changes` is JSON in a text column,
    // which MariaDB and SQLite compare and parse differently.
    const entries: { actorId: number, entityId: string, action: string, changes: string | null }[] = await queryRunner.query(
      'SELECT `actorId`, `entityId`, `action`, `changes` FROM `audit_log_entry` '
      + "WHERE `entityType` = 'PayoutRequest' AND `actorId` IS NOT NULL "
      + "AND `action` IN ('payout_request.create', 'payout_request.update_status')",
    );
    for (const { actorId, entityId, action, changes } of entries) {
      const state = action === 'payout_request.create' ? 'CREATED' : JSON.parse(changes ?? '{}').state?.after;
      if (!state) continue;
      await queryRunner.query(
        'UPDATE `payout_request_status` SET `updatedAt` = `updatedAt`, `changedById` = ? '
        + 'WHERE `payoutRequestId` = ? AND `state` = ?',
        [actorId, Number(entityId), state],
      );
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropForeignKey(TABLE, FOREIGN_KEY);
    await queryRunner.dropColumn(TABLE, COLUMN);
  }
}
