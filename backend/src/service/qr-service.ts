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
 * @module internal/services
 * @promote
 */

import WithManager from '../database/with-manager';
import QRAuthenticator, { QRAuthenticatorStatus } from '../entity/authenticator/qr-authenticator';
import User from '../entity/user/user';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../entity/point-of-sale/point-of-sale-revision';
import { QRCodeResponse, QRPendingResponse } from '../controller/response/authentication-qr-response';
import Config from '../config';

/**
 * How long after the confirmation a point of sale may claim the sign-in. It can repeat the
 * claim in this time, so a lost response does not lose the sign-in.
 */
const CLAIM_WINDOW_MS = 60 * 1000;

export type QRClaimResult =
  | { status: 'PENDING' | 'CONFIRMED', qr: QRAuthenticator }
  | { status: 'SESSION_NOT_FOUND' | 'SESSION_OWNER_MISMATCH' | 'SESSION_NOT_PENDING' | 'SESSION_EXPIRED' };

export default class QRService extends WithManager {
  public static asQRCodeResponse(qr: QRAuthenticator): QRCodeResponse {
    const config = Config.get();
    return {
      sessionId: qr.sessionId,
      qrCodeUrl: `${config.app.frontendUrl}/auth/qr/confirm?sessionId=${qr.sessionId}`,
      expiresAt: qr.expiresAt.toISOString(),
    };
  }

  public static asQRPendingResponse(qr: QRAuthenticator): QRPendingResponse {
    return {
      status: QRAuthenticatorStatus.PENDING,
      expiresAt: qr.expiresAt.toISOString(),
    };
  }

  /**
   * Fetches a QR authenticator by session ID, with the point of sale that requested it
   * and that point of sale's user.
   * @returns The found QR authenticator, or undefined if it does not
   * exist or its point of sale has been deleted.
   */
  async get(sessionId: string): Promise<QRAuthenticator | undefined> {
    const qr = await this.manager.findOne<QRAuthenticator>(QRAuthenticator, {
      where: { sessionId },
      relations: { pointOfSale: { user: true } },
    });
    // Soft-deleted points of sale are not joined.
    return qr?.pointOfSale ? qr : undefined;
  }

  /**
   * Returns the point of sale that the given user is the point-of-sale user of.
   * @returns The point of sale, or undefined if the user is not a
   * point-of-sale user or the point of sale is deleted.
   */
  async getPointOfSaleOfUser(userId: number): Promise<PointOfSale | undefined> {
    const pointOfSale = await this.manager.findOne(PointOfSale, {
      where: { user: { id: userId } },
      relations: { user: true },
    });
    return pointOfSale ?? undefined;
  }

  /**
   * Returns the current name of the point of sale that requested the session.
   * @param qr - The QR authenticator, with its point of sale loaded.
   * @returns The name of the current revision of the point of sale.
   */
  async getPointOfSaleName(qr: QRAuthenticator): Promise<string> {
    const revision = await this.manager.findOne(PointOfSaleRevision, {
      where: { pointOfSale: { id: qr.pointOfSale.id }, revision: qr.pointOfSale.currentRevision },
    });
    return revision?.name ?? '';
  }

  /**
   * Creates and saves a new QR authenticator for the given point of sale.
   * @param pointOfSale - The point of sale that requests the session.
   * @returns The created QR authenticator.
   */
  async create(pointOfSale: PointOfSale): Promise<QRAuthenticator> {
    const qr = this.manager.create(QRAuthenticator);
    qr.pointOfSale = pointOfSale;
    await this.manager.save(QRAuthenticator, qr);
    return qr;
  }

  /**
   * Confirms a QR authenticator for a given user. The session is claimed with a single
   * conditional update, so concurrent confirmations cannot both succeed.
   * @param qr - The QR authenticator to confirm.
   * @param user - The user to associate with the authenticator.
   * @returns Whether this call confirmed the session. False if the session
   * was already confirmed, cancelled, or expired.
   */
  async confirm(qr: QRAuthenticator, user: User): Promise<boolean> {
    if (qr.status !== QRAuthenticatorStatus.PENDING) return false;

    const now = new Date();
    const result = await this.manager.createQueryBuilder()
      .update(QRAuthenticator)
      .set({ user: { id: user.id }, confirmedAt: now })
      .where('sessionId = :sessionId', { sessionId: qr.sessionId })
      .andWhere('confirmedAt IS NULL')
      .andWhere('cancelled = :cancelled', { cancelled: false })
      .andWhere('expiresAt > :now', { now })
      .execute();
    if (result.affected !== 1) return false;

    qr.user = user;
    qr.confirmedAt = now;
    return true;
  }

  /**
   * Decides whether a point of sale may collect the sign-in of a session.
   * @param sessionId - The session to claim.
   * @param pointOfSale - The point of sale that claims it.
   * @returns The session while it is pending or can be claimed, or the reason it cannot be.
   */
  async claim(sessionId: string, pointOfSale: PointOfSale): Promise<QRClaimResult> {
    const qr = await this.get(sessionId);
    if (!qr) return { status: 'SESSION_NOT_FOUND' };
    if (qr.pointOfSale.id !== pointOfSale.id) return { status: 'SESSION_OWNER_MISMATCH' };
    // Checked before `status`, which stays CONFIRMED when the session is cancelled afterwards.
    if (qr.cancelled) return { status: 'SESSION_NOT_PENDING' };
    if (qr.confirmedAt !== null) {
      return Date.now() - qr.confirmedAt.getTime() > CLAIM_WINDOW_MS
        ? { status: 'SESSION_EXPIRED' }
        : { status: 'CONFIRMED', qr };
    }
    return qr.status === QRAuthenticatorStatus.EXPIRED
      ? { status: 'SESSION_EXPIRED' }
      : { status: 'PENDING', qr };
  }

  async cancel(qr: QRAuthenticator): Promise<void> {
    qr.cancelled = true;
    await this.manager.save(QRAuthenticator, qr);
  }

  /**
   * Cancels all sessions of a point of sale that can still give it a token: pending ones, and
   * confirmed ones that can still be claimed. `confirm` only updates a session that is not
   * `cancelled`, so a confirmation that already loaded its session can no longer succeed.
   * @param pointOfSaleId - The point of sale whose sessions are cancelled.
   */
  async cancelOpenSessions(pointOfSaleId: number): Promise<void> {
    const now = new Date();
    await this.manager.createQueryBuilder()
      .update(QRAuthenticator)
      .set({ cancelled: true })
      .where('pointOfSaleId = :pointOfSaleId', { pointOfSaleId })
      .andWhere('cancelled = :cancelled', { cancelled: false })
      .andWhere('((confirmedAt IS NULL AND expiresAt > :now) OR confirmedAt >= :claimableSince)', {
        now, claimableSince: new Date(now.getTime() - CLAIM_WINDOW_MS),
      })
      .execute();
  }
}
