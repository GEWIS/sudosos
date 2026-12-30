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
 * Makes the hidden accounts of API keys ordinary integration accounts.
 */
export class ApiKeyIntegrations1798900000025 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query('UPDATE `user` SET type = \'INTEGRATION\', updatedAt = updatedAt WHERE type = \'API_KEY\'');
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // The audit log also knows the accounts of revoked keys. Older code has to hide those as well.
    const created: { entityId: string }[] = await queryRunner.query(
      'SELECT entityId FROM audit_log_entry WHERE action = \'api_key.create\'',
    );
    for (const { entityId } of created) {
      await queryRunner.query(
        'UPDATE `user` SET type = \'API_KEY\', updatedAt = updatedAt WHERE id = ? AND type = \'INTEGRATION\'',
        [Number(entityId)],
      );
    }
  }
}
