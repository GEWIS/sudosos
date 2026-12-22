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
import { request } from '../../helpers/request';

import { SwaggerSpecification } from 'swagger-model-validator';
import { DataSource } from 'typeorm';
import log4js from 'log4js';
import sinon from 'sinon';
import { Client } from 'ldapts';
import User, { UserType } from '../../../src/entity/user/user';
import MemberUser from '../../../src/entity/user/member-user';
import TokenHandler from '../../../src/authentication/token-handler';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import AuthenticationController from '../../../src/controller/authentication-controller';
import AuthenticationMockRequest from '../../../src/controller/request/authentication-mock-request';
import RoleManager from '../../../src/rbac/role-manager';
import AuthenticationResponse from '../../../src/controller/response/authentication-response';
import { AuthenticationResult } from '../../../src/service/authentication-service';
import AuthenticationLDAPRequest from '../../../src/controller/request/authentication-ldap-request';
import userIsAsExpected from '../../helpers/authentication-helpers';
import AuthenticationLocalRequest from '../../../src/controller/request/authentication-local-request';
import LocalAuthenticator from '../../../src/entity/authenticator/local-authenticator';
import ResetLocalRequest from '../../../src/controller/request/reset-local-request';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import AuthenticationService from '../../../src/service/authentication-service';
import AuthenticationResetTokenRequest from '../../../src/controller/request/authentication-reset-token-request';
import KeyAuthenticator from '../../../src/entity/authenticator/key-authenticator';
import AuthenticationKeyRequest from '../../../src/controller/request/authentication-key-request';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { UserSeeder } from '../../seed';
import { ensureProductionRoles } from '../../helpers/user-factory';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import ResetToken from '../../../src/entity/authenticator/reset-token';
import Notifier from '../../../src/notifications';
import Config from '../../../src/config';

