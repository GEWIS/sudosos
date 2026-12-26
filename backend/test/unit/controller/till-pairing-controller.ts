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

import express, { Application, Request, Response } from 'express';
import { DataSource } from 'typeorm';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import TokenHandler from '../../../src/authentication/token-handler';
import RoleManager from '../../../src/rbac/role-manager';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import settingDefaults from '../../../src/server-settings/setting-defaults';
import Config from '../../../src/config';
import { defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { ensureProductionRoles, signTokenFor, tokenFor } from '../../helpers/user-factory';
import { request } from '../../helpers/request';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import TillPairingSession, { TillPairingSessionStatus } from '../../../src/entity/authenticator/till-pairing-session';
import TillPairingService from '../../../src/service/till-pairing-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import TillPairingController from '../../../src/controller/till-pairing-controller';
import TillPairingSecureController from '../../../src/controller/till-pairing-secure-controller';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import AuthenticationResponse from '../../../src/controller/response/authentication-response';
import {
  TillPairingPendingResponse,
  TillPairingSessionResponse,
} from '../../../src/controller/response/till-pairing-response';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('Till pairing controllers', () => {
  let ctx: {
    connection: DataSource,
    specification: SwaggerSpecification,
    roleManager: RoleManager,
    tokenHandler: TokenHandler,
    app: Application,
    organ: User,
    otherOrgan: User,
    operator: User,
    admin: User,
    pointOfSale: PointOfSale,
    otherPointOfSale: PointOfSale,
    operatorToken: string,
    adminToken: string,
    lesserToken: string,
  };

  function makeApp(): Application {
    const app = express();
    app.use(express.json());
    app.use('/authentication/till-pairing/sessions', new TillPairingController({
      specification: ctx.specification,
      roleManager: ctx.roleManager,
    }, ctx.tokenHandler).getRouter());
    app.use(new TokenMiddleware({ tokenHandler: ctx.tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.get('/token-check', (_req: Request, res: Response) => {
      res.status(204).send();
    });
    app.use('/authentication/till-pairing', new TillPairingSecureController({
      specification: ctx.specification,
      roleManager: ctx.roleManager,
    }).getRouter());
    return app;
  }

  async function createPairingSession(): Promise<{
    sessionId: string;
    deviceSecret: string;
    code: string;
  }> {
    const created = await new TillPairingService().create();
    return {
      sessionId: created.session.sessionId,
      deviceSecret: created.deviceSecret,
      code: created.session.code,
    };
  }

  async function confirmWithToken(
    token: string | undefined,
    code: string,
    pointOfSaleId: number,
    sessionId?: string,
  ) {
    const body = sessionId === undefined
      ? { code, pointOfSaleId }
      : { code, pointOfSaleId, sessionId };
    const req = request(ctx.app).post('/authentication/till-pairing/confirm');
    if (token === undefined) return req.send(body);
    return req.set('Authorization', `Bearer ${token}`).send(body);
  }

  function confirm(
    code: string,
    pointOfSaleId: number,
    sessionId?: string,
  ) {
    return confirmWithToken(ctx.operatorToken, code, pointOfSaleId, sessionId);
  }

  async function createPointOfSale(owner: User): Promise<PointOfSale> {
    const user = await User.save(Object.assign(new User(), {
      firstName: 'Till account',
      type: UserType.POINT_OF_SALE,
      active: true,
      tosRequired: false,
    }));
    return PointOfSale.save(Object.assign(new PointOfSale(), { owner, user, currentRevision: 1 }));
  }

  async function expectSessionPending(sessionId: string): Promise<void> {
    const stored = await TillPairingSession.findOne({ where: { sessionId } });
    expect(stored.status).to.equal(TillPairingSessionStatus.PENDING);
    expect(stored.failedAttempts).to.equal(0);
    expect(stored.approvedAt).to.be.null;
    expect(stored.closedAt).to.be.null;
  }

  beforeAll(async () => {
    const base = await defaultContext();
    await truncateAllTables(base.connection);
    await ServerSettingsStore.getInstance().initialize();
    await ensureProductionRoles();

    const organ = await User.save(Object.assign(new User(), {
      firstName: 'Borrelcommissie',
      type: UserType.ORGAN,
      active: true,
      tosRequired: false,
    }));
    const otherOrgan = await User.save(Object.assign(new User(), {
      firstName: 'Terrace',
      type: UserType.ORGAN,
      active: true,
      tosRequired: false,
    }));
    const operator = await User.save(Object.assign(new User(), {
      firstName: 'Anna',
      lastName: 'Operator',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
      canGoIntoDebt: true,
    }));
    const admin = await User.save(Object.assign(new User(), {
      firstName: 'Admin',
      lastName: 'Super',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    }));
    await OrganMembership.save(Object.assign(new OrganMembership(), {
      userId: operator.id, organId: organ.id, index: 0,
    }));

    const pointOfSale = await createPointOfSale(organ);
    const otherPointOfSale = await createPointOfSale(otherOrgan);

    ctx = {
      connection: base.connection,
      specification: base.specification,
      roleManager: base.roleManager,
      tokenHandler: base.tokenHandler,
      app: undefined,
      organ,
      otherOrgan,
      operator,
      admin,
      pointOfSale,
      otherPointOfSale,
      operatorToken: await signTokenFor(operator, base.tokenHandler, 'operator', [organ]),
      adminToken: await signTokenFor(admin, base.tokenHandler, 'admin'),
      lesserToken: await signTokenFor(operator, base.tokenHandler, 'lesser', [organ], pointOfSale.id),
    };
  });

  beforeEach(async () => {
    await TillPairingSession.clear();
    await AuditLogEntry.clear();
    ctx.app = makeApp();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  it('pairs a till end to end and keeps the operator out of the till response', async () => {
    const createRes = await request(ctx.app).post('/authentication/till-pairing/sessions');
    expect(createRes.status).to.equal(201);
    expect(ctx.specification.validateModel(
      'TillPairingSessionResponse', createRes.body, false, true,
    ).valid).to.be.true;
    const session = createRes.body as TillPairingSessionResponse;
    expect(session.pairUrl).to.equal(`${Config.get().app.frontendUrl}/pair?session=${session.sessionId}`);
    expect(session.pairUrl).to.not.include(session.code);

    const pendingRes = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(pendingRes.status).to.equal(202);
    expect(ctx.specification.validateModel(
      'TillPairingPendingResponse', pendingRes.body, false, true,
    ).valid).to.be.true;
    const storedSession = await TillPairingSession.findOne({ where: { sessionId: session.sessionId } });
    const pending = pendingRes.body as TillPairingPendingResponse;
    expect(pending).to.deep.equal({
      status: 'PENDING',
      expiresAt: storedSession.expiresAt.toISOString(),
    });

    const confirmRes = await confirm(session.code, ctx.pointOfSale.id, session.sessionId);
    expect(confirmRes.status).to.equal(204);
    expect(confirmRes.body).to.be.empty;

    const claimRes = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(claimRes.status).to.equal(200);
    expect(ctx.specification.validateModel(
      'AuthenticationResponse', claimRes.body, false, true,
    ).valid).to.be.true;
    const auth = claimRes.body as AuthenticationResponse;
    expect(auth.user.id).to.equal(ctx.pointOfSale.user.id);
    expect(auth.user.type).to.equal('POINT_OF_SALE');
    expect(auth.user.id).to.not.equal(ctx.operator.id);
    expect(auth.user.firstName).to.not.equal(ctx.operator.firstName);
    expect(auth.organs).to.have.length(0);
    expect(auth.organBranding).to.have.length(0);

    const payload = await ctx.tokenHandler.verifyToken(auth.token);
    expect(payload.user.id).to.equal(ctx.pointOfSale.user.id);
    expect(payload.user.pointOfSale.id).to.equal(ctx.pointOfSale.id);
    expect(payload.posId).to.be.undefined;
    expect(payload.posTokenVersion).to.equal(0);
    expect(payload.acceptedToS).to.not.equal(TermsOfServiceStatus.NOT_ACCEPTED);
    expect(payload.organs ?? []).to.have.length(0);
    expect(payload.exp - payload.iat).to.equal(settingDefaults.jwtExpiryPointOfSale);

    const secondClaim = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(secondClaim.status).to.equal(200);
    const secondAuth = secondClaim.body as AuthenticationResponse;
    expect(secondAuth.user.id).to.equal(ctx.pointOfSale.user.id);

    const entries = await AuditLogEntry.find({
      where: {
        action: AuditAction.POINT_OF_SALE_PAIR,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: String(ctx.pointOfSale.id),
      },
    });
    expect(entries).to.have.length(1);
    expect(entries[0].actor.id).to.equal(ctx.operator.id);
    expect(entries[0].actorName).to.equal(`${ctx.operator.firstName} ${ctx.operator.lastName}`);
    expect(entries[0].changes).to.deep.equal({ method: 'pairing_code' });
  });

  it('rejects four wrong codes and closes the session on the fifth', async () => {
    const session = await createPairingSession();
    const wrongCode = session.code === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';

    for (let i = 0; i < 4; i += 1) {
      const res = await confirm(wrongCode, ctx.pointOfSale.id, session.sessionId);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_CODE');
    }
    const afterFour = await TillPairingSession.findOne({ where: { sessionId: session.sessionId } });
    expect(afterFour.failedAttempts).to.equal(4);
    expect(afterFour.closedAt).to.be.null;
    expect(afterFour.status).to.equal(TillPairingSessionStatus.PENDING);

    const fifth = await confirm(wrongCode, ctx.pointOfSale.id, session.sessionId);
    expect(fifth.status).to.equal(410);
    expect(fifth.body.code).to.equal('SESSION_CLOSED');

    const afterFive = await TillPairingSession.findOne({ where: { sessionId: session.sessionId } });
    expect(afterFive.failedAttempts).to.equal(5);
    expect(afterFive.closedAt).to.not.be.null;
    expect(afterFive.status).to.equal(TillPairingSessionStatus.CLOSED);

    const withRightCode = await confirm(session.code, ctx.pointOfSale.id, session.sessionId);
    expect(withRightCode.status).to.equal(410);
    expect(withRightCode.body.code).to.equal('SESSION_CLOSED');
  });

  it('counts five parallel wrong codes as five attempts', async () => {
    const session = await createPairingSession();
    const wrongCode = session.code === 'ZZZZZZ' ? 'YYYYYY' : 'ZZZZZZ';

    const responses = await Promise.all(Array.from({ length: 5 }, () => (
      confirm(wrongCode, ctx.pointOfSale.id, session.sessionId)
    )));
    const statuses = responses.map((res) => res.status).sort((a, b) => a - b);
    expect(statuses).to.deep.equal([400, 400, 400, 400, 410]);

    const stored = await TillPairingSession.findOne({ where: { sessionId: session.sessionId } });
    expect(stored.failedAttempts).to.equal(5);
  });

  it('approves a session only once for two parallel confirmations', async () => {
    const session = await createPairingSession();

    const responses = await Promise.all([
      confirm(session.code, ctx.pointOfSale.id, session.sessionId),
      confirm(session.code, ctx.pointOfSale.id, session.sessionId),
    ]);
    const statuses = responses.map((res) => res.status).sort((a, b) => a - b);
    expect(statuses).to.deep.equal([204, 409]);
    expect(responses.find((res) => res.status === 409).body.code).to.equal('SESSION_ALREADY_APPROVED');

    const entries = await AuditLogEntry.find({
      where: { action: AuditAction.POINT_OF_SALE_PAIR, entityId: String(ctx.pointOfSale.id) },
    });
    expect(entries).to.have.length(1);
  });

  it('answers 410 for an expired session on confirm and claim', async () => {
    const session = await createPairingSession();
    await TillPairingSession.update(
      { sessionId: session.sessionId },
      { expiresAt: new Date(Date.now() - 1000) },
    );

    const claim = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(claim.status).to.equal(410);
    expect(claim.body.code).to.equal('SESSION_EXPIRED');

    const withSession = await confirm(session.code, ctx.pointOfSale.id, session.sessionId);
    expect(withSession.status).to.equal(410);
    expect(withSession.body.code).to.equal('SESSION_EXPIRED');

    const withoutSession = await confirm(session.code, ctx.pointOfSale.id);
    expect(withoutSession.status).to.equal(410);
    expect(withoutSession.body.code).to.equal('SESSION_EXPIRED');

    const stored = await TillPairingSession.findOne({ where: { sessionId: session.sessionId } });
    expect(stored.approvedAt).to.be.null;
    expect(stored.failedAttempts).to.equal(0);
  });

  it('answers 410 when the session expires after approval', async () => {
    const session = await createPairingSession();
    const confirmed = await confirm(session.code, ctx.pointOfSale.id, session.sessionId);
    expect(confirmed.status).to.equal(204);
    await TillPairingSession.update(
      { sessionId: session.sessionId },
      { expiresAt: new Date(Date.now() - 1000) },
    );

    const claim = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(claim.status).to.equal(410);
    expect(claim.body.code).to.equal('SESSION_EXPIRED');
  });

  it('answers 410 when the point of sale is deleted after approval', async () => {
    const pointOfSale = await createPointOfSale(ctx.organ);
    const session = await createPairingSession();
    const confirmed = await confirm(session.code, pointOfSale.id, session.sessionId);
    expect(confirmed.status).to.equal(204);

    await new PointOfSaleService().deletePointOfSale(pointOfSale.id, ctx.operator);

    const claim = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(claim.status).to.equal(410);
    expect(claim.body.code).to.equal('SESSION_CLOSED');
  });

  it('answers 410 when an approved session is claimed after unpairing its point of sale', async () => {
    const pointOfSale = await createPointOfSale(ctx.organ);
    const session = await createPairingSession();
    const confirmed = await confirm(session.code, pointOfSale.id, session.sessionId);
    expect(confirmed.status).to.equal(204);

    await new PointOfSaleService().unpairPointOfSale(pointOfSale.id, ctx.operator);

    const claim = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(claim.status).to.equal(410);
    expect(claim.body.code).to.equal('SESSION_CLOSED');
  });

  it('revokes a till token claimed through a session when its point of sale is unpaired', async () => {
    const pointOfSale = await createPointOfSale(ctx.organ);
    const session = await createPairingSession();
    const confirmed = await confirm(session.code, pointOfSale.id, session.sessionId);
    expect(confirmed.status).to.equal(204);
    const claim = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(claim.status).to.equal(200);
    const auth = claim.body as AuthenticationResponse;

    const before = await request(ctx.app)
      .get('/token-check')
      .set('Authorization', `Bearer ${auth.token}`);
    expect(before.status).to.equal(204);

    await new PointOfSaleService().unpairPointOfSale(pointOfSale.id, ctx.operator);

    const after = await request(ctx.app)
      .get('/token-check')
      .set('Authorization', `Bearer ${auth.token}`);
    expect(after.status).to.equal(401);
    expect(after.body).to.deep.equal({
      code: 'INVALID_TOKEN',
      message: 'Invalid token supplied.',
    });
  });

  it('refuses a wrong device secret without changing the session and 404s unknown sessions', async () => {
    const session = await createPairingSession();

    const wrongSecret = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: 'not-the-secret' });
    expect(wrongSecret.status).to.equal(403);
    expect(wrongSecret.body.code).to.equal('INVALID_DEVICE_SECRET');
    await expectSessionPending(session.sessionId);

    const correctSecret = await request(ctx.app)
      .post(`/authentication/till-pairing/sessions/${session.sessionId}/claim`)
      .send({ deviceSecret: session.deviceSecret });
    expect(correctSecret.status).to.equal(202);

    const unknown = await request(ctx.app)
      .post('/authentication/till-pairing/sessions/00000000-0000-0000-0000-000000000000/claim')
      .send({ deviceSecret: session.deviceSecret });
    expect(unknown.status).to.equal(404);
    expect(unknown.body.code).to.equal('SESSION_NOT_FOUND');
  });

  describe('confirm permissions', () => {
    it('rejects a missing or non-integer pointOfSaleId before the policy runs', async () => {
      const session = await createPairingSession();

      for (const body of [{}, { pointOfSaleId: '1' }, { pointOfSaleId: 1.5 }]) {
        const res = await request(ctx.app)
          .post('/authentication/till-pairing/confirm')
          .set('Authorization', `Bearer ${ctx.operatorToken}`)
          .send({ code: session.code, ...body });
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('VALIDATION_ERROR');
      }
      await expectSessionPending(session.sessionId);
    });

    it("answers 403 for another organ's till and leaves the session pending", async () => {
      const session = await createPairingSession();

      const res = await confirmWithToken(
        ctx.operatorToken, session.code, ctx.otherPointOfSale.id, session.sessionId,
      );

      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('INSUFFICIENT_PERMISSIONS');
      await expectSessionPending(session.sessionId);
      expect(await AuditLogEntry.count({ where: { action: AuditAction.POINT_OF_SALE_PAIR } })).to.equal(0);
    });

    it('answers 403 when the token lists the organ but the user has left it in the database', async () => {
      const member = await User.save(Object.assign(new User(), {
        firstName: 'Left',
        lastName: 'Organ',
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
        canGoIntoDebt: true,
      }));
      await OrganMembership.save(Object.assign(new OrganMembership(), {
        userId: member.id, organId: ctx.organ.id, index: 1,
      }));
      const token = await signTokenFor(member, ctx.tokenHandler, 'stale', [ctx.organ]);
      await OrganMembership.delete({ userId: member.id, organId: ctx.organ.id });
      const session = await createPairingSession();

      const res = await confirmWithToken(token, session.code, ctx.pointOfSale.id, session.sessionId);

      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('INSUFFICIENT_PERMISSIONS');
      await expectSessionPending(session.sessionId);
    });

    it('answers 404 for an unknown till and leaves the session pending', async () => {
      const session = await createPairingSession();

      const res = await confirm(session.code, 999_999, session.sessionId);

      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('POS_NOT_FOUND');
      await expectSessionPending(session.sessionId);
    });

    it('rejects a lesser token with 403 and leaves the session pending', async () => {
      const session = await createPairingSession();

      const res = await confirmWithToken(
        ctx.lesserToken, session.code, ctx.pointOfSale.id, session.sessionId,
      );

      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('LESSER_TOKEN_FORBIDDEN');
      await expectSessionPending(session.sessionId);
    });

    it('rejects a token without accepted terms of service', async () => {
      const base = await tokenFor(ctx.operator, [ctx.organ]);
      const token = await ctx.tokenHandler.signToken({
        ...base,
        acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
      }, 'tos');
      const session = await createPairingSession();

      const res = await confirmWithToken(token, session.code, ctx.pointOfSale.id, session.sessionId);

      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('TOS_NOT_ACCEPTED');
      await expectSessionPending(session.sessionId);
    });

    it('answers 401 without a token', async () => {
      const session = await createPairingSession();

      const res = await confirmWithToken(undefined, session.code, ctx.pointOfSale.id, session.sessionId);

      expect(res.status).to.equal(401);
      expect(res.body.code).to.equal('MISSING_TOKEN');
      await expectSessionPending(session.sessionId);
    });

    it('allows the owner of the till to confirm it', async () => {
      const ownedPointOfSale = await createPointOfSale(ctx.operator);
      const session = await createPairingSession();

      const res = await confirm(session.code, ownedPointOfSale.id, session.sessionId);

      expect(res.status).to.equal(204);
    });

    it('allows an admin to confirm a till of another organ', async () => {
      const session = await createPairingSession();

      const res = await confirmWithToken(
        ctx.adminToken, session.code, ctx.otherPointOfSale.id, session.sessionId,
      );

      expect(res.status).to.equal(204);
    });

    it("does not treat the till's own account as its owner", async () => {
      const base = await tokenFor(ctx.pointOfSale.user);
      const token = await ctx.tokenHandler.signToken({
        ...base,
        roles: ['User'],
        organs: [],
        acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
      }, 'pos-user');
      const session = await createPairingSession();

      const res = await confirmWithToken(token, session.code, ctx.pointOfSale.id, session.sessionId);

      expect(res.status).to.equal(403);
      await expectSessionPending(session.sessionId);
    });
  });

  it('accepts a lower-case code with a dash and confirms without a session ID', async () => {
    const session = await createPairingSession();
    const normalizedCode = `${session.code.slice(0, 3)}-${session.code.slice(3)}`.toLowerCase();

    const res = await confirm(normalizedCode, ctx.pointOfSale.id);

    expect(res.status).to.equal(204);
    const stored = await TillPairingSession.findOne({ where: { sessionId: session.sessionId } });
    expect(stored.status).to.equal(TillPairingSessionStatus.APPROVED);
    expect(stored.pointOfSaleId).to.equal(ctx.pointOfSale.id);
    expect(stored.approvedById).to.equal(ctx.operator.id);
  });

  it('treats a whitespace-only session ID as omitted', async () => {
    const session = await createPairingSession();

    const res = await confirm(session.code, ctx.pointOfSale.id, '   ');

    expect(res.status).to.equal(204);
    const stored = await TillPairingSession.findOne({ where: { sessionId: session.sessionId } });
    expect(stored.status).to.equal(TillPairingSessionStatus.APPROVED);
  });
});
