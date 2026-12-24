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
 * Remembers which purchase an `Idempotency-Key` created, scoped to the point of sale the order
 * was placed at. A repeated `POST /transactions` with the same key and order returns that sale;
 * the same key for another order is refused.
 *
 * ### Why a separate table
 * A column on `transaction` would be inherited by `TmpTransaction`, which is not a purchase that
 * can be replayed. Keeping the key apart also preserves it when the sale is deleted: the
 * transaction link is cleared but the key still refuses to record another sale.
 *
 * ### Matching an order
 * The request is compared by a SHA-256 fingerprint of its order-defining fields, not by the
 * stored sale, because a sale can be corrected after it was created. The key is stored as a
 * SHA-256 digest too.
 *
 * @module transactions
 */

import {
  Column, Entity, Index, JoinColumn, ManyToOne,
} from 'typeorm';
import BaseEntity from '../base-entity';
import PointOfSale from '../point-of-sale/point-of-sale';
import Transaction from './transaction';

@Entity()
@Index(
  'IDX_transaction_idempotency_key_idempotencyKey_pointOfSaleId',
  ['idempotencyKey', 'pointOfSaleId'],
  { unique: true },
)
export default class TransactionIdempotencyKey extends BaseEntity {
  @Column({ type: 'integer', nullable: false })
  public pointOfSaleId: number;

  @ManyToOne(() => PointOfSale, { nullable: false })
  @JoinColumn({ name: 'pointOfSaleId' })
  public pointOfSale: PointOfSale;

  /** Hex SHA-256 digest of the `Idempotency-Key` header. */
  @Column({ type: 'varchar', length: 255, nullable: false })
  public idempotencyKey: string;

  /** Hex SHA-256 digest of the canonical purchase request. */
  @Column({ type: 'varchar', length: 64, nullable: false })
  public requestFingerprint: string;

  /**
   * The sale this key created, or `null` once that sale has been deleted. The foreign key uses
   * `ON DELETE SET NULL` so deleting the sale cannot erase the key's refusal.
   */
  @Column({ type: 'integer', nullable: true })
  public transactionId: number | null;

  @ManyToOne(() => Transaction, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'transactionId' })
  public transaction: Transaction | null;
}
