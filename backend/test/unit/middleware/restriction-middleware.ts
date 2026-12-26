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

import express, { Application, Response } from 'express';
import { DataSource } from 'typeorm';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import RestrictionMiddleware, { TokenRestrictions } from '../../../src/middleware/restriction-middleware';
import Database from '../../../src/database/database';
import { UserFactory } from '../../helpers/user-factory';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import TokenHandler from '../../../src/authentication/token-handler';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import sinon from 'sinon';

describe('RestrictionMiddleware', (): void => {
  let ctx: {
    connection: DataSource,
    app: Application,
    middleware: RestrictionMiddleware,
    tokenHandler: TokenHandler,
    userNotAccepted: User,
    userNotRequired: User,
    userAccepted: User,
    lesser?: boolean,
    own?: boolean,
    acceptTOS?: boolean,
    ownBeforeTOS?: TokenRestrictions['ownBeforeTOS'],
    availableDuringMaintenance?: boolean,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    const userNotAccepted = await (await UserFactory({
      firstName: 'TestUser1',
      lastName: 'TestUser1',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User)).get();
    const userNotRequired = await (await UserFactory({
      firstName: 'TestUser2',
      lastName: 'TestUser2',
      type: UserType.MEMBER,
      active: true,
      tosRequired: false,
    } as User)).get();
    const userAccepted = await (await UserFactory({
      firstName: 'TestUser1',
      lastName: 'TestUser1',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User)).get();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    ctx = {
      connection,
      app: express(),
      middleware: new RestrictionMiddleware(() => ({})),
      tokenHandler,
      userNotAccepted,
      userNotRequired,
      userAccepted,
      lesser: undefined,
      own: undefined,
      acceptTOS: undefined,
      availableDuringMaintenance: undefined,
    };

    ctx.middleware = new RestrictionMiddleware(() => ({
      lesser: ctx.lesser,
      own: ctx.own,
      acceptedTOS: ctx.acceptTOS,
      ownBeforeTOS: ctx.ownBeforeTOS,
      availableDuringMaintenance: ctx.availableDuringMaintenance,
    }));

    ctx.app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    ctx.app.get('/users/:id', ctx.middleware.getMiddleware(), (req: any, res: Response) => {
      res.end('Success');
    });
    ctx.app.use(ctx.middleware.getMiddleware());
    ctx.app.use((req: any, res: Response) => {
      res.end('Success');
    });
  });

  afterEach(() => {
    ctx.lesser = undefined;
    ctx.own = undefined;
    ctx.acceptTOS = undefined;
    ctx.ownBeforeTOS = undefined;
  });

  afterAll(async () => {
    ServerSettingsStore.deleteInstance();
    await finishTestDB(ctx.connection);
  });

  describe('Maintenance mode', () => {
    afterEach(async () => {
      await ServerSettingsStore.getInstance().setSetting('maintenanceMode', false);
      ctx.availableDuringMaintenance = undefined;
    });

    it('should not be in maintenance mode by default', async () => {
      await expect(ServerSettingsStore.getInstance().getSettingFromDatabase('maintenanceMode')).to.eventually.equal(false);

      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should return 503 if SudoSOS is in maintenance mode', async () => {
      const store = ServerSettingsStore.getInstance();
      await store.setSetting('maintenanceMode', true);

      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(503);
      expect(res.body).to.deep.equal({
        code: 'MAINTENANCE_MODE',
        message: 'Service is in maintenance mode. Please try again later.',
      });
    });
    it('should return 200 if SudoSOS is in maintenance mode, but endpoint is excluded', async () => {
      ctx.availableDuringMaintenance = true;
      const store = ServerSettingsStore.getInstance();
      await store.setSetting('maintenanceMode', true);

      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should return 200 if SudoSOS is in maintenance mode, but token overrides maintenance', async () => {
      const store = ServerSettingsStore.getInstance();
      await store.setSetting('maintenanceMode', true);

      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [], overrideMaintenance: true }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should return 500 if database error', async () => {
      const stub = sinon.stub(ServerSettingsStore, 'getSettingFromDatabase')
        .throws(new Error('Mock database error.'));

      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [], overrideMaintenance: true }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });

      stub.restore();
    });
    it('should not query the database if endpoint is available during maintenance', async () => {
      ctx.availableDuringMaintenance = true;
      const stub = sinon.stub(ServerSettingsStore, 'getSettingFromDatabase')
        .throws(new Error('Mock database error.'));

      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
      expect(stub).to.not.be.called;
      stub.restore();
    });
  });

  describe('Non-lesser endpoints', async () => {
    it('should allow non-lesser tokens', async () => {
      ctx.lesser = false;
      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should reject lesser tokens', async () => {
      ctx.lesser = false;
      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [], posId: 123 }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'LESSER_TOKEN_FORBIDDEN',
        message: 'You have a lesser token, but this endpoint only accepts full-rights tokens.',
      });
    });
  });
  describe('Lesser endpoints', async () => {
    it('should allow lesser tokens (with posId)', async () => {
      ctx.lesser = true;
      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [], posId: 123 }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should allow non-lesser tokens (without posId)', async () => {
      ctx.lesser = true;
      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should reject lesser tokens and allow full tokens when the endpoint does not opt in', async () => {
      // No explicit restriction: lesser tokens are rejected by default
      ctx.lesser = undefined;
      const fullToken = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const fullRes = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${fullToken}`);
      expect(fullRes.status).to.equal(200);

      const lesserToken = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [], posId: 123 }, '39');
      const lesserRes = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${lesserToken}`);
      expect(lesserRes.status).to.equal(403);
      expect(lesserRes.body).to.deep.equal({
        code: 'LESSER_TOKEN_FORBIDDEN',
        message: 'You have a lesser token, but this endpoint only accepts full-rights tokens.',
      });
    });
  });

  describe('Own-account lesser endpoints', () => {
    it('should allow lesser tokens for their own account', async () => {
      ctx.lesser = true;
      ctx.own = true;
      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [], posId: 123 }, '39');
      const res = await request(ctx.app)
        .get(`/users/${ctx.userAccepted.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should reject lesser tokens for another account', async () => {
      ctx.lesser = true;
      ctx.own = true;
      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [], posId: 123 }, '39');
      const res = await request(ctx.app)
        .get(`/users/${ctx.userNotRequired.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'LESSER_TOKEN_OWN_ONLY',
        message: 'You have a lesser token, but this endpoint only accepts requests for your own account.',
      });
    });
    it('should allow full tokens for another account', async () => {
      ctx.lesser = true;
      ctx.own = true;
      const token = await ctx.tokenHandler.signToken({ user: ctx.userAccepted, roles: [] }, '39');
      const res = await request(ctx.app)
        .get(`/users/${ctx.userNotRequired.id}`)
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
  });

  describe('Accepted TOS endpoints', async () => {
    it('should allow accepted TOS tokens', async () => {
      ctx.acceptTOS = true;
      const token = await ctx.tokenHandler.signToken({
        user: ctx.userAccepted, roles: [], acceptedToS: TermsOfServiceStatus.ACCEPTED,
      }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should allow not required TOS tokens', async () => {
      ctx.acceptTOS = true;
      const token = await ctx.tokenHandler.signToken({
        user: ctx.userNotRequired, roles: [], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
      }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should reject not accepted TOS tokens', async () => {
      ctx.acceptTOS = true;
      const token = await ctx.tokenHandler.signToken({
        user: ctx.userNotAccepted, roles: [], acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
      }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'TOS_NOT_ACCEPTED',
        message: 'You have not yet accepted the Terms of Service. Please do this first.',
      });
    });
    it('should reject not accepted users by default', async () => {
      ctx.acceptTOS = undefined;
      let token = await ctx.tokenHandler.signToken({
        user: ctx.userAccepted, roles: [], acceptedToS: TermsOfServiceStatus.ACCEPTED,
      }, '39');
      let res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);

      token = await ctx.tokenHandler.signToken({
        user: ctx.userNotAccepted, roles: [], acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
      }, '39');
      res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'TOS_NOT_ACCEPTED',
        message: 'You have not yet accepted the Terms of Service. Please do this first.',
      });
    });
  });
  describe('Own records before accepting the TOS', () => {
    const get = async (user: User, acceptedToS: TermsOfServiceStatus, posId?: number) => {
      const token = await ctx.tokenHandler.signToken({ user, roles: [], acceptedToS, posId }, '39');
      return request(ctx.app).get('/').set('Authorization', `Bearer ${token}`);
    };

    it('should only allow relation own for a user who has not accepted the TOS', async () => {
      for (const [relation, status] of [['own', 200], ['organ', 403], ['all', 403]] as const) {
        ctx.ownBeforeTOS = async () => relation;
        const res = await get(ctx.userNotAccepted, TermsOfServiceStatus.NOT_ACCEPTED);
        expect(res.status, relation).to.equal(status);
        if (status === 403) expect(res.body.code).to.equal('TOS_NOT_ACCEPTED');
      }
    });
    it('should not look up the relation for anyone else', async () => {
      const relation = sinon.stub().returns('all');
      ctx.ownBeforeTOS = relation;
      expect((await get(ctx.userAccepted, TermsOfServiceStatus.ACCEPTED)).status).to.equal(200);
      expect((await get(ctx.userNotRequired, TermsOfServiceStatus.NOT_REQUIRED)).status).to.equal(200);
      expect(relation).to.not.have.been.called;
    });
    it('should still reject lesser tokens', async () => {
      ctx.ownBeforeTOS = () => 'own';
      const res = await get(ctx.userNotAccepted, TermsOfServiceStatus.NOT_ACCEPTED, 123);
      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('LESSER_TOKEN_FORBIDDEN');
    });
    it('should reject when the relation cannot be looked up', async () => {
      ctx.ownBeforeTOS = async () => { throw new Error('Mock database error.'); };
      expect((await get(ctx.userNotAccepted, TermsOfServiceStatus.NOT_ACCEPTED)).status).to.equal(500);
    });
  });
  describe('Not accepted TOS endpoints', async () => {
    it('should allow accepted TOS tokens', async () => {
      ctx.acceptTOS = false;
      const token = await ctx.tokenHandler.signToken({
        user: ctx.userAccepted, roles: [], acceptedToS: TermsOfServiceStatus.ACCEPTED,
      }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should allow not required TOS tokens', async () => {
      ctx.acceptTOS = false;
      const token = await ctx.tokenHandler.signToken({
        user: ctx.userNotRequired, roles: [], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
      }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
    it('should allow not accepted TOS tokens', async () => {
      ctx.acceptTOS = false;
      const token = await ctx.tokenHandler.signToken({
        user: ctx.userNotAccepted, roles: [], acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
      }, '39');
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${token}`);
      expect(res.status).to.equal(200);
    });
  });
});
