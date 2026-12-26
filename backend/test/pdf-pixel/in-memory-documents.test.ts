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
import dinero from 'dinero.js';

import User from '../../src/entity/user/user';
import Product from '../../src/entity/product/product';
import ProductRevision from '../../src/entity/product/product-revision';
import ProductCategory from '../../src/entity/product/product-category';
import VatGroup from '../../src/entity/vat-group';
import DineroTransformer from '../../src/entity/transformer/dinero-transformer';
import Transfer from '../../src/entity/transactions/transfer';
import SubTransactionRow from '../../src/entity/transactions/sub-transaction-row';
import Invoice from '../../src/entity/invoices/invoice';
import InvoiceStatus, { InvoiceState } from '../../src/entity/invoices/invoice-status';
import DeletedInvoiceEntry from '../../src/entity/invoices/deleted-invoice-entry';
import FineReport from '../../src/entity/report/fine-report';
import InactiveAdministrativeCostReport from '../../src/entity/report/inactive-administrative-cost-report';
import PayoutRequest from '../../src/entity/transactions/payout/payout-request';
import PayoutRequestStatus, { PayoutRequestState } from '../../src/entity/transactions/payout/payout-request-status';
import WriteOff from '../../src/entity/transactions/write-off';

import InvoicePdfService from '../../src/service/pdf/invoice-pdf-service';
import FineReportPdfService from '../../src/service/pdf/fine-report-pdf-service';
import InactiveAdministrativeCostReportPdfService from '../../src/service/pdf/inactive-administrative-cost-report-pdf-service';
import PayoutRequestPdfService from '../../src/service/pdf/payout-request-pdf-service';
import WriteOffPdfService from '../../src/service/pdf/write-off-pdf-service';

import { assertPdfMatchesReference } from './harness';

const PRICE_CENTS = [100, 75, 150];
const VAT_RATES = [21, 9, 0];
const PRODUCT_NAME_FILLER = 'x'.repeat(24);

const INVOICE_REFERENCE = 'BAC-42 & <Special>';
const DELETED_INVOICE_REFERENCE = 'BAC-43 & <Deleted>';
const FINE_REPORT_REFERENCE = 'Kwartaal 1 <Café & "Boetes"> - ëdité été 2026 met een lange referentie voor de pixelvergelijking';
const INACTIVE_REPORT_REFERENCE = 'Kosten <Café & "Inactief"> - ëdité été 2026 met een lange referentie voor de pixelvergelijking';

const INVOICE_ADDRESSEE = 'Café "De Ëendracht" & <Zuster> - ëdité été';
const INVOICE_ATTENTION = 'Attn. "Café & <Thé>" ëdité';
const INVOICE_STREET = 'Kerkstraat 42 <A&B> "Café" - ëdité';
const INVOICE_POSTAL_CODE = '5611 AB';
const INVOICE_CITY = 'Eindhoven & <Café> ëdité';
const INVOICE_COUNTRY = 'Nederland - <Café & "Thé">';
const INVOICE_DESCRIPTION = 'Factuur voor <Café> & "De Ëendracht": 48 regels met lange omschrijving, ëdité été, inclusief <extra> & "cadeau"';
const DELETED_INVOICE_DESCRIPTION = 'Geannuleerde factuur voor <Café> & "De Ëendracht": 5 verwijderde regels met lange omschrijving, ëdité été, <extra> & "cadeau"';

function marchDate(day: number, hour: number, minute = 0): Date {
  return new Date(2026, 2, day, hour, minute, 0);
}

function makeVatGroup(percentage: number): VatGroup {
  const id = percentage === 21 ? 1 : percentage === 9 ? 2 : 3;
  return Object.assign(new VatGroup(), {
    id,
    name: `VAT ${percentage}% - Café & <Bieren> ëdité`,
    percentage,
    deleted: false,
    hidden: false,
  });
}

function makeProductRevision(productId: number, priceCents: number, vatPercentage: number): ProductRevision {
  return Object.assign(new ProductRevision(), {
    productId,
    revision: 1,
    product: Object.assign(new Product(), { id: productId }),
    name: `Special ${String(productId).padStart(2, '0')} - "Café & <Thé>" ëdité ${PRODUCT_NAME_FILLER}`,
    priceInclVat: DineroTransformer.Instance.from(priceCents),
    vat: makeVatGroup(vatPercentage),
    category: Object.assign(new ProductCategory(), { id: 1, name: 'Café & <Snacks> ëdité' }),
    alcoholPercentage: 0,
  });
}

function makeInvoiceRows(count: number, firstRowId: number): SubTransactionRow[] {
  const rows: SubTransactionRow[] = [];
  for (let i = 0; i < count; i++) {
    const id = firstRowId + i;
    rows.push(Object.assign(new SubTransactionRow(), {
      id,
      amount: (i % 5) + 1,
      product: makeProductRevision(
        id,
        PRICE_CENTS[i % PRICE_CENTS.length],
        VAT_RATES[i % VAT_RATES.length],
      ),
    }));
  }
  return rows;
}

