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
import { DeletedInvoiceEntry1798500000000 } from '../../src/migrations/1798500000000-deleted-invoice-entry';
import { DeletedInvoiceEntryTransactionId1798600000000 } from '../../src/migrations/1798600000000-deleted-invoice-entry-transaction-id';
import DeletedInvoiceEntry from '../../src/entity/invoices/deleted-invoice-entry';
import InvoiceService from '../../src/service/invoice-service';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';
import { inUserContext, UserFactory } from '../helpers/user-factory';
import { createInvoiceWithTransfers } from '../helpers/invoice-helpers';
import User from '../../src/entity/user/user';
import { TransactionSeeder, UserSeeder } from '../seed';

describe('Deleted invoice entry migration', () => {
  const migration = new DeletedInvoiceEntry1798500000000();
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
    if (!await runner.hasTable('deleted_invoice_entry')) {
      await migration.up(runner);
      await runner.release();
      runner = db.createQueryRunner();
      await runner.connect();
    }
    if (!await runner.hasColumn('deleted_invoice_entry', 'transactionId')) {
      await new DeletedInvoiceEntryTransactionId1798600000000().up(runner);
    }
    await runner.release();
    await finishTestDB(db);
  });

  it('moves deleted invoice rows between the junction and copied entries', async () => {
    await inUserContext(await (await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
      const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 2);
      await AppDataSource.manager.transaction((manager) => new InvoiceService(manager)
        .deleteInvoice(invoice.id, creditor));
      const rows = invoice.subTransactionRows;

      await migration.down(runner);
      expect(await runner.hasTable('deleted_invoice_entry')).to.be.false;
      const links: Array<{ invoiceId: number; subTransactionRowId: number }> = await runner.query(
        'SELECT `invoiceId`, `subTransactionRowId` FROM `inv_sub_tra_row_del_inv_sub_tra_row`',
      );
      expect(links).to.deep.equalInAnyOrder(rows.map((row) => ({ invoiceId: invoice.id, subTransactionRowId: row.id })));

      // A fresh runner loads the old table from the database instead of its pre-migration cache.
      await runner.release();
      runner = db.createQueryRunner();
      await runner.connect();
      await migration.up(runner);
      await new DeletedInvoiceEntryTransactionId1798600000000().up(runner);
      expect(await runner.hasTable('inv_sub_tra_row_del_inv_sub_tra_row')).to.be.false;
      const entries = await DeletedInvoiceEntry.find({
        where: { invoice: { id: invoice.id } },
        relations: { product: true },
      });
      expect(entries.map((entry) => ({
        product: [entry.product.productId, entry.product.revision],
        amount: entry.amount,
        row: entry.subTransactionRowId,
      }))).to.deep.equalInAnyOrder(rows.map((row) => ({
        product: [row.product.productId, row.product.revision],
        amount: row.amount,
        row: row.id,
      })));
    });
  });
});
