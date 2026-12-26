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

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DataSource } from 'typeorm';
import { expect } from 'chai';
import { beginSqliteTransactionsImmediately } from '../../../src/helpers/database';

describe('beginSqliteTransactionsImmediately', () => {
  let directory: string;
  let first: DataSource;
  let second: DataSource;

  const connect = (timeout: number) => new DataSource({
    type: 'better-sqlite3',
    database: path.join(directory, 'test.sqlite'),
    enableWAL: true,
    timeout,
    prepareDatabase: beginSqliteTransactionsImmediately,
  }).initialize();

  beforeEach(async () => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-sqlite-'));
    first = await connect(5000);
    second = await connect(0);
    await first.query('CREATE TABLE counter (value INTEGER)');
    await first.query('INSERT INTO counter VALUES (0)');
  });

  afterEach(async () => {
    await first.destroy();
    await second.destroy();
    fs.rmSync(directory, { recursive: true });
  });

  it('should keep other connections from writing between the read and the write of a transaction', async () => {
    await first.transaction(async (manager) => {
      await manager.query('SELECT value FROM counter');
      let error: unknown;
      await second.query('UPDATE counter SET value = 10').catch((e: unknown) => { error = e; });
      expect(String(error)).to.contain('database is locked');
      await manager.query('UPDATE counter SET value = value + 1');
    });
    expect(await second.query('SELECT value FROM counter')).to.deep.equal([{ value: 1 }]);
  });
});
