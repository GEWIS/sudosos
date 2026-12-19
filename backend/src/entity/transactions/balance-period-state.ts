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
 * @module balance
 */

import {
  BaseEntity, Column, Entity, PrimaryColumn,
} from 'typeorm';

/** The single row (`id = 1`) that says which ledger events `balance_period` holds. */
@Entity()
export default class BalancePeriodState extends BaseEntity {
  @PrimaryColumn({ type: 'integer' })
  public id: number;

  /** Every day before this `YYYY-MM-DD HH:MM:SS` boundary is closed. */
  @Column({ type: 'varchar', length: 19 })
  public closedUntil: string;

  /** Highest `sub_transaction_row` id that has been summed. */
  @Column({ type: 'integer' })
  public builtRowId: number;

  /** Highest `transfer` id that has been summed. */
  @Column({ type: 'integer' })
  public builtTransferId: number;
}
