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

import fs from 'fs';
import chai, { expect } from 'chai';
import sinon, { SinonStub } from 'sinon';
import { DataSource, EntityManager } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { json } from 'body-parser';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';

import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import Swagger from '../../../src/start/swagger';
import InvoicePdfService from '../../../src/service/pdf/invoice-pdf-service';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import Invoice from '../../../src/entity/invoices/invoice';
import InvoicePdf from '../../../src/entity/file/invoice-pdf';
import User from '../../../src/entity/user/user';
import FileService from '../../../src/service/file-service';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { hashJSON } from '../../../src/helpers/hash';
import { InvoiceSeeder, TransactionSeeder, UserSeeder } from '../../seed';
import InvoiceService from '../../../src/service/invoice-service';
import { createInvoiceWithTransfers } from '../../helpers/invoice-helpers';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import { InvoiceState } from '../../../src/entity/invoices/invoice-status';
import { BAC } from '../../../src/files/templates/bac-letterhead';
import Transfer from '../../../src/entity/transactions/transfer';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import { INVOICE_PDF_LOCATION } from '../../../src/files/storage';
import DiskStorage from '../../../src/files/storage/disk-storage';

chai.use(deepEqualInAnyOrder);

async function reloadInvoice(id: number): Promise<Invoice> {
  return Invoice.findOne({
    ...InvoiceService.getOptions({ invoiceId: id, returnInvoiceEntries: true }),
  });
}

async function createSentInvoice(debtor: User, creditor: User): Promise<Invoice> {
  const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
  return new InvoiceService().updateInvoice({
    invoiceId: invoice.id,
    byId: creditor.id,
    state: InvoiceState.SENT,
  }, creditor);
}

async function removeInvoicePdfFiles(invoiceId: number): Promise<void> {
  const pdfs = await InvoicePdf.find({ where: { invoice: { id: invoiceId } } });
  pdfs.forEach((pdf) => {
    if (pdf.location && fs.existsSync(pdf.location)) fs.rmSync(pdf.location);
  });
}

