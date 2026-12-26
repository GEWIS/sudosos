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
import { RoleLdapGroup1798200000000 } from '../../src/migrations/1798200000000-role-ldap-group';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Role LDAP group migration', () => {
  const migration = new RoleLdapGroup1798200000000();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!(await runner.hasColumn('role', 'ldapGroup'))) {
      await migration.up(runner);
    }
    await runner.release();
    await finishTestDB(db);
  });

  it('keeps existing roles without an AD group and then stores one', async () => {
    const roleName = 'Migrated role';

    await migration.down(runner);
    expect(await runner.hasColumn('role', 'ldapGroup')).to.be.false;
    await runner.query('INSERT INTO `role` (`name`, `version`) VALUES (?, 1)', [roleName]);

    await migration.up(runner);
    expect(await runner.hasColumn('role', 'ldapGroup')).to.be.true;
    const rows = await runner.query('SELECT `name`, `ldapGroup` FROM `role` WHERE `name` = ?', [roleName]);
    expect(rows).to.deep.equal([{ name: roleName, ldapGroup: null }]);

    await runner.query('UPDATE `role` SET `ldapGroup` = ? WHERE `name` = ?', [roleName, roleName]);
    const updated = await runner.query('SELECT `ldapGroup` FROM `role` WHERE `name` = ?', [roleName]);
    expect(updated).to.deep.equal([{ ldapGroup: roleName }]);
  });
});
