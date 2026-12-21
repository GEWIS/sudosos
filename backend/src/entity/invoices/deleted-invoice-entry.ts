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
 * @module invoicing
 */

import {
  Column, Entity, ManyToOne,
} from 'typeorm';
import BaseEntity from '../base-entity';
// eslint-disable-next-line import/no-cycle
import Invoice from './invoice';
import ProductRevision from '../product/product-revision';

/**
 * A copy of one entry of an {@link Invoice} at the moment it was deleted.
 *
 * Deleting an invoice unlinks its {@link transactions/sub-transactions!SubTransactionRow | SubTransactionRows},
 * so they can be invoiced, corrected or deleted again. The copy keeps what the invoice billed
 * after its rows change. Prices and VAT come from the product revision, which never changes.
 */
@Entity()
export default class DeletedInvoiceEntry extends BaseEntity {
  @ManyToOne(() => Invoice, (invoice) => invoice.deletedEntries, { nullable: false, onDelete: 'CASCADE' })
  public invoice: Invoice;

  @ManyToOne(() => ProductRevision, { nullable: false })
  public product: ProductRevision;

  @Column({ type: 'integer' })
  public amount: number;

  /**
   * The id of the row this entry was copied from. Not a foreign key: the row may be deleted
   * since, but the id still orders the entries on the invoice PDF.
   */
  @Column({ type: 'integer' })
  public subTransactionRowId: number;

  /**
   * The transaction the copied row belonged to, so the entry stays traceable after
   * the row is deleted. Null for legacy entries whose row has disappeared.
   */
  @Column({ type: 'integer', nullable: true })
  public transactionId?: number | null;
}
