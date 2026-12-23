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
 * @module internal/pdf/transfer-pdf-service
 */

import { PdfService } from './pdf-service';
import Transfer from '../../entity/transactions/transfer';
import { createTransferPdf, ITransferPdf } from '../../html/transfer.html';
import { DecoratedTransferError, NotFoundError } from '../../errors';

export default class TransferPdfService extends PdfService<Transfer, ITransferPdf> {

  render = createTransferPdf;

  async getParameters(entity: Transfer): Promise<ITransferPdf> {
    const transfer = await this.manager.findOne(Transfer, {
      where: { id: entity.id },
      relations: {
        from: true,
        to: true,
        invoice: true,
        deposit: true,
        payoutRequest: true,
        fine: true,
        writeOff: true,
        waivedFines: true,
        inactiveAdministrativeCost: true,
      },
    });

    if (!transfer) {
      throw new NotFoundError('Transfer not found');
    }

    if (transfer.reversesId != null) {
      throw new DecoratedTransferError(transfer.id, `Transfer ${transfer.id} reverses another transfer and has no document.`);
    }

    // Transfers of an invoice, deposit, payout request, fine, write-off, waived fine or
    // inactive administrative cost are rejected here. Seller payout, credit invoice,
    // terminal payment and payment request transfers deliberately still get the generic receipt.
    if (transfer.invoice || transfer.deposit || transfer.payoutRequest || transfer.fine
        || transfer.writeOff || transfer.waivedFines || transfer.inactiveAdministrativeCost) {
      throw new DecoratedTransferError(transfer.id);
    }

    return {
      transferId: transfer.id.toString(),
      fromUserFirstName: transfer.from?.firstName || 'N/A',
      fromUserLastName: transfer.from?.lastName || '',
      fromAccount: transfer.from?.id.toString() || 'N/A',
      toUserFirstName: transfer.to?.firstName || 'N/A',
      toUserLastName: transfer.to?.lastName || '',
      toAccount: transfer.to?.id.toString() || 'N/A',
      date: transfer.createdAt.toLocaleDateString('nl-NL'),
      description: transfer.description || '',
      amount: transfer.amountInclVat.toFormat(),
    };
  }
}