function makeDeletedEntries(count: number, firstRowId: number): DeletedInvoiceEntry[] {
  const entries: DeletedInvoiceEntry[] = [];
  for (let i = 0; i < count; i++) {
    const id = i + 1;
    const rowId = firstRowId + i;
    entries.push(Object.assign(new DeletedInvoiceEntry(), {
      id,
      subTransactionRowId: rowId,
      amount: (i % 5) + 1,
      product: makeProductRevision(
        rowId,
        PRICE_CENTS[i % PRICE_CENTS.length],
        VAT_RATES[i % VAT_RATES.length],
      ),
      transactionId: 700 + i,
    }));
  }
  return entries;
}

function sumRows(rows: { amount: number; product: ProductRevision }[]): number {
  return rows.reduce((sum, row) => sum + row.amount * row.product.priceInclVat.getAmount(), 0);
}

function makeInvoiceBase(): Invoice {
  return Object.assign(new Invoice(), {
    id: 42,
    version: 1,
    reference: INVOICE_REFERENCE,
    date: marchDate(15, 12),
    toId: 25,
    to: Object.assign(new User(), { id: 25, firstName: 'Invoice', lastName: 'Recipient' }),
    addressee: INVOICE_ADDRESSEE,
    attention: INVOICE_ATTENTION,
    description: INVOICE_DESCRIPTION,
    street: INVOICE_STREET,
    postalCode: INVOICE_POSTAL_CODE,
    city: INVOICE_CITY,
    country: INVOICE_COUNTRY,
  });
}

function makeFineReport(cancelled: boolean): FineReport {
  return Object.assign(new FineReport(), {
    id: 12,
    version: 1,
    reference: FINE_REPORT_REFERENCE,
    createdBy: Object.assign(new User(), { id: 1, firstName: 'Treasurer', lastName: 'Café' }),
    fromDate: new Date('2026-03-01T00:00:00+01:00'),
    toDate: new Date('2026-04-01T00:00:00+02:00'),
    vatPercentage: 21,
    count: 10,
    handedOut: DineroTransformer.Instance.from(200),
    waivedCount: 5,
    waivedAmount: DineroTransformer.Instance.from(100),
    totalExclVat: DineroTransformer.Instance.from(83),
    vatAmount: DineroTransformer.Instance.from(17),
    totalInclVat: DineroTransformer.Instance.from(100),
    cancelledAt: cancelled ? marchDate(20, 10, 30) : null,
  });
}

function makeInactiveAdministrativeCostReport(): InactiveAdministrativeCostReport {
  return Object.assign(new InactiveAdministrativeCostReport(), {
    id: 7,
    version: 1,
    reference: INACTIVE_REPORT_REFERENCE,
    createdBy: Object.assign(new User(), { id: 1, firstName: 'Treasurer', lastName: 'Café' }),
    fromDate: new Date('2026-03-01T00:00:00+01:00'),
    toDate: new Date('2026-04-01T00:00:00+02:00'),
    totalInclVat: DineroTransformer.Instance.from(12100),
    totalExclVat: DineroTransformer.Instance.from(10000),
    vatAmount: DineroTransformer.Instance.from(2100),
    vatPercentage: 21,
    count: 7,
    cancelledAt: null,
  });
}

function makePayoutRequest(): PayoutRequest {
  return Object.assign(new PayoutRequest(), {
    id: 42,
    version: 1,
    requestedBy: Object.assign(new User(), {
      id: 7,
      firstName: 'Bar & <Committee>',
      lastName: 'Bákker',
      nickname: 'Café "De Ëendracht" & <Bar> - ëdité',
    }),
    bankAccountName: 'B. & <Committee>',
    bankAccountNumber: 'NL00BANK0123456789',
    amount: DineroTransformer.Instance.from(1250),
    createdAt: marchDate(15, 12),
    payoutRequestStatus: [
      Object.assign(new PayoutRequestStatus(), {
        id: 1,
        state: PayoutRequestState.CREATED,
        createdAt: marchDate(15, 12),
        changedBy: Object.assign(new User(), { id: 7 }),
      }),
      Object.assign(new PayoutRequestStatus(), {
        id: 2,
        state: PayoutRequestState.APPROVED,
        createdAt: marchDate(16, 9, 30),
        changedBy: Object.assign(new User(), { id: 1, firstName: 'Treasurer', lastName: 'Café' }),
      }),
    ],
  });
}

function makeWriteOff(): WriteOff {
  const vat = makeVatGroup(21);
  return Object.assign(new WriteOff(), {
    id: 1,
    version: 1,
    to: Object.assign(new User(), {
      id: 7,
      firstName: 'Bar & <Committee>',
      lastName: 'Bákker',
      nickname: 'Café "De Ëendracht" & <Bar> - ëdité',
    }),
    amount: DineroTransformer.Instance.from(750),
    createdAt: marchDate(15, 12),
    transfer: Object.assign(new Transfer(), {
      amountInclVat: DineroTransformer.Instance.from(750),
      description: 'Afschrijving <Café & "De Ëendracht"> - ëdité été',
      vat,
    }),
  });
}

