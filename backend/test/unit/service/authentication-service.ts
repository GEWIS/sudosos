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

import { DataSource, EntitySubscriberInterface } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import sinon from 'sinon';
import { Client } from 'ldapts';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import seedDatabase from '../../seed/all';
import Swagger from '../../../src/start/swagger';
import AuthenticationService from '../../../src/service/authentication-service';
import { DeletedUserError, NotFoundError } from '../../../src/errors';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import PinAuthenticator from '../../../src/entity/authenticator/pin-authenticator';
import userIsAsExpected from '../../helpers/authentication-helpers';
import { finishTestDB, restoreLDAPEnv, storeLDAPEnv } from '../../helpers/test-helpers';
import HashBasedAuthenticationMethod from '../../../src/entity/authenticator/hash-based-authentication-method';
import LocalAuthenticator from '../../../src/entity/authenticator/local-authenticator';
import NfcAuthenticator from '../../../src/entity/authenticator/nfc-authenticator';
import KeyAuthenticator from '../../../src/entity/authenticator/key-authenticator';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import AuthenticationResetTokenRequest from '../../../src/controller/request/authentication-reset-token-request';
import { truncateAllTables } from '../../helpers/database-helpers';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import OrganSetting from '../../../src/entity/organ-setting';
import OrganSettingsStore from '../../../src/organ-settings/organ-settings-store';
import RoleManager from '../../../src/rbac/role-manager';
import TokenHandler from '../../../src/authentication/token-handler';
import DefaultRoles from '../../../src/rbac/default-roles';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import Config from '../../../src/config';
import { toMySQLString } from '../../../src/helpers/timestamps';
import bcrypt from 'bcrypt';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';

