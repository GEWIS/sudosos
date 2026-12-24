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
 * A short-lived lease on a Stripe Terminal reader, so only one start at a time
 * checks the reader and sends it a payment intent. The row is keyed by the
 * Stripe reader ID and expires on its own when a server process dies mid-start.
 *
 * @module stripe/terminal-payment
 */

import { Column, Entity, Index, PrimaryColumn } from 'typeorm';
import BaseEntityWithoutId from '../../base-entity-without-id';

@Entity()
export default class TerminalReaderClaim extends BaseEntityWithoutId {
  @PrimaryColumn({
    type: 'varchar',
    length: 255,
  })
  public stripeTerminalId: string;

  @Column({
    type: 'varchar',
    length: 36,
    unique: true,
  })
  public token: string;

  @Index()
  @Column({
    type: 'datetime',
  })
  public expiresAt: Date;
}
