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

const DELETED_POS_USERS = 'SELECT `userId` FROM `point_of_sale` WHERE `deletedAt` IS NOT NULL';

/**
 * Closes the users of points of sale that were deleted before deleting a point of sale
 * also closed its user. Their tokens stop working at once, and their API keys are removed.
 */
export class CloseDeletedPointOfSaleUsers1798700000000 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DELETE FROM \`key_authenticator\` WHERE \`userId\` IN (${DELETED_POS_USERS})`);
    await queryRunner.query(
      'UPDATE `user` SET `deleted` = 1, `active` = 0, `canGoIntoDebt` = 0 '
      + `WHERE \`type\` = 'POINT_OF_SALE' AND \`id\` IN (${DELETED_POS_USERS})`,
    );
  }

  public async down(): Promise<void> {
    // Nothing to restore: these users cannot be told apart from users that were closed when their
    // point of sale was deleted, and reopening them would give deleted points of sale access again.
  }
}
