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

import { MigrationInterface, QueryRunner, Table } from 'typeorm';

export class TaskQueue1798900000020 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const sqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const timestamp = sqlite ? 'datetime' : 'datetime(6)';
    const now = sqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';
    await queryRunner.createTable(new Table({
      name: 'task',
      engine: 'InnoDB',
      columns: [
        { name: 'id', type: sqlite ? 'integer' : 'int', isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
        { name: 'createdAt', type: timestamp, default: now },
        { name: 'updatedAt', type: timestamp, default: now, onUpdate: sqlite ? undefined : now },
        { name: 'version', type: 'int', default: 1 },
        { name: 'type', type: 'varchar', length: '64' },
        { name: 'status', type: 'varchar', length: '16' },
        { name: 'attempts', type: 'int' },
        { name: 'availableAt', type: timestamp, isNullable: true },
        { name: 'startedAt', type: timestamp, isNullable: true },
        { name: 'finishedAt', type: timestamp, isNullable: true },
        { name: 'lastError', type: 'varchar', length: '32', isNullable: true },
        { name: 'progress', type: 'text', isNullable: true },
        { name: 'result', type: sqlite ? 'text' : 'longtext', isNullable: true },
        { name: 'lease', type: 'varchar', length: '36', isNullable: true },
        { name: 'reservation', type: 'varchar', length: '128', isNullable: true },
        { name: 'payload', type: sqlite ? 'text' : 'longtext', isNullable: true },
      ],
      indices: [
        { name: 'IDX_task_createdAt', columnNames: ['createdAt'] },
        { name: 'IDX_task_schedule', columnNames: ['status', 'availableAt', 'id'] },
        { name: 'IDX_task_reservation', columnNames: ['reservation'], isUnique: true },
      ],
    }));
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('task', true, true);
  }
}
