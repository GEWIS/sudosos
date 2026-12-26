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
import { DataSource } from 'typeorm';
import Database from '../../src/database/database';
import TransactionIdempotencyKey from '../../src/entity/transactions/transaction-idempotency-key';
import ServiceMessage from '../../src/entity/service-message';

// The MariaDB job in CI already prepares its databases with the migrations.
describe.skipIf(process.env.TYPEORM_CONNECTION !== 'better-sqlite3')('Migrations on SQLite', () => {
  const synchronize = process.env.TYPEORM_SYNCHRONIZE;
  let db: DataSource;

  beforeAll(async () => {
    process.env.TYPEORM_SYNCHRONIZE = 'false';
    db = await Database.initialize();
  });

  afterAll(async () => {
    process.env.TYPEORM_SYNCHRONIZE = synchronize;
    await db.destroy();
  });

  async function expectSchemaOfEntities() {
    const runner = db.createQueryRunner();
    for (const entity of db.entityMetadatas) {
      const table = await runner.getTable(entity.tableName);
      expect(table?.columns.map((c) => c.name), entity.tableName)
        .to.have.members(entity.columns.map((c) => c.databaseName));
      expect(table?.primaryColumns.map((c) => c.name), `primary key of ${entity.tableName}`)
        .to.have.members(entity.primaryColumns.map((c) => c.databaseName));
    }
    await runner.release();
  }

  async function expectIdempotencyKeyIndices() {
    const { tableName, indices } = db.getMetadata(TransactionIdempotencyKey);
    const runner = db.createQueryRunner();
    const table = await runner.getTable(tableName);
    await runner.release();
    expect(table?.indices.map((i) => i.columnNames.join()))
      .to.include.members(indices.map((i) => i.columns.map((c) => c.databaseName).join()));
  }

  async function expectServiceMessageIndex() {
    const { tableName } = db.getMetadata(ServiceMessage);
    const runner = db.createQueryRunner();
    const table = await runner.getTable(tableName);
    await runner.release();
    expect(
      table?.indices.some((index) => index.columnNames.join() === 'showUntil'),
      `${tableName}.showUntil index`,
    ).to.be.true;
  }

  async function expectServiceMessageTableAbsent() {
    const { tableName } = db.getMetadata(ServiceMessage);
    const runner = db.createQueryRunner();
    const exists = await runner.hasTable(tableName);
    await runner.release();
    expect(exists, tableName).to.be.false;
  }

  it('run, roll back and run again', async () => {
    await db.runMigrations({ transaction: 'all' });
    await expectSchemaOfEntities();
    await expectIdempotencyKeyIndices();
    await expectServiceMessageIndex();

    // The first migration refuses to roll back, because that would remove the whole database.
    for (let i = db.migrations.length; i > 1; i -= 1) {
      await db.undoLastMigration({ transaction: 'all' });
    }
    expect(await db.query('SELECT name FROM migrations')).to.have.lengthOf(1);
    await expectServiceMessageTableAbsent();

    await db.runMigrations({ transaction: 'all' });
    await expectSchemaOfEntities();
    await expectServiceMessageIndex();
  });
});
