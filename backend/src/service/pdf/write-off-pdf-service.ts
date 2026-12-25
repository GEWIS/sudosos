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
 * @module internal/pdf/write-off-pdf-service
 */

import WriteOff from '../../entity/transactions/write-off';
import WriteOffPdf from '../../entity/file/write-off-pdf';
import { StoredPdfService } from './pdf-service';
import User from '../../entity/user/user';
import { WRITE_OFF_PDF_LOCATION } from '../../files/storage';
import { createWriteOffPdf, IWriteOffPdf } from '../../html/write-off.html';
import { splitVat } from '../../helpers/vat';
import DineroTransformer from '../../entity/transformer/dinero-transformer';
import { ConflictError } from '../../errors';

export default class WriteOffPdfService extends StoredPdfService<WriteOff, WriteOffPdf, IWriteOffPdf> {
  readonly location = WRITE_OFF_PDF_LOCATION;

  readonly pdfConstructor = WriteOffPdf;

  readonly documentRelation = 'writeOff';

  render = createWriteOffPdf;

  getOwner(entity: WriteOff): User {
    return entity.to;
  }

  isIssued(): boolean {
    return true;
  }

  /**
   * @param entity - The write-off, with its account and the VAT group of its transfer loaded.
   * @throws ConflictError if the write-off has no transfer with a VAT group.
   */
  async getParameters(entity: WriteOff): Promise<IWriteOffPdf> {
    if (!entity.transfer?.vat) {
      throw new ConflictError(`Write-off ${entity.id} has no transfer with a VAT group, so it has no PDF.`);
    }
    const { percentage } = entity.transfer.vat;
    const { exclVat, vat } = splitVat(entity.amount.getAmount(), percentage);
    return {
      reference: `SDS-WR-${String(entity.id).padStart(4, '0')}`,
      account: [entity.to.firstName, entity.to.lastName].filter(Boolean).join(' '),
      accountId: String(entity.to.id),
      date: entity.createdAt.toLocaleDateString('nl-NL'),
      amount: entity.amount.toFormat(),
      vat: {
        percentage,
        exclVat: DineroTransformer.Instance.from(exclVat).toFormat(),
        vat: DineroTransformer.Instance.from(vat).toFormat(),
      },
    };
  }
}