describe('AuthenticationService', (): void => {
  let ctx: {
    connection: DataSource,
    app: Application,
    users: User[],
    spec: SwaggerSpecification,
    validADUser: any,
    roleManager: RoleManager,
    tokenHandler: TokenHandler,
  };

  const stubs: sinon.SinonStub[] = [];

  let ldapEnvVariables: { [key: string]: any; } = {};

  beforeAll(async function test(): Promise<void> {

    ldapEnvVariables = storeLDAPEnv();

    process.env.LDAP_SERVER_URL = 'ldaps://gewisdc03.gewis.nl:636';
    process.env.LDAP_BASE = 'DC=gewiswg,DC=gewis,DC=nl';
    process.env.LDAP_USER_FILTER = '(&(objectClass=user)(objectCategory=person)(memberOf:1.2.840.113556.1.4.1941:=CN=PRIV - SudoSOS Users,OU=Privileges,OU=Groups,DC=gewiswg,DC=gewis,DC=nl)(mail=*)(sAMAccountName=%u))';
    process.env.LDAP_BIND_USER = 'CN=Service account SudoSOS,OU=Service Accounts,OU=Special accounts,DC=gewiswg,DC=gewis,DC=nl';
    process.env.LDAP_BIND_PW = 'BIND PW';
    process.env.ENABLE_LDAP = 'true';

    const connection = await Database.initialize();
    await truncateAllTables(connection);
    const app = express();
    await seedDatabase();

    await ServerSettingsStore.getInstance().initialize();
    await DefaultRoles.synchronize();
    const roleManager = await new RoleManager().initialize();
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256',
      publicKey: 'test',
      privateKey: 'test',
      expiry: 3600,
    });

    const users = await User.find(
      {
        where: { deleted: false },
      },
    );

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

    ctx = {
      connection,
      app,
      users,
      validADUser,
      spec: await Swagger.importSpecification(),
      roleManager,
      tokenHandler,
    };
  });

  afterAll(async () => {
    restoreLDAPEnv(ldapEnvVariables);
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  describe('LDAP Authentication', () => {
    it('should login and create a user using LDAP', async () => {
      let DBUser = await User.findOne(
        { where: { firstName: ctx.validADUser.givenName, lastName: ctx.validADUser.sn } },
      );
      expect(DBUser).to.be.null;
      const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({
        searchReferences: [],
        searchEntries: [ctx.validADUser],
      });
      stubs.push(clientBindStub);
      stubs.push(clientSearchStub);

      let user: User;
      await ctx.connection.transaction(async (manager) => {
        const service = new AuthenticationService(manager);
        user = await service.LDAPAuthentication('m4141', 'This Is Correct', service.createUserAndBind.bind(service));
      });

      DBUser = await User.findOne(
        { where: { firstName: ctx.validADUser.givenName, lastName: ctx.validADUser.sn } },
      );
      expect(DBUser).to.exist;

      userIsAsExpected(user, ctx.validADUser);

      expect(user).to.not.be.undefined;
      expect(clientBindStub).to.have.been.calledWith(
        process.env.LDAP_BIND_USER, process.env.LDAP_BIND_PW,
      );
    });
    it('should record the new user as actor on a first LDAP login', async () => {
      const adUser = { ...ctx.validADUser, givenName: 'SelfActor', objectGUID: Buffer.from('33', 'hex') };
      const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({
        searchReferences: [], searchEntries: [adUser],
      });
      stubs.push(clientBindStub);
      stubs.push(clientSearchStub);

      let user: User;
      await ctx.connection.transaction(async (manager) => {
        const service = new AuthenticationService(manager);
        user = await service.LDAPAuthentication(
          'm4141', 'This Is Correct', (u) => service.createUserAndBind(u),
        );
      });

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_CREATE,
          entityType: AuditEntityType.USER,
          entityId: String(user.id),
        },
      });
      expect(entry.actor.id).to.equal(user.id);
      expect(entry.changes).to.deep.equal({ type: 'MEMBER' });
    });
    it('should record the LDAP sync when a sync actor creates a user', async () => {
      const adUser = { ...ctx.validADUser, givenName: 'SyncActor', objectGUID: Buffer.from('44', 'hex') };
      const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({
        searchReferences: [], searchEntries: [adUser],
      });
      stubs.push(clientBindStub);
      stubs.push(clientSearchStub);

      let user: User;
      await ctx.connection.transaction(async (manager) => {
        const service = new AuthenticationService(manager);
        user = await service.LDAPAuthentication(
          'm4141', 'This Is Correct',
          (u) => service.createUserAndBind(u, SystemActor.LDAP_SYNC),
        );
      });

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_CREATE,
          entityType: AuditEntityType.USER,
          entityId: String(user.id),
        },
      });
      expect(entry.actor).to.be.null;
      expect(entry.systemActor).to.equal(SystemActor.LDAP_SYNC);
      expect(entry.changes).to.deep.equal({ type: 'MEMBER' });
    });
    it('should search for the given username and escape special characters', async () => {
      const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({
        searchReferences: [],
        searchEntries: [],
      });
      stubs.push(clientBindStub);
      stubs.push(clientSearchStub);

      const service = new AuthenticationService();
      await service.LDAPAuthentication('m4141', 'password', service.createUserAndBind.bind(service));
      await service.LDAPAuthentication('m*)(uid=\\', 'password', service.createUserAndBind.bind(service));
      await service.LDAPAuthentication('m$\'$&$$', 'password', service.createUserAndBind.bind(service));

      const filters = clientSearchStub.getCalls().map((call) => call.args[1].filter);
      const userFilter = process.env.LDAP_USER_FILTER;
      expect(userFilter).to.include('%u');
      expect(filters).to.deep.equal([
        userFilter.split('%u').join('m4141'),
        userFilter.split('%u').join('m\\2a\\29\\28uid=\\5c'),
        userFilter.split('%u').join('m$\'$&$$'),
      ]);
    });

    it('should login without creating a user if already bound', async () => {
      const otherValidADUser = {
        ...ctx.validADUser, givenName: 'Test', objectGUID: Buffer.from('22', 'hex'), sAMAccountName: 'm0041',
      };
      let DBUser = await User.findOne(
        { where: { firstName: otherValidADUser.givenName, lastName: otherValidADUser.sn } },
      );

      expect(DBUser).to.be.null;
      const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({
        searchReferences: [],
        searchEntries: [otherValidADUser],
      });
      stubs.push(clientBindStub);
      stubs.push(clientSearchStub);

      let user: User;
      await ctx.connection.transaction(async (manager) => {
        const service = new AuthenticationService(manager);
        user = await service.LDAPAuthentication('m0041', 'This Is Correct', service.createUserAndBind.bind(service));
      });

      userIsAsExpected(user, otherValidADUser);

      DBUser = await User.findOne(
        { where: { firstName: otherValidADUser.givenName, lastName: otherValidADUser.sn } },
      );
      expect(DBUser).to.not.be.undefined;

      const count = await User.count();

      await ctx.connection.transaction(async (manager) => {
        const service = new AuthenticationService(manager);
        user = await service.LDAPAuthentication('m0041', 'This Is Correct', service.createUserAndBind.bind(service));
      });
      userIsAsExpected(user, otherValidADUser);

      expect(count).to.be.equal(await User.count());
    });
    it('should return undefined if wrong password', async () => {
      const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
      const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({
        searchReferences: [],
        searchEntries: [],
      });
      stubs.push(clientBindStub);
      stubs.push(clientSearchStub);

      let user: User;
      await ctx.connection.transaction(async (manager) => {
        const service = new AuthenticationService(manager);
        user = await service.LDAPAuthentication('m4141', 'This Is Wrong', service.createUserAndBind.bind(service));
      });
      expect(user).to.be.undefined;
    });

    describe('closing the connection', () => {
      async function expectFailedLoginClosesConnection(
        stubClient: (bind: sinon.SinonStub, search: sinon.SinonStub) => void,
      ) {
        const bind = sinon.stub(Client.prototype, 'bind').resolves();
        const search = sinon.stub(Client.prototype, 'search');
        const unbind = sinon.stub(Client.prototype, 'unbind').resolves();
        stubs.push(bind, search, unbind);
        stubClient(bind, search);

        const onNewUser = sinon.stub();
        const user = await new AuthenticationService().LDAPAuthentication('m4141', 'password', onNewUser);

        expect(user).to.be.undefined;
        expect(onNewUser.called).to.be.false;
        expect(unbind.callCount).to.equal(1);
      }

      it('should close it when the user is not found', async () => {
        await expectFailedLoginClosesConnection((_, search) => {
          search.resolves({ searchReferences: [], searchEntries: [] });
        });
      });
      it('should close it when the user has no email', async () => {
        await expectFailedLoginClosesConnection((_, search) => {
          search.resolves({ searchReferences: [], searchEntries: [{ ...ctx.validADUser, mail: '' }] });
        });
      });
      it('should close it when the search fails', async () => {
        await expectFailedLoginClosesConnection((_, search) => {
          search.rejects(new Error('search failed'));
        });
      });
      it('should close it when the password is wrong', async () => {
        await expectFailedLoginClosesConnection((bind, search) => {
          search.resolves({ searchReferences: [], searchEntries: [ctx.validADUser] });
          bind.onSecondCall().rejects(new Error('invalid credentials'));
        });
      });
      it('should close it when the reader cannot bind', async () => {
        await expectFailedLoginClosesConnection((bind) => {
          bind.rejects(new Error('invalid credentials'));
        });
      });
      it('should not connect when the password is empty', async () => {
        const bind = sinon.stub(Client.prototype, 'bind').resolves();
        stubs.push(bind);

        const user = await new AuthenticationService().LDAPAuthentication('m4141', '', sinon.stub());

        expect(user).to.be.undefined;
        expect(bind.called).to.be.false;
      });
    });
  });
  describe('Hash Authentication', () => {
    async function verifyLogin<T extends HashBasedAuthenticationMethod>(
      Type: { new(): T, findOne: any, save: any }, right: string, wrong: string,
    ) {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        await new AuthenticationService().setUserAuthenticationHash(user, right, Type, user);
        const auth = await Type.findOne({ where: { user: { id: user.id } } });
        expect(auth).to.not.be.null;
        expect(await new AuthenticationService().compareHash(wrong, auth.hash)).to.be.false;
        expect(await new AuthenticationService().compareHash(right, auth.hash)).to.be.true;
      });
    }

    it('should set and verify a user PIN-Code', async () => {
      await verifyLogin(PinAuthenticator, '2000', '1000');
    });
    it('should set and verify a user local password', async () => {
      await verifyLogin(LocalAuthenticator, 'Im so right', 'Im so wrong');
    });

    it('should use hashPinPassword for PIN authenticators and hashPassword for others', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const service = new AuthenticationService();

        const hashPinPasswordSpy = sinon.spy(service, 'hashPinPassword');
        const hashPasswordSpy = sinon.spy(service, 'hashPassword');

        await service.setUserAuthenticationHash(user, '1234', PinAuthenticator, user);
        expect(hashPinPasswordSpy).to.have.been.calledOnceWith('1234');
        expect(hashPasswordSpy).to.not.have.been.called;

        hashPinPasswordSpy.resetHistory();
        hashPasswordSpy.resetHistory();

        await service.setUserAuthenticationHash(user, 'password123', LocalAuthenticator, user);
        expect(hashPasswordSpy).to.have.been.calledOnceWith('password123');
        expect(hashPinPasswordSpy).to.not.have.been.called;

        hashPinPasswordSpy.restore();
        hashPasswordSpy.restore();
      });
    });

    it('should record setting authenticators with the actor and without the secrets', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (actor: User, user: User) => {
        const service = new AuthenticationService();
        const secrets = {
          pin: '2468',
          local: `local-${user.id}`,
          key: `key-${user.id}`,
          nfc: `nfc-${user.id}`,
        };

        await service.setUserAuthenticationHash(user, secrets.pin, PinAuthenticator, actor);
        await service.setUserAuthenticationHash(user, secrets.local, LocalAuthenticator, actor);
        await service.setUserAuthenticationHash(user, secrets.key, KeyAuthenticator, actor);
        await service.setUserAuthenticationNfc(user, secrets.nfc, NfcAuthenticator, actor);

        const entries = await AuditLogEntry.find({
          where: {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
          order: { id: 'ASC' },
        });

        expect(entries).to.have.length(4);
        expect(entries.map((entry) => entry.actor.id)).to.deep.equal([
          actor.id, actor.id, actor.id, actor.id,
        ]);
        expect(entries.map((entry) => entry.changes)).to.deep.equal([
          { authenticator: 'pin' },
          { authenticator: 'local' },
          { authenticator: 'key' },
          { authenticator: 'nfc' },
        ]);
        const serialized = JSON.stringify(entries);
        Object.values(secrets).forEach((secret) => expect(serialized).to.not.include(secret));
      });
    });

    it('should not link an NFC card to a user who was deleted after they were loaded', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        await User.update(user.id, { deleted: true });

        await expect(new AuthenticationService().setUserAuthenticationNfc(user, 'lateNfcCode', NfcAuthenticator, user))
          .to.be.rejectedWith(NotFoundError);
        expect(await NfcAuthenticator.existsBy({ userId: user.id })).to.be.false;
      });
    });

    it('should record deleting authenticators without their secrets', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (actor: User, user: User) => {
        const service = new AuthenticationService();
        const key = `key-${user.id}`;
        const nfc = `nfc-${user.id}`;
        await service.setUserAuthenticationHash(user, key, KeyAuthenticator, actor);
        await service.setUserAuthenticationNfc(user, nfc, NfcAuthenticator, actor);

        await service.deleteNfcAuthenticator(user.id, actor);
        await service.deleteKeyAuthenticator(user.id, actor);

        const entries = await AuditLogEntry.find({
          where: {
            action: AuditAction.USER_DELETE_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
          order: { id: 'ASC' },
        });

        expect(entries).to.have.length(2);
        expect(entries.map((entry) => entry.actor.id)).to.deep.equal([actor.id, actor.id]);
        expect(entries.map((entry) => entry.changes)).to.deep.equal([
          { authenticator: 'nfc' },
          { authenticator: 'key' },
        ]);
        const serialized = JSON.stringify(entries);
        expect(serialized).to.not.include(key);
        expect(serialized).to.not.include(nfc);
      });
    });

    it('should not record deleting missing authenticators', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (actor: User, user: User) => {
        const service = new AuthenticationService();
        await service.deleteNfcAuthenticator(user.id, actor);
        await service.deleteKeyAuthenticator(user.id, actor);

        expect(await AuditLogEntry.count({
          where: {
            action: AuditAction.USER_DELETE_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        })).to.equal(0);
      });
    });

    describe('with posId parameter', () => {
      it('should include posId in token when provided for PIN authentication', async () => {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          await new AuthenticationService().setUserAuthenticationHash(user, '2000', PinAuthenticator, user);
          const auth = await PinAuthenticator.findOne({ where: { user: { id: user.id } } });

          const context = {
            roleManager: ctx.roleManager,
            tokenHandler: ctx.tokenHandler,
          };

          const result = await new AuthenticationService().HashAuthentication(
            '2000', auth, context, 123,
          );

          expect(result).to.not.be.undefined;
          expect(result?.token).to.be.a('string');

          const decoded = await ctx.tokenHandler.verifyToken(result!.token);
          expect(decoded.posId).to.equal(123);
        });
      });

      it('should include posId in token when provided for local authentication', async () => {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          await new AuthenticationService().setUserAuthenticationHash(user, 'password123', LocalAuthenticator, user);
          const auth = await LocalAuthenticator.findOne({ where: { user: { id: user.id } } });

          const context = {
            roleManager: ctx.roleManager,
            tokenHandler: ctx.tokenHandler,
          };

          const result = await new AuthenticationService().HashAuthentication(
            'password123', auth, context, 456,
          );

          expect(result).to.not.be.undefined;
          expect(result?.token).to.be.a('string');

          const decoded = await ctx.tokenHandler.verifyToken(result!.token);
          expect(decoded.posId).to.equal(456);
          // Token with posId is a lesser token
        });
      });

      it('should work without posId when not provided', async () => {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          await new AuthenticationService().setUserAuthenticationHash(user, '2000', PinAuthenticator, user);
          const auth = await PinAuthenticator.findOne({ where: { user: { id: user.id } } });

          const context = {
            roleManager: ctx.roleManager,
            tokenHandler: ctx.tokenHandler,
          };

          const result = await new AuthenticationService().HashAuthentication(
            '2000', auth, context,
          );

          expect(result).to.not.be.undefined;
          expect(result?.token).to.be.a('string');

          const decoded = await ctx.tokenHandler.verifyToken(result!.token);
          expect(decoded.posId).to.be.undefined;
        });
      });
    });

    describe('PIN migration', () => {
      function extractBcryptRounds(hash: string): number | null {
        if (!hash || hash.length < 7 || !hash.startsWith('$2')) {
          return null;
        }
        const roundsStr = hash.substring(4, 6);
        const rounds = parseInt(roundsStr, 10);
        return Number.isNaN(rounds) ? null : rounds;
      }

      it('should migrate PIN hash from old rounds to new rounds on authentication', async () => {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          const pin = '1234';
          const oldRounds = 12;
          // Bcrypt has a minimum of 4 rounds, so genSalt(1) actually creates 4 rounds
          const newRounds = 4;

          const oldSalt = await bcrypt.genSalt(oldRounds);
          const oldHash = await bcrypt.hash(pin, oldSalt);

          expect(extractBcryptRounds(oldHash)).to.equal(oldRounds);

          const pinAuthenticator = Object.assign(new PinAuthenticator(), {
            user,
            hash: oldHash,
          });
          await pinAuthenticator.save();

          const savedAuth = await PinAuthenticator.findOne({ where: { user: { id: user.id } } });
          expect(savedAuth).to.not.be.null;
          expect(extractBcryptRounds(savedAuth.hash)).to.equal(oldRounds);

          const service = new AuthenticationService();
          const context = {
            roleManager: ctx.roleManager,
            tokenHandler: ctx.tokenHandler,
          };

          const result = await service.HashAuthentication(pin, savedAuth, context);
          expect(result).to.not.be.undefined;
          expect(result?.token).to.be.a('string');

          // The migration runs asynchronously, so wait for it to finish.
          await new Promise((resolve) => setTimeout(resolve, 100));

          const migratedAuth = await PinAuthenticator.findOne({ where: { user: { id: user.id } } });
          expect(migratedAuth).to.not.be.null;
          expect(extractBcryptRounds(migratedAuth.hash)).to.equal(newRounds);
          expect(migratedAuth.hash).to.not.equal(oldHash);

          const isValid = await service.compareHash(pin, migratedAuth.hash);
          expect(isValid).to.be.true;
        });
      });

      it('should not migrate PIN hash if already using new rounds', async () => {
        const authConfig = Config.get().auth;
        const originalPinRounds = authConfig.bcryptRoundsPin;
        authConfig.bcryptRoundsPin = 1;

        try {
          await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
            const pin = '5678';
            // Bcrypt has a minimum of 4 rounds, so genSalt(1) actually creates 4 rounds
            const newRounds = 4;

            const newSalt = await bcrypt.genSalt(newRounds);
            const newHash = await bcrypt.hash(pin, newSalt);

            expect(extractBcryptRounds(newHash)).to.equal(newRounds);

            const pinAuthenticator = Object.assign(new PinAuthenticator(), {
              user,
              hash: newHash,
            });
            await pinAuthenticator.save();

            const originalHash = pinAuthenticator.hash;

            const service = new AuthenticationService();
            const context = {
              roleManager: ctx.roleManager,
              tokenHandler: ctx.tokenHandler,
            };

            const result = await service.HashAuthentication(pin, pinAuthenticator, context);
            expect(result).to.not.be.undefined;

            // Give any background write time to land.
            await new Promise((resolve) => setTimeout(resolve, 100));

            const unchangedAuth = await PinAuthenticator.findOne({ where: { user: { id: user.id } } });
            expect(unchangedAuth).to.not.be.null;
            expect(unchangedAuth.hash).to.equal(originalHash);
          });
        } finally {
          authConfig.bcryptRoundsPin = originalPinRounds;
        }
      });

      it('should not migrate non-PIN authenticators', async () => {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          const password = 'password123';
          const oldRounds = 12;

          const oldSalt = await bcrypt.genSalt(oldRounds);
          const oldHash = await bcrypt.hash(password, oldSalt);

          const localAuthenticator = Object.assign(new LocalAuthenticator(), {
            user,
            hash: oldHash,
          });
          await localAuthenticator.save();

          const originalHash = localAuthenticator.hash;

          const service = new AuthenticationService();
          const context = {
            roleManager: ctx.roleManager,
            tokenHandler: ctx.tokenHandler,
          };

          const result = await service.HashAuthentication(password, localAuthenticator, context);
          expect(result).to.not.be.undefined;

          // Give any background write time to land.
          await new Promise((resolve) => setTimeout(resolve, 100));

          const unchangedAuth = await LocalAuthenticator.findOne({ where: { user: { id: user.id } } });
          expect(unchangedAuth).to.not.be.null;
          expect(unchangedAuth.hash).to.equal(originalHash);
          expect(extractBcryptRounds(unchangedAuth.hash)).to.equal(oldRounds);
        });
      });
    });
  });
  describe('resetLocalUsingToken function', () => {
    it('should reset password if resetToken is correct and user has no password', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        let localAuthenticator = await LocalAuthenticator.findOne({ where: { user: { id: user.id } }, relations: {
          user: true,
        } });
        expect(localAuthenticator).to.be.null;

        const tokenInfo = await new AuthenticationService().createResetToken(user);
        const auth = await new AuthenticationService().resetLocalUsingToken(tokenInfo.resetToken, 'Password');
        localAuthenticator = await LocalAuthenticator.findOne({ where: { user: { id: user.id } }, relations: {
          user: true,
        } });
        expect(localAuthenticator).to.not.be.null;
        expect(auth).to.not.be.undefined;
        await expect(new AuthenticationService().compareHash('Password', auth.hash)).to.eventually.be.true;
      });
    });
    it('should reset password if resetToken is correct and user has password', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        let auth = await new AuthenticationService().setUserAuthenticationHash(user, 'Password2', LocalAuthenticator, user);
        await expect(new AuthenticationService().compareHash('Password2', auth.hash)).to.eventually.be.true;

        const tokenInfo = await new AuthenticationService().createResetToken(user);
        auth = await new AuthenticationService().resetLocalUsingToken(tokenInfo.resetToken, 'Password');

        expect(auth).to.not.be.undefined;
        await expect(new AuthenticationService().compareHash('Password', auth.hash)).to.eventually.be.true;
        await expect(new AuthenticationService().compareHash('Password2', auth.hash)).to.eventually.be.false;
      });
    });
    it('should record one password reset entry with the owner as actor', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const service = new AuthenticationService();
        const tokenInfo = await service.createResetToken(user);
        await service.resetLocalUsingToken(tokenInfo.resetToken, 'NewPassword1!');

        const entries = await AuditLogEntry.find({
          where: {
            action: AuditAction.USER_RESET_PASSWORD,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entries).to.have.length(1);
        expect(entries[0].actor.id).to.equal(user.id);
        expect(entries[0].changes).to.be.null;
        expect(JSON.stringify(entries)).to.not.include('NewPassword1!');
        expect(await AuditLogEntry.count({
          where: { action: AuditAction.USER_SET_AUTHENTICATOR, entityId: String(user.id) },
        })).to.equal(0);
      });
    });
  });
  describe('isResetTokenRequestValid function', () => {
    it('should return false if user has no reset token requested', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password: 'Password',
          token: 'wrong',
        };
        const auth = await new AuthenticationService().isResetTokenRequestValid(req);
        expect(auth).to.be.undefined;
      });
    });
    it('should return false if user is not local', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        user.type = UserType.MEMBER;
        await User.save(user);
        const resetToken = await new AuthenticationService().createResetToken(user);
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password: 'Password',
          token: resetToken.password,
        };
        const auth = await new AuthenticationService().isResetTokenRequestValid(req);
        expect(auth).to.be.undefined;
      });
    });
    it('should return false if token is incorrect', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        await new AuthenticationService().createResetToken(user);
        const req: AuthenticationResetTokenRequest = {
          accountMail: user.email,
          password: 'Password',
          token: 'wrong',
        };
        const auth = await new AuthenticationService().isResetTokenRequestValid(req);
        expect(auth).to.be.undefined;
      });
    });
  });
  describe('createResetToken function', () => {
    it('should create a reset token', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const tokenInfo = await new AuthenticationService().createResetToken(user);
        expect(tokenInfo.resetToken.user).to.eq(user);
        expect(tokenInfo.resetToken.expires).to.be.greaterThan(new Date());
      });
    });

    it('should keep earlier unexpired reset tokens valid and delete all on reset', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        user.type = UserType.LOCAL_USER;
        await User.save(user);

        const service = new AuthenticationService();
        const first = await service.createResetToken(user);
        const second = await service.createResetToken(user);

        expect(await service.isResetTokenRequestValid({
          accountMail: user.email,
          token: first.password,
          password: 'Password2!',
        })).to.not.be.undefined;
        expect(await service.isResetTokenRequestValid({
          accountMail: user.email,
          token: second.password,
          password: 'Password2!',
        })).to.not.be.undefined;

        await service.resetLocalUsingToken(first.resetToken, 'Password2!');
        expect(await service.isResetTokenRequestValid({
          accountMail: user.email,
          token: first.password,
          password: 'Password2!',
        })).to.be.undefined;
        expect(await service.isResetTokenRequestValid({
          accountMail: user.email,
          token: second.password,
          password: 'Password2!',
        })).to.be.undefined;
      });
    });

    it('should suppress new tokens during cooldown and above active token cap', async () => {
      const authConfig = Config.get().auth;
      const originalMax = authConfig.maxActiveResetTokens;
      authConfig.maxActiveResetTokens = 2;
      try {
        await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
          const service = new AuthenticationService();
          const first = await service.requestResetToken(user);
          expect(first).to.not.be.null;

          // Immediately requesting again falls inside the default cooldown window.
          expect(await service.requestResetToken(user)).to.be.null;

          // Backdate the token so cooldown has elapsed; a second token is now allowed.
          const past = toMySQLString(new Date(Date.now() - 120 * 1000));
          await ctx.connection.query(
            'UPDATE reset_token SET createdAt = ? WHERE id = ?',
            [past, first!.resetToken.id],
          );
          const second = await service.requestResetToken(user);
          expect(second).to.not.be.null;

          // Even after cooldown elapses again, the active-token cap blocks a third token.
          await ctx.connection.query(
            'UPDATE reset_token SET createdAt = ? WHERE id = ?',
            [past, second!.resetToken.id],
          );
          expect(await service.requestResetToken(user)).to.be.null;
        });
      } finally {
        authConfig.maxActiveResetTokens = originalMax;
      }
    });

    it('should only issue one token when concurrent reset requests race', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const service = new AuthenticationService();
        const results = await Promise.all([
          service.requestResetToken(user),
          service.requestResetToken(user),
          service.requestResetToken(user),
        ]);

        const issued = results.filter((result) => result !== null);
        expect(issued).to.have.lengthOf(1);
      });
    });

    it('should record a reset request once and none when suppressed', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const service = new AuthenticationService();
        const tokenInfo = await service.requestResetToken(user);
        expect(tokenInfo).to.not.be.null;
        expect(await service.requestResetToken(user)).to.be.null;

        const entries = await AuditLogEntry.find({
          where: {
            action: AuditAction.USER_REQUEST_PASSWORD_RESET,
            entityType: AuditEntityType.USER,
            entityId: String(user.id),
          },
        });
        expect(entries).to.have.length(1);
        expect(entries[0].actor).to.be.null;
        expect(entries[0].systemActor).to.equal(SystemActor.PASSWORD_RESET_REQUEST);
        expect(entries[0].changes).to.be.null;
        expect(JSON.stringify(entries)).to.not.include(tokenInfo.password);
      });
    });
  });

  describe('getMemberAuthenticators function', () => {
    it('should return active organs and the user itself, but not deleted organs or non-organs', async () => {
      await inUserContext(await (await UserFactory()).clone(4), async (...users: User[]) => {
        const [member, activeOrgan, deletedOrgan, nonOrgan] = users;
        activeOrgan.type = UserType.ORGAN;
        await activeOrgan.save();
        deletedOrgan.type = UserType.ORGAN;
        await deletedOrgan.save();
        nonOrgan.type = UserType.MEMBER;
        await nonOrgan.save();

        const service = new AuthenticationService();
        await service.setMemberAuthenticator([member], activeOrgan, SystemActor.LDAP_SYNC);
        await service.setMemberAuthenticator([member], deletedOrgan, SystemActor.LDAP_SYNC);
        await service.setMemberAuthenticator([member], nonOrgan, SystemActor.LDAP_SYNC);
        deletedOrgan.deleted = true;
        await deletedOrgan.save();

        try {
          const ids = (await service.getMemberAuthenticators(member)).map((u) => u.id);
          expect(ids).to.have.members([member.id, activeOrgan.id]);
        } finally {
          await OrganMembership.delete({ organId: activeOrgan.id });
          await OrganMembership.delete({ organId: deletedOrgan.id });
          await OrganMembership.delete({ organId: nonOrgan.id });
        }
      });
    });
  });

  describe('setMemberAuthenticator function', () => {
    it('should keep the old memberships when saving a new one fails', async () => {
      await inUserContext(await (await UserFactory()).clone(3), async (organ: User, staying: User, joining: User) => {
        organ.type = UserType.ORGAN;
        await organ.save();
        const service = new AuthenticationService();
        await service.setMemberAuthenticator([staying], organ, SystemActor.LDAP_SYNC);

        const subscriber: EntitySubscriberInterface<OrganMembership> = {
          listenTo: () => OrganMembership,
          beforeInsert: (event) => {
            // Fail recreating the staying member, after all memberships were deleted.
            if (event.entity.userId === staying.id) throw new Error('Membership insert failed');
          },
        };
        ctx.connection.subscribers.push(subscriber);
        try {
          await expect(service.setMemberAuthenticator([staying, joining], organ, SystemActor.LDAP_SYNC))
            .to.eventually.be.rejectedWith('Membership insert failed');
        } finally {
          ctx.connection.subscribers.splice(ctx.connection.subscribers.indexOf(subscriber), 1);
        }

        try {
          const memberships = await OrganMembership.find({ where: { organId: organ.id } });
          expect(memberships.map((m) => m.userId)).to.deep.equal([staying.id]);
        } finally {
          await OrganMembership.delete({ organId: organ.id });
        }
      });
    });

    it('should assign indices to new organ members', async () => {
      await inUserContext(await (await UserFactory()).clone(4), async (...users: User[]) => {
        const organ = users[0];
        organ.type = UserType.ORGAN;
        await organ.save();

        const members = [users[1], users[2], users[3]];

        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          await service.setMemberAuthenticator(members, organ, SystemActor.LDAP_SYNC);
        });

        const memberships = await OrganMembership.find({
          where: { organId: organ.id },
          order: { index: 'ASC' },
        });

        expect(memberships).to.have.length(3);
        memberships.forEach((membership, idx) => {
          expect(membership.index).to.be.a('number');
          expect(membership.index).to.equal(idx); // Should be 0, 1, 2
        });

        await OrganMembership.delete({ organId: organ.id });
      });
    });

    it('should preserve indices for existing members when membership is updated', async () => {
      await inUserContext(await (await UserFactory()).clone(5), async (...users: User[]) => {
        const organ = users[0];
        organ.type = UserType.ORGAN;
        await organ.save();

        const initialMembers = [users[1], users[2], users[3]];

        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          await service.setMemberAuthenticator(initialMembers, organ, SystemActor.LDAP_SYNC);
        });

        const initialMemberships = await OrganMembership.find({
          where: { organId: organ.id },
          order: { index: 'ASC' },
        });

        expect(initialMemberships).to.have.length(3);
        const user1Index = initialMemberships.find(m => m.userId === users[1].id).index;
        const user2Index = initialMemberships.find(m => m.userId === users[2].id).index;
        const user3Index = initialMemberships.find(m => m.userId === users[3].id).index;

        // Remove user[2], keep users[1] and users[3], and add user[4].
        const updatedMembers = [users[1], users[3], users[4]];

        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          await service.setMemberAuthenticator(updatedMembers, organ, SystemActor.LDAP_SYNC);
        });

        const updatedMemberships = await OrganMembership.find({
          where: { organId: organ.id },
        });

        expect(updatedMemberships).to.have.length(3);

        const user1After = updatedMemberships.find(m => m.userId === users[1].id);
        expect(user1After.index).to.equal(user1Index);

        const user3After = updatedMemberships.find(m => m.userId === users[3].id);
        expect(user3After.index).to.equal(user3Index);

        // User[4] should get the lowest available index, which is user[2]'s old index.
        const user4After = updatedMemberships.find(m => m.userId === users[4].id);
        expect(user4After.index).to.equal(user2Index);

        await OrganMembership.delete({ organId: organ.id });
      });
    });

    it('should assign lowest available index to new members', async () => {
      await inUserContext(await (await UserFactory()).clone(6), async (...users: User[]) => {
        const organ = users[0];
        organ.type = UserType.ORGAN;
        await organ.save();

        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          await service.setMemberAuthenticator([users[1], users[2], users[3]], organ, SystemActor.LDAP_SYNC);
        });

        // Remove user[2] (index 1), creating a gap
        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          await service.setMemberAuthenticator([users[1], users[3]], organ, SystemActor.LDAP_SYNC);
        });

        let memberships = await OrganMembership.find({
          where: { organId: organ.id },
          order: { index: 'ASC' },
        });

        expect(memberships).to.have.length(2);

        // Adding users[4] and [5] fills gaps starting from index 0.
        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          await service.setMemberAuthenticator([users[1], users[3], users[4], users[5]], organ, SystemActor.LDAP_SYNC);
        });

        memberships = await OrganMembership.find({
          where: { organId: organ.id },
          order: { index: 'ASC' },
        });

        expect(memberships).to.have.length(4);

        // Users[1] and [3] keep 0 and 2, so user[4] fills the gap left by user[2] and user[5] comes last.
        const user4Membership = memberships.find(m => m.userId === users[4].id);
        const user5Membership = memberships.find(m => m.userId === users[5].id);

        expect(user4Membership.index).to.equal(1);
        expect(user5Membership.index).to.equal(3);

        const allIndices = memberships.map(m => m.index);
        const uniqueIndices = new Set(allIndices);
        expect(uniqueIndices.size).to.equal(allIndices.length);

        await OrganMembership.delete({ organId: organ.id });
      });
    });

    it('should record a membership change and skip an unchanged one', async () => {
      await inUserContext(await (await UserFactory()).clone(3), async (organ: User, member: User, other: User) => {
        organ.type = UserType.ORGAN;
        await organ.save();
        const service = new AuthenticationService();

        await service.setMemberAuthenticator([member], organ, SystemActor.LDAP_SYNC);
        await service.setMemberAuthenticator([member, other], organ, SystemActor.LDAP_SYNC);
        await service.setMemberAuthenticator([other, member], organ, SystemActor.LDAP_SYNC);

        const entries = await AuditLogEntry.find({
          where: {
            action: AuditAction.ORGAN_UPDATE_MEMBERS,
            entityType: AuditEntityType.USER,
            entityId: String(organ.id),
          },
          order: { id: 'ASC' },
        });
        expect(entries).to.have.length(2);
        expect(entries[0].systemActor).to.equal(SystemActor.LDAP_SYNC);
        expect(entries[0].changes).to.deep.equal({
          memberIds: { before: [], after: [member.id] },
        });
        expect(entries[1].changes).to.deep.equal({
          memberIds: {
            before: [member.id],
            after: [member.id, other.id].sort((a, b) => a - b),
          },
        });

        await OrganMembership.delete({ organId: organ.id });
      });
    });
  });

  describe('lastSeen tracking', () => {
    it('should have lastSeen as null on user creation', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        expect(user.lastSeen).to.be.null;
      });
    });

    it('should set lastSeen after successful login', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        expect(user.lastSeen).to.be.null;

        const context = {
          roleManager: ctx.roleManager,
          tokenHandler: ctx.tokenHandler,
        };

        const response = await new AuthenticationService().getSaltedToken({
          user,
          context,
        });

        expect(response).to.not.be.undefined;

        expect(user.lastSeen).to.not.be.null;
        expect(user.lastSeen).to.be.instanceOf(Date);

        // lastSeen is saved in the background.
        await new Promise(resolve => setTimeout(resolve, 50));
        const dbUser = await User.findOne({ where: { id: user.id } });
        expect(dbUser?.lastSeen).to.not.be.null;
        expect(dbUser?.lastSeen).to.be.instanceOf(Date);
      });
    });

    it('should update lastSeen on subsequent logins', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const context = {
          roleManager: ctx.roleManager,
          tokenHandler: ctx.tokenHandler,
        };

        await new AuthenticationService().getSaltedToken({
          user,
          context,
        });

        const firstLastSeen = user.lastSeen;
        expect(firstLastSeen).to.not.be.null;

        // Wait a bit to ensure timestamp difference
        await new Promise(resolve => setTimeout(resolve, 50));

        await new AuthenticationService().getSaltedToken({
          user,
          context,
        });

        const secondLastSeen = user.lastSeen;
        expect(secondLastSeen).to.not.be.null;
        expect(secondLastSeen!.getTime()).to.be.greaterThan(firstLastSeen!.getTime());

        // lastSeen is saved in the background.
        await new Promise(resolve => setTimeout(resolve, 50));
        const dbUser = await User.findOne({ where: { id: user.id } });
        expect(dbUser?.lastSeen).to.not.be.null;
        expect(dbUser?.lastSeen!.getTime()).to.be.greaterThan(firstLastSeen!.getTime());
      });
    });

    it('should not undo a change made after the user was loaded', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        expect(user.active).to.be.true;
        await User.update(user.id, { active: false });

        await new AuthenticationService().getSaltedToken({
          user, context: { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler },
        });

        // lastSeen is saved in the background.
        await new Promise(resolve => setTimeout(resolve, 50));
        const dbUser = await User.findOneByOrFail({ id: user.id });
        expect(dbUser.lastSeen).to.not.be.null;
        expect(dbUser.active).to.be.false;
      });
    });
  });

  describe('getSaltedToken', () => {
    it('should throw a DeletedUserError for a deleted user', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        user.deleted = true;

        await expect(new AuthenticationService().getSaltedToken({
          user,
          context: { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler },
        })).to.eventually.be.rejectedWith(DeletedUserError);
        expect(user.lastSeen).to.be.null;
      });
    });

    it('should return the theme of each organ of the user that has one', async () => {
      await inUserContext(await (await UserFactory()).clone(3), async (member: User, themed: User, plain: User) => {
        for (const organ of [themed, plain]) {
          organ.type = UserType.ORGAN;
          await organ.save();
        }
        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          await service.setMemberAuthenticator([member], themed, SystemActor.LDAP_SYNC);
          await service.setMemberAuthenticator([member], plain, SystemActor.LDAP_SYNC);
        });
        await new OrganSettingsStore().setSettings(themed.id, { theme: 'ivv-navy', themeTier: 'fraternity' }, member);

        const result = await new AuthenticationService().getSaltedToken({
          user: member,
          context: { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler },
        });
        const response = AuthenticationService.asAuthenticationResponse(result);

        expect(response.organs.map((o) => o.id)).to.have.members([themed.id, plain.id]);
        expect(response.organBranding).to.deep.equal([
          { organId: themed.id, theme: 'ivv-navy', themeTier: 'fraternity' },
        ]);
        expect(ctx.spec.validateModel('AuthenticationResponse', response, false, true).valid).to.be.true;

        await OrganMembership.delete({ userId: member.id });
        await OrganSetting.clear();
      });
    });

    it('should sign the point of sale token version and keep a carried version on refresh', async () => {
      const pointOfSale = await PointOfSale.findOne({ where: {}, relations: { user: true } });
      expect(pointOfSale).to.not.be.null;
      const member = ctx.users.find((u) => u.type === UserType.MEMBER && u.active && !u.deleted);
      const service = new AuthenticationService();
      const context = { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler };

      await ctx.connection.manager.increment(PointOfSale, { id: pointOfSale.id }, 'tokenVersion', 2);
      try {
        const ordinary = await service.getSaltedToken({ user: member, context });
        expect((await ctx.tokenHandler.verifyToken(ordinary.token)).posTokenVersion).to.be.undefined;

        const till = await service.getSaltedToken({ user: pointOfSale.user, context });
        expect((await ctx.tokenHandler.verifyToken(till.token)).posTokenVersion).to.equal(2);

        const lesser = await service.getSaltedToken({ user: member, context, posId: pointOfSale.id });
        expect((await ctx.tokenHandler.verifyToken(lesser.token)).posTokenVersion).to.equal(2);

        // A refresh carries the presented token's version instead of reading the current one.
        const carried = await service.getSaltedToken({
          user: member, context, posId: pointOfSale.id, posTokenVersion: 0,
        });
        expect((await ctx.tokenHandler.verifyToken(carried.token)).posTokenVersion).to.equal(0);
      } finally {
        await ctx.connection.manager.increment(PointOfSale, { id: pointOfSale.id }, 'tokenVersion', -2);
      }
    });
  });

  describe('HashAuthentication', () => {
    it('should return undefined for a deleted user', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        await new AuthenticationService().setUserAuthenticationHash(user, '2000', PinAuthenticator, user);
        const auth = await PinAuthenticator.findOne({ where: { user: { id: user.id } } });
        auth.user.deleted = true;

        const result = await new AuthenticationService().HashAuthentication('2000', auth, {
          roleManager: ctx.roleManager,
          tokenHandler: ctx.tokenHandler,
        });
        expect(result).to.be.undefined;
      });
    });
  });
});
