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
  Column, Entity, JoinColumn, ManyToOne, PrimaryColumn,
} from 'typeorm';
import { v4 as uuidv4 } from 'uuid';
import BaseEntityWithoutId from '../base-entity-without-id';
import User from '../user/user';
import PointOfSale from '../point-of-sale/point-of-sale';
import { QRCodeResponse } from '../../controller/response/authentication-qr-response';
import Config from '../../config';

export enum QRAuthenticatorStatus {
  PENDING = 'PENDING',
  CONFIRMED = 'CONFIRMED',
  EXPIRED = 'EXPIRED',
  CANCELLED = 'CANCELLED',
}

/**
 * The QR Authenticator lets a member sign in at a point of sale by scanning a QR code
 * with a phone on which they are already signed in to the wallet.
 *
 * ## QR Authentication Flow
 * 1. **Point of sale** (signed in with its own `POINT_OF_SALE` token) requests a session via
 *    `/authentication/qr/generate`. The session is bound to that point of sale.
 * 2. **Point of sale** subscribes to `subscribe-qr-session` on the WebSocket with the same token
 *    and shows the QR code.
 * 3. **User** scans the QR code; the wallet opens the confirmation URL with the session ID.
 * 4. **Wallet** shows which point of sale is asking (`/authentication/qr/{sessionId}/status`).
 * 5. **User** confirms via `/authentication/qr/{sessionId}/confirm`.
 * 6. **System** claims the session once and sends a lesser token, scoped to that point of sale,
 *    to the point of sale's socket only.
 *
 * ## Session States
 * - **PENDING**: Session is waiting for user confirmation
 * - **CONFIRMED**: Session has been confirmed by an authenticated user
 * - **EXPIRED**: Session has exceeded its expiration time
 * - **CANCELLED**: Session was explicitly cancelled
 *
 * ## Security Properties
 * - Only a point of sale can create, cancel, or receive the result of a session.
 * - The confirming user sees the point of sale's name before confirming.
 * - A session can be confirmed at most once.
 * - The resulting token is a lesser token (`posId` set), the same scope as PIN/NFC/EAN login.
 * - Sessions expire after a configurable time (default: 5 minutes).
 *
 *
 * @typedef {BaseEntityWithoutId} QRAuthenticator
 * @property {string} sessionId.required - Unique session identifier (UUID)
 * @property {User.model} user - The user that confirmed the session (null if pending)
 * @property {PointOfSale.model} pointOfSale.required - The point of sale that requested the session
 * @property {boolean} cancelled.required - Whether the session was cancelled
 * @property {string} expiresAt.required - When the session expires
 * @property {string} createdAt.required - When the session was created
 * @property {string} confirmedAt - When the session was confirmed
 *
 * @promote
 */
@Entity()
export default class QRAuthenticator extends BaseEntityWithoutId {
  @PrimaryColumn({
    type: 'varchar',
    length: 36,
  })
  public sessionId: string;

  @ManyToOne(() => User, { nullable: true, eager: true })
  @JoinColumn({ name: 'userId' })
  public user: User | null;

  @ManyToOne(() => PointOfSale, { nullable: false })
  @JoinColumn({ name: 'pointOfSaleId' })
  public pointOfSale: PointOfSale;

  @Column({
    default: false,
    nullable: false,
  })
  public cancelled: boolean;

  @Column({
    type: 'datetime',
  })
  public expiresAt: Date;

  @Column({
    type: 'datetime',
    nullable: true,
  })
  public confirmedAt: Date | null;

  public get status(): QRAuthenticatorStatus {
    if (this.confirmedAt !== null) {
      return QRAuthenticatorStatus.CONFIRMED;
    }
    if (this.cancelled) {
      return QRAuthenticatorStatus.CANCELLED;
    }
    if (this.expiresAt < new Date()) {
      return QRAuthenticatorStatus.EXPIRED;
    }
    return QRAuthenticatorStatus.PENDING;
  }

  response(): QRCodeResponse {
    const config = Config.get();
    return {
      sessionId: this.sessionId,
      qrCodeUrl: `${config.app.frontendUrl}/auth/qr/confirm?sessionId=${this.sessionId}`,
      expiresAt: this.expiresAt.toISOString(),
    };
  }
  
  constructor() {
    super();
    this.sessionId = uuidv4();
    this.user = null;
    this.cancelled = false;
    this.expiresAt = new Date(Date.now() + Config.get().auth.qrAuthenticatorExpiresInMs);
    this.confirmedAt = null;
  }
}
