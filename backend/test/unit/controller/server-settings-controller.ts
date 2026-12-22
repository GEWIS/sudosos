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

import { defaultContext, DefaultContext, finishTestDB } from '../../helpers/test-helpers';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import express from 'express';
import ServerSettingsController from '../../../src/controller/server-settings-controller';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import sinon from 'sinon';
import { UserSeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import WebSocketService from '../../../src/service/websocket-service';
import TokenHandler from '../../../src/authentication/token-handler';
import RoleManager from '../../../src/rbac/role-manager';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('ServerSettingsController', () => {
  let ctx: DefaultContext & {
    admin: User,
    user: User,
    adminToken: string,
    userToken: string,
  };

  beforeAll(async () => {
    const c = { ...await defaultContext() };

    const users = await new UserSeeder().seed();

    await ensureProductionRoles();

    const admin = users.find((u) => u.type === UserType.LOCAL_ADMIN);
    const user = users.find((u) => u.type === UserType.LOCAL_USER);
    const adminToken = await signTokenFor(admin, c.tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(user, c.tokenHandler);

    const tokenMiddleware = new TokenMiddleware({ tokenHandler: c.tokenHandler, refreshFactor: 0.5 }).getMiddleware();
    c.app.use(express.json());
    c.app.use(tokenMiddleware);
    const controller = new ServerSettingsController({ specification: c.specification, roleManager: c.roleManager });
    c.app.use('/server-settings', controller.getRouter());

    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    // Initialize WebSocketService for tests that need it
    const mockTokenHandler = {} as TokenHandler;
    const mockRoleManager = {} as RoleManager;
    const webSocketService = new WebSocketService({
      tokenHandler: mockTokenHandler,
      roleManager: mockRoleManager,
    });
    // Mock emitMaintenanceMode to avoid actual WebSocket operations in tests
    sinon.stub(webSocketService, 'emitMaintenanceMode').returns(undefined);
    sinon.stub(WebSocketService, 'getInstance').returns(webSocketService);

    ctx = {
      ...c,
      admin,
      user,
      adminToken,
      userToken,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
    ServerSettingsStore.deleteInstance();
  });

  describe('PUT /server-settings/maintenance-mode', () => {
    it('should return 204 and correctly set maintenance mode', async () => {
      const store = ServerSettingsStore.getInstance();
      const enabled = await store.getSettingFromDatabase('maintenanceMode');

      const res = await request(ctx.app)
        .put('/server-settings/maintenance-mode')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: !enabled });
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      expect(store.getSetting('maintenanceMode')).to.equal(!enabled);
      await expect(store.getSettingFromDatabase('maintenanceMode')).to.eventually.equal(!enabled);

      // Cleanup
      await store.setSetting('maintenanceMode', enabled);
    });
    it('should return 400 if invalid request', async () => {
      const res = await request(ctx.app)
        .put('/server-settings/maintenance-mode')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: 'Ploperdeplop' });
      expect(res.status).to.equal(400);
    });
    it('should return 403 if not admin', async () => {
      const res = await request(ctx.app)
        .put('/server-settings/maintenance-mode')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ enabled: true });
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return 500 if database error', async () => {
      const store = ServerSettingsStore.getInstance();
      const enabled = await store.getSettingFromDatabase('maintenanceMode');

      const stub = sinon.stub(ServerSettingsStore.prototype, 'updateSetting')
        .throws(new Error('Mock database error'));

      const res = await request(ctx.app)
        .put('/server-settings/maintenance-mode')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: !enabled });
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });

      stub.restore();
      expect(store.getSetting('maintenanceMode')).to.equal(enabled);
      await expect(store.getSettingFromDatabase('maintenanceMode')).to.eventually.equal(enabled);
    });
    it('should return 204 and keep the setting if the websocket emit fails', async () => {
      const store = ServerSettingsStore.getInstance();
      const enabled = await store.getSettingFromDatabase('maintenanceMode');

      const emitStub = sinon.stub(WebSocketService, 'emitMaintenanceMode')
        .throws(new Error('Mock websocket error'));

      try {
        const res = await request(ctx.app)
          .put('/server-settings/maintenance-mode')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ enabled: !enabled });
        expect(res.status).to.equal(204);
        expect(res.body).to.be.empty;
        expect(emitStub.calledOnceWith(!enabled)).to.be.true;

        expect(store.getSetting('maintenanceMode')).to.equal(!enabled);
        await expect(store.getSettingFromDatabase('maintenanceMode')).to.eventually.equal(!enabled);
      } finally {
        emitStub.restore();
        await store.setSetting('maintenanceMode', enabled);
      }
    });
    it('should allow disabling maintenance mode without accepted ToS', async () => {
      const store = ServerSettingsStore.getInstance();
      const previous = await store.getSettingFromDatabase('maintenanceMode');
      const unacceptedAdminToken = await ctx.tokenHandler.signToken(
        {
          user: ctx.admin,
          roles: ['Super admin'],
          overrideMaintenance: true,
          acceptedToS: TermsOfServiceStatus.NOT_ACCEPTED,
        },
        'nonce-unaccepted',
      );
      await store.setSetting('maintenanceMode', true);
      try {
        const res = await request(ctx.app)
          .put('/server-settings/maintenance-mode')
          .set('Authorization', `Bearer ${unacceptedAdminToken}`)
          .send({ enabled: false });
        expect(res.status).to.equal(204);
      } finally {
        await store.setSetting('maintenanceMode', previous);
      }
    });
    it('should reject tokens belonging to an inactive LOCAL_ADMIN', async () => {
      const inactiveAdmin = await User.save({
        firstName: 'Expired',
        lastName: 'Admin',
        type: UserType.LOCAL_ADMIN,
        active: false,
        tosRequired: true,
      } as User);
      const token = await signTokenFor(inactiveAdmin, ctx.tokenHandler, 'nonce-expired-admin');
      try {
        const res = await request(ctx.app)
          .put('/server-settings/maintenance-mode')
          .set('Authorization', `Bearer ${token}`)
          .send({ enabled: true });
        expect(res.status).to.equal(401);
      } finally {
        await User.delete(inactiveAdmin.id);
      }
    });
  });

  describe('GET /server-settings/wrapped-enabled', () => {
    it('should return 200 and correctly get wrapped-enabled', async () => {
      const store = ServerSettingsStore.getInstance();
      const enabled = await store.getSettingFromDatabase('wrappedEnabled');

      const res = await request(ctx.app)
        .get('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ enabled });
    });
    it('should return 500 if database error', async () => {
      const stub = sinon.stub(ServerSettingsStore.prototype, 'getSettingFromDatabase')
        .throws(new Error('Mock database error'));

      const res = await request(ctx.app)
        .get('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });

      stub.restore();
    });
  });

  describe('PUT /server-settings/wrapped-enabled', () => {
    it('should return 204 and correctly set wrapped-enabled', async () => {
      const store = ServerSettingsStore.getInstance();
      const enabled = await store.getSettingFromDatabase('wrappedEnabled');

      const res = await request(ctx.app)
        .put('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: !enabled });
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      expect(store.getSetting('wrappedEnabled')).to.equal(!enabled);
      await expect(store.getSettingFromDatabase('wrappedEnabled')).to.eventually.equal(!enabled);

      // Cleanup
      await store.setSetting('wrappedEnabled', enabled);
    });
    it('should return 400 if invalid request', async () => {
      const res = await request(ctx.app)
        .put('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: 'Ploperdeplop' });
      expect(res.status).to.equal(400);
    });
    it('should return 403 if not admin', async () => {
      const res = await request(ctx.app)
        .put('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ enabled: true });
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return 500 if database error', async () => {
      const store = ServerSettingsStore.getInstance();
      const enabled = await store.getSettingFromDatabase('wrappedEnabled');

      const stub = sinon.stub(ServerSettingsStore.prototype, 'updateSetting')
        .throws(new Error('Mock database error'));

      const res = await request(ctx.app)
        .put('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: !enabled });
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });

      stub.restore();
      expect(store.getSetting('wrappedEnabled')).to.equal(enabled);
      await expect(store.getSettingFromDatabase('wrappedEnabled')).to.eventually.equal(enabled);
    });
  });

  describe('audit log', () => {
    const entriesFor = (key: 'maintenanceMode' | 'wrappedEnabled') => AuditLogEntry.find({
      where: {
        action: AuditAction.SERVER_SETTING_UPDATE,
        entityType: AuditEntityType.SERVER_SETTING,
        entityId: key,
      },
      order: { id: 'DESC' },
    });

    beforeEach(async () => {
      await AuditLogEntry.clear();
    });

    it('should record a maintenance mode update once', async () => {
      const store = ServerSettingsStore.getInstance();
      const before = await store.getSettingFromDatabase('maintenanceMode');

      const res = await request(ctx.app)
        .put('/server-settings/maintenance-mode')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: !before });
      expect(res.status).to.equal(204);
      const entries = await entriesFor('maintenanceMode');
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.admin.id);
      expect(entries[0].changes).to.deep.equal({
        maintenanceMode: { before, after: !before },
      });

      await store.setSetting('maintenanceMode', before);
    });

    it('should not record an unchanged maintenance mode', async () => {
      const store = ServerSettingsStore.getInstance();
      const current = await store.getSettingFromDatabase('maintenanceMode');

      const res = await request(ctx.app)
        .put('/server-settings/maintenance-mode')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: current });
      expect(res.status).to.equal(204);
      expect(await entriesFor('maintenanceMode')).to.have.length(0);
    });

    it('should record a wrapped-enabled update once', async () => {
      const store = ServerSettingsStore.getInstance();
      const before = await store.getSettingFromDatabase('wrappedEnabled');

      const res = await request(ctx.app)
        .put('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: !before });
      expect(res.status).to.equal(204);
      const entries = await entriesFor('wrappedEnabled');
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.admin.id);
      expect(entries[0].changes).to.deep.equal({
        wrappedEnabled: { before, after: !before },
      });

      await store.setSetting('wrappedEnabled', before);
    });

    it('should not record an unchanged wrapped-enabled setting', async () => {
      const store = ServerSettingsStore.getInstance();
      const current = await store.getSettingFromDatabase('wrappedEnabled');

      const res = await request(ctx.app)
        .put('/server-settings/wrapped-enabled')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ enabled: current });
      expect(res.status).to.equal(204);
      expect(await entriesFor('wrappedEnabled')).to.have.length(0);
    });
  });
});
