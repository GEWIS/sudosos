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
 * This is the module page of inactive-administrative-cost-report-pdf.
 *
 * @module reports
 */

import { Entity, ManyToOne } from 'typeorm';
import Pdf from './pdf-file';
import InactiveAdministrativeCostReport from '../report/inactive-administrative-cost-report';

/**
 * One PDF version of a stored {@link InactiveAdministrativeCostReport}. The printed values
 * and document number (`SDS-IC-<id>`) come from the report and are not recalculated from the
 * ledger. Correcting the reference or cancelling the report adds a version; earlier versions
 * are kept.
 *
 * @typedef {Pdf} InactiveAdministrativeCostReportPdf
 */
@Entity()
export default class InactiveAdministrativeCostReportPdf extends Pdf {
  @ManyToOne(() => InactiveAdministrativeCostReport, (report) => report.pdfs, { nullable: true, onDelete: 'RESTRICT' })
  public inactiveAdministrativeCostReport?: InactiveAdministrativeCostReport;
}
