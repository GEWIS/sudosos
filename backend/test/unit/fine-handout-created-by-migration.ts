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
  FineHandoutCreatedByNotNull1798900000018,
} from '../../src/migrations/1798900000018-fine-handout-created-by-not-null';
import User, { UserType } from '../../src/entity/user/user';
import { FineSeeder } from '../seed';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Fine handout creator migration', () => {
  const migration = new FineHandoutCreatedByNotNull1798900000018();
  let db: DataSource;
  let runner: QueryRunner;
  let user: User;
  let admin: User;

  const runMigration = async (step: () => Promise<void>) => {
    await runner.beforeMigration();
    try {
      await step();
    } finally {
      await runner.afterMigration();
    }
  };
  const isNullable = async () => (await runner.getTable('fine_handout_event')).findColumnByName('createdById').isNullable;
  const readHandouts = () => runner.query('SELECT * FROM `fine_handout_event` ORDER BY `id`');
  const readFines = () => runner.query('SELECT * FROM `fine` ORDER BY `id`');

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
    [user, admin] = await User.save([
      { firstName: 'Fined', type: UserType.MEMBER, active: true } as User,
      { firstName: 'Admin', type: UserType.LOCAL_ADMIN, active: true } as User,
    ]);
  });

  afterAll(async () => {
    if (await isNullable()) {
      await runner.query('UPDATE `fine_handout_event` SET `createdById` = ? WHERE `createdById` IS NULL', [admin.id]);
      await runMigration(() => migration.up(runner));
    }
    await runner.release();
    await finishTestDB(db);
  });

  it('keeps the handouts and their fines, and refuses a handout without a creator afterwards', async () => {
    const { fineHandoutEvent } = await new FineSeeder().init(user, admin);
    await runner.query(
      'UPDATE `fine_handout_event` SET `updatedAt` = ? WHERE `id` = ?', ['2021-01-30 12:00:00', fineHandoutEvent.id],
    );
    const handouts = await readHandouts();
    const fines = await readFines();
    expect(handouts.map((h: { createdById: number }) => h.createdById)).to.deep.equal([admin.id]);

    await runMigration(() => migration.down(runner));
    expect(await isNullable()).to.be.true;
    expect(await readHandouts()).to.deep.equal(handouts);

    await runMigration(() => migration.up(runner));
    expect(await isNullable()).to.be.false;
    expect(await readHandouts()).to.deep.equal(handouts);
    expect(await readFines()).to.deep.equal(fines);
    await expect(runner.query('UPDATE `fine_handout_event` SET `createdById` = NULL')).to.be.rejected;
    await expect(User.delete(admin.id)).to.be.rejected;
  });

  it('stops without changes when a handout has no creator', async () => {
    const { fineHandoutEvent: { id } } = await new FineSeeder().init(user, admin);
    await runMigration(() => migration.down(runner));
    await runner.query('UPDATE `fine_handout_event` SET `createdById` = NULL WHERE `id` = ?', [id]);
    const handouts = await readHandouts();

    await expect(runMigration(() => migration.up(runner)))
      .to.be.rejectedWith(`Fine handouts without a creator: ${id}.`);

    expect(await isNullable()).to.be.true;
    expect(await readHandouts()).to.deep.equal(handouts);
  });
});
