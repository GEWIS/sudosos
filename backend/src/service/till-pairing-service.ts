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

import { createHash, randomBytes, randomInt, timingSafeEqual } from 'node:crypto';
import { QueryFailedError } from 'typeorm';
import WithManager, { runInSerialTransaction, runInTransaction } from '../database/with-manager';
import TillPairingSession, {
  TILL_PAIRING_MAX_FAILED_ATTEMPTS,
  TILL_PAIRING_SESSION_TTL_MS,
  TillPairingSessionStatus,
} from '../entity/authenticator/till-pairing-session';
import PointOfSale from '../entity/point-of-sale/point-of-sale';
import User from '../entity/user/user';
import AuditService from './audit-service';
import PointOfSaleService from './point-of-sale-service';
import { AuditAction, AuditEntityType } from '../entity/audit/audit-log-entry';
import Config from '../config';
import { lockRows } from '../helpers/lock-users';
import { InvariantViolationError } from '../errors';
import {
  TillPairingPendingResponse,
  TillPairingSessionResponse,
} from '../controller/response/till-pairing-response';

const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
const CODE_LENGTH = 6;
const MAX_CODE_ATTEMPTS = 10;
const COLLECT_TTL_MS = 10 * 60 * 1000;
const RETENTION_MS = 24 * 60 * 60 * 1000;

export interface CreatedTillPairingSession {
  session: TillPairingSession;
  deviceSecret: string;
}

export interface TillPairingConfirmParams {
  code: string;
  pointOfSaleId: number;
  sessionId?: string;
}

export type TillPairingConfirmResult =
  | { status: 'APPROVED' }
  | { status: 'INVALID_CODE' }
  | { status: 'POS_NOT_FOUND' }
  | { status: 'SESSION_NOT_FOUND' }
  | { status: 'SESSION_ALREADY_APPROVED' }
  | { status: 'SESSION_EXPIRED' }
  | { status: 'SESSION_CLOSED' };

export type TillPairingClaimResult =
  | { status: 'PENDING'; expiresAt: Date }
  | { status: 'APPROVED'; pointOfSale: PointOfSale; posTokenVersion: number }
  | { status: 'SESSION_NOT_FOUND' }
  | { status: 'INVALID_DEVICE_SECRET' }
  | { status: 'SESSION_EXPIRED' }
  | { status: 'SESSION_CLOSED' };

/**
 * Creates and verifies till pairing sessions: a till without a token starts a session, an
 * authorised user approves it with the code shown on the till, and the till collects its
 * point-of-sale token with its device secret.
 */
export default class TillPairingService extends WithManager {
  public static asTillPairingSessionResponse(
    created: CreatedTillPairingSession,
  ): TillPairingSessionResponse {
    const { session, deviceSecret } = created;
    const config = Config.get();
    return {
      sessionId: session.sessionId,
      deviceSecret,
      code: session.code,
      pairUrl: `${config.app.frontendUrl}/pair?session=${session.sessionId}`,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  public static asPendingClaimResponse(session: { expiresAt: Date }): TillPairingPendingResponse {
    return {
      status: TillPairingSessionStatus.PENDING,
      expiresAt: session.expiresAt.toISOString(),
    };
  }

  private static normalizeCode(code: string): string {
    return code.replace(/[\s-]+/g, '').toUpperCase();
  }

  private static hashSecret(secret: string): string {
    return createHash('sha256').update(secret).digest('hex');
  }

  private static secretMatches(secret: string, hash: string): boolean {
    const actual = Buffer.from(TillPairingService.hashSecret(secret), 'utf8');
    const expected = Buffer.from(hash, 'utf8');
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  }

  private static codeMatches(actual: string, expected: string | null): boolean {
    if (expected === null) return false;
    const actualBuffer = Buffer.from(actual, 'utf8');
    const expectedBuffer = Buffer.from(expected, 'utf8');
    return actualBuffer.length === expectedBuffer.length
      && timingSafeEqual(actualBuffer, expectedBuffer);
  }

  private static isOpen(session: TillPairingSession): boolean {
    const { status } = session;
    return status === TillPairingSessionStatus.PENDING
      || status === TillPairingSessionStatus.APPROVED;
  }

  private static isUniqueViolation(error: unknown): boolean {
    if (!(error instanceof QueryFailedError)) return false;
    const { driverError } = error;
    return typeof driverError === 'object' && driverError !== null && 'code' in driverError
      && (driverError.code === 'ER_DUP_ENTRY' || driverError.code === 'SQLITE_CONSTRAINT_UNIQUE');
  }

  private static refusalFor(session: TillPairingSession): TillPairingConfirmResult {
    switch (session.status) {
      case TillPairingSessionStatus.APPROVED:
        return { status: 'SESSION_ALREADY_APPROVED' };
      case TillPairingSessionStatus.EXPIRED:
        return { status: 'SESSION_EXPIRED' };
      case TillPairingSessionStatus.CLOSED:
        return { status: 'SESSION_CLOSED' };
      case TillPairingSessionStatus.PENDING:
        return { status: 'INVALID_CODE' };
    }
  }

  protected generateCode(): string {
    let code = '';
    for (let i = 0; i < CODE_LENGTH; i += 1) {
      code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)];
    }
    return code;
  }

