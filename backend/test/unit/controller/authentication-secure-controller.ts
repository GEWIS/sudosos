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

import { DataSource } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import TokenHandler from '../../../src/authentication/token-handler';
import AuthenticationSecureController from '../../../src/controller/authentication-secure-controller';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import AuthenticationResponse from '../../../src/controller/response/authentication-response';
import { AuthenticationResult } from '../../../src/service/authentication-service';
import DefaultRoles from '../../../src/rbac/default-roles';
import settingDefaults from '../../../src/server-settings/setting-defaults';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { PointOfSaleSeeder, UserSeeder, QRAuthenticatorSeeder } from '../../seed';
import { signTokenFor, tokenFor } from '../../helpers/user-factory';
import QRAuthenticator, { QRAuthenticatorStatus } from '../../../src/entity/authenticator/qr-authenticator';
import WebSocketService from '../../../src/service/websocket-service';
import QRService from '../../../src/service/qr-service';
import AuthenticationService from '../../../src/service/authentication-service';
import sinon from 'sinon';
import AuthenticationPinRequest from '../../../src/controller/request/authentication-pin-request';
import AuthenticationNfcRequest from '../../../src/controller/request/authentication-nfc-request';
import AuthenticationEanRequest from '../../../src/controller/request/authentication-ean-request';
import PinAuthenticator from '../../../src/entity/authenticator/pin-authenticator';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import EanAuthenticator from '../../../src/entity/authenticator/ean-authenticator';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';

