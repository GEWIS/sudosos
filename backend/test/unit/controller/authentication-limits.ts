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

import express, { Application } from 'express';
import { expect } from 'chai';
import sinon from 'sinon';
import { DataSource } from 'typeorm';
import { Client } from 'ldapts';
import { SwaggerSpecification } from 'swagger-model-validator';
import { Application as SudoSOSApplication, setupExpress } from '../../../src';
import Config from '../../../src/config';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import TokenHandler from '../../../src/authentication/token-handler';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import User, { UserType } from '../../../src/entity/user/user';
import MemberUser from '../../../src/entity/user/member-user';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import LocalAuthenticator from '../../../src/entity/authenticator/local-authenticator';
import KeyAuthenticator from '../../../src/entity/authenticator/key-authenticator';
import PinAuthenticator from '../../../src/entity/authenticator/pin-authenticator';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import EanAuthenticator from '../../../src/entity/authenticator/ean-authenticator';
import AuthenticationService from '../../../src/service/authentication-service';
import AuthenticationController from '../../../src/controller/authentication-controller';
import AuthenticationSecureController from '../../../src/controller/authentication-secure-controller';
import MemberAuthenticationSecureController from '../../../src/controller/member-authentication-secure-controller';
import GewisAuthenticationController from '../../../src/gewis/controller/gewis-authentication-controller';
import { resetAuthenticationLimits } from '../../../src/helpers/authentication-limits';
import { request } from '../../helpers/request';
import { truncateAllTables } from '../../helpers/database-helpers';
import {
  finishTestDB,
  restoreLDAPEnv,
  setDefaultLDAPEnv,
  storeLDAPEnv,
} from '../../helpers/test-helpers';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';

