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
import { AppDataSource } from '../../src/database/app-data-source';
import { DeletedInvoiceEntryTransactionId1798600000000 } from '../../src/migrations/1798600000000-deleted-invoice-entry-transaction-id';
import InvoiceService from '../../src/service/invoice-service';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';
import { inUserContext, UserFactory } from '../helpers/user-factory';
import { createInvoiceWithTransfers } from '../helpers/invoice-helpers';
import User from '../../src/entity/user/user';
import { TransactionSeeder, UserSeeder } from '../seed';

describe('Deleted invoice entry transaction id migration', () => {
  const migration = new DeletedInvoiceEntryTransactionId1798600000000();
  let db: DataSource;
  let runner: QueryRunner;

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    await new TransactionSeeder().seed(await new UserSeeder().seed());
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!await runner.hasColumn('deleted_invoice_entry', 'transactionId')) await migration.up(runner);
    await runner.release();
    await finishTestDB(db);
  });

  it('adds and backfills the transaction id of deleted invoice entries', async () => {
    await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
      const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 2);
      const expected = invoice.subTransactionRows.map((row) => ({
        rowId: row.id,
        transactionId: row.subTransaction.transaction.id,
      }));
      await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
        .deleteInvoice(invoice.id, creditor));

      await migration.down(runner);
      expect(await runner.hasColumn('deleted_invoice_entry', 'transactionId')).to.be.false;

      // A fresh runner loads the table without the dropped column from the database.
      await runner.release();
      runner = db.createQueryRunner();
      await runner.connect();
      await migration.up(runner);
      const entries = await runner.query(
        'SELECT `subTransactionRowId`, `transactionId` FROM `deleted_invoice_entry` WHERE `invoiceId` = ?',
        [invoice.id],
      );
      expect(entries).to.deep.equalInAnyOrder(expected.map((item) => ({
        subTransactionRowId: item.rowId,
        transactionId: item.transactionId,
      })));
    });
  });

  it('leaves transactionId null when the source sub-transaction row no longer exists', async () => {
    await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
      const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
      const [removedRow, ...remainingRows] = invoice.subTransactionRows;
      await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
        .deleteInvoice(invoice.id, creditor));

      await migration.down(runner);
      await runner.query('DELETE FROM `sub_transaction_row` WHERE `id` = ?', [removedRow.id]);

      await runner.release();
      runner = db.createQueryRunner();
      await runner.connect();
      await migration.up(runner);

      const entries = await runner.query(
        'SELECT `subTransactionRowId`, `transactionId` FROM `deleted_invoice_entry` WHERE `invoiceId` = ?',
        [invoice.id],
      );
      expect(entries).to.deep.equalInAnyOrder([
        { subTransactionRowId: removedRow.id, transactionId: null },
        ...remainingRows.map((row) => ({
          subTransactionRowId: row.id,
          transactionId: row.subTransaction.transaction.id,
        })),
      ]);
    });
  });
});
