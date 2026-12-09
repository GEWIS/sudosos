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

import { DataSource } from 'typeorm';
import { expect } from 'chai';
import database from '../../../src/database/database';
import { finishTestDB } from '../../helpers/test-helpers';
import UserSetting from '../../../src/entity/user-setting';
import User, { UserType } from '../../../src/entity/user/user';
import TermsOfServiceAcceptance from '../../../src/entity/user/terms-of-service-acceptance';
import UserSettingsStore from '../../../src/user-settings/user-settings-store';
import {
  SkipSiteTourForExistingUsers1796840581274,
} from '../../../src/migrations/1796840581274-skip-site-tour-for-existing-users';

describe('SkipSiteTourForExistingUsers1796840581274', () => {
  let connection: DataSource;
  let usedSudoSOS: User;
  let neverLoggedIn: User;
  let alreadyReplayed: User;

  const makeUser = async (lastName: string) => User.save(Object.assign(new User(), {
    firstName: 'Test',
    lastName,
    type: UserType.MEMBER,
    active: true,
    tosRequired: true,
  } as User));

  const acceptToS = async (user: User) => TermsOfServiceAcceptance.save(Object.assign(new TermsOfServiceAcceptance(), {
    userId: user.id,
    versionNumber: '1.0',
  }));

  beforeAll(async () => {
    connection = await database.initialize();

    usedSudoSOS = await makeUser('Existing');
    await acceptToS(usedSudoSOS);

    neverLoggedIn = await makeUser('New');

    // Accepted the ToS and already has the setting (e.g. finished the tour): must not get a duplicate row.
    alreadyReplayed = await makeUser('Finished');
    await acceptToS(alreadyReplayed);
    await new UserSettingsStore().setSetting(alreadyReplayed.id, 'onboardingCompleted', true);

    const queryRunner = connection.createQueryRunner();
    await new SkipSiteTourForExistingUsers1796840581274().up(queryRunner);
    await queryRunner.release();
  });

  afterAll(async () => {
    await finishTestDB(connection);
  });

  it('should mark the tour as completed for users who accepted the ToS before', async () => {
    expect(await new UserSettingsStore().getSetting(usedSudoSOS.id, 'onboardingCompleted')).to.be.true;
  });

  it('should keep the default for users who never accepted the ToS', async () => {
    expect(await new UserSettingsStore().getSetting(neverLoggedIn.id, 'onboardingCompleted')).to.be.false;
  });

  it('should not create a second row for users who already have the setting', async () => {
    const rows = await UserSetting.count({ where: { userId: alreadyReplayed.id, key: 'onboardingCompleted' } });
    expect(rows).to.equal(1);
  });
});
