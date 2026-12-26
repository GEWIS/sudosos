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

/**
 * Stores admin-managed service messages, which are shown until their `showUntil` passes.
 */
export class ServiceMessage1798900000022 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const idType = isSqlite ? 'integer' : 'int';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(new Table({
      name: 'service_message',
      engine: 'InnoDB',
      columns: [
        { name: 'createdAt', type: timestampType, default: timestampDefault, isNullable: false },
        {
          name: 'updatedAt',
          type: timestampType,
          default: timestampDefault,
          onUpdate: timestampDefault,
          isNullable: false,
        },
        { name: 'version', type: 'int', isNullable: false, default: 1 },
        { name: 'id', type: idType, isPrimary: true, isGenerated: true, generationStrategy: 'increment' },
        { name: 'level', type: 'varchar', length: '16', isNullable: false },
        { name: 'titleEn', type: 'varchar', length: '120', isNullable: false },
        { name: 'textEn', type: 'varchar', length: '2000', isNullable: false },
        { name: 'titleNl', type: 'varchar', length: '120', isNullable: true },
        { name: 'textNl', type: 'varchar', length: '2000', isNullable: true },
        { name: 'showUntil', type: timestampType, isNullable: false },
        { name: 'maintenance', type: 'boolean', default: false, isNullable: false },
        { name: 'timeframeStart', type: timestampType, isNullable: true },
        { name: 'timeframeEnd', type: timestampType, isNullable: true },
      ],
      indices: [
        { name: 'IDX_service_message_createdAt', columnNames: ['createdAt'] },
        { name: 'IDX_service_message_showUntil', columnNames: ['showUntil'] },
      ],
    }), true);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('service_message', true, true);
  }
}
