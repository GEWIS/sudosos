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
 * This is the module page of fine-report-pdf.
 *
 * @module reports
 */

import { Entity, ManyToOne } from 'typeorm';
import Pdf from './pdf-file';
import FineReport from '../report/fine-report';

/**
 * PDF rendering of a stored {@link FineReport}. The printed values and document number
 * (`SDS-FR-<id>`) belong to the immutable report, so the PDF is not recalculated from the
 * ledger.
 *
 * @typedef {Pdf} FineReportPdf
 */
@Entity()
export default class FineReportPdf extends Pdf {
  @ManyToOne(() => FineReport, (report) => report.pdfs, { nullable: true, onDelete: 'RESTRICT' })
  public fineReport?: FineReport;
}
