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

import { expect } from 'chai';
import { DataSource } from 'typeorm';
import QRService from '../../../src/service/qr-service';
import QRAuthenticator, { QRAuthenticatorStatus } from '../../../src/entity/authenticator/qr-authenticator';
import User from '../../../src/entity/user/user';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { PointOfSaleSeeder, QRAuthenticatorSeeder, UserSeeder } from '../../seed';

describe('QRService', (): void => {
  let ctx: {
    connection: DataSource,
    users: User[],
    pointsOfSale: PointOfSale[],
    qrAuthenticators: QRAuthenticator[],
  };

  async function newPendingSession(pointOfSale = ctx.pointsOfSale[0]): Promise<QRAuthenticator> {
    return new QRService().create(pointOfSale);
  }

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { pointsOfSale } = await new PointOfSaleSeeder().seed(users);
    const qrAuthenticators = await new QRAuthenticatorSeeder().seed(pointsOfSale, users);

    ctx = {
      connection,
      users,
      pointsOfSale,
      qrAuthenticators,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('get', () => {
    it('should return a pending QR authenticator with its point of sale and that point of sale\'s user', async () => {
      const validQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      expect(validQr).to.not.be.undefined;

      const result = await new QRService().get(validQr.sessionId);

      expect(result).to.not.be.undefined;
      expect(result.sessionId).to.equal(validQr.sessionId);
      expect(result.status).to.equal(QRAuthenticatorStatus.PENDING);
      expect(result.user).to.be.null;
      expect(result.confirmedAt).to.be.null;
      expect(result.pointOfSale.id).to.equal(validQr.pointOfSale.id);

      const pointOfSale = await PointOfSale.findOne({ where: { id: validQr.pointOfSale.id }, relations: { user: true } });
      expect(result.pointOfSale.user.id).to.equal(pointOfSale.user.id);
    });

    it('should return a confirmed QR authenticator with user', async () => {
      const confirmedQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.CONFIRMED);
      expect(confirmedQr).to.not.be.undefined;

      const result = await new QRService().get(confirmedQr.sessionId);

      expect(result).to.not.be.undefined;
      expect(result.status).to.equal(QRAuthenticatorStatus.CONFIRMED);
      expect(result.user).to.not.be.null;
      expect(result.confirmedAt).to.not.be.null;
    });

    it('should return undefined for non-existent session ID', async () => {
      const result = await new QRService().get('non-existent-session-id');
      expect(result).to.be.undefined;
    });

    it('should return EXPIRED status for expired pending QR authenticators', async () => {
      const expiredQr = new QRAuthenticator();
      expiredQr.pointOfSale = ctx.pointsOfSale[0];
      expiredQr.expiresAt = new Date(Date.now() - 1000);
      await QRAuthenticator.save(expiredQr);

      const result = await new QRService().get(expiredQr.sessionId);
      expect(result).to.not.be.undefined;
      expect(result.status).to.equal(QRAuthenticatorStatus.EXPIRED);
    });
  });

  describe('get with a deleted point of sale', () => {
    it('should return undefined for a session whose point of sale was deleted', async () => {
      const pointOfSale = ctx.pointsOfSale.find((p) => p.deletedAt);
      expect(pointOfSale).to.not.be.undefined;
      const qr = new QRAuthenticator();
      qr.pointOfSale = pointOfSale;
      await QRAuthenticator.save(qr);

      const result = await new QRService().get(qr.sessionId);
      expect(result).to.be.undefined;
    });
  });

  describe('getPointOfSaleOfUser', () => {
    it('should return the point of sale of a point-of-sale user', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: { id: ctx.pointsOfSale[0].id }, relations: { user: true } });

      const result = await new QRService().getPointOfSaleOfUser(pointOfSale.user.id);
      expect(result).to.not.be.undefined;
      expect(result.id).to.equal(pointOfSale.id);
    });

    it('should return undefined for a user that is not a point of sale', async () => {
      const result = await new QRService().getPointOfSaleOfUser(ctx.users[0].id);
      expect(result).to.be.undefined;
    });
  });

  describe('getPointOfSaleName', () => {
    it('should return the name of the current revision of the point of sale', async () => {
      const qr = await new QRService().get((await newPendingSession()).sessionId);
      const revision = await PointOfSaleRevision.findOne({
        where: { pointOfSale: { id: qr.pointOfSale.id }, revision: qr.pointOfSale.currentRevision },
      });

      const name = await new QRService().getPointOfSaleName(qr);
      expect(name).to.equal(revision.name);
      expect(name).to.not.equal('');
    });
  });

  describe('create', () => {
    it('should create a pending QR authenticator bound to the point of sale', async () => {
      const pointOfSale = ctx.pointsOfSale.find((p) => p.id !== ctx.pointsOfSale[0].id && !p.deletedAt);
      const result = await new QRService().create(pointOfSale);

      expect(result.sessionId).to.be.a('string');
      expect(result.sessionId.length).to.equal(36);
      expect(result.status).to.equal(QRAuthenticatorStatus.PENDING);
      expect(result.user).to.be.null;
      expect(result.confirmedAt).to.be.null;
      expect(result.expiresAt.getTime()).to.be.greaterThan(Date.now());

      const saved = await new QRService().get(result.sessionId);
      expect(saved).to.not.be.null;
      expect(saved.pointOfSale.id).to.equal(pointOfSale.id);
    });

    it('should create QR authenticators with unique session IDs', async () => {
      const sessionIds = new Set<string>();
      for (let i = 0; i < 5; i++) {
        const qr = await newPendingSession();
        expect(sessionIds.has(qr.sessionId)).to.be.false;
        sessionIds.add(qr.sessionId);
      }
      expect(sessionIds.size).to.equal(5);
    });
  });

  describe('confirm', () => {
    it('should confirm a pending QR authenticator with a user', async () => {
      const qr = await newPendingSession();
      const user = ctx.users[0];

      const confirmed = await new QRService().confirm(qr, user);
      expect(confirmed).to.be.true;
      expect(qr.status).to.equal(QRAuthenticatorStatus.CONFIRMED);
      expect(qr.user.id).to.equal(user.id);

      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.CONFIRMED);
      expect(updatedQr.user.id).to.equal(user.id);
      expect(updatedQr.confirmedAt.getTime()).to.be.closeTo(Date.now(), 1000);
    });

    it('should confirm a session only once, even from stale copies', async () => {
      const qr = await newPendingSession();
      const [first, second] = [ctx.users[0], ctx.users[1]];
      const copyA = await new QRService().get(qr.sessionId);
      const copyB = await new QRService().get(qr.sessionId);

      const results = await Promise.all([
        new QRService().confirm(copyA, first),
        new QRService().confirm(copyB, second),
      ]);
      expect(results.filter((r) => r)).to.have.length(1);

      const winner = results[0] ? first : second;
      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.user.id).to.equal(winner.id);
    });

    it('should not confirm a session that was cancelled after it was read', async () => {
      const qr = await newPendingSession();
      const stale = await new QRService().get(qr.sessionId);
      await new QRService().cancel(qr);

      const confirmed = await new QRService().confirm(stale, ctx.users[0]);
      expect(confirmed).to.be.false;
      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.CANCELLED);
      expect(updatedQr.user).to.be.null;
    });

    it('should not confirm a session that expired after it was read', async () => {
      const qr = await newPendingSession();
      const stale = await new QRService().get(qr.sessionId);
      await QRAuthenticator.update({ sessionId: qr.sessionId }, { expiresAt: new Date(Date.now() - 1000) });

      const confirmed = await new QRService().confirm(stale, ctx.users[0]);
      expect(confirmed).to.be.false;
      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.user).to.be.null;
    });

    it('should not confirm a session that is not pending', async () => {
      const confirmedQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.CONFIRMED);
      const originalUserId = confirmedQr.user.id;

      const confirmed = await new QRService().confirm(confirmedQr, ctx.users[2]);
      expect(confirmed).to.be.false;
      const updatedQr = await new QRService().get(confirmedQr.sessionId);
      expect(updatedQr.user.id).to.equal(originalUserId);
    });
  });

  describe('cancel', () => {
    it('should cancel a pending QR authenticator', async () => {
      const qr = await newPendingSession();
      await new QRService().cancel(qr);

      expect(qr.status).to.equal(QRAuthenticatorStatus.CANCELLED);
      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.CANCELLED);
    });

    it('should keep a confirmed QR authenticator confirmed', async () => {
      const confirmedQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.CONFIRMED);
      await new QRService().cancel(confirmedQr);

      const updatedQr = await new QRService().get(confirmedQr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.CONFIRMED);
    });
  });

  describe('cancelOpenSessions', () => {
    it('should cancel the sessions of the point of sale that can still give a token, and no others', async () => {
      const pointOfSale = ctx.pointsOfSale[0];
      const otherPointOfSale = ctx.pointsOfSale.find((p) => p.id !== pointOfSale.id && !p.deletedAt);

      const pending = await newPendingSession(pointOfSale);
      const confirmed = await newPendingSession(pointOfSale);
      await new QRService().confirm(confirmed, ctx.users[0]);
      const claimedLongAgo = await newPendingSession(pointOfSale);
      await new QRService().confirm(claimedLongAgo, ctx.users[0]);
      await QRAuthenticator.update({ sessionId: claimedLongAgo.sessionId }, { confirmedAt: new Date(Date.now() - 61 * 1000) });
      const expired = await newPendingSession(pointOfSale);
      await QRAuthenticator.update({ sessionId: expired.sessionId }, { expiresAt: new Date(Date.now() - 1000) });
      const otherPending = await newPendingSession(otherPointOfSale);

      try {
        await new QRService().cancelOpenSessions(pointOfSale.id);

        const [pendingDb, confirmedDb, claimedDb, expiredDb, otherDb] = await Promise.all([
          QRAuthenticator.findOne({ where: { sessionId: pending.sessionId } }),
          QRAuthenticator.findOne({ where: { sessionId: confirmed.sessionId } }),
          QRAuthenticator.findOne({ where: { sessionId: claimedLongAgo.sessionId } }),
          QRAuthenticator.findOne({ where: { sessionId: expired.sessionId } }),
          QRAuthenticator.findOne({ where: { sessionId: otherPending.sessionId } }),
        ]);
        expect(pendingDb.status).to.equal(QRAuthenticatorStatus.CANCELLED);
        expect(confirmedDb.cancelled).to.be.true;
        expect(claimedDb.cancelled).to.be.false;
        expect(expiredDb.status).to.equal(QRAuthenticatorStatus.EXPIRED);
        expect(otherDb.status).to.equal(QRAuthenticatorStatus.PENDING);
      } finally {
        for (const session of [pending, confirmed, claimedLongAgo, expired, otherPending]) {
          await QRAuthenticator.delete({ sessionId: session.sessionId });
        }
      }
    });

    it('should prevent confirming a session loaded before the cancellation', async () => {
      const pointOfSale = ctx.pointsOfSale[0];
      const qr = await newPendingSession(pointOfSale);
      const stale = await new QRService().get(qr.sessionId);

      try {
        await new QRService().cancelOpenSessions(pointOfSale.id);

        const confirmed = await new QRService().confirm(stale, ctx.users[0]);
        expect(confirmed).to.be.false;
        const updatedQr = await QRAuthenticator.findOne({ where: { sessionId: qr.sessionId } });
        expect(updatedQr.status).to.equal(QRAuthenticatorStatus.CANCELLED);
        expect(updatedQr.user).to.be.null;
      } finally {
        await QRAuthenticator.delete({ sessionId: qr.sessionId });
      }
    });
  });
});