describe('AuthenticationSecureController', () => {
  let ctx: {
    connection: DataSource,
    app: Application,
    tokenHandler: TokenHandler,
    specification: SwaggerSpecification,
    controller: AuthenticationSecureController,
    users: User[],
    memberAuthenticators: OrganMembership[],
    adminUser: User,
    adminToken: string,
    memberUser: User,
    userToken: string,
    organUser: User,
    pointOfSaleUsers: User[],
    pointsOfSale: PointOfSale[],
    qrAuthenticators: QRAuthenticator[],
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    await ServerSettingsStore.getInstance().initialize();

    const userSeeder = new UserSeeder();
    const users = await userSeeder.seed();
    const memberAuthenticators = await userSeeder.seedMemberAuthenticators(
      users.filter((u) => u.type !== UserType.ORGAN),
      users.filter((u) => u.type === UserType.ORGAN),
    );

    const { pointsOfSale, pointOfSaleUsers } = await new PointOfSaleSeeder().seed(users);
    const qrAuthenticators = await new QRAuthenticatorSeeder().seed(pointsOfSale, users);

    await DefaultRoles.synchronize();
    const roleManager = new RoleManager();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminUser = users.find((u) => u.type === UserType.LOCAL_ADMIN);
    const memberUser = users.find((u) => u.type === UserType.MEMBER);
    const organUser = users.find((u) => u.type === UserType.ORGAN);
    const adminToken = await signTokenFor(adminUser, tokenHandler);
    const userToken = await signTokenFor(memberUser, tokenHandler, 'nonce', [organUser]);

    const app = express();
    const specification = await Swagger.initialize(app);
    const controller = new AuthenticationSecureController(
      { specification, roleManager }, tokenHandler,
    );
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/authentication', controller.getRouter());

    ctx = {
      connection,
      app,
      tokenHandler,
      specification,
      controller,
      users,
      adminUser,
      adminToken,
      memberUser,
      userToken,
      organUser,
      memberAuthenticators,
      pointsOfSale,
      pointOfSaleUsers,
      qrAuthenticators,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /authentication/refresh-token', () => {
    it('should return new token', async () => {
      const res = await request(ctx.app)
        .get('/authentication/refresh-token')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should handle refresh token request with POS token', async () => {
      // Regression test: refreshing a POS token must not fail in RoleManager.getRoles.
      
      const pos = ctx.pointsOfSale[0];
      const posUser = pos.user;
      const posToken = await signTokenFor(posUser, ctx.tokenHandler, 'nonce', [], pos.id);

      const res = await request(ctx.app)
        .get('/authentication/refresh-token')
        .set('Authorization', `Bearer ${posToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const refreshed = await ctx.tokenHandler.verifyToken(res.body.token);
      expect(refreshed.posId).to.equal(pos.id);
      expect(refreshed.posTokenVersion).to.equal(0);
    });

    it('should keep the presented token version when refreshing a legacy token', async () => {
      const pos = ctx.pointsOfSale[0];
      const legacyToken = await signTokenFor(pos.user, ctx.tokenHandler, 'legacy', [], pos.id);
      const mockToken: AuthenticationResult = {
        user: pos.user,
        roles: [],
        organs: [],
        token: 'mock-jwt-token',
        acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
      };
      const getSaltedTokenStub = sinon.stub(AuthenticationService.prototype, 'getSaltedToken').resolves(mockToken);
      try {
        const res = await request(ctx.app)
          .get('/authentication/refresh-token')
          .set('Authorization', `Bearer ${legacyToken}`);

        expect(res.status).to.equal(200);
        const params = getSaltedTokenStub.getCall(0).args[0];
        expect(params.posId).to.equal(pos.id);
        expect(params.posTokenVersion).to.equal(0);
      } finally {
        getSaltedTokenStub.restore();
      }
    });

    it('should return a token with jwtExpiryPointOfSale for POINT_OF_SALE user without posId', async () => {
      const pos = ctx.pointsOfSale[0];
      const posUser = pos.user;

      const tokenWithoutPosId = await ctx.tokenHandler.signToken({
        ...await tokenFor(posUser),
        posId: undefined,
      }, 'nonce');

      const jwtExpiryPointOfSale = settingDefaults.jwtExpiryPointOfSale;

      const res = await request(ctx.app)
        .get('/authentication/refresh-token')
        .set('Authorization', `Bearer ${tokenWithoutPosId}`);

      expect(res.status).to.equal(200);

      const refreshedToken = await ctx.tokenHandler.verifyToken(res.body.token);
      expect(refreshedToken.exp - refreshedToken.iat).to.equal(jwtExpiryPointOfSale);
      expect(refreshedToken.posTokenVersion).to.equal(0);
    });
  });

  describe( 'GET /authentication/points-of-sale/{id}', () => {
    const pairingsAt = (pointOfSaleId: number) => AuditLogEntry.count({
      where: {
        action: AuditAction.POINT_OF_SALE_PAIR,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: String(pointOfSaleId),
      },
    });
    const latestPairing = (pointOfSaleId: number) => AuditLogEntry.findOne({
      where: {
        action: AuditAction.POINT_OF_SALE_PAIR,
        entityType: AuditEntityType.POINT_OF_SALE,
        entityId: String(pointOfSaleId),
      },
      order: { id: 'DESC' },
    });
    it('issues a device token for the destination when a signed-in operator switches tills', async () => {
      const [current, destination] = ctx.pointsOfSale.filter((p) => !p.deletedAt && p.owner.id === ctx.memberUser.id);
      const token = await signTokenFor(ctx.memberUser, ctx.tokenHandler, 'operator', [], current.id);
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${destination.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).to.equal(200);
      const deviceToken = await ctx.tokenHandler.verifyToken(res.body.token);
      expect(deviceToken.user.id).to.equal(destination.user.id);
      expect(deviceToken.user.type).to.equal(UserType.POINT_OF_SALE);
      expect(deviceToken.posId).to.be.undefined;
    });

    it('should return a token for a point of sale if admin', async () => {
      // Admin does not own the POS
      const pos = ctx.pointsOfSale.find((p) => p.owner.id !== ctx.adminUser.id);
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const body = res.body as AuthenticationResponse;
      expect(body.user.id).to.equal(pos.user.id);
      expect(body.rolesWithPermissions.some((r) => r.name === 'Point of Sale')).to.be.true;

      // JWT should have a longer expiry than a standard JWT token
      const payload = await ctx.tokenHandler.verifyToken(body.token);
      expect(payload.exp - payload.iat).to.equal(settingDefaults.jwtExpiryPointOfSale);
    });
    it('should return a token for a point of sale if owner', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.owner.id === ctx.memberUser.id);
      expect(pos).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const body = res.body as AuthenticationResponse;
      expect(body.user.id).to.equal(pos.user.id);
      expect(body.rolesWithPermissions.some((r) => r.name === 'Point of Sale')).to.be.true;
    });
    it('should return a token for a point of sale if part of organ', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.owner.id === ctx.organUser.id);
      expect(pos).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const body = res.body as AuthenticationResponse;
      expect(body.user.id).to.equal(pos.user.id);
      expect(body.rolesWithPermissions.some((r) => r.name === 'Point of Sale')).to.be.true;
    });
    it('should return an HTTP 404 if POS is soft deleted', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.deletedAt != null);
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return an HTTP 404 if POS does not exist', async () => {
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${ctx.pointsOfSale.length + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it.each(['wallet', 'till'])('denies a %s session access to an unrelated till', async (session) => {
      const current = ctx.pointsOfSale.find((p) => !p.deletedAt && p.owner.id === ctx.memberUser.id);
      const unrelated = ctx.pointsOfSale.find((p) => !p.deletedAt && p.owner.id === ctx.adminUser.id);
      const token = session === 'wallet' ? ctx.userToken
        : await signTokenFor(ctx.memberUser, ctx.tokenHandler, 'operator', [ctx.organUser], current.id);
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${unrelated.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status, res.text).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });

    it('records the token exchange with the actor and method', async () => {
      const pos = ctx.pointsOfSale.find((p) => !p.deletedAt && p.owner.id === ctx.memberUser.id);
      const before = await pairingsAt(pos.id);
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(200);
      expect(await pairingsAt(pos.id)).to.equal(before + 1);
      const entry = await latestPairing(pos.id);
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.memberUser.id);
      expect(entry.changes).to.deep.equal({ method: 'token_exchange' });
    });

    it('records the till a lesser token was signed in at', async () => {
      const [current, destination] = ctx.pointsOfSale.filter((p) => !p.deletedAt && p.owner.id === ctx.memberUser.id);
      const token = await signTokenFor(ctx.memberUser, ctx.tokenHandler, 'operator', [], current.id);
      const before = await pairingsAt(destination.id);
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${destination.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).to.equal(200);
      expect(await pairingsAt(destination.id)).to.equal(before + 1);
      const entry = await latestPairing(destination.id);
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.memberUser.id);
      expect(entry.changes).to.deep.equal({
        method: 'token_exchange',
        authenticatedAtPointOfSaleId: current.id,
      });
    });

    it('writes no pairing when the point of sale does not exist', async () => {
      const before = await AuditLogEntry.count({ where: { action: AuditAction.POINT_OF_SALE_PAIR } });
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${ctx.pointsOfSale.length + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(await AuditLogEntry.count({ where: { action: AuditAction.POINT_OF_SALE_PAIR } })).to.equal(before);
    });

    it('writes no pairing when the caller is not permitted', async () => {
      const unrelated = ctx.pointsOfSale.find((p) => !p.deletedAt && p.owner.id === ctx.adminUser.id);
      const before = await AuditLogEntry.count({ where: { action: AuditAction.POINT_OF_SALE_PAIR } });
      const res = await request(ctx.app)
        .get(`/authentication/points-of-sale/${unrelated.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
      expect(await AuditLogEntry.count({ where: { action: AuditAction.POINT_OF_SALE_PAIR } })).to.equal(before);
    });

    it('answers 500 without a token when the pairing cannot be recorded', async () => {
      const pos = ctx.pointsOfSale.find((p) => !p.deletedAt && p.owner.id === ctx.memberUser.id);
      const before = await pairingsAt(pos.id);
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const res = await request(ctx.app)
          .get(`/authentication/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.userToken}`);

        expect(res.status).to.equal(500);
        expect(res.body).to.deep.equal({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error.',
        });
        expect(res.body.token).to.be.undefined;
      } finally {
        stub.restore();
      }
      expect(await pairingsAt(pos.id)).to.equal(before);
    });
  });

  describe('POST /authentication/qr/{sessionId}/confirm', () => {
    let qrServiceStub: sinon.SinonStubbedInstance<QRService>;
    let authenticationServiceStub: sinon.SinonStubbedInstance<AuthenticationService>;
    let mockSocketIO: any;
    let mockToMethod: sinon.SinonStub;
    let mockEmitMethod: sinon.SinonStub;

    beforeEach(() => {
      mockEmitMethod = sinon.stub();
      mockToMethod = sinon.stub().returns({
        emit: mockEmitMethod,
      });

      mockSocketIO = {
        to: mockToMethod,
        sockets: {
          in: sinon.stub().returns({
            emit: sinon.stub(),
          }),
        },
        on: sinon.stub(),
      };

      const mockWebSocketService = {
        io: mockSocketIO,
        emitQRConfirmed: (qr: QRAuthenticator, token: AuthenticationResponse) => {
          mockSocketIO.to(`qr-session-${qr.sessionId}`).emit('qr-confirmed', {
            sessionId: qr.sessionId,
            token,
          });
        },
      } as any;

      sinon.stub(WebSocketService, 'getInstance').returns(mockWebSocketService);

      qrServiceStub = sinon.createStubInstance(QRService);
      authenticationServiceStub = sinon.createStubInstance(AuthenticationService);

      sinon.stub(QRService.prototype, 'get').callsFake(qrServiceStub.get);
      sinon.stub(QRService.prototype, 'confirm').callsFake(qrServiceStub.confirm);
      sinon.stub(AuthenticationService.prototype, 'getSaltedToken').callsFake(authenticationServiceStub.getSaltedToken);
    });

    afterEach(() => {
      sinon.restore();
    });

    it('should successfully confirm a pending QR session', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      expect(pendingQr).to.not.be.undefined;

      const mockToken: AuthenticationResult = {
        token: 'mock-jwt-token',
        user: ctx.memberUser,
        roles: [],
        organs: [],
        acceptedToS: TermsOfServiceStatus.ACCEPTED,
      };

      qrServiceStub.get.resolves(pendingQr);
      qrServiceStub.confirm.resolves(true);
      authenticationServiceStub.getSaltedToken.resolves(mockToken);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      expect(qrServiceStub.get.calledOnceWith(pendingQr.sessionId)).to.be.true;
      expect(qrServiceStub.confirm.calledWithMatch(pendingQr, sinon.match({ id: ctx.memberUser.id }))).to.be.true;
      expect(authenticationServiceStub.getSaltedToken.calledOnce).to.be.true;

      const expectedAuthResponse = AuthenticationService.asAuthenticationResponse(mockToken);
      expect(mockToMethod.calledOnceWith(`qr-session-${pendingQr.sessionId}`)).to.be.true;
      expect(mockEmitMethod.calledOnceWith('qr-confirmed', {
        sessionId: pendingQr.sessionId,
        token: expectedAuthResponse,
      })).to.be.true;
    });

    it('should return 404 for non-existent session', async () => {
      const nonExistentSessionId = '00000000-0000-0000-0000-000000000000';
      qrServiceStub.get.resolves(null);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${nonExistentSessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SESSION_NOT_FOUND',
        message: 'Session not found.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should return 404 when the confirming user is not found', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      expect(pendingQr).to.not.be.undefined;

      qrServiceStub.get.resolves(pendingQr);
      const posToken = await signTokenFor(ctx.pointOfSaleUsers[0], ctx.tokenHandler);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${posToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should return 410 for expired session', async () => {
      const expiredQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.EXPIRED);
      expect(expiredQr).to.not.be.undefined;

      qrServiceStub.get.resolves(expiredQr);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${expiredQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(410);
      expect(res.body).to.deep.equal({
        code: 'SESSION_EXPIRED',
        message: 'Session has expired.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should return 409 for already confirmed session', async () => {
      const confirmedQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.CONFIRMED);
      expect(confirmedQr).to.not.be.undefined;

      qrServiceStub.get.resolves(confirmedQr);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${confirmedQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'SESSION_NOT_PENDING',
        message: 'Session is no longer pending.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should return 409 for cancelled session', async () => {
      const cancelledQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.CANCELLED);
      expect(cancelledQr).to.not.be.undefined;

      qrServiceStub.get.resolves(cancelledQr);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${cancelledQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'SESSION_NOT_PENDING',
        message: 'Session is no longer pending.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should return 500 on QR service error', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      qrServiceStub.get.rejects(new Error('Database error'));

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should return 500 on authentication service error', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      qrServiceStub.get.resolves(pendingQr);
      qrServiceStub.confirm.resolves(true);
      authenticationServiceStub.getSaltedToken.rejects(new Error('Token generation error'));

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should return 500 on QR confirm service error', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);

      const mockToken: AuthenticationResult = {
        token: 'mock-jwt-token',
        user: ctx.memberUser,
        roles: [],
        organs: [],
        acceptedToS: TermsOfServiceStatus.ACCEPTED,
      };

      qrServiceStub.get.resolves(pendingQr);
      authenticationServiceStub.getSaltedToken.resolves(mockToken);
      qrServiceStub.confirm.rejects(new Error('Database save error'));

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });

      expect(mockToMethod.called).to.be.false;
      expect(mockEmitMethod.called).to.be.false;
    });

    it('should work with admin user', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      expect(pendingQr).to.not.be.undefined;

      const mockToken: AuthenticationResult = {
        token: 'mock-jwt-token',
        user: ctx.adminUser,
        roles: [],
        organs: [],
        acceptedToS: TermsOfServiceStatus.ACCEPTED,
      };

      qrServiceStub.get.resolves(pendingQr);
      qrServiceStub.confirm.resolves(true);
      authenticationServiceStub.getSaltedToken.resolves(mockToken);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const expectedAuthResponse = AuthenticationService.asAuthenticationResponse(mockToken);
      expect(mockToMethod.calledOnceWith(`qr-session-${pendingQr.sessionId}`)).to.be.true;
      expect(mockEmitMethod.calledOnceWith('qr-confirmed', {
        sessionId: pendingQr.sessionId,
        token: expectedAuthResponse,
      })).to.be.true;
    });

    it('should handle WebSocket emission error gracefully', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      expect(pendingQr).to.not.be.undefined;

      const mockToken: AuthenticationResult = {
        token: 'mock-jwt-token',
        user: ctx.memberUser,
        roles: [],
        organs: [],
        acceptedToS: TermsOfServiceStatus.ACCEPTED,
      };

      qrServiceStub.get.resolves(pendingQr);
      qrServiceStub.confirm.resolves(true);
      authenticationServiceStub.getSaltedToken.resolves(mockToken);

      mockEmitMethod.throws(new Error('WebSocket error'));

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });

    it('should verify correct token parameters passed to authentication service', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      expect(pendingQr).to.not.be.undefined;

      const mockToken: AuthenticationResult = {
        token: 'mock-jwt-token',
        user: ctx.memberUser,
        roles: [],
        organs: [],
        acceptedToS: TermsOfServiceStatus.ACCEPTED,
      };

      qrServiceStub.get.resolves(pendingQr);
      qrServiceStub.confirm.resolves(true);
      authenticationServiceStub.getSaltedToken.resolves(mockToken);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      expect(authenticationServiceStub.getSaltedToken.calledOnce).to.be.true;
      const params = authenticationServiceStub.getSaltedToken.getCall(0).args[0];
      expect(params.user.id).to.equal(ctx.memberUser.id);
      expect(params.context.roleManager).to.be.an('object');
      expect(params.context.tokenHandler).to.equal(ctx.tokenHandler);
      // The point of sale gets a lesser token, scoped to the point of sale that started the session
      expect(params.posId).to.equal(pendingQr.pointOfSale.id);
    });

    it('should return 409 and emit nothing when another confirm claimed the session first', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      qrServiceStub.get.resolves(pendingQr);
      qrServiceStub.confirm.resolves(false);

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'SESSION_NOT_PENDING',
        message: 'Session is no longer pending.',
      });
      expect(authenticationServiceStub.getSaltedToken.called).to.be.false;
      expect(mockToMethod.called).to.be.false;
    });

    it('should claim the session before signing a token', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      qrServiceStub.get.resolves(pendingQr);
      qrServiceStub.confirm.resolves(true);
      authenticationServiceStub.getSaltedToken.resolves({
        token: 'mock-jwt-token', user: ctx.memberUser, roles: [], organs: [], acceptedToS: TermsOfServiceStatus.ACCEPTED,
      });

      const res = await request(ctx.app)
        .post(`/authentication/qr/${pendingQr.sessionId}/confirm`)
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
      expect(qrServiceStub.confirm.calledBefore(authenticationServiceStub.getSaltedToken)).to.be.true;
    });

    it('should test WebSocketService.emitQRConfirmed method directly', async () => {
      const pendingQr = ctx.qrAuthenticators.find(qr => qr.status === QRAuthenticatorStatus.PENDING);
      expect(pendingQr).to.not.be.undefined;

      const mockToken: AuthenticationResponse = AuthenticationService.asAuthenticationResponse({
        user: ctx.memberUser, roles: [], organs: [], token: 'mock-jwt-token',
        acceptedToS: TermsOfServiceStatus.ACCEPTED,
      });

      await WebSocketService.emitQRConfirmed(pendingQr, mockToken);

      expect(mockToMethod.calledOnceWith(`qr-session-${pendingQr.sessionId}`)).to.be.true;
      expect(mockEmitMethod.calledOnceWith('qr-confirmed', {
        sessionId: pendingQr.sessionId,
        token: mockToken,
      })).to.be.true;
    });
  });

  describe('POST /authentication/pin', () => {
    let posUserToken: string;
    let memberUserWithPin: User;

    beforeAll(async () => {
      memberUserWithPin = ctx.users.find((u) => u.type === UserType.MEMBER && u.id !== ctx.memberUser.id) || ctx.memberUser;
      await new AuthenticationService().setUserAuthenticationHash(memberUserWithPin, '1234', PinAuthenticator, memberUserWithPin);

      const posUser = ctx.pointOfSaleUsers[0];
      posUserToken = await signTokenFor(posUser, ctx.tokenHandler);
    });

    const validPinRequest: AuthenticationPinRequest = {
      userId: 0, // Will be set in tests
      pin: '1234',
      posId: 0, // Will be set to actual POS ID in tests
    };

    it('should return HTTP 200 and token when valid POS user authenticates with correct PIN', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validPinRequest,
        userId: memberUserWithPin.id,
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/pin')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const auth = res.body as AuthenticationResponse;
      expect(auth.user.id).to.equal(memberUserWithPin.id);
      expect(auth.token).to.be.a('string');

      const decoded = await ctx.tokenHandler.verifyToken(auth.token);
      expect(decoded.posId).to.equal(pos.id);
    });

    it('should return HTTP 403 when caller is not a POS user', async () => {
      const pos = ctx.pointsOfSale[0];
      const requestBody = {
        ...validPinRequest,
        userId: memberUserWithPin.id,
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/pin')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(requestBody);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'NOT_POINT_OF_SALE',
        message: 'Only POS users can use PIN authentication.',
      });
    });

    it('should return HTTP 403 when POS user ID does not match requested posId', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validPinRequest,
        userId: memberUserWithPin.id,
        posId: pos.id + 999, // Wrong POS ID
      };

      const res = await request(ctx.app)
        .post('/authentication/pin')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'POS_MISMATCH',
        message: 'POS user ID does not match the requested posId.',
      });
    });

    it('should return HTTP 401 when user does not exist', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validPinRequest,
        userId: 99999, // Non-existent user ID
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/pin')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });

    it('should return HTTP 401 when PIN is incorrect', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validPinRequest,
        userId: memberUserWithPin.id,
        pin: '9999', // Wrong PIN
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/pin')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });

    it('should return HTTP 401 when user does not have a PIN authenticator', async () => {
      const userWithoutPin = ctx.users.find((u) => {
        return u.type === UserType.MEMBER && u.id !== memberUserWithPin.id;
      });
      expect(userWithoutPin).to.not.be.undefined;

      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validPinRequest,
        userId: userWithoutPin.id,
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/pin')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });
  });

  describe('POST /authentication/nfc', () => {
    let posUserToken: string;
    let memberUserWithNfc: User;

    beforeAll(async () => {
      memberUserWithNfc = ctx.users.find((u) => u.type === UserType.MEMBER && u.id !== ctx.memberUser.id) || ctx.memberUser;
      const nfcAuth = new NfcAuthenticator();
      nfcAuth.user = memberUserWithNfc;
      nfcAuth.nfcCode = 'secure-nfc-code-1234';
      await nfcAuth.save();

      const posUser = ctx.pointOfSaleUsers[0];
      posUserToken = await signTokenFor(posUser, ctx.tokenHandler);
    });

    const validNfcRequest: AuthenticationNfcRequest = {
      nfcCode: 'secure-nfc-code-1234',
      posId: 0, // Will be set to actual POS ID in tests
    };

    it('should return HTTP 200 and token when valid POS user authenticates with correct NFC', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validNfcRequest,
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/nfc')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const auth = res.body as AuthenticationResponse;
      expect(auth.user.id).to.equal(memberUserWithNfc.id);
      expect(auth.token).to.be.a('string');

      const decoded = await ctx.tokenHandler.verifyToken(auth.token);
      expect(decoded.posId).to.equal(pos.id);
    });

    it('should return HTTP 403 when caller is not a POS user', async () => {
      const pos = ctx.pointsOfSale[0];
      const requestBody = {
        ...validNfcRequest,
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/nfc')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(requestBody);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'NOT_POINT_OF_SALE',
        message: 'Only POS users can use NFC authentication.',
      });
    });

    it('should return HTTP 403 when POS user ID does not match requested posId', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validNfcRequest,
        posId: pos.id + 999, // Wrong POS ID
      };

      const res = await request(ctx.app)
        .post('/authentication/nfc')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'POS_MISMATCH',
        message: 'POS user ID does not match the requested posId.',
      });
    });

    it('should return HTTP 401 when NFC code does not exist', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        nfcCode: 'non-existent-nfc-code',
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/nfc')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });

    it('should return HTTP 401 when the NFC user is soft-deleted', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      await User.update(memberUserWithNfc.id, { deleted: true });

      try {
        const res = await request(ctx.app)
          .post('/authentication/nfc')
          .set('Authorization', `Bearer ${posUserToken}`)
          .send({ ...validNfcRequest, posId: pos.id });

        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials.',
        });
      } finally {
        await User.update(memberUserWithNfc.id, { deleted: false });
      }
    });
  });

  describe('POST /authentication/ean', () => {
    let posUserToken: string;
    let memberUserWithEan: User;

    beforeAll(async () => {
      memberUserWithEan = ctx.users.find((u) => u.type === UserType.MEMBER && u.id !== ctx.memberUser.id) || ctx.memberUser;
      const eanAuth = new EanAuthenticator();
      eanAuth.user = memberUserWithEan;
      eanAuth.eanCode = 'secure-ean-code-1234';
      await eanAuth.save();

      const posUser = ctx.pointOfSaleUsers[0];
      posUserToken = await signTokenFor(posUser, ctx.tokenHandler);
    });

    const validEanRequest: AuthenticationEanRequest = {
      eanCode: 'secure-ean-code-1234',
      posId: 0, // Will be set to actual POS ID in tests
    };

    it('should return HTTP 200 and token when valid POS user authenticates with correct EAN', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validEanRequest,
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/ean')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const auth = res.body as AuthenticationResponse;
      expect(auth.user.id).to.equal(memberUserWithEan.id);
      expect(auth.token).to.be.a('string');

      const decoded = await ctx.tokenHandler.verifyToken(auth.token);
      expect(decoded.posId).to.equal(pos.id);
    });

    it('should return HTTP 403 when caller is not a POS user', async () => {
      const pos = ctx.pointsOfSale[0];
      const requestBody = {
        ...validEanRequest,
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/ean')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(requestBody);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'NOT_POINT_OF_SALE',
        message: 'Only POS users can use EAN authentication.',
      });
    });

    it('should return HTTP 403 when POS user ID does not match requested posId', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        ...validEanRequest,
        posId: pos.id + 999, // Wrong POS ID
      };

      const res = await request(ctx.app)
        .post('/authentication/ean')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'POS_MISMATCH',
        message: 'POS user ID does not match the requested posId.',
      });
    });

    it('should return HTTP 401 when EAN code does not exist', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      const requestBody = {
        eanCode: 'non-existent-ean-code',
        posId: pos.id,
      };

      const res = await request(ctx.app)
        .post('/authentication/ean')
        .set('Authorization', `Bearer ${posUserToken}`)
        .send(requestBody);

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });

    it('should return HTTP 401 when the EAN user is soft-deleted', async () => {
      const pos = ctx.pointsOfSale.find((p) => p.user.id === ctx.pointOfSaleUsers[0].id);
      await User.update(memberUserWithEan.id, { deleted: true });

      try {
        const res = await request(ctx.app)
          .post('/authentication/ean')
          .set('Authorization', `Bearer ${posUserToken}`)
          .send({ ...validEanRequest, posId: pos.id });

        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials.',
        });
      } finally {
        await User.update(memberUserWithEan.id, { deleted: false });
      }
    });
  });
});
