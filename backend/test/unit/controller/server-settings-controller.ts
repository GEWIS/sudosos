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
import ProductCategory from '../../../src/entity/product/product-category';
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

  describe('PUT /server-settings/service-message', () => {
    const setMessage = (body: object, token = ctx.adminToken) => request(ctx.app)
      .put('/server-settings/service-message')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

    const storedMessage = () => ServerSettingsStore.getInstance().getSettingFromDatabase('serviceMessage');

    beforeEach(async () => {
      await ServerSettingsStore.getInstance().setSetting('serviceMessage', 'Old message');
    });

    afterAll(async () => {
      await ServerSettingsStore.getInstance().setSetting('serviceMessage', '');
    });

    it('should return 204 and store the trimmed message', async () => {
      const res = await setMessage({ message: '  Top-ups are down \n' });
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
      expect(await storedMessage()).to.equal('Top-ups are down');
    });
    it('should clear the message with an empty or blank string', async () => {
      for (const message of ['', '   ']) {
        await ServerSettingsStore.getInstance().setSetting('serviceMessage', 'Old message');
        const res = await setMessage({ message });
        expect(res.status).to.equal(204);
        expect(await storedMessage()).to.equal('');
      }
    });
    it('should accept 500 characters and reject 501', async () => {
      const longest = 'a'.repeat(500);
      expect((await setMessage({ message: longest })).status).to.equal(204);
      expect(await storedMessage()).to.equal(longest);

      const res = await setMessage({ message: `${longest}a` });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_SERVICE_MESSAGE');
      expect(await storedMessage()).to.equal(longest);
    });
    it('should return 400 if the message is missing or not a string', async () => {
      for (const body of [{}, { message: null }, { message: 5 }, { message: ['a'] }]) {
        const res = await setMessage(body);
        expect(res.status, JSON.stringify(body)).to.equal(400);
      }
      expect(await storedMessage()).to.equal('Old message');
    });
    it('should return 403 if not admin', async () => {
      const res = await setMessage({ message: 'Hacked' }, ctx.userToken);
      expect(res.status).to.equal(403);
      expect(await storedMessage()).to.equal('Old message');
    });
    it('should return 500 if database error', async () => {
      const stub = sinon.stub(ServerSettingsStore.prototype, 'updateSetting')
        .rejects(new Error('Mock database error'));
      try {
        const res = await setMessage({ message: 'New message' });
        expect(res.status).to.equal(500);
        expect(res.body.code).to.equal('INTERNAL_SERVER_ERROR');
      } finally {
        stub.restore();
      }
      expect(await storedMessage()).to.equal('Old message');
    });
    it('should record the change in the audit log', async () => {
      await AuditLogEntry.clear();
      await setMessage({ message: 'New message' });

      const entries = await AuditLogEntry.find({
        where: { entityType: AuditEntityType.SERVER_SETTING, entityId: 'serviceMessage' },
      });
      expect(entries).to.have.length(1);
      expect(entries[0].actor.id).to.equal(ctx.admin.id);
      expect(entries[0].changes).to.deep.equal({
        serviceMessage: { before: 'Old message', after: 'New message' },
      });
    });
  });

  describe('opening categories', () => {
    const none = { beforeAlcoholTimeId: null as number, fromAlcoholTimeId: null as number };
    let categories: ProductCategory[];

    const setCategories = (body: object, token = ctx.adminToken) => request(ctx.app)
      .put('/server-settings/opening-categories')
      .set('Authorization', `Bearer ${token}`)
      .send(body);

    const storedCategories = () => ServerSettingsStore.getInstance().getSettingFromDatabase('openingCategories');

    beforeAll(async () => {
      categories = await ProductCategory.save([
        { name: 'Opening soda' }, { name: 'Opening beer' }, { name: 'Opening deleted' },
      ] as ProductCategory[]);
      await ProductCategory.softRemove(categories[2]);
    });

    beforeEach(async () => {
      await ServerSettingsStore.getInstance().setSetting('openingCategories', none);
    });

    describe('GET /server-settings/opening-categories', () => {
      const getCategories = (token: string) => request(ctx.app)
        .get('/server-settings/opening-categories')
        .set('Authorization', `Bearer ${token}`);

      it('should return no categories by default', async () => {
        const res = await getCategories(ctx.adminToken);
        expect(res.status).to.equal(200);
        expect(res.body).to.deep.equal(none);
      });
      it('should return the stored categories to any user', async () => {
        const stored = { beforeAlcoholTimeId: categories[0].id, fromAlcoholTimeId: categories[1].id };
        await ServerSettingsStore.getInstance().setSetting('openingCategories', stored);
        const res = await getCategories(ctx.userToken);
        expect(res.status).to.equal(200);
        expect(res.body).to.deep.equal(stored);
        expect(ctx.specification.validateModel('OpeningCategoriesResponse', res.body, false, true).valid).to.be.true;
      });
      it('should return 500 if database error', async () => {
        const stub = sinon.stub(ServerSettingsStore.prototype, 'getSettingFromDatabase')
          .rejects(new Error('Mock database error'));
        try {
          const res = await getCategories(ctx.adminToken);
          expect(res.status).to.equal(500);
          expect(res.body.code).to.equal('INTERNAL_SERVER_ERROR');
        } finally {
          stub.restore();
        }
      });
    });

    describe('PUT /server-settings/opening-categories', () => {
      it('should return 204 and store both categories', async () => {
        const body = { beforeAlcoholTimeId: categories[0].id, fromAlcoholTimeId: categories[1].id };
        const res = await setCategories(body);
        expect(res.status).to.equal(204);
        expect(await storedCategories()).to.deep.equal(body);
      });
      it('should accept the same category twice and clear a category with null', async () => {
        const { id } = categories[0];
        expect((await setCategories({ beforeAlcoholTimeId: id, fromAlcoholTimeId: id })).status).to.equal(204);
        expect((await setCategories({ beforeAlcoholTimeId: null, fromAlcoholTimeId: id })).status).to.equal(204);
        expect(await storedCategories()).to.deep.equal({ beforeAlcoholTimeId: null, fromAlcoholTimeId: id });
      });
      it('should return 400 if a category does not exist or is deleted', async () => {
        for (const id of [999999, 0, categories[2].id]) {
          const res = await setCategories({ beforeAlcoholTimeId: null, fromAlcoholTimeId: id });
          expect(res.status, String(id)).to.equal(400);
          expect(res.body.code).to.equal('PRODUCT_CATEGORY_NOT_FOUND');
        }
        expect(await storedCategories()).to.deep.equal(none);
      });
      it('should return 400 if a category is missing or not an integer', async () => {
        for (const body of [{}, { beforeAlcoholTimeId: null }, { beforeAlcoholTimeId: null, fromAlcoholTimeId: 'beer' }]) {
          expect((await setCategories(body)).status, JSON.stringify(body)).to.equal(400);
        }
        expect(await storedCategories()).to.deep.equal(none);
      });
      it('should return 403 if not admin', async () => {
        const res = await setCategories({ beforeAlcoholTimeId: null, fromAlcoholTimeId: categories[1].id }, ctx.userToken);
        expect(res.status).to.equal(403);
        expect(await storedCategories()).to.deep.equal(none);
      });
      it('should return 500 if database error', async () => {
        const stub = sinon.stub(ServerSettingsStore.prototype, 'updateSetting')
          .rejects(new Error('Mock database error'));
        try {
          const res = await setCategories(none);
          expect(res.status).to.equal(500);
          expect(res.body.code).to.equal('INTERNAL_SERVER_ERROR');
        } finally {
          stub.restore();
        }
      });
      it('should record the change in the audit log', async () => {
        await AuditLogEntry.clear();
        const after = { beforeAlcoholTimeId: categories[0].id, fromAlcoholTimeId: categories[1].id };
        await setCategories(after);
        const entries = await AuditLogEntry.find({
          where: { entityType: AuditEntityType.SERVER_SETTING, entityId: 'openingCategories' },
        });
        expect(entries).to.have.length(1);
        expect(entries[0].actor.id).to.equal(ctx.admin.id);
        expect(entries[0].changes).to.deep.equal({ openingCategories: { before: none, after } });
      });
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
