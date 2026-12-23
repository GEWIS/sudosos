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

/**
 * Reports sum up money over a date range. Sales and purchase reports are computed on request
 * and not stored, while a {@link FineReport} or {@link InactiveAdministrativeCostReport} is stored
 * when issued.
 *
 * ### Sales and purchase reports
 * {@link internal/reports!ReportService | ReportService} builds both from the
 * {@link transactions/sub-transactions!SubTransactionRow | SubTransactionRows} of transactions in
 * `[fromDate, tillDate)`:
 * - {@link SalesReport}: what the user sold, for example an organ. Built by
 *   {@link internal/reports!SalesReportService | SalesReportService}.
 * - {@link BuyerReport}: what the user bought. Built by
 *   {@link internal/reports!BuyerReportService | BuyerReportService}.
 *
 * A report holds totals with and without VAT, the number of transactions, and a {@link ReportData}
 * breakdown by product revision, category, VAT group, point of sale and container.
 *
 * The endpoints are `GET /users/{id}/transactions/sales/report` and
 * `GET /users/{id}/transactions/purchases/report`. Their `/pdf` variants are rendered by
 * {@link internal/pdf/user-report-pdf-service!UserReportPdfService | UserReportPdfService}.
 * {@link seller-payouts | Seller payouts} use the sales report.
 *
 * ### Other reports
 * - {@link FineReport}: fines handed out and waived over a date range. `GET /fines/report` is a
 *   live preview; `POST /fines/reports` stores a report (`GET /fines/reports`,
 *   `GET /fines/reports/:id` and `GET /fines/reports/:id/pdf`). A stored report prints
 *   `SDS-FR-####`; its period, totals and VAT percentage are fixed at creation. Only its
 *   reference can be corrected, which adds a PDF version. Deleting it cancels it: it stays
 *   visible with its PDFs and gets a version with a CANCELLED watermark.
 * - {@link InactiveAdministrativeCostReport}: administrative costs charged to inactive users
 *   over a date range. `GET /inactive-administrative-costs/report` is a live preview;
 *   `POST /inactive-administrative-costs/reports` stores a report
 *   (`GET /inactive-administrative-costs/reports`, `GET /inactive-administrative-costs/reports/:id`
 *   and `GET /inactive-administrative-costs/reports/:id/pdf`). A stored report prints
 *   `SDS-IC-####`; its period, totals and VAT percentage are fixed at creation, and reported
 *   costs cannot be deleted. Only its reference can be corrected, which adds a PDF version.
 *   Deleting it cancels it: it stays visible with its PDFs and gets a version with a CANCELLED
 *   watermark, and its costs are unreported again.
 *
 * @module reports
 * @mergeTarget
 */

import Dinero from 'dinero.js';
import ProductRevision from '../product/product-revision';
import VatGroup from '../vat-group';
import ProductCategory from '../product/product-category';
import PointOfSaleRevision from '../point-of-sale/point-of-sale-revision';
import ContainerRevision from '../container/container-revision';

export interface IReport {
  forId: number;

  fromDate: Date;

  tillDate: Date;

  totalExclVat: Dinero.Dinero;

  totalInclVat: Dinero.Dinero;

  transactionCount: number;

  data: ReportData;
}

export class Report implements IReport {
  constructor(init?: Partial<IReport>) {
    Object.assign(this, init);
  }
}

export interface ReportEntry {
  totalExclVat: Dinero.Dinero,
  totalInclVat: Dinero.Dinero
}

export interface ReportProductEntry extends ReportEntry {
  count: number,
  product: ProductRevision,
  image: string | null
}

export interface ReportVatEntry extends ReportEntry {
  vat: VatGroup,
}

export interface ReportCategoryEntry extends ReportEntry {
  category: ProductCategory,
}

export interface ReportPosEntry extends ReportEntry {
  pos: PointOfSaleRevision,
}

export interface ReportContainerEntry extends ReportEntry {
  container: ContainerRevision,
}

export interface ReportData {
  products?: ReportProductEntry[],
  categories?: ReportCategoryEntry[],
  vat?: ReportVatEntry[],
  pos?: ReportPosEntry[],
  containers?: ReportContainerEntry[],
}

export interface Report {
  forId: number,
  fromDate: Date,
  tillDate: Date,
  data: ReportData,
  totalExclVat: Dinero.Dinero,
  totalInclVat: Dinero.Dinero,
  transactionCount: number,
}


export class SalesReport extends Report {
  description: string;
}

export class BuyerReport extends Report {}
