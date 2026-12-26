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
  InactiveNotificationSentAt1798900000001,
} from '../../src/migrations/1798900000001-inactive-notification-sent-at';
import NotificationLog from '../../src/entity/notifications/notification-log';
import { NotificationChannels } from '../../src/entity/notifications/user-notification-preference';
import { NotificationTypes } from '../../src/notifications/notification-types';
import User, { UserType } from '../../src/entity/user/user';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Inactive notification sent at migration', () => {
  const migration = new InactiveNotificationSentAt1798900000001();
  const updatedAt = new Date('2021-01-30T12:00:00.000Z');
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
    // As when migrations run: SQLite recreates the user table, which other rows refer to.
    await runner.beforeMigration();
  });

  afterAll(async () => {
    if (!await runner.hasColumn('user', 'inactiveNotificationSentAt')) {
      await migration.up(runner);
    }
    await runner.afterMigration();
    await runner.release();
    await finishTestDB(db);
  });

  const createUser = async (firstName: string): Promise<User> => User.save({
    firstName, type: UserType.MEMBER, active: true, updatedAt,
  } as User);
  const log = async (user: User, date: string, type: NotificationTypes, handler: NotificationChannels | null) => {
    await NotificationLog.save({ user, type, handler, createdAt: new Date(date) } as NotificationLog);
  };

  it('dates the warning with the last one that was sent', async () => {
    const warned = await createUser('Warned');
    const unsent = await createUser('Unsent');
    const unlogged = await createUser('Unlogged');
    const { InactiveAdministrativeCostNotification, UserGotFined } = NotificationTypes;
    await log(warned, '2025-01-10T12:00:00.000Z', InactiveAdministrativeCostNotification, NotificationChannels.EMAIL);
    await log(warned, '2026-01-10T12:00:00.000Z', InactiveAdministrativeCostNotification, NotificationChannels.EMAIL);
    await log(warned, '2026-02-10T12:00:00.000Z', UserGotFined, NotificationChannels.EMAIL);
    await log(unsent, '2026-01-10T12:00:00.000Z', InactiveAdministrativeCostNotification, null);

    await migration.down(runner);
    await runner.query('UPDATE `user` SET `updatedAt` = `updatedAt`, `inactiveNotificationSend` = 1');
    await migration.up(runner);

    const reloaded = await User.findOneByOrFail({ id: warned.id });
    expect(reloaded.inactiveNotificationSentAt).to.deep.equal(new Date('2026-01-10T12:00:00.000Z'));
    expect(reloaded.updatedAt).to.deep.equal(updatedAt);
    expect((await User.findOneByOrFail({ id: unsent.id })).inactiveNotificationSentAt).to.be.null;
    expect((await User.findOneByOrFail({ id: unlogged.id })).inactiveNotificationSentAt).to.be.null;
  });
});
