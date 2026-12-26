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

import { DefaultContext, defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import QRAuthenticator, { QRAuthenticatorStatus } from '../../../src/entity/authenticator/qr-authenticator';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import { QRCodeResponse, QRStatusResponse } from '../../../src/controller/response/authentication-qr-response';
import AuthenticationQRController from '../../../src/controller/authentication-qr-controller';
import express from 'express';
import { PointOfSaleSeeder, QRAuthenticatorSeeder, UserSeeder } from '../../seed';
import QRService from '../../../src/service/qr-service';
import sinon from 'sinon';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import { UserType } from '../../../src/entity/user/user';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';

describe('AuthenticationQRController', () => {
  let ctx: DefaultContext & {
    qrAuthenticators: QRAuthenticator[];
    pointOfSale: PointOfSale;
    otherPointOfSale: PointOfSale;
    posToken: string;
    otherPosToken: string;
    userToken: string;
    lesserToken: string;
  };

  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const c = { ...await defaultContext() };
    await truncateAllTables(c.connection);
    await ServerSettingsStore.getInstance().initialize();
    await ensureProductionRoles();

    c.app.use(express.json());
    c.app.use(new TokenMiddleware({ tokenHandler: c.tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    const controller = new AuthenticationQRController({ specification: c.specification, roleManager: c.roleManager }, c.tokenHandler);
    c.app.use('/authentication/qr', controller.getRouter());

    const users = await new UserSeeder().seed();
    const { pointsOfSale } = await new PointOfSaleSeeder().seed(users);
    const activePointsOfSale = await PointOfSale.find({ relations: { user: true } });
    const [pointOfSale, otherPointOfSale] = activePointsOfSale;
    const qrAuthenticators = await new QRAuthenticatorSeeder().seed([pointOfSale], users);
    const member = users.find((u) => u.type === UserType.MEMBER);

    ctx = {
      ...c,
      qrAuthenticators,
      pointOfSale,
      otherPointOfSale,
      posToken: await signTokenFor(pointOfSale.user, c.tokenHandler),
      otherPosToken: await signTokenFor(otherPointOfSale.user, c.tokenHandler),
      userToken: await signTokenFor(member, c.tokenHandler),
      lesserToken: await signTokenFor(member, c.tokenHandler, 'nonce', undefined, pointOfSale.id),
    };
    expect(pointsOfSale.length).to.be.greaterThan(1);
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('POST /authentication/qr/generate', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .post('/authentication/qr/generate')
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(201);
      const validator = ctx.specification.validateModel(
        'QRCodeResponse',
        res.body,
        false,
        true,
      );
      expect(validator.valid).to.be.true;
    });

    it('should create a pending session bound to the calling point of sale', async () => {
      const res = await request(ctx.app)
        .post('/authentication/qr/generate')
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(201);

      const qrResponse = res.body as QRCodeResponse;
      expect(qrResponse.sessionId.length).to.equal(36);

      const qrAuthenticator = await new QRService().get(qrResponse.sessionId);
      expect(qrAuthenticator.status).to.equal(QRAuthenticatorStatus.PENDING);
      expect(qrAuthenticator.user).to.be.null;
      expect(qrAuthenticator.pointOfSale.id).to.equal(ctx.pointOfSale.id);
    });

    it('should generate a URL to the wallet confirm page', async () => {
      const res = await request(ctx.app)
        .post('/authentication/qr/generate')
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(201);

      const qrResponse = res.body as QRCodeResponse;
      const expectedUrlPattern = /^https?:\/\/.*\/auth\/qr\/confirm\?sessionId=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      expect(qrResponse.qrCodeUrl).to.match(expectedUrlPattern);
      expect(qrResponse.qrCodeUrl).to.include(qrResponse.sessionId);
    });

    it('should return 401 without a token', async () => {
      const res = await request(ctx.app)
        .post('/authentication/qr/generate');
      expect(res.status).to.equal(401);
    });

    it('should return 403 for a user that is not a point of sale', async () => {
      const count = await QRAuthenticator.count();
      const res = await request(ctx.app)
        .post('/authentication/qr/generate')
        .set(auth(ctx.userToken));
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'NOT_POINT_OF_SALE',
        message: 'Only a point of sale can start a QR session.',
      });
      expect(await QRAuthenticator.count()).to.equal(count);
    });

    it('should return 403 for a lesser token', async () => {
      const res = await request(ctx.app)
        .post('/authentication/qr/generate')
        .set(auth(ctx.lesserToken));
      expect(res.status).to.equal(403);
    });

    it('should return 500 on service error', async () => {
      sinon.stub(QRService.prototype, 'create').rejects(new Error('Database error'));

      const res = await request(ctx.app)
        .post('/authentication/qr/generate')
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });

  describe('GET /authentication/qr/{sessionId}/status', () => {
    it('should return correct model', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);

      const res = await request(ctx.app)
        .get(`/authentication/qr/${pendingQr.sessionId}/status`)
        .set(auth(ctx.userToken));
      expect(res.status).to.equal(200);

      const validation = ctx.specification
        .validateModel('QRStatusResponse', res.body, false, true);
      expect(validation.valid).to.be.true;
    });

    it('should name the point of sale that requested the session', async () => {
      const seededQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      // Compare with the stored row: MariaDB keeps DATETIME to the second.
      const pendingQr = await QRAuthenticator.findOne({ where: { sessionId: seededQr.sessionId } });
      const revision = await PointOfSaleRevision.findOne({
        where: { pointOfSale: { id: ctx.pointOfSale.id }, revision: ctx.pointOfSale.currentRevision },
      });

      const res = await request(ctx.app)
        .get(`/authentication/qr/${pendingQr.sessionId}/status`)
        .set(auth(ctx.userToken));
      expect(res.status).to.equal(200);

      const statusResponse = res.body as QRStatusResponse;
      expect(statusResponse.status).to.equal(QRAuthenticatorStatus.PENDING);
      expect(statusResponse.expiresAt).to.equal(pendingQr.expiresAt.toISOString());
      expect(statusResponse.pointOfSale).to.deep.equal({ id: ctx.pointOfSale.id, name: revision.name });
    });

    it.each([
      QRAuthenticatorStatus.CONFIRMED,
      QRAuthenticatorStatus.EXPIRED,
      QRAuthenticatorStatus.CANCELLED,
    ])('should return status %s', async (status) => {
      const qr = ctx.qrAuthenticators.find(q => q.status === status);
      expect(qr).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/authentication/qr/${qr.sessionId}/status`)
        .set(auth(ctx.userToken));
      expect(res.status).to.equal(200);
      expect((res.body as QRStatusResponse).status).to.equal(status);
    });

    it('should return 401 without a token', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      const res = await request(ctx.app)
        .get(`/authentication/qr/${pendingQr.sessionId}/status`);
      expect(res.status).to.equal(401);
    });

    it('should return 403 for a lesser token', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      const res = await request(ctx.app)
        .get(`/authentication/qr/${pendingQr.sessionId}/status`)
        .set(auth(ctx.lesserToken));
      expect(res.status).to.equal(403);
    });

    it('should return 404 for non-existent session', async () => {
      const res = await request(ctx.app)
        .get('/authentication/qr/00000000-0000-0000-0000-000000000000/status')
        .set(auth(ctx.userToken));
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SESSION_NOT_FOUND',
        message: 'Session not found.',
      });
    });

    it('should return 500 on service error', async () => {
      sinon.stub(QRService.prototype, 'get').rejects(new Error('Database error'));

      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      const res = await request(ctx.app)
        .get(`/authentication/qr/${pendingQr.sessionId}/status`)
        .set(auth(ctx.userToken));
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });

  describe('POST /authentication/qr/{sessionId}/cancel', () => {
    async function newSession(): Promise<QRAuthenticator> {
      return new QRService().create(ctx.pointOfSale);
    }

    it('should let the requesting point of sale cancel its session', async () => {
      const qr = await newSession();

      const res = await request(ctx.app)
        .post(`/authentication/qr/${qr.sessionId}/cancel`)
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(204);

      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.CANCELLED);
    });

    it('should return 403 for another point of sale', async () => {
      const qr = await newSession();

      const res = await request(ctx.app)
        .post(`/authentication/qr/${qr.sessionId}/cancel`)
        .set(auth(ctx.otherPosToken));
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'SESSION_OWNER_MISMATCH',
        message: 'Only the point of sale that started this session can cancel it.',
      });

      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.PENDING);
    });

    it('should return 403 for a regular user', async () => {
      const qr = await newSession();

      const res = await request(ctx.app)
        .post(`/authentication/qr/${qr.sessionId}/cancel`)
        .set(auth(ctx.userToken));
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'SESSION_OWNER_MISMATCH',
        message: 'Only the point of sale that started this session can cancel it.',
      });

      const updatedQr = await new QRService().get(qr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.PENDING);
    });

    it('should return 401 without a token', async () => {
      const qr = await newSession();
      const res = await request(ctx.app)
        .post(`/authentication/qr/${qr.sessionId}/cancel`);
      expect(res.status).to.equal(401);
    });

    it('should return 204 for non-existent session', async () => {
      const res = await request(ctx.app)
        .post('/authentication/qr/00000000-0000-0000-0000-000000000000/cancel')
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(204);
    });

    it('should keep a confirmed session confirmed', async () => {
      const confirmedQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.CONFIRMED);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${confirmedQr.sessionId}/cancel`)
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(204);

      const updatedQr = await new QRService().get(confirmedQr.sessionId);
      expect(updatedQr.status).to.equal(QRAuthenticatorStatus.CONFIRMED);
    });

    it('should return 500 on service error', async () => {
      sinon.stub(QRService.prototype, 'get').rejects(new Error('Database error'));

      const res = await request(ctx.app)
        .post('/authentication/qr/00000000-0000-0000-0000-000000000000/cancel')
        .set(auth(ctx.posToken));
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });
});
