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
 * Stores short-lived claims on Stripe Terminal readers, serialising the
 * availability check and start of a payment per reader across server
 * processes. An expired claim can be replaced by the next start.
 */
export class TerminalReaderClaim1798900000013 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const isSqlite = queryRunner.dataSource.options.type === 'better-sqlite3';
    const timestampType = isSqlite ? 'datetime' : 'datetime(6)';
    const timestampDefault = isSqlite ? 'CURRENT_TIMESTAMP' : 'CURRENT_TIMESTAMP(6)';

    await queryRunner.createTable(new Table({
      name: 'terminal_reader_claim',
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
        { name: 'stripeTerminalId', type: 'varchar', length: '255', isPrimary: true, isNullable: false },
        { name: 'token', type: 'varchar', length: '36', isNullable: false },
        { name: 'expiresAt', type: timestampType, isNullable: false },
      ],
      indices: [
        { name: 'IDX_terminal_reader_claim_createdAt', columnNames: ['createdAt'] },
        { name: 'IDX_terminal_reader_claim_expiresAt', columnNames: ['expiresAt'] },
        { name: 'IDX_terminal_reader_claim_token', columnNames: ['token'], isUnique: true },
      ],
    }), true);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.dropTable('terminal_reader_claim', true, true);
  }
}
