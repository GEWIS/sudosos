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
import { request } from '../../../helpers/request';

import { SwaggerSpecification } from 'swagger-model-validator';
import { DataSource } from 'typeorm';
import { SignJWT } from 'jose';
import log4js from 'log4js';
import sinon from 'sinon';
import { Client } from 'ldapts';
import User, { UserType } from '../../../../src/entity/user/user';
import TokenHandler from '../../../../src/authentication/token-handler';
import Database from '../../../../src/database/database';
import Swagger from '../../../../src/start/swagger';
import RoleManager from '../../../../src/rbac/role-manager';
import AuthenticationResponse from '../../../../src/controller/response/authentication-response';
import GewisAuthenticationController from '../../../../src/gewis/controller/gewis-authentication-controller';
import GewiswebTokenVerifier from '../../../../src/gewis/gewisweb-token-verifier';
import MemberUser from '../../../../src/entity/user/member-user';
import AuthenticationLDAPRequest from '../../../../src/controller/request/authentication-ldap-request';
import userIsAsExpected from '../../../helpers/authentication-helpers';
import AuthenticationService from '../../../../src/service/authentication-service';
import UserService from '../../../../src/service/user-service';
import PinAuthenticator from '../../../../src/entity/authenticator/pin-authenticator';
import LDAPAuthenticator from '../../../../src/entity/authenticator/ldap-authenticator';
import { truncateAllTables } from '../../../helpers/database-helpers';
import { finishTestDB } from '../../../helpers/test-helpers';
import {
  generateGewiswebKey,
  GEWISWEB_TEST_AUDIENCE,
  GewiswebKeyServer,
  GewiswebTestKey,
  signGewiswebToken,
} from '../../../helpers/gewisweb-helpers';
import { RbacSeeder } from '../../../seed';
import Config from '../../../../src/config';

