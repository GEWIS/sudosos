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
 * The legacy dashboard picked organ themes by matching organ names in the frontend. This
 * migration moves those themes into organ settings, once. Organs that do not exist are skipped,
 * and settings that already exist are kept.
 */
const LEGACY_ORGAN_THEMES: { name: string, theme: string, themeTier: 'fraternity' | 'committee' }[] = [
  { name: 'GEPWNAGE', theme: 'gepwnage-yellow', themeTier: 'fraternity' },
  { name: 'Défi', theme: 'defi-lilac', themeTier: 'fraternity' },
  { name: 'B.O.O.M', theme: 'boom-mango', themeTier: 'fraternity' },
  { name: 'I.V.V', theme: 'ivv-navy', themeTier: 'fraternity' },
  { name: 'ATHENA', theme: 'athena-pink-blue', themeTier: 'fraternity' },
  { name: 'BAC', theme: 'grolsch-green', themeTier: 'committee' },
];

export class SeedOrganThemes1797100000001 implements MigrationInterface {

  public async up(queryRunner: QueryRunner): Promise<void> {
    for (const { organId, legacy } of await this.matchOrgans(queryRunner)) {
      await this.insertIfMissing(queryRunner, organId, 'theme', legacy.theme);
      await this.insertIfMissing(queryRunner, organId, 'themeTier', legacy.themeTier);
    }
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    // Only remove values this migration could have written, so later changes by admins stay.
    for (const { organId, legacy } of await this.matchOrgans(queryRunner)) {
      await this.deleteIfUnchanged(queryRunner, organId, 'theme', legacy.theme);
      await this.deleteIfUnchanged(queryRunner, organId, 'themeTier', legacy.themeTier);
    }
  }

  private async matchOrgans(queryRunner: QueryRunner) {
    const organs: { id: number, firstName: string }[] = (await queryRunner.query(
      'SELECT id, firstName FROM `user` WHERE type = ?', ['ORGAN'],
    )).map((row: { id: number | string, firstName: string }) => ({ id: Number(row.id), firstName: row.firstName }));

    // Same comparison as the legacy dashboard: case-insensitive, exact name.
    return LEGACY_ORGAN_THEMES.flatMap((legacy) => organs
      .filter((organ) => organ.firstName?.toUpperCase() === legacy.name.toUpperCase())
      .map((organ) => ({ organId: organ.id, legacy })));
  }

  // Raw queries, so the migration does not depend on the current OrganSetting entity.
  // Values are stored as JSON, like the entity's transformer does.
  private async deleteIfUnchanged(queryRunner: QueryRunner, organId: number, key: string, value: string): Promise<void> {
    await queryRunner.query(
      'DELETE FROM organ_setting WHERE organId = ? AND `key` = ? AND value = ?',
      [organId, key, JSON.stringify(value)],
    );
  }

  private async insertIfMissing(queryRunner: QueryRunner, organId: number, key: string, value: string): Promise<void> {
    const existing = await queryRunner.query(
      'SELECT id FROM organ_setting WHERE organId = ? AND `key` = ?', [organId, key],
    );
    if (existing.length > 0) return;

    await queryRunner.query(
      'INSERT INTO organ_setting (version, organId, `key`, value) VALUES (1, ?, ?, ?)',
      [organId, key, JSON.stringify(value)],
    );
  }
}
