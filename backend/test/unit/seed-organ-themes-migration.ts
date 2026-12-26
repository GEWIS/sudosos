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
import { SeedOrganThemes1797100000001 } from '../../src/migrations/1797100000001-seed-organ-themes';
import User, { UserType } from '../../src/entity/user/user';
import OrganSetting from '../../src/entity/organ-setting';
import OrganSettingsStore from '../../src/organ-settings/organ-settings-store';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Seed organ themes migration', () => {
  const migration = new SeedOrganThemes1797100000001();
  let db: DataSource;
  let runner: QueryRunner;

  const save = (firstName: string, type = UserType.ORGAN) => User.save(Object.assign(new User(), {
    firstName, lastName: '', type, active: true, tosRequired: false,
  } as User));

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

  it('should move the legacy organ themes into organ settings', async () => {
    const bac = await save('BAC');
    const athena = await save('athena');
    const defi = await save('Défi');
    const ivv = await save('I.V.V.');
    const memberNamedBac = await save('BAC', UserType.MEMBER);
    const configured = await save('GEPWNAGE');
    await new OrganSettingsStore().setSettings(configured.id, { theme: 'ivv-navy' }, configured);

    await migration.up(runner);

    const store = new OrganSettingsStore();
    expect(await store.getAllSettings(bac.id)).to.deep.equal({ theme: 'grolsch-green', themeTier: 'committee' });
    // Case-insensitive, like the legacy dashboard
    expect(await store.getAllSettings(athena.id)).to.deep.equal({ theme: 'athena-pink-blue', themeTier: 'fraternity' });
    expect(await store.getAllSettings(defi.id)).to.deep.equal({ theme: 'defi-lilac', themeTier: 'fraternity' });
    // Exact match only: the legacy dashboard never matched a trailing dot
    expect((await store.getAllSettings(ivv.id)).theme).to.be.null;
    // Only organs get a theme
    expect((await store.getAllSettings(memberNamedBac.id)).theme).to.be.null;
    // Existing settings win
    expect(await store.getAllSettings(configured.id)).to.deep.equal({ theme: 'ivv-navy', themeTier: 'fraternity' });

    // Running it again changes nothing
    const count = await OrganSetting.count();
    await migration.up(runner);
    expect(await OrganSetting.count()).to.equal(count);

    // Rollback removes the seeded values but keeps the value an admin set
    await migration.down(runner);
    expect((await store.getAllSettings(bac.id)).theme).to.be.null;
    expect((await store.getAllSettings(configured.id)).theme).to.equal('ivv-navy');
  });
});
