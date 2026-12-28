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
  TaskNotificationDetails1798900000024,
} from '../../src/migrations/1798900000024-task-notification-details';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

describe('Task notification details migration', () => {
  const migration = new TaskNotificationDetails1798900000024();
  const columns = ['notificationType', 'notificationChannel', 'recipientId'];
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
    await runner.beforeMigration();
    // CI uses either a migrated schema or a synchronized one with a generated key name.
    const table = (await runner.getTable('task'))!;
    await runner.dropForeignKey('task', table.foreignKeys.find((key) => key.columnNames.includes('recipientId'))!);
    for (const column of columns) await runner.dropColumn('task', column);
  });

  afterAll(async () => {
    if (!await runner.hasColumn('task', 'recipientId')) await migration.up(runner);
    await runner.afterMigration();
    await runner.release();
    await finishTestDB(db);
  });

  it('adds empty details to existing tasks and keeps the tasks on rollback', async () => {
    await runner.query(
      'INSERT INTO task (id, version, type, status, attempts, payload) VALUES (1, 1, ?, ?, 1, ?)',
      ['send-notification', 'failed', 'kept'],
    );
    const read = () => runner.query('SELECT * FROM task');
    const [before] = await read();

    await migration.up(runner);
    expect(await read()).to.deep.equal([
      { ...before, notificationType: null, notificationChannel: null, recipientId: null },
    ]);
    const key = (await runner.getTable('task'))!.foreignKeys.find((k) => k.columnNames.includes('recipientId'));
    expect(key?.referencedTableName).to.equal('user');

    await migration.down(runner);
    expect(await read()).to.deep.equal([before]);
  });
});
