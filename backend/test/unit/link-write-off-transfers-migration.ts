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
import { LinkWriteOffTransfers1798900000017 } from '../../src/migrations/1798900000017-link-write-off-transfers';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

const BEFORE = '2026-03-01 11:00:00';
const WRITTEN_OFF = '2026-03-01 12:00:00';
const AFTER = '2026-03-01 12:00:01';

describe('Link write-off transfers migration', () => {
  const migration = new LinkWriteOffTransfers1798900000017();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  beforeEach(async () => {
    await runner.query('DELETE FROM `write_off`');
    await runner.query('DELETE FROM `transfer` WHERE `reversesId` IS NOT NULL');
    for (const table of ['transfer', 'server_setting', 'vat_group', 'user']) {
      await runner.query(`DELETE FROM \`${table}\``);
    }
    await runner.query("INSERT INTO `user` (`id`, `firstName`, `type`, `version`) VALUES (1, 'Debtor', 'MEMBER', 1), (2, 'Other', 'MEMBER', 1)");
    await runner.query("INSERT INTO `vat_group` (`id`, `name`, `percentage`, `deleted`, `hidden`, `version`) VALUES (5, 'High', 21, 0, 0, 1), (6, 'Low', 9, 0, 0, 1)");
  });

  afterAll(async () => {
    await runner.release();
    await finishTestDB(db);
  });

  const setHighVatGroup = (id: number) => runner.query(
    "INSERT INTO `server_setting` (`key`, `value`, `version`) VALUES ('highVatGroupId', ?, 1)", [JSON.stringify(id)],
  );

  const addWriteOff = (id: number, { transferId = null as number | null, amount = 1000 } = {}) => runner.query(
    'INSERT INTO `write_off` (`id`, `toId`, `amount`, `transferId`, `createdAt`, `updatedAt`, `version`) VALUES (?, 1, ?, ?, ?, ?, 1)',
    [id, amount, transferId, WRITTEN_OFF, WRITTEN_OFF],
  );

  const addTransfer = (id: number, {
    fromId = null as number | null, toId = 1 as number | null, amount = 1000, description = 'Write off',
    createdAt = AFTER, reversesId = null as number | null, vatId = null as number | null,
  } = {}) => runner.query(
    'INSERT INTO `transfer` (`id`, `fromId`, `toId`, `amountInclVat`, `description`, `createdAt`, `updatedAt`, `reversesId`, `vatId`, `version`) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 1)',
    [id, fromId, toId, amount, description, createdAt, createdAt, reversesId, vatId],
  );

  const readLinks = () => runner.query('SELECT `id`, `transferId` FROM `write_off` ORDER BY `id`');
  const readVat = () => runner.query('SELECT `id`, `vatId` FROM `transfer` ORDER BY `id`');
  const readLedger = () => runner.query('SELECT `id`, `fromId`, `toId`, `amountInclVat`, `createdAt`, `updatedAt` FROM `transfer` ORDER BY `id`');

  it('links the credit, sets its VAT group and leaves the ledger as it was', async () => {
    await setHighVatGroup(5);
    await addWriteOff(1);
    await addTransfer(10);
    const ledger = await readLedger();
    const updatedAt = await runner.query('SELECT `updatedAt` FROM `write_off`');

    await migration.up(runner);

    expect(await readLinks()).to.deep.equal([{ id: 1, transferId: 10 }]);
    expect(await readVat()).to.deep.equal([{ id: 10, vatId: 5 }]);
    expect(await readLedger()).to.deep.equal(ledger);
    expect(await runner.query('SELECT `updatedAt` FROM `write_off`')).to.deep.equal(updatedAt);
  });

  it('links without a VAT group when no high VAT group is configured', async () => {
    await setHighVatGroup(-1);
    await addWriteOff(1);
    await addTransfer(10);

    await migration.up(runner);

    expect(await readLinks()).to.deep.equal([{ id: 1, transferId: 10 }]);
    expect(await readVat()).to.deep.equal([{ id: 10, vatId: null }]);
  });

  it('keeps existing links and VAT groups', async () => {
    await setHighVatGroup(5);
    await addTransfer(10, { vatId: 6 });
    await addWriteOff(1, { transferId: 10 });
    await addWriteOff(2);

    await migration.up(runner);

    expect(await readLinks()).to.deep.equal([{ id: 1, transferId: 10 }, { id: 2, transferId: null }]);
    expect(await readVat()).to.deep.equal([{ id: 10, vatId: 6 }]);
  });

  it.each([
    ['of another user', { toId: 2 }],
    ['of another amount', { amount: 999 }],
    ['with another description', { description: 'Correction' }],
    ['from another user', { fromId: 2 }],
    ['from before the write-off', { createdAt: BEFORE }],
  ])('does not link a transfer %s', async (_, transfer) => {
    await addWriteOff(1);
    await addTransfer(10, transfer);

    await migration.up(runner);

    expect(await readLinks()).to.deep.equal([{ id: 1, transferId: null }]);
  });

  it('does not link a reversed credit', async () => {
    await addWriteOff(1);
    await addTransfer(10);
    await addTransfer(11, { fromId: 1, toId: null, reversesId: 10 });

    await migration.up(runner);

    expect(await readLinks()).to.deep.equal([{ id: 1, transferId: null }]);
  });

  it('does not guess between two credits or two write-offs', async () => {
    await addWriteOff(1);
    await addTransfer(10);
    await addTransfer(11);
    await addWriteOff(2, { amount: 500 });
    await addWriteOff(3, { amount: 500 });
    await addTransfer(12, { amount: 500 });

    await migration.up(runner);

    expect(await readLinks()).to.deep.equal([
      { id: 1, transferId: null }, { id: 2, transferId: null }, { id: 3, transferId: null },
    ]);
  });
});