describe('GewisAuthenticationController', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    tokenHandler: TokenHandler,
    roleManager: RoleManager,
    specification: SwaggerSpecification,
    controller: GewisAuthenticationController,
    user: User,
    user2: User,
    memberUser1: MemberUser,
    memberUser2: MemberUser,
    keyServer: GewiswebKeyServer,
    key: GewiswebTestKey,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    ctx = {
      connection: connection,
      app: express(),
      specification: undefined,
      controller: undefined,
      tokenHandler: new TokenHandler({
        algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
      }),
      roleManager: undefined,
      user: await User.save({
        firstName: 'Roy',
        type: UserType.LOCAL_USER,
        active: true,
      } as User),
      user2: await User.save({
        firstName: 'Roy Clone',
        type: UserType.LOCAL_ADMIN,
        active: true,
      } as User),
      memberUser1: await MemberUser.save({
        user: {
          id: 1,
        } as User,
        memberId: 11,
      } as MemberUser),
      memberUser2: await MemberUser.save({
        user: {
          id: 2,
        } as User,
        memberId: 12,
      } as MemberUser),
      keyServer: new GewiswebKeyServer(),
      key: await generateGewiswebKey('EdDSA', 'eddsa-1'),
    };

    await new AuthenticationService().setUserAuthenticationHash(await User.findOne({ where: { id: 1 } }), '1000', PinAuthenticator, ctx.user);

    const roles = await new RbacSeeder().seed([{
      name: 'Role',
      permissions: {},
      assignmentCheck: async (user: User) => user.type === UserType.LOCAL_ADMIN,
    }]);
    await new RbacSeeder().assignRoles(ctx.user2, roles);
    ctx.roleManager = await new RoleManager().initialize();

    // Silent in-dependency logs unless really wanted by the environment.
    const logger = log4js.getLogger('Console');
    logger.level = process.env.LOG_LEVEL;
    console.log = (message: any, ...additional: any[]) => logger.debug(message, ...additional);

    ctx.specification = await Swagger.initialize(ctx.app);
    ctx.keyServer.keys = [ctx.key];
    await ctx.keyServer.start();
    ctx.controller = new GewisAuthenticationController({
      specification: ctx.specification,
      roleManager: ctx.roleManager,
    }, ctx.tokenHandler, new GewiswebTokenVerifier({
      jwksUrl: ctx.keyServer.url,
      audience: GEWISWEB_TEST_AUDIENCE,
    }));

    ctx.app.use(express.json());
    ctx.app.use('/authentication', ctx.controller.getRouter());
  });

  afterAll(async () => {
    await ctx.keyServer.stop();
    await finishTestDB(ctx.connection);
  });

  describe('GET /authentication/gewisweb', () => {
    it('should return HTTP 200 and public token', async () => {
      const oldPublic = process.env.GEWISWEB_PUBLIC_TOKEN;
      if (!oldPublic) {
        process.env.GEWISWEB_PUBLIC_TOKEN = 'HawkTuahYeeHaw';
      }

      const res = await request(ctx.app)
        .get('/authentication/gewisweb');
      expect(res.status).to.equal(200);
      expect(res.body).to.equal(process.env.GEWISWEB_PUBLIC_TOKEN);

      process.env.GEWISWEB_PUBLIC_TOKEN = oldPublic;
    });
  });

  describe('POST /authentication/gewisweb', () => {
    it('should be able to create token', async () => {
      const req = {
        token: await signGewiswebToken(ctx.key, { sub: String(ctx.memberUser1.memberId), nonce: 'HelloWorld' }),
        nonce: 'HelloWorld',
      };
      const res = await request(ctx.app)
        .post('/authentication/gewisweb')
        .send(req);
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
      expect(token.roles).to.be.empty;
    });
    it('should contain the correct roles', async () => {
      let req = {
        token: await signGewiswebToken(ctx.key, { sub: String(ctx.memberUser1.memberId), nonce: 'HelloWorld' }),
        nonce: 'HelloWorld',
      };
      let res = await request(ctx.app)
        .post('/authentication/gewisweb')
        .send(req);
      expect(res.status).to.equal(200);

      let auth = res.body as AuthenticationResponse;
      let token = await ctx.tokenHandler.verifyToken(auth.token);
      expect(token.roles).to.be.empty;

      req = {
        token: await signGewiswebToken(ctx.key, { sub: String(ctx.memberUser2.memberId), nonce: 'HelloWorld' }),
        nonce: 'HelloWorld',
      };
      res = await request(ctx.app)
        .post('/authentication/gewisweb')
        .send(req);
      expect(res.status).to.equal(200);

      auth = res.body as AuthenticationResponse;
      token = await ctx.tokenHandler.verifyToken(auth.token);
      expect(token.roles).to.deep.equal(['Role']);
    });
    it('should give an HTTP 401 and not re-activate a deleted user', async () => {
      const userId = ctx.memberUser1.user.id;
      await User.update(userId, { deleted: true, active: false });
      try {
        const req = {
          token: await signGewiswebToken(ctx.key, { sub: String(ctx.memberUser1.memberId), nonce: 'HelloWorld' }),
          nonce: 'HelloWorld',
        };
        const res = await request(ctx.app)
          .post('/authentication/gewisweb')
          .send(req);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials.',
        });

        const user = await User.findOne({ where: { id: userId } });
        expect(user.active).to.be.false;
      } finally {
        await User.update(userId, { deleted: false, active: true });
      }
    });
    it('should let a member sign in again and activate them once the closed account is reopened', async () => {
      const member = await User.save({
        firstName: 'Returning', type: UserType.MEMBER, active: true, canGoIntoDebt: true, email: 'returning@example.com',
      } as User);
      const { memberId } = await MemberUser.save({ user: { id: member.id } as User, memberId: 4213 } as MemberUser);
      const signIn = async () => request(ctx.app)
        .post('/authentication/gewisweb')
        .send({
          token: await signGewiswebToken(ctx.key, { sub: String(memberId), nonce: 'HelloWorld' }),
          nonce: 'HelloWorld',
        });

      await new UserService().deleteUser(member.id, ctx.user2);
      expect((await signIn()).status).to.equal(401);

      await new UserService().reopenUser(member.id, ctx.user2);
      expect((await User.findOneByOrFail({ id: member.id })).active).to.be.false;

      const res = await signIn();
      expect(res.status).to.equal(200);
      expect((res.body as AuthenticationResponse).user.id).to.equal(member.id);
      const reopened = await User.findOneByOrFail({ id: member.id });
      expect(reopened).to.include({ deleted: false, active: true, canGoIntoDebt: false });
    });
    it('should re-activate and update an inactive local user', async () => {
      const userId = ctx.memberUser1.user.id;
      const { firstName, type } = await User.findOne({ where: { id: userId } });
      await User.update(userId, { active: false, type: UserType.LOCAL_USER });
      try {
        const req = {
          token: await signGewiswebToken(ctx.key, { sub: String(ctx.memberUser1.memberId), nonce: 'HelloWorld', given_name: 'Renamed' }),
          nonce: 'HelloWorld',
        };
        const res = await request(ctx.app)
          .post('/authentication/gewisweb')
          .send(req);
        expect(res.status).to.equal(200);
        expect((res.body as AuthenticationResponse).user.firstName).to.equal('Renamed');

        const user = await User.findOne({ where: { id: userId } });
        expect(user.active).to.be.true;
        expect(user.firstName).to.equal('Renamed');
        expect(user.type).to.equal(UserType.MEMBER);
      } finally {
        await User.update(userId, { firstName, type, active: true });
      }
    });
    it('should give an HTTP 401 when the nonce does not match the token', async () => {
      const req = {
        token: await signGewiswebToken(ctx.key, { sub: String(ctx.memberUser1.memberId), nonce: 'HelloWorld' }),
        nonce: 'AnotherLoginAttempt',
      };
      const res = await request(ctx.app)
        .post('/authentication/gewisweb')
        .send(req);
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });
    it('should give an HTTP 401 when the subject is not a member number', async () => {
      const req = {
        token: await signGewiswebToken(ctx.key, { sub: 'not-a-number', nonce: 'HelloWorld' }),
        nonce: 'HelloWorld',
      };
      const res = await request(ctx.app)
        .post('/authentication/gewisweb')
        .send(req);
      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_CREDENTIALS',
        message: 'Invalid credentials.',
      });
    });
    it('should create a new member from a token without a middle_name claim', async () => {
      const memberId = ctx.memberUser2.memberId + 1000;
      const req = {
        token: await signGewiswebToken(ctx.key, {
          sub: String(memberId),
          nonce: 'HelloWorld',
          given_name: 'New',
          family_name: 'Member',
          email: 'new.member@gewis.nl',
          is_18_plus: true,
        }),
        nonce: 'HelloWorld',
      };
      const res = await request(ctx.app)
        .post('/authentication/gewisweb')
        .send(req);
      expect(res.status).to.equal(200);

      const memberUser = await MemberUser.findOne({ where: { memberId }, relations: { user: true } });
      expect(memberUser).to.not.be.null;
      expect(memberUser.user.lastName).to.equal('Member');
      expect(memberUser.user.type).to.equal(UserType.MEMBER);
    });
    it('should give an HTTP 401 with an invalid token', async () => {
      const sub = String(ctx.memberUser2.memberId);
      const imposter = await generateGewiswebKey('EdDSA', ctx.key.kid);
      const tokens = {
        'another key': await signGewiswebToken(imposter, { sub }),
        'a shared secret': await new SignJWT({ sub, nonce: 'HelloWorld' })
          .setProtectedHeader({ alg: 'HS512' }).sign(Buffer.alloc(64, 'secret')),
        'another audience': await signGewiswebToken(ctx.key, { sub, aud: 'another-app' }),
        'no nonce': await signGewiswebToken(ctx.key, { sub, nonce: undefined }),
      };

      for (const [reason, token] of Object.entries(tokens)) {
        const res = await request(ctx.app)
          .post('/authentication/gewisweb')
          .send({ token, nonce: 'HelloWorld' });
        expect(res.status, reason).to.equal(401);
        expect(res.body, reason).to.deep.equal({
          code: 'INVALID_GEWISWEB_TOKEN',
          message: 'Invalid GEWIS Web token.',
        });
      }
    });
    describe('with another verifier', () => {
      const signInWith = async (verifier: GewiswebTokenVerifier) => {
        const app = express();
        app.use(express.json());
        app.use('/authentication', new GewisAuthenticationController({
          specification: ctx.specification,
          roleManager: ctx.roleManager,
        }, ctx.tokenHandler, verifier).getRouter());
        return request(app)
          .post('/authentication/gewisweb')
          .send({ token: await signGewiswebToken(ctx.key), nonce: 'HelloWorld' });
      };

      it('should give an HTTP 502 when the keys of GEWIS Web cannot be loaded', async () => {
        const keyServer = new GewiswebKeyServer();
        keyServer.status = 500;
        await keyServer.start();
        try {
          const res = await signInWith(new GewiswebTokenVerifier({
            jwksUrl: keyServer.url, audience: GEWISWEB_TEST_AUDIENCE,
          }));
          expect(res.status).to.equal(502);
          expect(res.body).to.deep.equal({
            code: 'GEWISWEB_UNAVAILABLE',
            message: 'GEWIS Web is unavailable.',
          });
          expect(ctx.specification.validateModel('AuthErrorResponse', res.body, false, true).valid).to.be.true;
        } finally {
          await keyServer.stop();
        }
      });
      it('should give an HTTP 500 when no audience is configured', async () => {
        const res = await signInWith(new GewiswebTokenVerifier({ jwksUrl: ctx.keyServer.url, audience: undefined }));
        expect(res.status).to.equal(500);
      });
    });
  });
  describe('POST /authentication/gewis/ldap', () => {
    const stubs: sinon.SinonStub[] = [];

    const validADUser = {
      dn: 'CN=Sudo SOS (m4141),OU=Member accounts,DC=gewiswg,DC=gewis,DC=nl',
      memberOfFlattened: [
        'CN=Domain Users,CN=Users,DC=gewiswg,DC=gewis,DC=nl',
      ],
      givenName: 'Sudo',
      sn: 'SOS',
      objectGUID: Buffer.from('11', 'hex'),
      employeeNumber: '4141',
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
        .post('/authentication/gewis/ldap')
        .send(validLDAPRequest);
      userIsAsExpected((res.body as AuthenticationResponse).user, validADUser);
      expect(res.status).to.equal(200);
    });

    it('should return an HTTP 401 if the login is incorrect', async () => {
      stubLDAP([]);
      const res = await request(ctx.app)
        .post('/authentication/gewis/ldap')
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
        .post('/authentication/gewis/ldap')
        .send(validLDAPRequest);
      expect(first.status).to.equal(200);
      const userId = (first.body as AuthenticationResponse).user.id;

      await User.update(userId, { deleted: true });
      try {
        const res = await request(ctx.app)
          .post('/authentication/gewis/ldap')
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

    it('should return an HTTP 401 and not bind a deleted unbound user', async () => {
      const unboundADUser = {
        ...validADUser,
        dn: 'CN=Roy Clone (m12),OU=Member accounts,DC=gewiswg,DC=gewis,DC=nl',
        objectGUID: Buffer.from('12', 'hex'),
        employeeNumber: String(ctx.memberUser2.memberId),
        sAMAccountName: 'm12',
        mail: 'm12@gewis.nl',
      };
      stubLDAP([unboundADUser]);

      const userId = ctx.memberUser2.user.id;
      await User.update(userId, { deleted: true });
      try {
        const res = await request(ctx.app)
          .post('/authentication/gewis/ldap')
          .send({ ...validLDAPRequest, accountName: 'm12' });
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_CREDENTIALS',
          message: 'Invalid credentials.',
        });

        expect(await LDAPAuthenticator.count({ where: { user: { id: userId } } })).to.equal(0);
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
          .post('/authentication/gewis/ldap')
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
});