  private async tryCreate(
    code: string,
    deviceSecret: string,
  ): Promise<CreatedTillPairingSession | undefined> {
    try {
      return await runInSerialTransaction(
        this.manager,
        async (m): Promise<CreatedTillPairingSession | undefined> => {
          const existing = await m.findOne(TillPairingSession, { where: { code } });
          if (existing) {
            if (TillPairingService.isOpen(existing)) return undefined;
            await m.createQueryBuilder()
              .update(TillPairingSession)
              .set({ code: null })
              .where('sessionId = :sessionId', { sessionId: existing.sessionId })
              .andWhere('code = :code', { code })
              .execute();
          }

          const session = m.create(TillPairingSession);
          session.code = code;
          session.deviceSecretHash = TillPairingService.hashSecret(deviceSecret);
          session.expiresAt = new Date(Date.now() + TILL_PAIRING_SESSION_TTL_MS);
          const saved = await m.save(TillPairingSession, session);
          return { session: saved, deviceSecret };
        },
      );
    } catch (error) {
      if (TillPairingService.isUniqueViolation(error)) return undefined;
      throw error;
    }
  }

  /**
   * Creates a pending pairing session with a unique code and a fresh device secret.
   * @throws InvariantViolationError when no unique code could be allocated within the retry bound.
   */
  public async create(): Promise<CreatedTillPairingSession> {
    const cutoff = new Date(Date.now() - RETENTION_MS);
    await this.manager.createQueryBuilder()
      .delete()
      .from(TillPairingSession)
      .where('expiresAt < :cutoff', { cutoff })
      .execute();

    for (let attempt = 0; attempt < MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = this.generateCode();
      const deviceSecret = randomBytes(32).toString('hex');
      const created = await this.tryCreate(code, deviceSecret);
      if (created) return created;
    }
    throw new InvariantViolationError('Could not allocate a unique till pairing code.');
  }

