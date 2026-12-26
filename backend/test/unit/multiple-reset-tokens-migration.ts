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
import { MultipleResetTokens1797689082478 } from '../../src/migrations/1797689082478-multiple-reset-tokens';
import User, { UserType } from '../../src/entity/user/user';
import { toMySQLString } from '../../src/helpers/timestamps';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Multiple reset tokens migration', () => {
  const migration = new MultipleResetTokens1797689082478();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!(await runner.hasColumn('reset_token', 'id'))) {
      await migration.up(runner);
    }
    await runner.release();
    await finishTestDB(db);
  });

  it('preserves existing tokens on upgrade and keeps the newest token per user on rollback', async () => {
    const user = await User.save(Object.assign(new User(), {
      firstName: 'Local',
      lastName: 'User',
      email: 'migration-reset@sudosos.nl',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: false,
    } as User));
    const expires = toMySQLString(new Date(Date.now() + 3600 * 1000));

    // Roll back to the pre-migration schema (userId primary key) and seed an existing token.
    await migration.down(runner);
    expect(await runner.hasColumn('reset_token', 'id')).to.be.false;

    await runner.query(
      'INSERT INTO reset_token (userId, hash, expires, version) VALUES (?, ?, ?, 1)',
      [user.id, 'hash-original', expires],
    );

    // Upgrade preserves the existing token and assigns an auto-increment id.
    await migration.up(runner);
    expect(await runner.hasColumn('reset_token', 'id')).to.be.true;

    const afterUp = await runner.query(
      'SELECT id, userId, hash FROM reset_token WHERE userId = ? ORDER BY id',
      [user.id],
    );
    expect(afterUp).to.have.lengthOf(1);
    expect(afterUp[0].hash).to.equal('hash-original');

    // Multiple tokens per user can now coexist.
    await runner.query(
      'INSERT INTO reset_token (userId, hash, expires, version) VALUES (?, ?, ?, 1)',
      [user.id, 'hash-newer', expires],
    );
    const twoTokens = await runner.query(
      'SELECT id, hash FROM reset_token WHERE userId = ? ORDER BY id',
      [user.id],
    );
    expect(twoTokens.map((row: { hash: string }) => row.hash)).to.deep.equal([
      'hash-original',
      'hash-newer',
    ]);

    // Rollback collapses back to userId PK and retains only the newest token.
    await migration.down(runner);
    expect(await runner.hasColumn('reset_token', 'id')).to.be.false;
    const afterDown = await runner.query(
      'SELECT userId, hash FROM reset_token WHERE userId = ?',
      [user.id],
    );
    expect(afterDown).to.deep.equal([{ userId: user.id, hash: 'hash-newer' }]);

    // Leave schema in the upgraded state for subsequent tests.
    await migration.up(runner);
    expect(await runner.hasColumn('reset_token', 'id')).to.be.true;
  });
});
