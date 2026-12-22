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
 * This is the module page of the fine-report.
 *
 * @module reports
 */

import { Column, Entity, Index, OneToMany } from 'typeorm';
import { Dinero } from 'dinero.js';
import BaseReport from './base-report';
import DineroTransformer from '../transformer/dinero-transformer';
import FineReportPdf from '../file/fine-report-pdf';

/**
 * A stored fine report. It aggregates the fine debits and waiver credits whose
 * transfers were created in `[fromDate, toDate)` and freezes the counts, amounts and VAT
 * split at creation time. Only the reference can be corrected; the period, totals, counts
 * and VAT percentage are frozen. A stored report never recalculates its totals or creates
 * transfers, and the PDF printed for a report uses the stored values. A report marks the
 * fines and waiver transfers in its period as reported until it is cancelled. Deleting a
 * report cancels it (`cancelledAt`), keeps its PDFs and adds a CANCELLED version.
 *
 * @typedef {BaseReport} FineReport
 * @property {integer} count.required - Number of fines handed out in the period.
 * @property {Dinero.model} handedOut.required - Total amount of fines handed out.
 * @property {integer} waivedCount.required - Number of fine groups with a waiver in the period.
 * @property {Dinero.model} waivedAmount.required - Total amount waived in the period.
 * @property {Date} cancelledAt - When the report was cancelled, or null while it stands.
 * @property {Array<FineReportPdf>} pdfs - PDFs rendered for this stored report.
 */
@Entity()
@Index('IDX_fine_report_period', ['fromDate', 'toDate'])
export default class FineReport extends BaseReport {
  @Column({ type: 'integer' })
  public count: number;

  @Column({ type: 'integer', transformer: DineroTransformer.Instance })
  public handedOut: Dinero;

  @Column({ type: 'integer' })
  public waivedCount: number;

  @Column({ type: 'integer', transformer: DineroTransformer.Instance })
  public waivedAmount: Dinero;

  @Column({ type: 'datetime', precision: 6, nullable: true })
  public cancelledAt: Date | null;

  @OneToMany(() => FineReportPdf, (pdf) => pdf.fineReport)
  public pdfs?: FineReportPdf[];
}
