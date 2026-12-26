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
 * @module internal/pdf/fine-report-pdf-service
 */

import { StoredPdfService } from './pdf-service';
import FineReport from '../../entity/report/fine-report';
import FineReportPdf from '../../entity/file/fine-report-pdf';
import User from '../../entity/user/user';
import { createFineReportPdf, IFineReportPdf } from '../../html/fine-report.html';
import { FINE_REPORT_PDF_LOCATION } from '../../files/storage';
import { formatDutchDate, formatLastIncludedDutchDate } from '../../helpers/timestamps';

export default class FineReportPdfService extends StoredPdfService<FineReport, FineReportPdf, IFineReportPdf> {
  readonly location = FINE_REPORT_PDF_LOCATION;

  readonly pdfConstructor = FineReportPdf;

  readonly documentRelation = 'fineReport';

  render = createFineReportPdf;

  isIssued(): boolean {
    return true;
  }

  getOwner(entity: FineReport): User {
    return entity.createdBy;
  }

  async getParameters(entity: FineReport): Promise<IFineReportPdf> {
    return {
      number: `SDS-FR-${String(entity.id).padStart(4, '0')}`,
      reference: entity.reference,
      fromDate: formatDutchDate(entity.fromDate),
      toDate: formatLastIncludedDutchDate(entity.toDate),
      count: entity.count,
      handedOut: entity.handedOut.toFormat(),
      waivedCount: entity.waivedCount,
      waivedAmount: entity.waivedAmount.toFormat(),
      totalExclVat: entity.totalExclVat.toFormat(),
      vatAmount: entity.vatAmount.toFormat(),
      vatPercentage: entity.vatPercentage,
      totalInclVat: entity.totalInclVat.toFormat(),
      watermark: entity.cancelledAt ? 'CANCELLED' : undefined,
    };
  }
}
