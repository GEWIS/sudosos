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
 * @module authentication
 */

import {
  Column, Entity, Index, JoinColumn, ManyToOne, PrimaryColumn,
} from 'typeorm';
import { randomUUID } from 'node:crypto';
import BaseEntityWithoutId from '../base-entity-without-id';
import User from '../user/user';
import PointOfSale from '../point-of-sale/point-of-sale';

export enum TillPairingSessionStatus {
  PENDING = 'PENDING',
  APPROVED = 'APPROVED',
  EXPIRED = 'EXPIRED',
  CLOSED = 'CLOSED',
}

export const TILL_PAIRING_SESSION_TTL_MS = 10 * 60 * 1000;
export const TILL_PAIRING_MAX_FAILED_ATTEMPTS = 5;

/**
 * A till that has no token yet asks to be paired. The session carries a short code for the person
 * approving it and a device secret for the till to collect its token later. Only the hash of the
 * device secret is stored.
 *
 * @typedef {BaseEntityWithoutId} TillPairingSession
 * @property {string} sessionId.required - Unique session identifier (UUID)
 * @property {string} code - The six-character code shown on the till, freed once reused
 * @property {integer} failedAttempts.required - Number of wrong codes entered for this session
 * @property {string} expiresAt.required - When the session expires
 * @property {string} approvedAt - When the pairing was approved
 * @property {string} closedAt - When the session was closed
 * @property {PointOfSale.model} pointOfSale - The point of sale that was paired
 * @property {User.model} approvedBy - The user who approved the pairing
 *
 * @promote
 */
@Entity()
export default class TillPairingSession extends BaseEntityWithoutId {
  @PrimaryColumn({
    type: 'varchar',
    length: 36,
  })
  public sessionId: string;

  @Column({
    type: 'varchar',
    length: 64,
  })
  public deviceSecretHash: string;

  @Column({
    type: 'varchar',
    length: 6,
    nullable: true,
    unique: true,
  })
  public code: string | null;

  @Column({
    type: 'int',
    default: 0,
  })
  public failedAttempts: number;

  @Index()
  @Column({
    type: 'datetime',
  })
  public expiresAt: Date;

  @Column({
    type: 'datetime',
    nullable: true,
  })
  public approvedAt: Date | null;

  @Column({
    type: 'datetime',
    nullable: true,
  })
  public closedAt: Date | null;

  @Index()
  @Column({
    nullable: true,
  })
  public pointOfSaleId: number | null;

  @ManyToOne(() => PointOfSale, { nullable: true })
  @JoinColumn({ name: 'pointOfSaleId' })
  public pointOfSale: PointOfSale | null;

  @Index()
  @Column({
    nullable: true,
  })
  public approvedById: number | null;

  @ManyToOne(() => User, { nullable: true })
  @JoinColumn({ name: 'approvedById' })
  public approvedBy: User | null;

  public get status(): TillPairingSessionStatus {
    if (this.closedAt !== null || this.failedAttempts >= TILL_PAIRING_MAX_FAILED_ATTEMPTS) {
      return TillPairingSessionStatus.CLOSED;
    }
    if (this.expiresAt.getTime() <= Date.now()) {
      return TillPairingSessionStatus.EXPIRED;
    }
    if (this.approvedAt !== null) {
      return TillPairingSessionStatus.APPROVED;
    }
    return TillPairingSessionStatus.PENDING;
  }

  constructor() {
    super();
    this.sessionId = randomUUID();
    this.code = null;
    this.failedAttempts = 0;
    this.expiresAt = new Date(Date.now() + TILL_PAIRING_SESSION_TTL_MS);
    this.approvedAt = null;
    this.closedAt = null;
    this.pointOfSaleId = null;
    this.pointOfSale = null;
    this.approvedById = null;
    this.approvedBy = null;
  }
}
