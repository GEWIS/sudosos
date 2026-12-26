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
import { PdfVersions1798800000000 } from '../../src/migrations/1798800000000-pdf-versions';
import { truncateAllTables } from '../helpers/database-helpers';
import { finishTestDB } from '../helpers/test-helpers';

const DOCUMENT_LINKS = [
  { pdfTable: 'invoice_pdf', pdfColumn: 'invoiceId', documentTable: 'invoice', onDelete: 'RESTRICT' },
  { pdfTable: 'seller_payout_pdf', pdfColumn: 'sellerPayoutId', documentTable: 'seller_payout', onDelete: 'SET NULL' },
  { pdfTable: 'payout_request_pdf', pdfColumn: 'payoutRequestId', documentTable: 'payout_request', onDelete: 'RESTRICT' },
  { pdfTable: 'write_off_pdf', pdfColumn: 'writeOffId', documentTable: 'write_off', onDelete: 'RESTRICT' },
];

describe('PDF versions migration', () => {
  const migration = new PdfVersions1798800000000();
  let db: DataSource;
  let runner: QueryRunner;

  const runMigration = async (step: () => Promise<void>) => {
    await runner.beforeMigration();
    try {
      await step();
    } finally {
      await runner.afterMigration();
    }
  };

  beforeAll(async () => {
    db = await Database.initialize();
    await truncateAllTables(db);
    runner = db.createQueryRunner();
    await runner.connect();
  });

  afterAll(async () => {
    if (!(await runner.hasColumn('invoice_pdf', 'documentVersion'))
      || await runner.hasColumn('invoice', 'pdfId')) {
      await runMigration(() => migration.up(runner));
    }
    await runner.release();
    await finishTestDB(db);
  });

  it('links every pdf to its document and backfills the document version', async () => {
    await runMigration(() => migration.down(runner));
    expect(await runner.hasColumn('invoice', 'pdfId')).to.be.true;
    expect(await runner.hasColumn('invoice_pdf', 'documentVersion')).to.be.false;

    await runner.query(
      'INSERT INTO `user` (`id`, `firstName`, `type`, `version`) VALUES (1, ?, ?, 1)',
      ['Test user', 'MEMBER'],
    );
    await runner.query('INSERT INTO `transfer` (`id`, `amountInclVat`, `version`) VALUES (1, 0, 1), (2, 0, 1)');

    await runner.query(
      'INSERT INTO `invoice_pdf` (`id`, `downloadName`, `location`, `hash`, `createdById`, `version`) VALUES '
      + "(1001, 'current.pdf', '/current', 'current-hash', 1, 1), "
      + "(1002, 'stale.pdf', '/stale', '', 1, 1), "
      + "(1003, 'orphan.pdf', '/orphan', 'orphan-hash', 1, 1)",
    );
    await runner.query(
      'INSERT INTO `seller_payout_pdf` (`id`, `downloadName`, `location`, `hash`, `createdById`, `version`) VALUES '
      + "(2001, 'seller.pdf', '/seller', 'seller-hash', 1, 1)",
    );
    await runner.query(
      'INSERT INTO `payout_request_pdf` (`id`, `downloadName`, `location`, `hash`, `createdById`, `version`) VALUES '
      + "(3001, 'request.pdf', '/request', 'request-hash', 1, 1)",
    );
    await runner.query(
      'INSERT INTO `write_off_pdf` (`id`, `downloadName`, `location`, `hash`, `createdById`, `version`) VALUES '
      + "(4001, 'writeoff.pdf', '/writeoff', 'writeoff-hash', 1, 1)",
    );

    await runner.query(
      'INSERT INTO `invoice` (`id`, `toId`, `transferId`, `addressee`, `reference`, `street`, `postalCode`, `city`, `country`, `pdfId`, `version`) VALUES '
      + "(101, 1, 1, 'Addressee', 'REF-101', 'Street', '1234AB', 'City', 'Country', 1001, 4), "
      + "(102, 1, 2, 'Addressee', 'REF-102', 'Street', '1234AB', 'City', 'Country', 1002, 5)",
    );
    await runner.query(
      'INSERT INTO `seller_payout` (`id`, `requestedById`, `amount`, `startDate`, `endDate`, `reference`, `pdfId`, `version`) VALUES '
      + "(201, 1, 0, '2026-01-01 00:00:00', '2026-01-02 00:00:00', 'P-201', 2001, 2)",
    );
    await runner.query(
      'INSERT INTO `payout_request` (`id`, `requestedById`, `amount`, `bankAccountNumber`, `bankAccountName`, `pdfId`, `version`) VALUES '
      + "(301, 1, 0, 'NL00BANK', 'Name', 3001, 3)",
    );
    await runner.query(
      'INSERT INTO `write_off` (`id`, `toId`, `amount`, `pdfId`, `version`) VALUES (401, 1, 0, 4001, 4)',
    );

    await runner.query(
      'INSERT INTO `invoice_status` (`id`, `state`, `invoiceId`, `changedById`, `version`) VALUES (5001, 2, 101, 1, 1)',
    );
    await runner.query("INSERT INTO `vat_group` (`id`, `name`, `percentage`, `version`) VALUES (1, 'High', 21, 1)");
    await runner.query("INSERT INTO `product_category` (`id`, `name`, `version`) VALUES (1, 'Category', 1)");
    await runner.query('INSERT INTO `product` (`id`, `ownerId`, `version`) VALUES (1, 1, 1)');
    await runner.query(
      'INSERT INTO `product_revision` (`productId`, `revision`, `name`, `priceInclVat`, `vatId`, `categoryId`, `alcoholPercentage`, `version`) '
      + "VALUES (1, 1, 'Product', 100, 1, 1, 0, 1)",
    );
    await runner.query('INSERT INTO `container` (`id`, `ownerId`, `version`) VALUES (1, 1, 1)');
    await runner.query(
      "INSERT INTO `container_revision` (`containerId`, `revision`, `name`, `version`) VALUES (1, 1, 'Crate', 1)",
    );
    await runner.query('INSERT INTO `transaction` (`id`, `fromId`, `createdById`, `version`) VALUES (701, 1, 1, 1)');
    await runner.query(
      'INSERT INTO `sub_transaction` (`id`, `toId`, `containerContainerId`, `containerRevision`, `transactionId`, `version`) '
      + 'VALUES (801, 1, 1, 1, 701, 1)',
    );
    await runner.query(
      'INSERT INTO `sub_transaction_row` (`id`, `amount`, `productProductId`, `productRevision`, `invoiceId`, `subTransactionId`, `version`) '
      + 'VALUES (901, 1, 1, 1, 101, 801, 1)',
    );

    await runMigration(() => migration.up(runner));

    const invoicePdfs = await runner.query(
      'SELECT `id`, `invoiceId`, `documentVersion` FROM `invoice_pdf` WHERE `id` IN (1001, 1002, 1003) ORDER BY `id`',
    );
    expect(invoicePdfs).to.deep.equal([
      { id: 1001, invoiceId: 101, documentVersion: 4 },
      { id: 1002, invoiceId: 102, documentVersion: 0 },
      { id: 1003, invoiceId: null, documentVersion: 0 },
    ]);

    const sellerPayoutPdfs = await runner.query(
      'SELECT `sellerPayoutId`, `documentVersion` FROM `seller_payout_pdf` WHERE `id` = 2001',
    );
    expect(sellerPayoutPdfs).to.deep.equal([{ sellerPayoutId: 201, documentVersion: 2 }]);
    const payoutRequestPdfs = await runner.query(
      'SELECT `payoutRequestId`, `documentVersion` FROM `payout_request_pdf` WHERE `id` = 3001',
    );
    expect(payoutRequestPdfs).to.deep.equal([{ payoutRequestId: 301, documentVersion: 3 }]);
    const writeOffPdfs = await runner.query(
      'SELECT `writeOffId`, `documentVersion` FROM `write_off_pdf` WHERE `id` = 4001',
    );
    expect(writeOffPdfs).to.deep.equal([{ writeOffId: 401, documentVersion: 4 }]);

    expect(await runner.query('SELECT `id`, `state` FROM `invoice_status` WHERE `invoiceId` = 101'))
      .to.deep.equal([{ id: 5001, state: 2 }]);
    expect(await runner.query('SELECT `id`, `invoiceId` FROM `sub_transaction_row` WHERE `id` = 901'))
      .to.deep.equal([{ id: 901, invoiceId: 101 }]);

    for (const { pdfTable, pdfColumn, documentTable, onDelete } of DOCUMENT_LINKS) {
      expect(await runner.hasColumn(documentTable, 'pdfId'), `${documentTable}.pdfId`).to.be.false;
      const table = await runner.getTable(pdfTable);
      const foreignKey = table.foreignKeys.find(
        (fk) => fk.columnNames.length === 1 && fk.columnNames[0] === pdfColumn,
      );
      expect(foreignKey, `${pdfTable}.${pdfColumn}`).to.not.be.undefined;
      expect(foreignKey.referencedTableName).to.equal(documentTable);
      expect(foreignKey.onDelete).to.equal(onDelete);
    }
  });

  it('restores the link to the newest pdf version on down', async () => {
    await runner.query('INSERT INTO `transfer` (`id`, `amountInclVat`, `version`) VALUES (3, 0, 1), (4, 0, 1)');
    await runner.query(
      'INSERT INTO `invoice` (`id`, `toId`, `transferId`, `addressee`, `reference`, `street`, `postalCode`, `city`, `country`, `version`) VALUES '
      + "(103, 1, 3, 'Addressee', 'REF-103', 'Street', '1234AB', 'City', 'Country', 3), "
      + "(104, 1, 4, 'Addressee', 'REF-104', 'Street', '1234AB', 'City', 'Country', 2)",
    );
    await runner.query(
      'INSERT INTO `invoice_pdf` (`id`, `downloadName`, `location`, `hash`, `createdById`, `version`, `invoiceId`, `documentVersion`) VALUES '
      + "(1004, 'v1.pdf', '/v1', 'v1', 1, 1, 103, 1), "
      + "(1005, 'v2.pdf', '/v2', 'v2', 1, 1, 103, 2), "
      + "(1006, 'tie.pdf', '/tie', 'tie', 1, 1, 103, 2), "
      + "(1007, 'a.pdf', '/a', 'a', 1, 1, 104, 1), "
      + "(1008, 'b.pdf', '/b', 'b', 1, 1, 104, 2)",
    );

    await runMigration(() => migration.down(runner));

    const documents = await runner.query('SELECT `id`, `pdfId` FROM `invoice` WHERE `id` IN (103, 104) ORDER BY `id`');
    expect(documents).to.deep.equal([
      { id: 103, pdfId: 1006 },
      { id: 104, pdfId: 1008 },
    ]);
    const pdfs = await runner.query('SELECT `id`, `hash` FROM `invoice_pdf` WHERE `id` IN (1006, 1008) ORDER BY `id`');
    expect(pdfs).to.deep.equal([
      { id: 1006, hash: '' },
      { id: 1008, hash: 'b' },
    ]);
    expect(await runner.hasColumn('invoice_pdf', 'invoiceId')).to.be.false;
    expect(await runner.hasColumn('invoice_pdf', 'documentVersion')).to.be.false;

    await runMigration(() => migration.up(runner));
    expect(await runner.hasColumn('invoice_pdf', 'invoiceId')).to.be.true;
    expect(await runner.hasColumn('invoice_pdf', 'documentVersion')).to.be.true;
    expect(await runner.hasColumn('invoice', 'pdfId')).to.be.false;
  });
});
