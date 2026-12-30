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
import { ApiKeyIntegrations1798900000025 } from '../../src/migrations/1798900000025-api-key-integrations';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../src/entity/audit/audit-log-entry';
import User, { UserType } from '../../src/entity/user/user';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('API key integrations migration', () => {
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

  it('converts the accounts of open and revoked keys, and leaves other integrations alone when undone', async () => {
    const saveUser = async (firstName: string, type: string, deleted = false) => (
      User.save({ firstName, type: type as UserType, active: !deleted, deleted } as User)
    );
    const open = await saveUser('Open key', 'API_KEY');
    const revoked = await saveUser('Revoked key', 'API_KEY', true);
    await saveUser('Service account', UserType.INTEGRATION);
    await saveUser('Member', UserType.MEMBER);
    await AuditLogEntry.save([open, revoked].map(({ id }) => ({
      actorName: 'Admin', action: AuditAction.API_KEY_CREATE, entityType: AuditEntityType.API_KEY, entityId: String(id),
    } as AuditLogEntry)));
    const types = async () => Object.fromEntries((await User.find()).map((u) => [u.firstName, u.type]));

    const migration = new ApiKeyIntegrations1798900000025();
    await migration.up(runner);
    expect(await types()).to.deep.equal({
      'Open key': 'INTEGRATION', 'Revoked key': 'INTEGRATION', 'Service account': 'INTEGRATION', Member: 'MEMBER',
    });

    await migration.down(runner);
    expect(await types()).to.deep.equal({
      'Open key': 'API_KEY', 'Revoked key': 'API_KEY', 'Service account': 'INTEGRATION', Member: 'MEMBER',
    });
  });
});