  /**
   * Approves a pending session with the code shown on the till. A wrong code is counted, and the
   * fifth closes the session. Refusals are returned instead of thrown, so that the count commits.
   */
  public async confirm(
    params: TillPairingConfirmParams,
    user: User,
  ): Promise<TillPairingConfirmResult> {
    const code = TillPairingService.normalizeCode(params.code);
    return runInSerialTransaction<TillPairingConfirmResult>(this.manager, async (m) => {
      // Both locks come before any other read, so parallel confirmations take turns and an
      // unpair or delete of the point of sale cannot miss a session that is approved meanwhile.
      await lockRows(m, PointOfSale, [params.pointOfSaleId]);
      const session = await m.findOne(TillPairingSession, {
        where: params.sessionId ? { sessionId: params.sessionId } : { code },
        ...(Config.get().database.isSqlite ? {} : { lock: { mode: 'pessimistic_write' as const } }),
      });
      const pointOfSale = await m.findOne(PointOfSale, { where: { id: params.pointOfSaleId } });
      if (!pointOfSale) return { status: 'POS_NOT_FOUND' };
      if (!session) return { status: params.sessionId ? 'SESSION_NOT_FOUND' : 'INVALID_CODE' };
      if (session.status !== TillPairingSessionStatus.PENDING) return TillPairingService.refusalFor(session);

      if (!TillPairingService.codeMatches(code, session.code)) {
        session.failedAttempts += 1;
        const closedAt = session.failedAttempts >= TILL_PAIRING_MAX_FAILED_ATTEMPTS ? new Date() : null;
        if (closedAt !== null) {
          session.closedAt = closedAt;
        }
        await m.update(TillPairingSession, session.sessionId, {
          failedAttempts: session.failedAttempts,
          ...(closedAt !== null ? { closedAt } : {}),
        });
        return TillPairingService.refusalFor(session);
      }

      const now = new Date();
      await m.update(TillPairingSession, session.sessionId, {
        pointOfSaleId: pointOfSale.id,
        approvedById: user.id,
        approvedAt: now,
        expiresAt: new Date(now.getTime() + COLLECT_TTL_MS),
      });
      await new AuditService(m).log(user, {
        action: AuditAction.POINT_OF_SALE_PAIR,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: pointOfSale.id,
        changes: { method: 'pairing_code' },
      });
      return { status: 'APPROVED' };
    });
  }

  /**
   * Returns the current state of a session to the till that holds its device secret. The secret
   * is checked before any state is revealed, so a wrong secret cannot probe a session.
   * @param sessionId - The session the till started.
   * @param deviceSecret - The secret returned when the session was created.
   */
  public async claim(sessionId: string, deviceSecret: string): Promise<TillPairingClaimResult> {
    return runInTransaction<TillPairingClaimResult>(
      this.manager,
      async (m): Promise<TillPairingClaimResult> => {
        const session = await m.findOne(TillPairingSession, { where: { sessionId } });
        if (!session) return { status: 'SESSION_NOT_FOUND' };
        if (!TillPairingService.secretMatches(deviceSecret, session.deviceSecretHash)) {
          return { status: 'INVALID_DEVICE_SECRET' };
        }

        switch (session.status) {
          case TillPairingSessionStatus.CLOSED:
            return { status: 'SESSION_CLOSED' };
          case TillPairingSessionStatus.EXPIRED:
            return { status: 'SESSION_EXPIRED' };
          case TillPairingSessionStatus.PENDING:
            return { status: 'PENDING', expiresAt: session.expiresAt };
          case TillPairingSessionStatus.APPROVED:
            break;
        }

        if (session.pointOfSaleId === null) {
          throw new InvariantViolationError('Approved till pairing session has no point of sale.');
        }
        const pointOfSale = await m.findOne(PointOfSale, {
          where: { id: session.pointOfSaleId },
          relations: { user: { pointOfSale: true } },
        });
        if (!pointOfSale) return { status: 'SESSION_CLOSED' };
        const posTokenVersion = await new PointOfSaleService(m)
          .getTokenVersion(undefined, pointOfSale.user) ?? 0;
        return { status: 'APPROVED', pointOfSale, posTokenVersion };
      },
    );
  }

  /**
   * Closes approved sessions of a point of sale that have not expired yet, so they can no longer
   * hand out its token.
   * @param pointOfSaleId - The point of sale whose approved sessions are closed.
   */
  public async closeSessions(pointOfSaleId: number): Promise<void> {
    const now = new Date();
    await this.manager.createQueryBuilder()
      .update(TillPairingSession)
      .set({ closedAt: now })
      .where('pointOfSaleId = :pointOfSaleId', { pointOfSaleId })
      .andWhere('approvedAt IS NOT NULL')
      .andWhere('closedAt IS NULL')
      .andWhere('expiresAt > :now', { now })
      .execute();
  }
}
