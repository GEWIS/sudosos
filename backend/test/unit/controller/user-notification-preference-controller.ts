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
import express, { Application, json } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import User, { UserType } from '../../../src/entity/user/user';
import UserNotificationPreference, {
  NotificationChannels,
} from '../../../src/entity/notifications/user-notification-preference';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { UserSeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import UserNotificationSeeder from '../../seed/ledger/user-notification-seeder';
import Swagger from '../../../src/start/swagger';
import { finishTestDB } from '../../helpers/test-helpers';
import RoleManager from '../../../src/rbac/role-manager';
import TokenHandler from '../../../src/authentication/token-handler';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import {
  UserNotificationPreferenceUpdateRequest,
  UserNotificationPreferenceRequest,
} from '../../../src/controller/request/user-notification-preference-request';
import UserNotificationController from '../../../src/controller/user-notification-preference-controller';
import { NotificationTypes } from '../../../src/notifications/notification-types';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import {
  BaseUserNotificationPreferenceResponse,
} from '../../../src/controller/response/user-notification-preference-response';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('user-notification-preference-controller',  async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: UserNotificationController,
    adminUser: User,
    localUser: User,
    adminToken: string,
    validUserNotificationPreferenceRequest: UserNotificationPreferenceRequest,
    token: string,
    userNotificationPreferences: UserNotificationPreference[],
    updateRequest: UserNotificationPreferenceUpdateRequest,
  };

  beforeAll(async (): Promise<void> => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();

    const adminUser = {
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    } as User;

    const localUser = {
      firstName: 'User',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    } as User;

    users.push(adminUser);
    users.push(localUser);

    await User.save(adminUser);
    await User.save(localUser);

    const userNotificationPreferences = await new UserNotificationSeeder().seed(users);

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, tokenHandler);

    const controller = new UserNotificationController({ specification, roleManager });
    app.use(json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/user-notification-preferences', controller.getRouter());

    const validUserNotificationPreferenceRequest: UserNotificationPreferenceRequest = {
      userId: localUser.id,
      type: NotificationTypes.UserGotFined,
      channel: NotificationChannels.EMAIL,
    };

    const updateRequest: UserNotificationPreferenceUpdateRequest = {
      enabled: false,
    };

    // initialize context
    ctx = {
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      adminToken,
      validUserNotificationPreferenceRequest,
      token,
      userNotificationPreferences,
      updateRequest,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /user-notification-preferences', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/user-notification-preferences')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      expect(ctx.specification.validateModel(
        'PaginatedUserNotificationPreferenceResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all existing user notification preferences if admin', async () => {
      const res = await request(ctx.app)
        .get('/user-notification-preferences')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const userNotificationPreferences = res.body.records as BaseUserNotificationPreferenceResponse[];
      const pagination = res.body._pagination as PaginationResult;

      const preferencesCount = await UserNotificationPreference.count();
      expect(userNotificationPreferences.length).to.equal(Math.min(preferencesCount, defaultPagination()));

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(preferencesCount);
    });
    it('materializes a missing receipt preference before applying false filters and preserves the saved choice', async () => {
      const type = NotificationTypes.TransactionNotificationChargedByOther;
      const userId = ctx.localUser.id;
      await UserNotificationPreference.delete({ userId, type });

      const list = (enabled: boolean) => request(ctx.app).get('/user-notification-preferences')
        .query({ userId, type, enabled, isMandatory: false }).set('Authorization', `Bearer ${ctx.token}`);
      const off = await list(false);
      expect(off.status).to.equal(200);
      expect(off.body.records).to.have.length(1);
      const [row] = off.body.records;
      expect(row).to.include({ enabled: false, isMandatory: false, type });
      const updated = await request(ctx.app).patch(`/user-notification-preferences/${row.id}`)
        .set('Authorization', `Bearer ${ctx.token}`).send({ enabled: true });
      expect(updated.status).to.equal(200);
      expect((await list(false)).body.records).to.be.empty;
      expect((await list(true)).body.records[0].id).to.equal(row.id);
    });

    it('restricts list access to own preferences for ordinary users', async () => {
      const res = await request(ctx.app).get('/user-notification-preferences')
        .query({ userId: ctx.adminUser.id }).set('Authorization', `Bearer ${ctx.token}`);
      expect(res.status).to.equal(403);
    });

    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/user-notification-preferences')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const userNotificationPreferences = res.body.records as BaseUserNotificationPreferenceResponse[];
      const pagination = res.body._pagination as PaginationResult;

      const preferencesCount = await UserNotificationPreference.count();
      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(preferencesCount);
      expect(userNotificationPreferences.length).to.be.at.most(take);
    });

  });

  describe('GET /user-notification-preferences/{id}', () => {
    it('should return correct model', async () => {
      const preference = (await UserNotificationPreference.find())[0];
      const res = await request(ctx.app)
        .get(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'BaseUserNotificationPreferenceResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and the requested preference exists and admin', async () => {
      const preference = (await UserNotificationPreference.find())[0];
      const res = await request(ctx.app)
        .get(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect((res.body as BaseUserNotificationPreferenceResponse).id).to.eq(preference.id);
    });
    it('should return an HTTP 200 and the requested preference exists and user owns it', async () => {
      const preference = (await UserNotificationPreference.find({ where: { userId: ctx.localUser.id } }))[0];
      expect(preference).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(200);
      expect((res.body as BaseUserNotificationPreferenceResponse).id).to.eq(preference.id);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const preference = (await UserNotificationPreference.find({ where: { userId: ctx.adminUser.id } }))[0];
      expect(preference).to.not.be.undefined;

      const res = await request(ctx.app)
        .get(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if preference does not exist', async () => {
      const missingId = (await UserNotificationPreference.maximum('id', {})) + 1;

      const res = await request(ctx.app)
        .get(`/user-notification-preferences/${missingId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
    });
  });

  describe('PATCH /user-notification-preferences/{id}', () => {
    it('should return correct model', async () => {
      const preference = await UserNotificationPreference.findOneByOrFail({ type: NotificationTypes.TransactionNotificationSelf });
      const res = await request(ctx.app)
        .patch(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.updateRequest);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'BaseUserNotificationPreferenceResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('return an HTTP 200 and update the requested preference if admin', async () => {
      const preference = await UserNotificationPreference.findOneByOrFail({ type: NotificationTypes.TransactionNotificationSelf });
      const res = await request(ctx.app)
        .patch(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.updateRequest);

      expect(res.status).to.equal(200);
      expect((res.body as BaseUserNotificationPreferenceResponse).id).to.eq(preference.id);
      expect((res.body as BaseUserNotificationPreferenceResponse).enabled).to.be.eq(ctx.updateRequest.enabled);
    });
    it('should return an HTTP 200 and update the requested preference from user if own', async () => {
      const preference = await UserNotificationPreference.findOneByOrFail({ userId: ctx.localUser.id, type: NotificationTypes.TransactionNotificationSelf });
      expect(preference).to.not.be.undefined;

      const res = await request(ctx.app)
        .patch(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.updateRequest);

      expect(res.status).to.equal(200);
      expect((res.body as BaseUserNotificationPreferenceResponse).id).to.eq(preference.id);
    });
    it('should return an HTTP 403 if not admin and not own preference', async () => {

      const preference = (await UserNotificationPreference.find({ where: { userId: ctx.adminUser.id } }))[0];
      expect(preference).to.not.be.undefined;

      const res = await request(ctx.app)
        .patch(`/user-notification-preferences/${preference.id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.updateRequest);

      expect(res.status).to.equal(403);
    });
    it('accepts a legacy body id when it matches the path', async () => {
      const row = await UserNotificationPreference.findOneByOrFail({ userId: ctx.localUser.id, type: NotificationTypes.TransactionNotificationSelf });
      const res = await request(ctx.app).patch(`/user-notification-preferences/${row.id}`)
        .set('Authorization', `Bearer ${ctx.token}`).send({ enabled: true, userNotificationPreferenceId: row.id });
      expect(res.status).to.equal(200);
      expect(res.body.enabled).to.equal(true);
    });

    it('rejects invalid bodies without modifying the preference', async () => {
      const row = await UserNotificationPreference.findOneByOrFail({ userId: ctx.localUser.id, type: NotificationTypes.TransactionNotificationSelf });
      for (const body of [{}, { enabled: 'false' }, { enabled: null }, { enabled: 0 }, { enabled: !row.enabled, unknown: true },
        { enabled: !row.enabled, userNotificationPreferenceId: row.id + 1 }]) {
        const res = await request(ctx.app).patch(`/user-notification-preferences/${row.id}`)
          .set('Authorization', `Bearer ${ctx.token}`).send(body);
        expect(res.status, JSON.stringify(body)).to.equal(400);
      }
      expect((await UserNotificationPreference.findOneByOrFail({ id: row.id })).enabled).to.equal(row.enabled);
    });

    it('should record the preference change once in the audit log', async () => {
      const row = await UserNotificationPreference.findOneByOrFail({
        userId: ctx.localUser.id,
        type: NotificationTypes.TransactionNotificationSelf,
        channel: NotificationChannels.EMAIL,
      });
      const count = await AuditLogEntry.count({
        where: {
          action: AuditAction.USER_UPDATE_NOTIFICATION_PREFERENCE,
          entityId: String(ctx.localUser.id),
        },
      });

      const res = await request(ctx.app).patch(`/user-notification-preferences/${row.id}`)
        .set('Authorization', `Bearer ${ctx.token}`).send({ enabled: !row.enabled });
      expect(res.status).to.equal(200);

      expect(await AuditLogEntry.count({
        where: {
          action: AuditAction.USER_UPDATE_NOTIFICATION_PREFERENCE,
          entityId: String(ctx.localUser.id),
        },
      })).to.equal(count + 1);
      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.USER_UPDATE_NOTIFICATION_PREFERENCE,
          entityType: AuditEntityType.USER,
          entityId: String(ctx.localUser.id),
        },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.localUser.id);
      expect(entry.changes).to.deep.equal({
        type: row.type,
        channel: row.channel,
        enabled: { before: row.enabled, after: !row.enabled },
      });
    });

    it('rejects changes to mandatory preferences', async () => {
      const row = await UserNotificationPreference.findOneByOrFail({ userId: ctx.localUser.id, type: NotificationTypes.ChangedPin });
      const res = await request(ctx.app).patch(`/user-notification-preferences/${row.id}`)
        .set('Authorization', `Bearer ${ctx.token}`).send({ enabled: !row.enabled });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('MANDATORY_PREFERENCE');
      expect(res.body.message).to.be.a('string');
      expect((await UserNotificationPreference.findOneByOrFail({ id: row.id })).enabled).to.equal(row.enabled);
    });

    it('should return an HTTP 404 if preference not found', async () => {
      const missingId = (await UserNotificationPreference.maximum('id', {})) + 1;

      const res = await request(ctx.app)
        .patch(`/user-notification-preferences/${missingId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.updateRequest);

      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PREFERENCE_NOT_FOUND');
      expect(res.body.message).to.be.a('string');
    });
  });

  describe('Swagger', () => {
    it('should document take and skip query params on GET /user-notification-preferences', async () => {
      const spec = await Swagger.importSpecification();
      const params = (spec as any).paths['/user-notification-preferences'].get.parameters as Array<{
        name: string;
      }>;
      expect(params.map((p) => p.name)).to.include.members(['take', 'skip']);
    });
  });
});