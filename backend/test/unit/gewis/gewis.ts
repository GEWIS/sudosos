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
import sinon from 'sinon';
import { Client } from 'ldapts';
import { DataSource } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import AuthenticationService from '../../../src/service/authentication-service';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import seedDatabase from '../../seed';
import Swagger from '../../../src/start/swagger';
import userIsAsExpected from '../../helpers/authentication-helpers';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import MemberUser from '../../../src/entity/user/member-user';
import Gewis from '../../../src/gewis/gewis';
import generateBalance, { finishTestDB, restoreLDAPEnv, storeLDAPEnv } from '../../helpers/test-helpers';
import PayoutRequestService from '../../../src/service/payout-request-service';
import { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';
import TokenHandler from '../../../src/authentication/token-handler';
import RoleManager from '../../../src/rbac/role-manager';
import UserController from '../../../src/controller/user-controller';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { truncateAllTables } from '../../helpers/database-helpers';
import { RbacSeeder } from '../../seed';
import { LDAPUser } from '../../../src/helpers/ad';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import GewiswebToken from '../../../src/gewis/gewisweb-token';

describe('GEWIS Helper functions', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    users: User[],
    spec: SwaggerSpecification,
    validADUser: any,
    adminToken: string,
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
      employeeNumber: '4141',
      sAMAccountName: 'm4141',
      mail: 'm4141@gewis.nl',
    };

    const all = { all: new Set<string>(['*']) };
    const roles = await new RbacSeeder().seed([{
      name: 'Admin',
      permissions: {
        User: {
          create: all,
          get: all,
          update: all,
          delete: all,
          acceptToS: all,
        },
        Product: {
          get: all,
        },
        Container: {
          get: all,
        },
        PointOfSale: {
          get: all,
        },
        Transaction: {
          get: all,
        },
        Transfer: {
          get: all,
        },
        Authenticator: {
          get: all,
          update: all,
        },
        Roles: {
          get: all,
        },
      },
      assignmentCheck: async (user: User) => user.type === UserType.LOCAL_ADMIN,
    }]);
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await tokenHandler.signToken(await new RbacSeeder().getToken(users[6], roles), '1');

    const spec = await Swagger.initialize(app);
    const controller = new UserController({
      specification: spec,
      roleManager,
    });

    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/users', controller.getRouter());

    ctx = {
      connection,
      app,
      users,
      validADUser,
      spec,
      adminToken,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
    restoreLDAPEnv(ldapEnvVariables);
  });

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  describe('GEWIS LDAP Authentication', () => {
    it('should bind to GEWIS User if already exists', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const ADuser = {
          ...ctx.validADUser, givenName: `Sudo #${user.firstName}`, sn: `SOS #${user.lastName}`,
          objectGUID: Buffer.from(((user.id).toString().length % 2 ? '0' : '') + (user.id).toString(), 'hex'),
          employeeNumber: `${user.id}`,
        };
        const userCount = await User.count();

        const newMemberUser = Object.assign(new MemberUser(), {
          user,
          memberId: user.id,
        });
        await newMemberUser.save();
        const memberUserCount = await MemberUser.count();

        const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
        const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({ searchReferences: [], searchEntries: [ADuser] });
        stubs.push(clientBindStub);
        stubs.push(clientSearchStub);

        let authUser: User;
        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          const gewisService = new Gewis(manager);
          authUser = await service.LDAPAuthentication(`m${user.id}`, 'This Is Correct', (u: LDAPUser) => gewisService.findOrCreateGEWISUserAndBind(u));
        });

        expect(authUser.id).to.be.equal(user.id);
        expect(await User.count()).to.be.equal(userCount);
        expect(await MemberUser.count()).to.be.equal(memberUserCount);
        expect(user).to.not.be.undefined;
        expect(clientBindStub).to.have.been.calledWith(
          process.env.LDAP_BIND_USER, process.env.LDAP_BIND_PW,
        );
      });
    });
    it('should login and create a user + GEWIS user using LDAP ', async () => {
      await inUserContext(await (await UserFactory()).clone(1), async (user: User) => {
        const ADuser = {
          ...ctx.validADUser, givenName: `Sudo #${user.firstName}`, sn: `SOS #${user.lastName}`,
          objectGUID: Buffer.from(((user.id).toString().length % 2 ? '0' : '') + (user.id).toString(), 'hex'),
          employeeNumber: `${user.id}`,
        };
        let DBUser = await User.findOne(
          { where: { firstName: ctx.validADUser.givenName, lastName: ctx.validADUser.sn } },
        );
        expect(DBUser).to.be.null;
        const userCount = await User.count();
        const memberUserCount = await MemberUser.count();

        const clientBindStub = sinon.stub(Client.prototype, 'bind').resolves(null);
        const clientSearchStub = sinon.stub(Client.prototype, 'search').resolves({ searchReferences: [], searchEntries: [ADuser] });
        stubs.push(clientBindStub);
        stubs.push(clientSearchStub);

        let authUser: User;
        await ctx.connection.transaction(async (manager) => {
          const service = new AuthenticationService(manager);
          const gewisService = new Gewis(manager);
          authUser = await service.LDAPAuthentication(`m${user.id}`, 'This Is Correct', (u: LDAPUser) => gewisService.findOrCreateGEWISUserAndBind(u));
        });

        DBUser = await User.findOne(
          { where: { firstName: ADuser.givenName, lastName: ADuser.sn } },
        );
        expect(DBUser).to.exist;

        userIsAsExpected(authUser, ADuser);

        const memberUser = await MemberUser.findOne({ where: { user: { id: authUser.id } } });
        expect(memberUser.memberId).to.be.equal(user.id);

        expect(await User.count()).to.be.equal(userCount + 1);
        expect(await MemberUser.count()).to.be.equal(memberUserCount + 1);
        expect(user).to.not.be.undefined;
        expect(clientBindStub).to.have.been.calledWith(
          process.env.LDAP_BIND_USER, process.env.LDAP_BIND_PW,
        );
      });
    });
  });

  describe('GEWIS LDAP sync', () => {
    it('should record a new GEWIS member with the member or sync as actor', async () => {
      const service = new Gewis();
      const selfAdUser: LDAPUser = {
        dn: 'CN=Self,DC=gewiswg,DC=gewis,DC=nl',
        whenChanged: '',
        memberOfFlattened: [],
        givenName: 'Self',
        sn: 'Member',
        objectGUID: Buffer.from('61', 'hex'),
        mail: 'self@gewis.nl',
        displayName: 'Self Member',
        mNumber: 8801,
      };
      const syncAdUser: LDAPUser = {
        dn: 'CN=Sync,DC=gewiswg,DC=gewis,DC=nl',
        whenChanged: '',
        memberOfFlattened: [],
        givenName: 'Sync',
        sn: 'Member',
        objectGUID: Buffer.from('62', 'hex'),
        mail: 'sync@gewis.nl',
        displayName: 'Sync Member',
        mNumber: 8802,
      };

      const selfUser = await service.findOrCreateGEWISUserAndBind(selfAdUser);
      const syncUser = await service.findOrCreateGEWISUserAndBind(syncAdUser, SystemActor.LDAP_SYNC);

      const selfEntry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_CREATE,
          entityType: AuditEntityType.USER,
          entityId: String(selfUser.id),
        },
      });
      expect(selfEntry.actor.id).to.equal(selfUser.id);
      expect(selfEntry.changes).to.deep.equal({ type: 'MEMBER' });

      const syncEntry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_CREATE,
          entityType: AuditEntityType.USER,
          entityId: String(syncUser.id),
        },
      });
      expect(syncEntry.actor).to.be.null;
      expect(syncEntry.systemActor).to.equal(SystemActor.LDAP_SYNC);
      expect(syncEntry.changes).to.deep.equal({ type: 'MEMBER' });
    });

    it('should record binding an existing GEWIS member', async () => {
      await inUserContext(await (await UserFactory()).clone(2), async (selfMember: User, syncedMember: User) => {
        await Object.assign(new MemberUser(), { user: selfMember, memberId: 8803 }).save();
        await Object.assign(new MemberUser(), { user: syncedMember, memberId: 8804 }).save();
        const service = new Gewis();

        const boundSelf = await service.findOrCreateGEWISUserAndBind({
          dn: 'CN=Self,DC=gewiswg,DC=gewis,DC=nl',
          whenChanged: '',
          memberOfFlattened: [],
          givenName: 'Self',
          sn: 'Member',
          objectGUID: Buffer.from('63', 'hex'),
          mail: 'self@gewis.nl',
          displayName: 'Self Member',
          mNumber: 8803,
        });
        const boundSync = await service.findOrCreateGEWISUserAndBind({
          dn: 'CN=Sync,DC=gewiswg,DC=gewis,DC=nl',
          whenChanged: '',
          memberOfFlattened: [],
          givenName: 'Sync',
          sn: 'Member',
          objectGUID: Buffer.from('64', 'hex'),
          mail: 'sync@gewis.nl',
          displayName: 'Sync Member',
          mNumber: 8804,
        }, SystemActor.LDAP_SYNC);

        expect(boundSelf.id).to.equal(selfMember.id);
        expect(boundSync.id).to.equal(syncedMember.id);

        const selfEntry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(selfMember.id),
          },
        });
        expect(selfEntry.actor.id).to.equal(selfMember.id);
        expect(selfEntry.changes).to.deep.equal({ authenticator: 'ldap' });

        const syncEntry = await AuditLogEntry.findOne({
          where: {
            action: AuditAction.USER_SET_AUTHENTICATOR,
            entityType: AuditEntityType.USER,
            entityId: String(syncedMember.id),
          },
        });
        expect(syncEntry.actor).to.be.null;
        expect(syncEntry.systemActor).to.equal(SystemActor.LDAP_SYNC);
        expect(syncEntry.changes).to.deep.equal({ authenticator: 'ldap' });
      });
    });
  });

  describe('GEWISWeb Authentication', () => {
    it('should record the user creation on a first login only', async () => {
      const service = new Gewis();
      const token = {
        sub: '8901',
        given_name: 'Web',
        family_name: 'Member',
        email: 'web-member@gewis.nl',
        is_18_plus: true,
        nonce: 'nonce',
      } as GewiswebToken;

      const first = await service.findOrCreateUserFromWeb(token);
      const entries = await AuditLogEntry.find({
        where: {
          entityType: AuditEntityType.USER,
          entityId: String(first.user.id),
        },
      });
      expect(entries).to.have.length(1);
      expect(entries[0].action).to.equal(AuditAction.USER_CREATE);
      expect(entries[0].actor.id).to.equal(first.user.id);
      expect(entries[0].changes).to.deep.equal({ type: 'MEMBER' });

      const repeat = await service.findOrCreateUserFromWeb(token);
      expect(repeat.user.id).to.equal(first.user.id);
      expect(await AuditLogEntry.count({
        where: {
          entityType: AuditEntityType.USER,
          entityId: String(first.user.id),
        },
      })).to.equal(1);
    });

    const token = (sub: string, given_name: string) => ({
      sub, given_name, family_name: 'Payout', email: 'web-payout@gewis.nl', is_18_plus: true, nonce: 'nonce',
    } as GewiswebToken);
    const requestPayout = async (user: User) => new PayoutRequestService().createPayoutRequest({
      forId: user.id, bankAccountName: 'Web Payout', bankAccountNumber: 'NL22ABNA0528195913',
    }, user);

    it('should not make the account active while a payout request waits', async () => {
      const { user } = await new Gewis().findOrCreateUserFromWeb(token('8902', 'Before'));
      await generateBalance(500, user.id);
      const { id } = await requestPayout(user);

      const waiting = await new Gewis().findOrCreateUserFromWeb(token('8902', 'After'));
      expect(waiting.user).to.deep.include({ firstName: 'After', active: false });
      expect(await User.findOneBy({ id: user.id })).to.deep.include({ firstName: 'After', active: false });

      await new PayoutRequestService().updateStatus(id, PayoutRequestState.APPROVED, ctx.users[0], {
        amount: 500, currency: 'EUR', precision: 2,
      });
      expect((await User.findOneBy({ id: user.id })).active).to.be.false;
      expect((await new Gewis().findOrCreateUserFromWeb(token('8902', 'After'))).user.active).to.be.true;
      expect((await User.findOneBy({ id: user.id })).active).to.be.true;
    });

    it('should turn a local user into a member again without making them active while a payout request waits', async () => {
      const { user } = await new Gewis().findOrCreateUserFromWeb(token('8903', 'Local'));
      await generateBalance(500, user.id);
      await User.update(user.id, { type: UserType.LOCAL_USER });
      await requestPayout(user);

      await new Gewis().findOrCreateUserFromWeb(token('8903', 'Local'));

      expect(await User.findOneBy({ id: user.id })).to.deep.include({ type: UserType.MEMBER, active: false });
    });
  });
});
