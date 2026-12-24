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

import { createHash } from 'node:crypto';
import { DataSource } from 'typeorm';
import { expect } from 'chai';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import User, { UserType } from '../../../src/entity/user/user';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import TillPairingSession, {
  TILL_PAIRING_SESSION_TTL_MS,
  TillPairingSessionStatus,
} from '../../../src/entity/authenticator/till-pairing-session';
import TillPairingService from '../../../src/service/till-pairing-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import Config from '../../../src/config';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('TillPairingService', () => {
  let ctx: {
    connection: DataSource,
    organ: User,
    member: User,
    pointOfSale: PointOfSale,
  };

  class FixedCodeTillPairingService extends TillPairingService {
    public calls = 0;

    private readonly codes: string[];

    constructor(...codes: string[]) {
      super();
      this.codes = codes;
    }

    protected generateCode(): string {
      const code = this.codes[Math.min(this.calls, this.codes.length - 1)] ?? 'ZZZZZZ';
      this.calls += 1;
      return code;
    }
  }

  async function createPointOfSale(owner = ctx.organ): Promise<PointOfSale> {
    const user = await User.save(Object.assign(new User(), {
      firstName: 'Till account',
      type: UserType.POINT_OF_SALE,
      active: true,
      tosRequired: false,
    }));
    return PointOfSale.save(Object.assign(new PointOfSale(), { owner, user }));
  }

  function newSessionWithCode(code: string, expiresAt: Date): Promise<TillPairingSession> {
    const session = new TillPairingSession();
    session.code = code;
    session.deviceSecretHash = createHash('sha256').update('secret').digest('hex');
    session.expiresAt = expiresAt;
    return TillPairingSession.save(session);
  }

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const organ = await User.save(Object.assign(new User(), {
      firstName: 'Borrelcommissie',
      type: UserType.ORGAN,
      active: true,
      tosRequired: false,
    }));
    const member = await User.save(Object.assign(new User(), {
      firstName: 'Anna',
      lastName: 'Operator',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
      canGoIntoDebt: true,
    }));
    const pointOfSale = await createPointOfSale(organ);

    ctx = { connection, organ, member, pointOfSale };
  });

  beforeEach(async () => {
    await TillPairingSession.clear();
    await AuditLogEntry.clear();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('create', () => {
    it('stores only the hash of the device secret and maps the response', async () => {
      const created = await new TillPairingService().create();

      expect(created.session.code).to.match(/^[23456789ABCDEFGHJKMNPQRSTUVWXYZ]{6}$/);
      expect(created.deviceSecret).to.match(/^[0-9a-f]{64}$/);

      const stored = await TillPairingSession.findOne({ where: { sessionId: created.session.sessionId } });
      expect(stored.deviceSecretHash).to.equal(createHash('sha256').update(created.deviceSecret).digest('hex'));
      expect(stored.deviceSecretHash).to.not.equal(created.deviceSecret);
      expect(stored.failedAttempts).to.equal(0);
      expect(stored.status).to.equal(TillPairingSessionStatus.PENDING);
      expect(Math.abs(stored.expiresAt.getTime() - (Date.now() + TILL_PAIRING_SESSION_TTL_MS))).to.be.lessThan(2000);

      const response = TillPairingService.asTillPairingSessionResponse(created);
      expect(response.sessionId).to.equal(created.session.sessionId);
      expect(response.deviceSecret).to.equal(created.deviceSecret);
      expect(response.code).to.equal(created.session.code);
      expect(response.pairUrl).to.equal(
        `${Config.get().app.frontendUrl}/pair?session=${created.session.sessionId}`,
      );
      expect(response.pairUrl).to.not.include(created.session.code);
    });

    it('frees a code held by an expired session and issues it again', async () => {
      const expired = await newSessionWithCode('AAAAAA', new Date(Date.now() - 60_000));
      const service = new FixedCodeTillPairingService('AAAAAA');

      const created = await service.create();

      expect(created.session.code).to.equal('AAAAAA');
      const old = await TillPairingSession.findOne({ where: { sessionId: expired.sessionId } });
      expect(old.code).to.be.null;
      expect(old.status).to.equal(TillPairingSessionStatus.EXPIRED);
    });

    it('retries with a new code when the generated code belongs to an open session', async () => {
      const pending = await newSessionWithCode('AAAAAA', new Date(Date.now() + 60_000));
      const service = new FixedCodeTillPairingService('AAAAAA', 'BBBBBB');

      const created = await service.create();

      expect(created.session.code).to.equal('BBBBBB');
      expect(service.calls).to.equal(2);
      const old = await TillPairingSession.findOne({ where: { sessionId: pending.sessionId } });
      expect(old.code).to.equal('AAAAAA');
    });

    it('deletes sessions that expired more than a day ago', async () => {
      const old = await newSessionWithCode('CCCCCC', new Date(Date.now() - (25 * 60 * 60 * 1000)));
      const recent = await newSessionWithCode('DDDDDD', new Date(Date.now() - (60 * 60 * 1000)));
      const service = new FixedCodeTillPairingService('EEEEEE');

      await service.create();

      expect(await TillPairingSession.count({ where: { sessionId: old.sessionId } })).to.equal(0);
      expect(await TillPairingSession.count({ where: { sessionId: recent.sessionId } })).to.equal(1);
    });
  });

  describe('confirm', () => {
    it('counts five parallel wrong attempts as five and closes the session', async () => {
      const created = await new TillPairingService().create();
      const wrongCode = created.session.code === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';
      const service = new TillPairingService();

      const results = await Promise.all(Array.from({ length: 5 }, () => service.confirm({
        code: wrongCode,
        pointOfSaleId: ctx.pointOfSale.id,
        sessionId: created.session.sessionId,
      }, ctx.member)));

      expect(results.filter((r) => r.status === 'INVALID_CODE')).to.have.length(4);
      expect(results.filter((r) => r.status === 'SESSION_CLOSED')).to.have.length(1);

      const stored = await TillPairingSession.findOne({ where: { sessionId: created.session.sessionId } });
      expect(stored.failedAttempts).to.equal(5);
      expect(stored.closedAt).to.not.be.null;
      expect(stored.status).to.equal(TillPairingSessionStatus.CLOSED);

      const withRightCode = await service.confirm({
        code: created.session.code,
        pointOfSaleId: ctx.pointOfSale.id,
        sessionId: created.session.sessionId,
      }, ctx.member);
      expect(withRightCode).to.deep.equal({ status: 'SESSION_CLOSED' });
    });

    it('approves a session, extends its expiry and writes the audit entry', async () => {
      const created = await new TillPairingService().create();
      const before = Date.now();
      const service = new TillPairingService();

      const result = await service.confirm({
        code: created.session.code,
        pointOfSaleId: ctx.pointOfSale.id,
        sessionId: created.session.sessionId,
      }, ctx.member);

      expect(result).to.deep.equal({ status: 'APPROVED' });
      const stored = await TillPairingSession.findOne({ where: { sessionId: created.session.sessionId } });
      expect(stored.status).to.equal(TillPairingSessionStatus.APPROVED);
      expect(stored.pointOfSaleId).to.equal(ctx.pointOfSale.id);
      expect(stored.approvedById).to.equal(ctx.member.id);
      expect(stored.approvedAt).to.not.be.null;
      expect(stored.expiresAt.getTime()).to.be.greaterThan(before + (9 * 60 * 1000));

      const entries = await AuditLogEntry.find({
        where: {
          action: AuditAction.POINT_OF_SALE_PAIR,
          entityType: AuditEntityType.POINT_OF_SALE,
          entityId: String(ctx.pointOfSale.id),
        },
      });
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.member.id);
      expect(entries[0].changes).to.deep.equal({ method: 'pairing_code' });
    });
  });

  describe('claim', () => {
    it('checks the device secret before revealing the session state', async () => {
      const created = await new TillPairingService().create();
      await TillPairingSession.update(
        { sessionId: created.session.sessionId },
        { expiresAt: new Date(Date.now() - 1000) },
      );
      const service = new TillPairingService();

      expect(await service.claim(created.session.sessionId, 'wrong')).to.deep.equal({
        status: 'INVALID_DEVICE_SECRET',
      });
      expect(await service.claim(created.session.sessionId, created.deviceSecret)).to.deep.equal({
        status: 'SESSION_EXPIRED',
      });
    });

    it('returns the point of sale repeatedly and reports a deleted point of sale', async () => {
      const pointOfSale = await createPointOfSale();
      const created = await new TillPairingService().create();
      const service = new TillPairingService();
      await service.confirm({
        code: created.session.code,
        pointOfSaleId: pointOfSale.id,
        sessionId: created.session.sessionId,
      }, ctx.member);

      const first = await service.claim(created.session.sessionId, created.deviceSecret);
      expect(first.status).to.equal('APPROVED');
      if (first.status === 'APPROVED') {
        expect(first.pointOfSale.id).to.equal(pointOfSale.id);
        expect(first.posTokenVersion).to.equal(0);
      }

      const second = await service.claim(created.session.sessionId, created.deviceSecret);
      expect(second.status).to.equal('APPROVED');

      await PointOfSale.getRepository().softDelete(pointOfSale.id);
      expect(await service.claim(created.session.sessionId, created.deviceSecret)).to.deep.equal({
        status: 'SESSION_CLOSED',
      });
    });
  });

  describe('unpairing', () => {
    it('never leaves a session that hands out a revoked token when an approval races an unpair', async () => {
      const service = new TillPairingService();
      for (let round = 0; round < 5; round += 1) {
        const { session, deviceSecret } = await service.create();
        await Promise.all([
          service.confirm({
            code: session.code, pointOfSaleId: ctx.pointOfSale.id, sessionId: session.sessionId,
          }, ctx.member),
          new PointOfSaleService().unpairPointOfSale(ctx.pointOfSale.id, ctx.member),
        ]);

        const claim = await service.claim(session.sessionId, deviceSecret);
        if (claim.status === 'APPROVED') {
          const stored = await PointOfSale.findOne({
            where: { id: ctx.pointOfSale.id }, select: { id: true, tokenVersion: true },
          });
          expect(claim.posTokenVersion).to.equal(stored.tokenVersion);
        } else {
          expect(claim.status).to.equal('SESSION_CLOSED');
        }
      }
    });
  });

  describe('closeSessions', () => {
    it('closes approved unexpired sessions of the point of sale only', async () => {
      const pointOfSale = await createPointOfSale();
      const service = new TillPairingService();
      const pending = await service.create();
      const approved = await service.create();
      const expiredApproved = await service.create();

      await service.confirm({
        code: approved.session.code,
        pointOfSaleId: pointOfSale.id,
        sessionId: approved.session.sessionId,
      }, ctx.member);
      await service.confirm({
        code: expiredApproved.session.code,
        pointOfSaleId: pointOfSale.id,
        sessionId: expiredApproved.session.sessionId,
      }, ctx.member);
      await TillPairingSession.update(
        { sessionId: expiredApproved.session.sessionId },
        { expiresAt: new Date(Date.now() - 1000) },
      );

      await service.closeSessions(pointOfSale.id);

      const storedApproved = await TillPairingSession.findOne({
        where: { sessionId: approved.session.sessionId },
      });
      const storedExpired = await TillPairingSession.findOne({
        where: { sessionId: expiredApproved.session.sessionId },
      });
      const storedPending = await TillPairingSession.findOne({
        where: { sessionId: pending.session.sessionId },
      });

      expect(storedApproved.closedAt).to.not.be.null;
      expect(storedApproved.status).to.equal(TillPairingSessionStatus.CLOSED);
      expect(storedExpired.closedAt).to.be.null;
      expect(storedExpired.status).to.equal(TillPairingSessionStatus.EXPIRED);
      expect(storedPending.closedAt).to.be.null;
      expect(storedPending.status).to.equal(TillPairingSessionStatus.PENDING);
    });
  });
});