function expectPdf(pdf: Buffer): void {
  expect(pdf).to.be.instanceOf(Buffer);
  expect(pdf.subarray(0, 5).toString('latin1')).to.equal('%PDF-');
}

describe('in-memory document PDF pixel tests', () => {
  beforeAll(() => {
    dinero.globalLocale = 'nl-NL';
    dinero.defaultCurrency = 'EUR';
  });

  it('renders a 48-row invoice across multiple pages', async () => {
    const subTransactionRows = makeInvoiceRows(48, 1);
    const amountCents = sumRows(subTransactionRows);
    const invoice = Object.assign(makeInvoiceBase(), {
      invoiceStatus: [
        Object.assign(new InvoiceStatus(), {
          id: 1,
          state: InvoiceState.SENT,
          createdAt: marchDate(15, 11),
          changedBy: Object.assign(new User(), { id: 1, firstName: 'Treasurer', lastName: 'Café' }),
        }),
      ],
      transfer: Object.assign(new Transfer(), {
        amountInclVat: DineroTransformer.Instance.from(amountCents),
      }),
      subTransactionRows,
    });

    const service = new InvoicePdfService();
    const params = await service.getParameters(invoice);
    expect(params.lineItems).to.have.length(48);
    expect(params.totalIncl).to.equal(amountCents / 100);

    const pdf = await service.pdf(invoice);
    expectPdf(pdf);
    await assertPdfMatchesReference(pdf, 'invoice-multipage');
  });

  it('renders a deleted invoice with a CANCELLED watermark', async () => {
    const deletedEntries = makeDeletedEntries(5, 101);
    const amountCents = sumRows(deletedEntries);
    const invoice = Object.assign(makeInvoiceBase(), {
      id: 43,
      reference: DELETED_INVOICE_REFERENCE,
      description: DELETED_INVOICE_DESCRIPTION,
      invoiceStatus: [
        Object.assign(new InvoiceStatus(), {
          id: 1,
          state: InvoiceState.SENT,
          createdAt: marchDate(15, 11),
          changedBy: Object.assign(new User(), { id: 1, firstName: 'Treasurer', lastName: 'Café' }),
        }),
        Object.assign(new InvoiceStatus(), {
          id: 2,
          state: InvoiceState.DELETED,
          createdAt: marchDate(16, 9),
          changedBy: Object.assign(new User(), { id: 1, firstName: 'Treasurer', lastName: 'Café' }),
        }),
      ],
      transfer: Object.assign(new Transfer(), {
        amountInclVat: DineroTransformer.Instance.from(amountCents),
      }),
      deletedEntries,
    });

    const service = new InvoicePdfService();
    const params = await service.getParameters(invoice);
    expect(params.watermark).to.equal('CANCELLED');
    expect(params.lineItems).to.have.length(5);

    const pdf = await service.pdf(invoice);
    expectPdf(pdf);
    await assertPdfMatchesReference(pdf, 'invoice-deleted');
  });

  it('renders an active fine report', async () => {
    const report = makeFineReport(false);
    const service = new FineReportPdfService();
    const params = await service.getParameters(report);
    expect(params.watermark).to.be.undefined;

    const pdf = await service.pdf(report);
    expectPdf(pdf);
    await assertPdfMatchesReference(pdf, 'fine-report');
  });

  it('renders a cancelled fine report with a CANCELLED watermark', async () => {
    const report = makeFineReport(true);
    const service = new FineReportPdfService();
    const params = await service.getParameters(report);
    expect(params.watermark).to.equal('CANCELLED');

    const pdf = await service.pdf(report);
    expectPdf(pdf);
    await assertPdfMatchesReference(pdf, 'fine-report-cancelled');
  });

  it('renders an inactive administrative cost report', async () => {
    const report = makeInactiveAdministrativeCostReport();
    const service = new InactiveAdministrativeCostReportPdfService();
    const params = await service.getParameters(report);
    expect(params.number).to.equal('SDS-IC-0007');
    expect(params.watermark).to.be.undefined;

    const pdf = await service.pdf(report);
    expectPdf(pdf);
    await assertPdfMatchesReference(pdf, 'inactive-administrative-cost-report');
  });

  it('renders a payout request', async () => {
    const request = makePayoutRequest();
    const service = new PayoutRequestPdfService();
    const params = await service.getParameters(request);
    expect(params.reference).to.equal('SDS-PR-0042');

    const pdf = await service.pdf(request);
    expectPdf(pdf);
    await assertPdfMatchesReference(pdf, 'payout-request');
  });

  it('renders a write-off', async () => {
    const writeOff = makeWriteOff();
    const service = new WriteOffPdfService();
    const params = await service.getParameters(writeOff);
    expect(params.vat.percentage).to.equal(21);

    const pdf = await service.pdf(writeOff);
    expectPdf(pdf);
    await assertPdfMatchesReference(pdf, 'write-off');
  });
});
