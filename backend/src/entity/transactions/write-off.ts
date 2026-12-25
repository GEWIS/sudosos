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
 * A `write-off` zeroes an unrecoverable negative {@link balance!Balance | Balance} and
 * closes the account it belongs to. Treasurers use it for users who have left the
 * association without settling up: rather than letting a stale debt sit on the books, the
 * write-off cancels it out in one credit transfer and the account is closed.
 *
 * ### Lifecycle
 * `POST /write-offs` is the only way to create one.
 * {@link WriteOffService.createWriteOffAndCloseUser | createWriteOffAndCloseUser} refuses
 * the caller's own account, any account that is not a member or local user, and a user with
 * a non-negative balance. Only then does it cancel the user's unpaid Stripe deposits, and:
 *
 * - A {@link WriteOff} is saved with `amount = -balance` (always positive) and `to`
 *   pointing at the doomed account.
 * - A credit {@link transfers!Transfer | Transfer} is created with `from = null` and
 *   `to = user`, tagged with the server's high {@link catalogue/vat!VatGroup | VatGroup} so
 *   the consumed goods stay accounted for at the higher rate.
 * - {@link users!User | UserService.closeUser} marks the account closed and deleted, and
 *   its NFC card is removed.
 *
 * There is no `DELETE /write-offs/{id}`. A write-off is final; reversing one requires a
 * manual transfer. An administrator can reopen the account, for example when the user returns to
 * the association. The write-off then stays, so the debt does not come back. See {@link users}.
 *
 * ### VAT on the credit transfer
 * The write-off's credit transfer is tagged with the server's high
 * {@link catalogue/vat!VatGroup | VatGroup}. The products the user consumed had VAT
 * charged at sale time, and the write-off cancels payment for those products, so the
 * VAT side of the books has to be accounted for too.
 *
 * ### Listing and PDFs
 * `GET /write-offs` and `GET /write-offs/{id}` page through past write-offs for treasurer
 * reconciliation. `GET /write-offs/{id}/pdf/download` answers the receipt from
 * `WriteOffPdfService`. The PDF is stored once. A write-off without a transfer has no PDF.
 *
 * @module write-offs
 * @mergeTarget
 */

import {
  Column, Entity, JoinColumn, ManyToOne, OneToMany, OneToOne,
} from 'typeorm';
import { Dinero } from 'dinero.js';
import BaseEntity from '../base-entity';
import User from '../user/user';
import DineroTransformer from '../transformer/dinero-transformer';
import Transfer from '../transactions/transfer';
import WriteOffPdf from '../file/write-off-pdf';

@Entity()
export default class WriteOff extends BaseEntity {
  @ManyToOne(() => User, { nullable: false, eager: true })
  @JoinColumn()
  public to: User;

  /**
   * The credit that cancels the debt. `null` when an old write-off failed halfway and its credit
   * could not be found, so the debt may still be open.
   */
  @OneToOne(() => Transfer, { nullable: true })
  @JoinColumn()
  public transfer?: Transfer | null;

  @Column({
    type: 'integer',
    transformer: DineroTransformer.Instance,
  })
  public amount: Dinero;

  /** Every stored version of the PDF. */
  @OneToMany(() => WriteOffPdf, (pdf) => pdf.writeOff)
  public pdfs?: WriteOffPdf[];
  
}
