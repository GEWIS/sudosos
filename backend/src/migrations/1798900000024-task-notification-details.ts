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

export class TaskNotificationDetails1798900000024 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    await queryRunner.addColumns('task', [
      new TableColumn({ name: 'notificationType', type: 'varchar', length: '64', isNullable: true }),
      new TableColumn({ name: 'notificationChannel', type: 'varchar', length: '32', isNullable: true }),
      new TableColumn({ name: 'recipientId', type: isSqlite ? 'integer' : 'int', isNullable: true }),
    ]);
    await queryRunner.createForeignKey('task', new TableForeignKey({
      name: 'FK_task_recipient',
      columnNames: ['recipientId'],
      referencedTableName: 'user',
      referencedColumnNames: ['id'],
      onDelete: 'NO ACTION',
      onUpdate: 'NO ACTION',
    }));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropForeignKey('task', 'FK_task_recipient');
    await queryRunner.dropColumns('task', ['recipientId', 'notificationChannel', 'notificationType']);
  }
}
