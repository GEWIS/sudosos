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

/**
 * Replaces the flag `user.inactiveNotificationSend` with the date the user was last warned about
 * inactive administrative costs. The date comes from the notification log. Users whose warning is
 * not in the log get no date, so they are warned again before they can be charged.
 */
export class InactiveNotificationSentAt1798900000001 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn('user', new TableColumn({
      name: 'inactiveNotificationSentAt',
      type: 'datetime(6)',
      isNullable: true,
    }));

    // A log entry without a handler means that no channel could send the notification.
    await queryRunner.query(
      'UPDATE `user` SET `updatedAt` = `updatedAt`, `inactiveNotificationSentAt` = ('
      + 'SELECT MAX(`notification_log`.`createdAt`) FROM `notification_log` '
      + 'WHERE `notification_log`.`userId` = `user`.`id` AND `notification_log`.`handler` IS NOT NULL '
      + "AND `notification_log`.`type` = 'InactiveAdministrativeCostNotification')",
    );

    await queryRunner.dropColumn('user', 'inactiveNotificationSend');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.addColumn('user', new TableColumn({
      name: 'inactiveNotificationSend',
      type: 'boolean',
      isNullable: false,
      default: 0,
    }));

    await queryRunner.query(
      'UPDATE `user` SET `updatedAt` = `updatedAt`, `inactiveNotificationSend` = 1 '
      + 'WHERE `inactiveNotificationSentAt` IS NOT NULL',
    );

    await queryRunner.dropColumn('user', 'inactiveNotificationSentAt');
  }
}
