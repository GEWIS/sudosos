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
 * The dashboard site tour is meant for people who are new to SudoSOS. Everyone who has
 * accepted the Terms of Service before has used SudoSOS already, so they get
 * `onboardingCompleted = true` and will not see the tour.
 *
 * Accounts that exist but never accepted the Terms of Service (e.g. members synced from
 * GEWISDB who never logged in) keep the default and still see the tour on their first visit.
 *
 * `down` removes all `onboardingCompleted` rows, so everyone falls back to the default.
 */
export class SkipSiteTourForExistingUsers1796840581274 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `INSERT INTO \`user_setting\` (\`userId\`, \`key\`, \`value\`, \`version\`)
      SELECT DISTINCT \`tosa\`.\`userId\`, ?, ?, 1
      FROM \`terms_of_service_acceptance\` \`tosa\`
      WHERE NOT EXISTS (
        SELECT 1 FROM \`user_setting\` \`us\`
        WHERE \`us\`.\`userId\` = \`tosa\`.\`userId\` AND \`us\`.\`key\` = ?
      )`,
      ['onboardingCompleted', JSON.stringify(true), 'onboardingCompleted'],
    );
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DELETE FROM user_setting WHERE `key` = ?',
      ['onboardingCompleted'],
    );
  }
}
