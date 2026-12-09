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
 * Removes stored Polish (`pl-PL`) user language preferences after dropping
 * Polish from `SUPPORTED_LANGUAGES`. Affected users fall back to the default
 * (`undefined`).
 *
 * `down` is a no-op because deleted preference rows cannot be restored.
 */
export class RemovePolishLanguageSetting1796824946966 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DELETE FROM user_setting WHERE `key` = ? AND value = ?',
      ['language', JSON.stringify('pl-PL')],
    );
  }

  public async down(): Promise<void> {
    // Deleted user language preferences cannot be restored.
  }
}