describe('InvoicePdfService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource;
    app: Application;
    specification: SwaggerSpecification;
    users: User[];
    invoices: Invoice[];
  };

  // Built after Database.initialize, which replaces AppDataSource and so its manager.
  let pdfService: InvoicePdfService;

  beforeAll(async function test(): Promise<void> {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    pdfService = new InvoicePdfService();

    fs.mkdirSync(INVOICE_PDF_LOCATION, { recursive: true });

    const users = await new UserSeeder().seed();
    const { transactions } = await new TransactionSeeder().seed(users);
    const { invoices } = await new InvoiceSeeder().seed(users, transactions);

    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(json());

    ctx = {
      connection,
      app,
      specification,
      users,
      invoices,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  let compileStub: SinonStub;
  let uploadPdfStub: SinonStub;

  beforeEach(function () {
    compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    uploadPdfStub = sinon.stub(FileService.prototype, 'uploadPdf');
  });

  afterEach(function () {
    sinon.restore();
  });

  describe('getOrCreate', () => {
    it('should return the stored PDF of an issued invoice without compiling', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        const params = await pdfService.getParameters(invoice);
        const stored = await InvoicePdf.save(Object.assign(new InvoicePdf(), {
          invoice,
          documentVersion: invoice.version,
          hash: hashJSON(params),
          downloadName: 'stored-document',
          location: 'stored-location',
          createdBy: creditor,
        }));
        const loaded = await reloadInvoice(invoice.id);

        const pdf = await pdfService.getOrCreate(loaded);

        expect(pdf.id).to.eq(stored.id);
        expect(compileStub).to.not.have.been.called;
        expect(uploadPdfStub).to.not.have.been.called;
      });
    });

    it('should store a new version linked to the invoice', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        uploadPdfStub.restore();
        let pdf: InvoicePdf | undefined;
        try {
          const loaded = await reloadInvoice(invoice.id);
          const params = await pdfService.getParameters(loaded);

          pdf = await pdfService.getOrCreate(loaded);

          expect(pdf.documentVersion).to.eq(loaded.version);
          expect(pdf.hash).to.eq(hashJSON(params));
          expect(fs.existsSync(pdf.location)).to.be.true;
          const row = await InvoicePdf.findOne({ where: { id: pdf.id }, relations: { invoice: true } });
          expect(row?.invoice?.id).to.eq(loaded.id);
          const versions = await pdfService.getVersions(loaded.id);
          expect(versions.map((version) => version.id)).to.deep.equal([pdf.id]);
        } finally {
          if (pdf && fs.existsSync(pdf.location)) fs.rmSync(pdf.location);
        }
      });
    });

    it('should store only one version when two getOrCreate calls run concurrently', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        uploadPdfStub.restore();
        try {
          const loaded = await reloadInvoice(invoice.id);
          const [first, second] = await Promise.all([
            pdfService.getOrCreate(loaded),
            pdfService.getOrCreate(loaded),
          ]);

          expect(first.id).to.eq(second.id);
          const versions = await pdfService.getVersions(loaded.id);
          expect(versions).to.have.length(1);
          expect(versions[0].id).to.eq(first.id);
          expect(fs.existsSync(first.location)).to.be.true;
        } finally {
          await removeInvoicePdfFiles(invoice.id);
        }
      });
    });

    it('should throw an error if PDF generation fails', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        compileStub.rejects(new Error('Failed to generate PDF'));

        await expect(pdfService.getOrCreate(await reloadInvoice(invoice.id)))
          .to.be.rejectedWith('Failed to generate PDF');
        expect(uploadPdfStub).to.not.have.been.called;
      });
    });
  });

  describe('download', () => {
    it('should return the live bytes and store nothing for a CREATED invoice', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        expect(InvoiceService.isState(invoice, InvoiceState.CREATED)).to.be.true;
        compileStub.resolves(Buffer.from('live bytes'));

        const data = await pdfService.download(invoice);

        expect(data).to.deep.equal(Buffer.from('live bytes'));
        expect(compileStub).to.have.been.calledOnce;
        expect(uploadPdfStub).to.not.have.been.called;
        expect(await pdfService.getVersions(invoice.id)).to.deep.equal([]);
        expect(await InvoicePdf.count({ where: { invoice: { id: invoice.id } } })).to.equal(0);
      });
    });
  });

  describe('versions', () => {
    it('should add a second version when the reference of a sent invoice changes', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        uploadPdfStub.restore();
        try {
          compileStub.onFirstCall().resolves(Buffer.from('first version'));
          compileStub.onSecondCall().resolves(Buffer.from('second version'));

          const first = await pdfService.getOrCreate(await reloadInvoice(invoice.id));
          const firstBefore = await InvoicePdf.findOneByOrFail({ id: first.id });
          const firstBytes = fs.readFileSync(first.location);

          const updated = await new InvoiceService().updateInvoice({
            invoiceId: invoice.id,
            byId: creditor.id,
            reference: 'Changed reference',
          }, creditor);
          const second = await pdfService.getOrCreate(updated);

          const rows = await InvoicePdf.find({ where: { invoice: { id: invoice.id } } });
          expect(rows).to.have.length(2);
          expect(second.id).to.not.eq(first.id);
          expect(second.location).to.not.eq(first.location);
          expect(second.documentVersion).to.eq(updated.version);
          expect(second.documentVersion).to.be.greaterThan(first.documentVersion);
          expect(second.hash).to.eq(hashJSON(await pdfService.getParameters(updated)));

          expect(fs.existsSync(first.location)).to.be.true;
          expect(fs.existsSync(second.location)).to.be.true;
          expect(fs.readFileSync(first.location)).to.deep.equal(firstBytes);
          expect(firstBytes).to.deep.equal(Buffer.from('first version'));
          expect(fs.readFileSync(second.location)).to.deep.equal(Buffer.from('second version'));

          const firstAfter = await InvoicePdf.findOneByOrFail({ id: first.id });
          expect(firstAfter.location).to.eq(firstBefore.location);
          expect(firstAfter.hash).to.eq(firstBefore.hash);
          expect(firstAfter.downloadName).to.eq(firstBefore.downloadName);
          expect(firstAfter.documentVersion).to.eq(firstBefore.documentVersion);

          const versions = await pdfService.getVersions(invoice.id);
          expect(versions.map((version) => version.id)).to.deep.equal([second.id, first.id]);
        } finally {
          await removeInvoicePdfFiles(invoice.id);
        }
      });
    });

    it('should keep the same PDF when a sent invoice only moves to PAID', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        uploadPdfStub.restore();
        try {
          const first = await pdfService.getOrCreate(await reloadInvoice(invoice.id));
          const paramsBefore = await pdfService.getParameters(invoice);
          compileStub.resetHistory();

          const paid = await new InvoiceService().updateInvoice({
            invoiceId: invoice.id,
            byId: creditor.id,
            state: InvoiceState.PAID,
          }, creditor);
          expect(InvoiceService.isState(paid, InvoiceState.PAID)).to.be.true;

          const second = await pdfService.getOrCreate(paid);

          expect(second.id).to.eq(first.id);
          expect(compileStub).to.not.have.been.called;
          expect(await pdfService.getVersions(invoice.id)).to.have.length(1);
          expect(hashJSON(await pdfService.getParameters(paid))).to.eq(hashJSON(paramsBefore));
          expect(fs.existsSync(first.location)).to.be.true;
        } finally {
          await removeInvoicePdfFiles(invoice.id);
        }
      });
    });

    it('should add a CANCELLED version when a sent invoice is deleted and keep the earlier one', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        uploadPdfStub.restore();
        try {
          compileStub.resolves(Buffer.from('original version'));
          const first = await pdfService.getOrCreate(await reloadInvoice(invoice.id));
          const firstBefore = await InvoicePdf.findOneByOrFail({ id: first.id });

          compileStub.resetHistory();
          compileStub.resolves(Buffer.from('cancelled version'));
          const deleted = await AppDataSource.manager.transaction((manager) =>
            new InvoiceService(manager).deleteInvoice(invoice.id, creditor));
          const second = await pdfService.getOrCreate(deleted);

          const params = await pdfService.getParameters(deleted);
          expect(params.watermark).to.eq('CANCELLED');
          expect(second.id).to.not.eq(first.id);
          expect(second.hash).to.eq(hashJSON(params));
          expect(second.documentVersion).to.eq(deleted.version);

          const rows = await InvoicePdf.find({ where: { invoice: { id: invoice.id } } });
          expect(rows).to.have.length(2);
          const versions = await pdfService.getVersions(invoice.id);
          expect(versions.map((version) => version.id)).to.deep.equal([second.id, first.id]);

          expect(fs.existsSync(first.location)).to.be.true;
          expect(fs.existsSync(second.location)).to.be.true;
          expect(fs.readFileSync(first.location)).to.deep.equal(Buffer.from('original version'));
          const firstAfter = await InvoicePdf.findOneByOrFail({ id: first.id });
          expect(firstAfter.location).to.eq(firstBefore.location);
          expect(firstAfter.hash).to.eq(firstBefore.hash);
        } finally {
          await removeInvoicePdfFiles(invoice.id);
        }
      });
    });
  });

  describe('failing save', () => {
    it('should rethrow, keep the earlier version and its file, and leave no extra file', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createSentInvoice(debtor, creditor);
        uploadPdfStub.restore();
        const savedLocations: string[] = [];
        try {
          compileStub.resolves(Buffer.from('first version'));
          const first = await pdfService.getOrCreate(await reloadInvoice(invoice.id));
          const firstBytes = fs.readFileSync(first.location);

          const updated = await new InvoiceService().updateInvoice({
            invoiceId: invoice.id,
            byId: creditor.id,
            reference: 'Changed reference',
          }, creditor);

          const originalSaveFile = DiskStorage.prototype.saveFile;
          const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').callsFake(
            async function (this: DiskStorage, name: string, data: Buffer) {
              const location = await originalSaveFile.call(this, name, data);
              savedLocations.push(location);
              return location;
            },
          );
          const saveStub = sinon.stub(EntityManager.prototype, 'save')
            .rejects(new Error('save failed'));

          try {
            compileStub.resetHistory();
            compileStub.resolves(Buffer.from('second version'));
            await expect(pdfService.getOrCreate(updated)).to.be.rejectedWith('save failed');
          } finally {
            saveStub.restore();
            saveFileStub.restore();
          }

          expect(savedLocations).to.have.length(1);
          expect(fs.existsSync(savedLocations[0])).to.be.false;
          expect(fs.existsSync(first.location)).to.be.true;
          expect(fs.readFileSync(first.location)).to.deep.equal(firstBytes);

          const rows = await InvoicePdf.find({ where: { invoice: { id: invoice.id } } });
          expect(rows).to.have.length(1);
          expect(rows[0].id).to.eq(first.id);
          expect(rows[0].location).to.eq(first.location);
          expect(rows[0].hash).to.eq(first.hash);
          expect(rows[0].documentVersion).to.eq(first.documentVersion);
        } finally {
          await removeInvoicePdfFiles(invoice.id);
        }
      });
    });
  });

  describe('getParameters', () => {
    it('should return all required parameters for generating an invoice PDF', async () => {
      const invoice = ctx.invoices[0];
      const params = await pdfService.getParameters(invoice);

      expect(params.reference).to.eq(invoice.reference);
      expect(params.identifier).to.eq(String(invoice.id));
      expect(params.customerNumber).to.eq(String(invoice.toId));
      expect(params.subject).to.eq(invoice.description);
      expect(params.date).to.eq(invoice.date.toLocaleDateString('nl-NL'));
      expect(params.addressee).to.eq(invoice.addressee);
      expect(params.address.street).to.eq(invoice.street);
      expect(params.address.postalCode).to.eq(invoice.postalCode);
      expect(params.address.city).to.eq(invoice.city);
      expect(params.address.country).to.eq(invoice.country);

      const expectedDue = new Date(invoice.date);
      expectedDue.setDate(expectedDue.getDate() + BAC.paymentTermDays);
      expect(params.dueDate).to.eq(expectedDue.toLocaleDateString('nl-NL'));
    });

    it('should aggregate totals correctly across all sub-transaction rows', async () => {
      const invoice = ctx.invoices[0];
      const params = await pdfService.getParameters(invoice);

      let expectedExclCents = 0;
      let expectedVatCents = 0;
      invoice.subTransactionRows.forEach((row) => {
        const inclCents = row.product.priceInclVat.getAmount();
        const exclPerUnit = Math.round(inclCents / (1 + row.product.vat.percentage / 100));
        expectedExclCents += exclPerUnit * row.amount;
        expectedVatCents += (inclCents - exclPerUnit) * row.amount;
      });

      expect(params.subtotalExcl).to.be.closeTo(expectedExclCents / 100, 0.001);
      expect(params.totalVat).to.be.closeTo(expectedVatCents / 100, 0.001);
      expect(params.totalIncl).to.be.closeTo((expectedExclCents + expectedVatCents) / 100, 0.001);
      expect(params.lineItems).to.have.length(invoice.subTransactionRows.length);
    });

    it('should round the VAT per unit', async () => {
      const row = (id: number, cents: number, percentage: number, amount: number) => ({
        id, amount, product: { name: 'Product', priceInclVat: DineroTransformer.Instance.from(cents), vat: { percentage } },
      });
      const invoice = Object.assign(new Invoice(), ctx.invoices[0], {
        invoiceStatus: [{ id: 1, state: InvoiceState.SENT, createdAt: new Date() }],
        subTransactionRows: [row(1, 100, 21, 24), row(2, 75, 9, 24), row(3, 150, 0, 2)],
        transfer: { amountInclVat: DineroTransformer.Instance.from(4500) },
      });

      const params = await pdfService.getParameters(invoice);

      // Rounding per line would give EUR 4.17 and EUR 1.49 VAT.
      expect(params.vatBreakdown).to.deep.equal([
        { rate: 0, excl: 3, vat: 0, incl: 3 },
        { rate: 9, excl: 16.56, vat: 1.44, incl: 18 },
        { rate: 21, excl: 19.92, vat: 4.08, incl: 24 },
      ]);
      expect(params.subtotalExcl).to.equal(39.48);
      expect(params.totalVat).to.equal(5.52);
      expect(params.totalIncl).to.equal(45);
    });

    it('should sort line items by sub_transaction_row id ascending', async () => {
      const invoice = ctx.invoices[0];
      const params = await pdfService.getParameters(invoice);

      const ids = params.lineItems.map((it) => it.id);
      const sorted = [...ids].sort((a, b) => a - b);
      expect(ids).to.deep.equal(sorted);
    });

    it('should take total incl. VAT from the transfer on a drifted invoice', async () => {
      const original = ctx.invoices[0];
      const driftedCents = original.transfer.amountInclVat.getAmount() + 250;
      const invoice = Object.assign(new Invoice(), original, {
        transfer: Object.assign(new Transfer(), original.transfer, {
          amountInclVat: DineroTransformer.Instance.from(driftedCents),
        }),
      });

      const params = await pdfService.getParameters(invoice);

      expect(params.totalIncl).to.be.closeTo(driftedCents / 100, 0.001);
    });
  });

  describe('PDF of deleted invoice', () => {
    it('should add a CANCELLED watermark and change its hash when deleted', async () => {
      await inUserContext((await UserFactory()).clone(2), async (debtor: User, creditor: User) => {
        const invoice = await createInvoiceWithTransfers(debtor.id, creditor.id, 1);
        const params = await pdfService.getParameters(invoice);
        expect(params.watermark).to.be.undefined;

        const updatedInvoice = await AppDataSource.manager.transaction(async (manager) => {
          return new InvoiceService(manager).deleteInvoice(invoice.id, ctx.users[0]);
        });

        const newParams = await pdfService.getParameters(updatedInvoice);
        expect(newParams.watermark).to.equal('CANCELLED');
        expect(newParams.totalIncl).to.equal(params.totalIncl);
        expect(hashJSON(newParams)).to.not.equal(hashJSON(params));

        const html = (await pdfService.html(updatedInvoice)).toString('utf-8');
        expect(html).to.contain('CANCELLED');
      });
    });
  });

  describe('HTML content', () => {
    it('should embed key anchor strings for the F6c template', async () => {
      compileStub.restore();

      const invoice = ctx.invoices[0];
      const html = (await pdfService.html(invoice)).toString('utf-8');

      expect(html).to.contain('Total including VAT');
      expect(html).to.contain(BAC.iban);
      expect(html).to.contain(invoice.addressee);
    });

    it('should render an Attn. line when attention is set', async () => {
      compileStub.restore();

      const invoice = Object.assign(ctx.invoices[0], { attention: 'Jan Janssen' });
      const html = (await pdfService.html(invoice)).toString('utf-8');

      expect(html).to.contain('Attn. Jan Janssen');
    });

    it('should omit the Attn. line when attention is empty', async () => {
      compileStub.restore();

      const invoice = Object.assign(ctx.invoices[0], { attention: '' });
      const html = (await pdfService.html(invoice)).toString('utf-8');

      expect(html).to.not.contain('Attn.');
    });
  });
});
