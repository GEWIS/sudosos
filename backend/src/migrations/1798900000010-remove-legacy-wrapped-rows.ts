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
 * Removes the Wrapped rows that were computed before most statistics existed. The migrations that
 * added those statistics gave these rows column defaults, so they claim that nothing was spent.
 *
 * Only these rows have an empty `hourHistogram`: a computed one always has 24 entries, also for a
 * user without purchases.
 */
export class RemoveLegacyWrappedRows1798900000010 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // The organ rows go first, because they are found through the Wrapped row they belong to.
    await queryRunner.query(`
      DELETE FROM wrapped_organ_member
      WHERE EXISTS (
        SELECT 1 FROM wrapped
        WHERE wrapped.userId = wrapped_organ_member.userId
          AND wrapped.year = wrapped_organ_member.year
          AND wrapped.hourHistogram = '[]'
      )
    `);
    await queryRunner.query("DELETE FROM wrapped WHERE hourHistogram = '[]'");
  }

  public async down(): Promise<void> {
    // Deleted Wrapped rows cannot be restored.
  }
}
