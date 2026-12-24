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

import { expect } from 'chai';
import { DataSource, QueryRunner } from 'typeorm';
import Database from '../../src/database/database';
import {
  RemoveDeletedUserNfcCards1798900000009,
} from '../../src/migrations/1798900000009-remove-deleted-user-nfc-cards';
import NfcAuthenticator from '../../src/entity/authenticator/nfc-authenticator';
import User, { UserType } from '../../src/entity/user/user';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Remove deleted user NFC cards migration', () => {
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    await runner.release();
    await finishTestDB(db);
  });

  it('removes the cards of deleted users only', async () => {
    const createUserWithCard = async (nfcCode: string, active: boolean, deleted: boolean) => {
      const user = await User.save({ firstName: nfcCode, type: UserType.MEMBER, active, deleted } as User);
      await NfcAuthenticator.save({ userId: user.id, nfcCode });
    };
    await createUserWithCard('deleted', false, true);
    await createUserWithCard('inactive', false, false);
    await createUserWithCard('active', true, false);

    await new RemoveDeletedUserNfcCards1798900000009().up(runner);

    const cards = await NfcAuthenticator.find();
    expect(cards.map((card) => card.nfcCode)).to.have.members(['inactive', 'active']);
  });
});