describe('Authentication rate limits', () => {
  let ctx: {
    connection: DataSource;
    app: Application;
    specification: SwaggerSpecification;
    tokenHandler: TokenHandler;
    roleManager: RoleManager;
    localUser: User;
    localUser2: User;
    memberUser: User;
    memberUserEntity: MemberUser;
    pointOfSale: PointOfSale;
    posUserToken: string;
  };

  beforeEach(() => {
    resetAuthenticationLimits();
  });

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();
    await ensureProductionRoles();

    const localUser = await User.save({
      firstName: 'Limits Local',
      email: 'limits-local@gewis.nl',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    } as User);
    const localUser2 = await User.save({
      firstName: 'Limits Local Two',
      email: 'limits-local-2@gewis.nl',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    } as User);

    const authenticationService = new AuthenticationService();
    await authenticationService.setUserAuthenticationHash(localUser, 'correct-local', LocalAuthenticator, localUser);
    await authenticationService.setUserAuthenticationHash(localUser2, 'correct-local-2', LocalAuthenticator, localUser2);
    await authenticationService.setUserAuthenticationHash(localUser, 'correct-key', KeyAuthenticator, localUser);

    const memberUser = await User.save({
      firstName: 'Limits Member',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User);
    const memberUserEntity = await MemberUser.save({
      user: memberUser,
      memberId: 4242,
    } as MemberUser);
    await authenticationService.setUserAuthenticationHash(memberUser, '1234', PinAuthenticator, memberUser);
    await NfcAuthenticator.save({ userId: memberUser.id, nfcCode: 'valid-limits-nfc-code' });
    await EanAuthenticator.save({ userId: memberUser.id, eanCode: 'valid-limits-ean-code' });

    const posUser = await User.save({
      firstName: 'Limits POS',
      type: UserType.POINT_OF_SALE,
      active: true,
      tosRequired: false,
    } as User);
    const pointOfSale = await PointOfSale.save({
      owner: memberUser,
      user: posUser,
      currentRevision: 1,
    });

    const roleManager = await new RoleManager().initialize();
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const posUserToken = await signTokenFor(posUser, tokenHandler);

    const app = express();
    const specification = await Swagger.initialize(app);
    const authController = new AuthenticationController({ specification, roleManager }, tokenHandler);
    const gewisController = new GewisAuthenticationController({ specification, roleManager }, tokenHandler, 'secret');
    const authSecureController = new AuthenticationSecureController({ specification, roleManager }, tokenHandler);
    const memberController = new MemberAuthenticationSecureController({ specification, roleManager }, tokenHandler);

    app.use(express.json());
    app.use('/authentication', authController.getRouter());
    app.use('/authentication', gewisController.getRouter());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/authentication', authSecureController.getRouter());
    app.use('/authentication', memberController.getRouter());

    ctx = {
      connection,
      app,
      specification,
      tokenHandler,
      roleManager,
      localUser,
      localUser2,
      memberUser,
      memberUserEntity,
      pointOfSale,
      posUserToken,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  async function buildExpressApp(): Promise<Application> {
    const application = {} as SudoSOSApplication;
    const swaggerStub = sinon.stub(Swagger, 'initialize').resolves(ctx.specification);
    try {
      await setupExpress(application);
    } finally {
      swaggerStub.restore();
    }
    const authController = new AuthenticationController(
      { specification: ctx.specification, roleManager: ctx.roleManager }, ctx.tokenHandler,
    );
    application.app.use('/authentication', authController.getRouter());
    return application.app;
  }

  describe('POST /authentication/local', () => {
    it('should refuse the eleventh wrong password', async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
        expect(res.status).to.equal(401);
      }

      const blocked = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
      expect(blocked.status).to.equal(429);
      expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
    });

    it('should answer an unknown account the same way', async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: 'limits-unknown@gewis.nl', password: 'wrong-password' });
        expect(res.status).to.equal(401);
        expect(res.body.code).to.equal('INVALID_CREDENTIALS');
      }

      const blocked = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail: 'limits-unknown@gewis.nl', password: 'wrong-password' });
      expect(blocked.status).to.equal(429);
      expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
    });

    it('should keep another account at the same address available', async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
        expect(res.status).to.equal(401);
      }
      const blocked = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
      expect(blocked.status).to.equal(429);

      const other = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail: ctx.localUser2.email, password: 'wrong-password' });
      expect(other.status).to.equal(401);
    });

    it('should reset the account count after a successful sign-in', async () => {
      for (let attempt = 0; attempt < 9; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
        expect(res.status).to.equal(401);
      }

      const success = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail: ctx.localUser.email, password: 'correct-local' });
      expect(success.status).to.equal(200);

      for (let attempt = 0; attempt < 10; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
        expect(res.status).to.equal(401);
      }

      const blocked = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
      expect(blocked.status).to.equal(429);
    });
  });

  describe('POST /authentication/key', () => {
    it('should limit key login attempts', async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/key')
          .send({ userId: ctx.localUser.id, key: 'wrong-key' });
        expect(res.status).to.equal(401);
      }

      const blocked = await request(ctx.app)
        .post('/authentication/key')
        .send({ userId: ctx.localUser.id, key: 'wrong-key' });
      expect(blocked.status).to.equal(429);
      expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
    });
  });

  describe('PUT /authentication/local', () => {
    it('should limit reset-token redemption attempts per account', async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const res = await request(ctx.app)
          .put('/authentication/local')
          .send({
            accountMail: ctx.localUser.email,
            token: 'wrong-reset-token',
            password: 'StrongPassword1!',
          });
        expect(res.status).to.equal(401);
        expect(res.body.code).to.equal('INVALID_RESET_TOKEN');
      }

      const blocked = await request(ctx.app)
        .put('/authentication/local')
        .send({
          accountMail: ctx.localUser.email,
          token: 'wrong-reset-token',
          password: 'StrongPassword1!',
        });
      expect(blocked.status).to.equal(429);
      expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
    });
  });

  describe('LDAP login', () => {
    it('should share one count between both LDAP endpoints', async () => {
      const ldapEnv = storeLDAPEnv();
      setDefaultLDAPEnv();
      const bindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const searchStub = sinon.stub(Client.prototype, 'search').resolves({
        searchReferences: [],
        searchEntries: [],
      });
      resetAuthenticationLimits();

      try {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const res = await request(ctx.app)
            .post('/authentication/ldap')
            .send({ accountName: 'm-limits', password: 'wrong-password' });
          expect(res.status).to.equal(401);
        }
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const res = await request(ctx.app)
            .post('/authentication/gewis/ldap')
            .send({ accountName: 'm-limits', password: 'wrong-password' });
          expect(res.status).to.equal(401);
        }

        const blocked = await request(ctx.app)
          .post('/authentication/ldap')
          .send({ accountName: 'm-limits', password: 'wrong-password' });
        expect(blocked.status).to.equal(429);
        expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
        expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
      } finally {
        bindStub.restore();
        searchStub.restore();
        restoreLDAPEnv(ldapEnv);
        resetAuthenticationLimits();
      }
    });
  });

  describe('per-address limit', () => {
    it('should trigger across different accounts above AUTH_ATTEMPTS_PER_ADDRESS', async () => {
      const originalAttempts = process.env.AUTH_ATTEMPTS_PER_ADDRESS;
      process.env.AUTH_ATTEMPTS_PER_ADDRESS = '2';
      try {
        const first = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
        expect(first.status).to.equal(401);

        const second = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser2.email, password: 'wrong-password' });
        expect(second.status).to.equal(401);

        const blocked = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: 'limits-unknown@gewis.nl', password: 'wrong-password' });
        expect(blocked.status).to.equal(429);
        expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
        expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
      } finally {
        if (originalAttempts === undefined) {
          delete process.env.AUTH_ATTEMPTS_PER_ADDRESS;
        } else {
          process.env.AUTH_ATTEMPTS_PER_ADDRESS = originalAttempts;
        }
        resetAuthenticationLimits();
      }
    });

    it('should not burn the shared address limit when a locked account keeps retrying', async () => {
      const originalAttempts = process.env.AUTH_ATTEMPTS_PER_ADDRESS;
      process.env.AUTH_ATTEMPTS_PER_ADDRESS = '11';
      resetAuthenticationLimits();

      try {
        for (let attempt = 0; attempt < 10; attempt += 1) {
          const res = await request(ctx.app)
            .post('/authentication/local')
            .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
          expect(res.status).to.equal(401);
        }

        // Retries on the already-locked account must be rejected without touching the address counter.
        for (let retry = 0; retry < 5; retry += 1) {
          const blocked = await request(ctx.app)
            .post('/authentication/local')
            .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
          expect(blocked.status).to.equal(429);
        }

        const other = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser2.email, password: 'correct-local-2' });
        expect(other.status).to.equal(200);
      } finally {
        if (originalAttempts === undefined) {
          delete process.env.AUTH_ATTEMPTS_PER_ADDRESS;
        } else {
          process.env.AUTH_ATTEMPTS_PER_ADDRESS = originalAttempts;
        }
        resetAuthenticationLimits();
      }
    });

    it('should not exhaust AUTH_ATTEMPTS_PER_ADDRESS through successful sign-ins', async () => {
      const originalAttempts = process.env.AUTH_ATTEMPTS_PER_ADDRESS;
      process.env.AUTH_ATTEMPTS_PER_ADDRESS = '2';
      resetAuthenticationLimits();

      try {
        for (let attempt = 0; attempt < 5; attempt += 1) {
          const res = await request(ctx.app)
            .post('/authentication/local')
            .send({ accountMail: ctx.localUser.email, password: 'correct-local' });
          expect(res.status).to.equal(200);
        }

        const other = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: ctx.localUser2.email, password: 'correct-local-2' });
        expect(other.status).to.equal(200);
      } finally {
        if (originalAttempts === undefined) {
          delete process.env.AUTH_ATTEMPTS_PER_ADDRESS;
        } else {
          process.env.AUTH_ATTEMPTS_PER_ADDRESS = originalAttempts;
        }
        resetAuthenticationLimits();
      }
    });

    it('should fall back to the default limit when AUTH_ATTEMPTS_PER_ADDRESS is non-positive', () => {
      const originalAttempts = process.env.AUTH_ATTEMPTS_PER_ADDRESS;
      try {
        process.env.AUTH_ATTEMPTS_PER_ADDRESS = '0';
        expect(Config.get().auth.attemptsPerAddress).to.equal(100);
        process.env.AUTH_ATTEMPTS_PER_ADDRESS = '-5';
        expect(Config.get().auth.attemptsPerAddress).to.equal(100);
      } finally {
        if (originalAttempts === undefined) {
          delete process.env.AUTH_ATTEMPTS_PER_ADDRESS;
        } else {
          process.env.AUTH_ATTEMPTS_PER_ADDRESS = originalAttempts;
        }
        resetAuthenticationLimits();
      }
    });

    it('should be skipped in production without TRUST_PROXY_HOPS', async () => {
      const originalNodeEnv = process.env.NODE_ENV;
      const originalTrustProxyHops = process.env.TRUST_PROXY_HOPS;
      const originalAttempts = process.env.AUTH_ATTEMPTS_PER_ADDRESS;
      process.env.NODE_ENV = 'production';
      delete process.env.TRUST_PROXY_HOPS;
      process.env.AUTH_ATTEMPTS_PER_ADDRESS = '1';
      resetAuthenticationLimits();

      try {
        const mails = [ctx.localUser.email, ctx.localUser2.email, 'limits-unknown@gewis.nl'];
        for (const accountMail of mails) {
          const res = await request(ctx.app)
            .post('/authentication/local')
            .send({ accountMail, password: 'wrong-password' });
          expect(res.status).to.equal(401);
        }
      } finally {
        process.env.NODE_ENV = originalNodeEnv;
        if (originalTrustProxyHops === undefined) {
          delete process.env.TRUST_PROXY_HOPS;
        } else {
          process.env.TRUST_PROXY_HOPS = originalTrustProxyHops;
        }
        if (originalAttempts === undefined) {
          delete process.env.AUTH_ATTEMPTS_PER_ADDRESS;
        } else {
          process.env.AUTH_ATTEMPTS_PER_ADDRESS = originalAttempts;
        }
        resetAuthenticationLimits();
      }
    });
  });

  describe('TRUST_PROXY_HOPS', () => {
    it('should count two forwarded addresses separately with one hop', async () => {
      const originalTrustProxyHops = process.env.TRUST_PROXY_HOPS;
      const originalAttempts = process.env.AUTH_ATTEMPTS_PER_ADDRESS;
      process.env.TRUST_PROXY_HOPS = '1';
      process.env.AUTH_ATTEMPTS_PER_ADDRESS = '1';
      resetAuthenticationLimits();

      try {
        const app = await buildExpressApp();

        const first = await request(app)
          .post('/authentication/local')
          .set('X-Forwarded-For', '198.51.100.10')
          .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
        expect(first.status).to.equal(401);

        const sameAddress = await request(app)
          .post('/authentication/local')
          .set('X-Forwarded-For', '198.51.100.10')
          .send({ accountMail: ctx.localUser2.email, password: 'wrong-password' });
        expect(sameAddress.status).to.equal(429);

        const otherAddress = await request(app)
          .post('/authentication/local')
          .set('X-Forwarded-For', '198.51.100.11')
          .send({ accountMail: ctx.localUser2.email, password: 'wrong-password' });
        expect(otherAddress.status).to.equal(401);
      } finally {
        if (originalTrustProxyHops === undefined) {
          delete process.env.TRUST_PROXY_HOPS;
        } else {
          process.env.TRUST_PROXY_HOPS = originalTrustProxyHops;
        }
        if (originalAttempts === undefined) {
          delete process.env.AUTH_ATTEMPTS_PER_ADDRESS;
        } else {
          process.env.AUTH_ATTEMPTS_PER_ADDRESS = originalAttempts;
        }
        resetAuthenticationLimits();
      }
    });

    it('should ignore the forwarded header without it', async () => {
      const originalTrustProxyHops = process.env.TRUST_PROXY_HOPS;
      const originalAttempts = process.env.AUTH_ATTEMPTS_PER_ADDRESS;
      delete process.env.TRUST_PROXY_HOPS;
      process.env.AUTH_ATTEMPTS_PER_ADDRESS = '1';
      resetAuthenticationLimits();

      try {
        const app = await buildExpressApp();

        const first = await request(app)
          .post('/authentication/local')
          .set('X-Forwarded-For', '198.51.100.10')
          .send({ accountMail: ctx.localUser.email, password: 'wrong-password' });
        expect(first.status).to.equal(401);

        const second = await request(app)
          .post('/authentication/local')
          .set('X-Forwarded-For', '198.51.100.11')
          .send({ accountMail: ctx.localUser2.email, password: 'wrong-password' });
        expect(second.status).to.equal(429);
      } finally {
        if (originalTrustProxyHops === undefined) {
          delete process.env.TRUST_PROXY_HOPS;
        } else {
          process.env.TRUST_PROXY_HOPS = originalTrustProxyHops;
        }
        if (originalAttempts === undefined) {
          delete process.env.AUTH_ATTEMPTS_PER_ADDRESS;
        } else {
          process.env.AUTH_ATTEMPTS_PER_ADDRESS = originalAttempts;
        }
        resetAuthenticationLimits();
      }
    });
  });

  describe('PIN login', () => {
    it('should share one count between both PIN endpoints and refuse the sixth attempt', async () => {
      for (let attempt = 0; attempt < 5; attempt += 1) {
        const path = attempt % 2 === 0 ? '/authentication/pin' : '/authentication/member/pin';
        const body = path === '/authentication/pin'
          ? { userId: ctx.memberUser.id, pin: '0000', posId: ctx.pointOfSale.id }
          : { memberId: ctx.memberUserEntity.memberId, pin: '0000', posId: ctx.pointOfSale.id };
        const res = await request(ctx.app)
          .post(path)
          .set('Authorization', `Bearer ${ctx.posUserToken}`)
          .send(body);
        expect(res.status).to.equal(401);
      }

      const blocked = await request(ctx.app)
        .post('/authentication/member/pin')
        .set('Authorization', `Bearer ${ctx.posUserToken}`)
        .send({ memberId: ctx.memberUserEntity.memberId, pin: '1234', posId: ctx.pointOfSale.id });
      expect(blocked.status).to.equal(429);
      expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
    });

    it('should reset the count after a correct PIN', async () => {
      for (let attempt = 0; attempt < 4; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/pin')
          .set('Authorization', `Bearer ${ctx.posUserToken}`)
          .send({ userId: ctx.memberUser.id, pin: '0000', posId: ctx.pointOfSale.id });
        expect(res.status).to.equal(401);
      }

      const success = await request(ctx.app)
        .post('/authentication/member/pin')
        .set('Authorization', `Bearer ${ctx.posUserToken}`)
        .send({ memberId: ctx.memberUserEntity.memberId, pin: '1234', posId: ctx.pointOfSale.id });
      expect(success.status).to.equal(200);

      for (let attempt = 0; attempt < 5; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/pin')
          .set('Authorization', `Bearer ${ctx.posUserToken}`)
          .send({ userId: ctx.memberUser.id, pin: '0000', posId: ctx.pointOfSale.id });
        expect(res.status).to.equal(401);
      }

      const blocked = await request(ctx.app)
        .post('/authentication/pin')
        .set('Authorization', `Bearer ${ctx.posUserToken}`)
        .send({ userId: ctx.memberUser.id, pin: '0000', posId: ctx.pointOfSale.id });
      expect(blocked.status).to.equal(429);
    });
  });

  describe('NFC and EAN login', () => {
    it('should not count successful scans against the scan limit', async () => {
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/nfc')
          .set('Authorization', `Bearer ${ctx.posUserToken}`)
          .send({ nfcCode: 'valid-limits-nfc-code', posId: ctx.pointOfSale.id });
        expect(res.status).to.equal(200);
      }
      for (let attempt = 0; attempt < 20; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/ean')
          .set('Authorization', `Bearer ${ctx.posUserToken}`)
          .send({ eanCode: 'valid-limits-ean-code', posId: ctx.pointOfSale.id });
        expect(res.status).to.equal(200);
      }
    });

    it('should limit failed scans per till', async () => {
      for (let attempt = 0; attempt < 15; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/nfc')
          .set('Authorization', `Bearer ${ctx.posUserToken}`)
          .send({ nfcCode: 'missing-nfc-code', posId: ctx.pointOfSale.id });
        expect(res.status).to.equal(401);
      }
      for (let attempt = 0; attempt < 15; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/ean')
          .set('Authorization', `Bearer ${ctx.posUserToken}`)
          .send({ eanCode: 'missing-ean-code', posId: ctx.pointOfSale.id });
        expect(res.status).to.equal(401);
      }

      const blocked = await request(ctx.app)
        .post('/authentication/nfc')
        .set('Authorization', `Bearer ${ctx.posUserToken}`)
        .send({ nfcCode: 'missing-nfc-code', posId: ctx.pointOfSale.id });
      expect(blocked.status).to.equal(429);
      expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
    });
  });

  describe('POST /authentication/local/reset', () => {
    it('should limit reset requests per address', async () => {
      for (let attempt = 0; attempt < 10; attempt += 1) {
        const res = await request(ctx.app)
          .post('/authentication/local/reset')
          .send({ accountMail: `limits-missing-${attempt}@gewis.nl` });
        expect(res.status).to.equal(204);
      }

      const blocked = await request(ctx.app)
        .post('/authentication/local/reset')
        .send({ accountMail: 'limits-missing-final@gewis.nl' });
      expect(blocked.status).to.equal(429);
      expect(blocked.body.code).to.equal('TOO_MANY_REQUESTS');
      expect(Number(blocked.headers['retry-after'])).to.be.greaterThan(0);
    });
  });
});
