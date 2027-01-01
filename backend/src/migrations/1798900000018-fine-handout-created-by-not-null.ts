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

const TABLE = 'fine_handout_event';
const COLUMN = 'createdById';

/**
 * Requires a creator on every fine handout. The API always stored one; only the development seed
 * did not. A handout without a creator stops the migration, because its creator cannot be derived.
 */
export class FineHandoutCreatedByNotNull1798900000018 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const withoutCreator: { id: number }[] = await queryRunner.query(
      `SELECT \`id\` FROM \`${TABLE}\` WHERE \`${COLUMN}\` IS NULL ORDER BY \`id\``,
    );
    if (withoutCreator.length > 0) {
      throw new Error(
        `Fine handouts without a creator: ${withoutCreator.map(({ id }) => id).join(', ')}. `
        + 'Recreate a development database, or set `createdById` to who handed them out. Nothing was changed.',
      );
    }
    await this.setNullable(queryRunner, false);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await this.setNullable(queryRunner, true);
  }

  private async setNullable(queryRunner: QueryRunner, isNullable: boolean): Promise<void> {
    const table = await queryRunner.getTable(TABLE);
    // A clone, because on MariaDB a column that differs in type or length is dropped and added again.
    const column = table.findColumnByName(COLUMN).clone();
    column.isNullable = isNullable;
    await queryRunner.changeColumn(table, COLUMN, column);
  }
}
