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
import { DropVoucherTables1797700000000 } from '../../src/migrations/1797700000000-drop-voucher-tables';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Drop voucher tables migration', () => {
  const migration = new DropVoucherTables1797700000000();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    await migration.up(runner);
    await runner.release();
    await finishTestDB(db);
  });

  it('recreates voucher tables on down and drops tables plus RBAC rows on up', async () => {
    await migration.down(runner);
    expect(await runner.hasTable('voucher_group')).to.be.true;
    expect(await runner.hasTable('user_voucher_group')).to.be.true;

    await runner.query(
      'INSERT INTO `role` (`name`, `systemDefault`, `version`) VALUES (?, ?, ?)',
      ['VoucherTestRole', 0, 1],
    );
    const [{ id: roleId }] = await runner.query(
      'SELECT `id` FROM `role` WHERE `name` = ?',
      ['VoucherTestRole'],
    );
    await runner.query(
      'INSERT INTO `permission` (`roleId`, `entity`, `action`, `relation`, `attributes`) VALUES (?, ?, ?, ?, ?)',
      [roleId, 'VoucherGroup', 'get', 'all', '*'],
    );
    await runner.query(
      'INSERT INTO `role_user_type` (`roleId`, `userType`) VALUES (?, ?)',
      [roleId, 'VOUCHER'],
    );

    await migration.up(runner);
    expect(await runner.hasTable('user_voucher_group')).to.be.false;
    expect(await runner.hasTable('voucher_group')).to.be.false;

    const perms = await runner.query(
      'SELECT * FROM `permission` WHERE `entity` = ?',
      ['VoucherGroup'],
    );
    expect(perms).to.have.lengthOf(0);

    const roleTypes = await runner.query(
      'SELECT * FROM `role_user_type` WHERE `userType` = ?',
      ['VOUCHER'],
    );
    expect(roleTypes).to.have.lengthOf(0);
  });
});
