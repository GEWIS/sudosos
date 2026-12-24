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
 * Removes the NFC cards of users that a sync deleted without removing their card. Nobody could
 * sign in with those cards or link them to another account.
 */
export class RemoveDeletedUserNfcCards1798900000009 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      'DELETE FROM `nfc_authenticator` WHERE `userId` IN (SELECT `id` FROM `user` WHERE `deleted` = 1)',
    );
  }

  public async down(): Promise<void> {
    // Nothing to restore: the removed codes are not kept, and a card may have a new holder by now.
  }
}
