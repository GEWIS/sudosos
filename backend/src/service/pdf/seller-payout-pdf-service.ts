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
 * This is the page of seller-payout-pdf-service.
 *
 * @module internal/pdf/seller-payout-pdf-service
 */

import SellerPayout from '../../entity/transactions/payout/seller-payout';
import SellerPayoutPdf from '../../entity/file/seller-payout-pdf';
import { createSellerPayoutPdf, ISellerPayoutPdf } from '../../html/seller-payout.html';
import { SellerPayoutReportService } from '../report-service';
import SellerPayoutService from '../seller-payout-service';
import { StoredPdfService } from './pdf-service';
import User from '../../entity/user/user';
import { SELLER_PAYOUT_PDF_LOCATION } from '../../files/storage';
import { reportToDocumentLines } from '../../helpers/pdf';
import { ConflictError } from '../../errors';

export default class SellerPayoutPdfService extends StoredPdfService<SellerPayout, SellerPayoutPdf, ISellerPayoutPdf> {
  readonly location = SELLER_PAYOUT_PDF_LOCATION;

  readonly pdfConstructor = SellerPayoutPdf;

  readonly documentRelation = 'sellerPayout';

  render = createSellerPayoutPdf;

  getOwner(entity: SellerPayout): User {
    return entity.requestedBy;
  }

  isIssued(): boolean {
    return true;
  }

  /**
   * A reversed payout keeps the PDFs it had, and never gets a new one: its sales are unlinked,
   * so a new one would be empty.
   * @throws ConflictError when the payout was reversed before it got a PDF.
   */
  async getOrCreate(entity: SellerPayout): Promise<SellerPayoutPdf> {
    if (!SellerPayoutService.isReversed(entity)) return super.getOrCreate(entity);
    const [current] = await this.getVersions(entity.id);
    if (!current) throw new ConflictError('Seller payout is reversed and has no PDF.');
    return current;
  }

  async getParameters(entity: SellerPayout): Promise<ISellerPayoutPdf> {
    const { startDate, endDate, reference, requestedBy } = entity;
    const report = await new SellerPayoutReportService(entity.id, this.manager).getReport({
      fromDate: startDate,
      tillDate: endDate,
      forId: requestedBy.id,
    });

    return {
      reference: `SDS-SP-${String(entity.id).padStart(4, '0')}`,
      identifier: String(entity.id),
      description: reference,
      account: [requestedBy.firstName, requestedBy.lastName].filter(Boolean).join(' '),
      customerNumber: String(requestedBy.id),
      startDate: startDate.toLocaleDateString('nl-NL'),
      endDate: endDate.toLocaleDateString('nl-NL'),
      ...reportToDocumentLines(report),
    };
  }
}