describe('AuthenticationController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    tokenHandler: TokenHandler,
    roleManager: RoleManager,
    specification: SwaggerSpecification,
    controller: AuthenticationController,
    user: User,
    user2: User,
    user3: User,
    posUser: User,
    request: AuthenticationMockRequest,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    // Initialize ServerSettingsStore for tests
    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    await ensureProductionRoles();

    // Initialize context
    ctx = {
      connection: connection,
      app: express(),
      specification: undefined,
      controller: undefined,
      tokenHandler: new TokenHandler({
        algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
      }),
      roleManager: await new RoleManager().initialize(),
      user: await User.save({
        firstName: 'Roy',
        email: 'Roy@gewis.nl',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      } as User),
      user2: await User.save({
        firstName: 'Roy Clone',
        email: 'Roy39@gewis.nl',
        type: UserType.LOCAL_ADMIN,
        active: true,
        tosRequired: true,
      } as User),
      user3: await User.save({
        firstName: 'Roy Clone',
        email: 'Roy41@gewis.nl',
        type: UserType.LOCAL_ADMIN,
        active: true,
        tosRequired: true,
      } as User),
      posUser: await User.save({
        firstName: 'POS User',
        type: UserType.POINT_OF_SALE,
        active: true,
        tosRequired: false,
      } as User),
      request: {
        userId: 1,
        nonce: 'test',
      },
    };

    // Linked so logging in as ctx.user should surface a memberId (see testHashAuthentication).
    await MemberUser.save({
      userId: ctx.user.id,
      user: ctx.user,
      memberId: 1234,
    } as MemberUser);

    const userSeeder = new UserSeeder();
    await userSeeder.seedHashAuthenticator([ctx.user, ctx.user2], LocalAuthenticator);
    await userSeeder.seedHashAuthenticator([ctx.user, ctx.user2], KeyAuthenticator);
    await userSeeder.seedHashAuthenticator([ctx.posUser], KeyAuthenticator);

    // Silent in-dependency logs unless really wanted by the environment.
    const logger = log4js.getLogger('Console');
    logger.level = process.env.LOG_LEVEL;
    console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);

    ctx.specification = await Swagger.initialize(ctx.app);
    ctx.controller = new AuthenticationController({
      specification: ctx.specification,
      roleManager: ctx.roleManager,
    }, ctx.tokenHandler);

    ctx.app.use(express.json());
    ctx.app.use('/authentication', ctx.controller.getRouter());
  });
  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /authentication/public', () => {
    it('should return HTTP 200 and JWT public key', async () => {
      const res = await request(ctx.app)
        .get('/authentication/public');
      expect(res.status).to.equal(200);
      expect(res.body).to.equal(ctx.tokenHandler.getOptions().publicKey);
    });
  });

  describe('POST /authentication/mock', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .post('/authentication/mock')
        .send(ctx.request);
      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
    });
    it('should be able to create token', async () => {
      const res = await request(ctx.app)
        .post('/authentication/mock')
        .send(ctx.request);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'AuthenticationResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const auth = res.body as AuthenticationResponse;
      const promise = ctx.tokenHandler.verifyToken(auth.token);
      await expect(promise).to.eventually.be.fulfilled;

      const token = await promise;
      // LOCAL_USER gets production roles but no maintenance override
      expect(token.roles).to.not.be.empty;
      expect(token.overrideMaintenance).to.be.false;
      expect(auth.rolesWithPermissions.length).to.be.greaterThan(0);
    });
    it('should contain the correct roles', async () => {
      // LOCAL_USER gets production roles (User, Local User, Buyer, AuthorizedBuyer)
      let res = await request(ctx.app)
        .post('/authentication/mock')
        .send(ctx.request);
      expect(res.status).to.equal(200);

      let auth = res.body as AuthenticationResponse;
      let token = await ctx.tokenHandler.verifyToken(auth.token);
      expect(token.roles).to.include('User');
      expect(token.overrideMaintenance).to.be.false;

      // LOCAL_ADMIN gets Super admin + User, including maintenance override
      const req = {
        ...ctx.request,
        userId: 2,
      };
      res = await request(ctx.app)
        .post('/authentication/mock')
        .send(req);
      expect(res.status).to.equal(200);

      auth = res.body as AuthenticationResponse;
      token = await ctx.tokenHandler.verifyToken(auth.token);
      expect(token.roles).to.include('Super admin');
      expect(token.roles).to.include('User');
      expect(token.overrideMaintenance).to.be.true;
      expect(auth.rolesWithPermissions.length).to.be.greaterThan(0);
      expect(auth.rolesWithPermissions.map((r) => r.name)).to.include('Super admin');
    });
    it('should give an HTTP 403 when not in development/test environment', async () => {
      const env = process.env.NODE_ENV;
      process.env.NODE_ENV = 'production';

      const res = await request(ctx.app)
        .post('/authentication/mock')
        .send(ctx.request);
      expect(res.status).to.equal(403);

      process.env.NODE_ENV = env;
    });
    it('should give an HTTP 403 when user does not exist', async () => {
      const req = { ...ctx.request, userId: 10 };

      const res = await request(ctx.app)
        .post('/authentication/mock')
        .send(req);
      expect(res.status).to.equal(403);
    });
  });

  function testHashAuthentication(type: string, right: any, wrong: any) {
    it('should return an HTTP 200 and User if correct', async () => {
      const res = await request(ctx.app)
        .post(`/authentication/${type}`)
        .send(right);
      expect(res.status).to.equal(200);
      expect((res.body as AuthenticationResponse).user.id).to.be.equal(1);
      // Regression: the User query backing this login must load the memberUser
      // relation, or the response (and the JWT it signs) has no memberId at all.
      expect((res.body as AuthenticationResponse).user.memberId).to.be.equal(1234);
    });
    it('should return an HTTP 401 if incorrect', async () => {
      const res = await request(ctx.app)
        .post(`/authentication/${type}`)
        .send(wrong);
      expect(res.status).to.equal(401);
    });
  }

  describe('POST /authentication/local', () => {
    const validLocalRequest: AuthenticationLocalRequest = {
      accountMail: 'Roy@gewis.nl',
      password: '1',
    };
    testHashAuthentication('local', validLocalRequest, { ...validLocalRequest, password: '2' });
    it('should return an HTTP 401 if user does not exist', async () => {
      const accountMail = 'fake@gewis.nl';
      const res = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail, password: '1' });
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });
    it('should return an HTTP 401 if user does not have a password', async () => {
      const res = await request(ctx.app)
        .post('/authentication/local')
        .send({ accountMail: 'Roy41@gewis.nl', password: '1' } as AuthenticationLocalRequest);
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });
    it('should match local user types only when a member shares the same email', async () => {
      const sharedMail = 'shared-local-member@gewis.nl';
      const member = await User.save({
        firstName: 'SharedMember',
        email: sharedMail,
        type: UserType.MEMBER,
        active: true,
        tosRequired: true,
      } as User);
      const localUser = await User.save({
        firstName: 'SharedLocal',
        email: sharedMail,
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      } as User);
      const authService = new AuthenticationService();
      await authService.setUserAuthenticationHash(member, 'member-pw', LocalAuthenticator, member);
      await authService.setUserAuthenticationHash(localUser, 'local-pw', LocalAuthenticator, localUser);
      try {
        const memberRes = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: sharedMail, password: 'member-pw' } as AuthenticationLocalRequest);
        expect(memberRes.status).to.equal(401);

        const localRes = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: sharedMail, password: 'local-pw' } as AuthenticationLocalRequest);
        expect(localRes.status).to.equal(200);
        expect((localRes.body as AuthenticationResponse).user.id).to.equal(localUser.id);

        const mixedCaseRes = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: sharedMail.toUpperCase(), password: 'local-pw' } as AuthenticationLocalRequest);
        expect(mixedCaseRes.status).to.equal(200);
        expect((mixedCaseRes.body as AuthenticationResponse).user.id).to.equal(localUser.id);
      } finally {
        await LocalAuthenticator.delete({ userId: member.id });
        await LocalAuthenticator.delete({ userId: localUser.id });
        await User.delete(member.id);
        await User.delete(localUser.id);
      }
    });
    it('should return an HTTP 401 for an inactive LOCAL_ADMIN account', async () => {
      const mail = 'inactive-admin@gewis.nl';
      const inactiveAdmin = await User.save({
        firstName: 'InactiveAdmin',
        email: mail,
        type: UserType.LOCAL_ADMIN,
        active: false,
        tosRequired: true,
      } as User);
      await new AuthenticationService().setUserAuthenticationHash(inactiveAdmin, 'admin-pw', LocalAuthenticator, inactiveAdmin);
      try {
        const res = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: mail, password: 'admin-pw' } as AuthenticationLocalRequest);
        expect(res.status).to.equal(401);
      } finally {
        await LocalAuthenticator.delete({ userId: inactiveAdmin.id });
        await User.delete(inactiveAdmin.id);
      }
    });
    it('should return an HTTP 401 for an empty accountMail even if a local user has an empty email', async () => {
      const emptyMailLocal = await User.save({
        firstName: 'EmptyMailLocal',
        email: '',
        type: UserType.LOCAL_USER,
        active: true,
        tosRequired: true,
      } as User);
      const authService = new AuthenticationService();
      await authService.setUserAuthenticationHash(emptyMailLocal, 'empty-pw', LocalAuthenticator, emptyMailLocal);
      try {
        const res = await request(ctx.app)
          .post('/authentication/local')
          .send({ accountMail: '', password: 'empty-pw' } as AuthenticationLocalRequest);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials.',
        });
      } finally {
        await LocalAuthenticator.delete({ userId: emptyMailLocal.id });
        await User.delete(emptyMailLocal.id);
      }
    });
  });

  describe('POST /authentication/key', () => {
    const validKeyRequest: AuthenticationKeyRequest = {
      userId: 1,
      key: '1',
    };

    testHashAuthentication('key', validKeyRequest, { ...validKeyRequest, key: '2' });

    it('should return an HTTP 401 if user does not exist', async () => {
      const userId = 0;
      const res = await request(ctx.app)
        .post('/authentication/key')
        .send({ userId, key: '1' } as AuthenticationKeyRequest);
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });

    it('should return an HTTP 401 if user does not have a key', async () => {
      const res = await request(ctx.app)
        .post('/authentication/key')
        .send({ userId: 3, key: '1' } as AuthenticationKeyRequest);
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });

    describe('HashAuthentication posId handling', () => {
      let hashAuthStub: sinon.SinonStub;

      beforeEach(() => {
        // Mock the HashAuthentication method
        hashAuthStub = sinon.stub(AuthenticationService.prototype, 'HashAuthentication')
          .resolves({
            user: ctx.user,
            token: 'test-token',
            roles: [],
            organs: [],
          } as AuthenticationResult);
      });

      afterEach(() => {
        if (hashAuthStub) {
          hashAuthStub.restore();
        }
      });

      it('should call HashAuthentication with correct posId when user is a POS', async () => {
        await PointOfSale.save({
          owner: ctx.user,
          user: ctx.posUser,
          currentRevision: 1,
        });

        // Ensure a KeyAuthenticator exists for the POS user so the controller reaches HashAuthentication
        await KeyAuthenticator.save({
          user: ctx.posUser,
          userId: ctx.posUser.id,
          hash: 'dummy-hash',
        } as KeyAuthenticator);

        const keyRequest: AuthenticationKeyRequest = {
          userId: ctx.posUser.id,
          key: '1',
        };

        await request(ctx.app)
          .post('/authentication/key')
          .send(keyRequest);

        // Verify HashAuthentication was called
        expect(hashAuthStub.calledOnce).to.be.true;
        const callArgs = hashAuthStub.getCall(0).args;
        expect(callArgs[0]).to.equal('1');
        expect(callArgs[2]).to.deep.include({ roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler });
      });

      it('should call HashAuthentication without a posId when user is not a POS', async () => {
        // Ensure a KeyAuthenticator exists for the user so the controller reaches HashAuthentication
        await KeyAuthenticator.save({
          user: ctx.user,
          userId: ctx.user.id,
          hash: 'dummy-hash',
        } as KeyAuthenticator);

        const keyRequest: AuthenticationKeyRequest = {
          userId: ctx.user.id,
          key: '1',
        };

        await request(ctx.app)
          .post('/authentication/key')
          .send(keyRequest);

        // Verify HashAuthentication was called without posId (undefined)
        expect(hashAuthStub.calledOnce).to.be.true;
        const callArgs = hashAuthStub.getCall(0).args;
        expect(callArgs[0]).to.equal('1');
        expect(callArgs[2]).to.deep.include({ roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler });
        expect(callArgs[3]).to.be.undefined; // posId should be undefined for non-POS users
      });
    });
  });

  describe('POST /authentication/ldap', () => {
    const stubs: sinon.SinonStub[] = [];

    const validADUser = {
      dn: 'CN=Sudo SOS (m4141),OU=Member accounts,DC=gewiswg,DC=gewis,DC=nl',
      memberOfFlattened: [
        'CN=Domain Users,CN=Users,DC=gewiswg,DC=gewis,DC=nl',
      ],
      givenName: 'Sudo',
      sn: 'SOS',
      objectGUID: Buffer.from('11', 'hex'),
      sAMAccountName: 'm4141',
      mail: 'm4141@gewis.nl',
    };

    afterEach(() => {
      process.env.LDAP_SERVER_URL = undefined;
      process.env.LDAP_BASE = undefined;
      process.env.LDAP_USER_FILTER = undefined;
      process.env.LDAP_BIND_USER = undefined;
      process.env.LDAP_BIND_PW = undefined;
      stubs.forEach((stub) => stub.restore());
      stubs.splice(0, stubs.length);
    });

    const validLDAPRequest: AuthenticationLDAPRequest = {
      accountName: 'm4141',
      password: 'This is correct',
    };

    function stubLDAP(searchEntries: any[]) {
      // Stub LDAP functions
      process.env.LDAP_SERVER_URL = 'ldaps://gewisdc03.gewis.nl:636';
      process.env.LDAP_BASE = 'DC=gewiswg,DC=gewis,DC=nl';
      process.env.LDAP_USER_FILTER = '(&(objectClass=user)(objectCategory=person)(memberOf:1.2.840.113556.1.4.1941:=CN=PRIV - SudoSOS Users,OU=Privileges,OU=Groups,DC=gewiswg,DC=gewis,DC=nl)(mail=*)(sAMAccountName=%u))';
      process.env.LDAP_BIND_USER = 'CN=Service account SudoSOS,OU=Service Accounts,OU=Special accounts,DC=gewiswg,DC=gewis,DC=nl';
      process.env.LDAP_BIND_PW = 'BIND PW';
      const original = Config.get();
      stubs.push(sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: true },
      }));
      const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({ searchReferences: [], searchEntries });
      stubs.push(clientBindStub);
      stubs.push(clientSearchStub);
    }

    it('should return an HTTP 200 and the user if correct login', async () => {
      stubLDAP([validADUser]);

      const res = await request(ctx.app)
        .post('/authentication/ldap')
        .send(validLDAPRequest);
      userIsAsExpected((res.body as AuthenticationResponse).user, validADUser);
      expect(res.status).to.equal(200);
    });

    it('should return an HTTP 401 if the login is incorrect', async () => {
      stubLDAP([]);
      const res = await request(ctx.app)
        .post('/authentication/ldap')
        .send(validLDAPRequest);
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });

    it('should return an HTTP 401 if the bound user is deleted', async () => {
      stubLDAP([validADUser]);
      const first = await request(ctx.app)
        .post('/authentication/ldap')
        .send(validLDAPRequest);
      expect(first.status).to.equal(200);
      const userId = (first.body as AuthenticationResponse).user.id;

      await User.update(userId, { deleted: true });
      try {
        const res = await request(ctx.app)
          .post('/authentication/ldap')
          .send(validLDAPRequest);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials.',
        });
      } finally {
        await User.update(userId, { deleted: false });
      }
    });

    it('should return an HTTP 503 when LDAP authentication is disabled', async () => {
      const original = Config.get();
      const stub = sinon.stub(Config, 'get').returns({
        ...original,
        ldap: { ...original.ldap, enabled: false },
      });
      try {
        const res = await request(ctx.app)
          .post('/authentication/ldap')
          .send(validLDAPRequest);
        expect(res.status).to.equal(503);
        expect(res.body).to.deep.equal({
          code: 'LDAP_DISABLED',
          message: 'LDAP authentication is disabled.',
        });
      } finally {
        stub.restore();
      }
    });
  });

  describe('GET /authentication/providers', () => {
    it('should report whether LDAP authentication is enabled', async () => {
      const res = await request(ctx.app).get('/authentication/providers');
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ ldap: Config.get().ldap.enabled });
    });
  });

  describe('POST /authentication/local/reset', async () => {
    it('should return an HTTP 204', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        const req: ResetLocalRequest = {
          accountMail: user.email,
        };
        const res = await request(ctx.app)
          .post('/authentication/local/reset')
          .send(req);
        expect(res.status).to.equal(204);
      });
    });
    it('should match the email case-insensitively and ignore surrounding whitespace', async () => {
      const notifyStub = sinon.stub(Notifier.getInstance(), 'notify').resolves();
      try {
        await inUserContext((await UserFactory()).clone(1), async (user: User) => {
          // eslint-disable-next-line no-param-reassign
          user.type = UserType.LOCAL_USER;
          await User.save(user);

          const res = await request(ctx.app)
            .post('/authentication/local/reset')
            .send({ accountMail: `  ${user.email.toUpperCase()} ` } as ResetLocalRequest);
          expect(res.status).to.equal(204);
          expect(await ResetToken.count({ where: { userId: user.id } })).to.equal(1);
          expect(notifyStub.calledOnce).to.be.true;
        });
      } finally {
        notifyStub.restore();
      }
    });
    it('should return an HTTP 204 is user does not exist', async () => {
      const req: ResetLocalRequest = {
        accountMail: 'fake@sudosos.nl',
      };
      const res = await request(ctx.app)
        .post('/authentication/local/reset')
        .send(req);
      expect(res.status).to.equal(204);
    });
  });
  describe('PUT /authentication/local', () => {
    it('should reset local if token is correct', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // eslint-disable-next-line no-param-reassign
        user.type = UserType.LOCAL_USER;
        await User.save(user);
        const resetToken = await new AuthenticationService().createResetToken(user);
        const password = 'Password2!';
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password,
          token: resetToken.password,
        };

        let res = await request(ctx.app)
          .put('/authentication/local')
          .send(req);
        expect(res.status).to.equal(204);

        const auth: AuthenticationLocalRequest = {
          accountMail: user.email, password,
        };

        res = await request(ctx.app)
          .post('/authentication/local')
          .send(auth);

        expect(res.status).to.be.eq(200);
      });
    });
    it('should return an HTTP 400 if the new password is not strong enough', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // eslint-disable-next-line no-param-reassign
        user.type = UserType.LOCAL_USER;
        await User.save(user);
        const resetToken = await new AuthenticationService().createResetToken(user);
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password: 'Password2',
          token: resetToken.password,
        };

        const res = await request(ctx.app)
          .put('/authentication/local')
          .send(req);
        expect(res.status).to.equal(400);
        expect(res.body.valid).to.be.false;
        expect(res.body.errors[0]).to.include('Password not strong enough.');
      });
    });
    it('should return an HTTP 401 if user does not exist', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // eslint-disable-next-line no-param-reassign
        user.type = UserType.LOCAL_USER;
        await User.save(user);
        const resetToken = await new AuthenticationService().createResetToken(user);
        const password = 'Password2!';
        const req: AuthenticationResetTokenRequest = {
          accountMail: 'wrong@sudosos.nl',
          password,
          token: resetToken.password,
        };

        const res = await request(ctx.app)
          .put('/authentication/local')
          .send(req);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_RESET_TOKEN',
          message: 'Invalid request.',
        });
      });
    });
    it('should return an HTTP 401 if the user has requested no reset', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // eslint-disable-next-line no-param-reassign
        user.type = UserType.LOCAL_USER;
        await User.save(user);
        const password = 'Password2!';
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password,
          token: password,
        };

        const res = await request(ctx.app)
          .put('/authentication/local')
          .send(req);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_RESET_TOKEN',
          message: 'Invalid request.',
        });
      });
    });
    it('should return an HTTP 401 if the token is expired', async () => {
      const { RESET_TOKEN_EXPIRES } = process.env;
      process.env.RESET_TOKEN_EXPIRES = '0';
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // eslint-disable-next-line no-param-reassign
        user.type = UserType.LOCAL_USER;
        await User.save(user);
        const resetToken = await new AuthenticationService().createResetToken(user);
        const password = 'Password2!';
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password,
          token: resetToken.password,
        };

        await new Promise((f) => setTimeout(f, 100));

        const res = await request(ctx.app)
          .put('/authentication/local')
          .send(req);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'RESET_TOKEN_EXPIRED',
          message: 'Token expired.',
        });
      });
      process.env.RESET_TOKEN_EXPIRES = RESET_TOKEN_EXPIRES;
    });
    it('should return an HTTP 401 if the wrong token password is provided', async () => {
      await inUserContext((await UserFactory()).clone(1), async (user: User) => {
        // eslint-disable-next-line no-param-reassign
        user.type = UserType.LOCAL_USER;
        await User.save(user);
        await new AuthenticationService().createResetToken(user);
        const password = 'Password2!';
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password,
          token: 'wrong',
        };

        const res = await request(ctx.app)
          .put('/authentication/local')
          .send(req);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_RESET_TOKEN',
          message: 'Invalid request.',
        });
      });
    });
    it('should keep earlier valid reset tokens working and suppress duplicate emails during cooldown', async () => {
      const notifyStub = sinon.stub(Notifier.getInstance(), 'notify').resolves();
      try {
        await inUserContext((await UserFactory()).clone(1), async (user: User) => {
          // eslint-disable-next-line no-param-reassign
          user.type = UserType.LOCAL_USER;
          await User.save(user);

          const firstToken = await new AuthenticationService().createResetToken(user);

          // Second request inside cooldown returns 204 without sending another email or deleting firstToken.
          const res = await request(ctx.app)
            .post('/authentication/local/reset')
            .send({ accountMail: user.email });
          expect(res.status).to.equal(204);
          expect(notifyStub.called).to.be.false;
          expect(await ResetToken.countBy({ userId: user.id })).to.equal(1);

          // The original reset link still works.
          const confirmRes = await request(ctx.app)
            .put('/authentication/local')
            .send({
              accountMail: user.email,
              password: 'Password2!',
              token: firstToken.password,
            });
          expect(confirmRes.status).to.equal(204);
        });
      } finally {
        notifyStub.restore();
      }
    });
  });
});
