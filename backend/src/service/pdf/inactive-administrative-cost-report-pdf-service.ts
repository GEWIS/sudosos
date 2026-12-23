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
 * @module internal/pdf/inactive-administrative-cost-report-pdf-service
 */

import { StoredPdfService } from './pdf-service';
import InactiveAdministrativeCostReport from '../../entity/report/inactive-administrative-cost-report';
import InactiveAdministrativeCostReportPdf from '../../entity/file/inactive-administrative-cost-report-pdf';
import User from '../../entity/user/user';
import { createInactiveAdministrativeCostReportPdf, IInactiveAdministrativeCostReportPdf } from '../../html/inactive-administrative-cost-report.html';
import { INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF_LOCATION } from '../../files/storage';
import { formatDutchDate, formatLastIncludedDutchDate } from '../../helpers/timestamps';

export default class InactiveAdministrativeCostReportPdfService extends StoredPdfService<InactiveAdministrativeCostReport, InactiveAdministrativeCostReportPdf, IInactiveAdministrativeCostReportPdf> {
  readonly location = INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF_LOCATION;

  readonly pdfConstructor = InactiveAdministrativeCostReportPdf;

  readonly documentRelation = 'inactiveAdministrativeCostReport';

  render = createInactiveAdministrativeCostReportPdf;

  isIssued(): boolean {
    return true;
  }

  getOwner(entity: InactiveAdministrativeCostReport): User {
    return entity.createdBy;
  }

  async getParameters(entity: InactiveAdministrativeCostReport): Promise<IInactiveAdministrativeCostReportPdf> {
    return {
      number: `SDS-IC-${String(entity.id).padStart(4, '0')}`,
      reference: entity.reference,
      fromDate: formatDutchDate(entity.fromDate),
      toDate: formatLastIncludedDutchDate(entity.toDate),
      totalAmountInclVat: entity.totalInclVat.toFormat(),
      totalAmountExclVat: entity.totalExclVat.toFormat(),
      vatAmount: entity.vatAmount.toFormat(),
      vatPercentage: entity.vatPercentage,
      count: entity.count,
      watermark: entity.cancelledAt ? 'CANCELLED' : undefined,
    };
  }
}
