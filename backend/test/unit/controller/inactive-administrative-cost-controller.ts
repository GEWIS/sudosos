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
import InactiveAdministrativeCostController from '../../../src/controller/inactive-administrative-cost-controller';
import User, { UserType } from '../../../src/entity/user/user';
import {
  CreateInactiveAdministrativeCostRequest,
} from '../../../src/controller/request/inactive-administrative-cost-request';
import InactiveAdministrativeCost from '../../../src/entity/transactions/inactive-administrative-cost';
import Database from '../../../src/database/database';
import { truncateAllTables } from '../../helpers/database-helpers';
import { TransferSeeder, UserSeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import InactiveAdministrativeCostSeeder from '../../seed/ledger/inactive-administrative-cost-seeder';
import RoleManager from '../../../src/rbac/role-manager';
import TokenHandler from '../../../src/authentication/token-handler';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { finishTestDB } from '../../helpers/test-helpers';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import Swagger from '../../../src/start/swagger';
import {
  InactiveAdministrativeCostReportPreviewResponse,
  InactiveAdministrativeCostResponse,
  InactiveAdministrativeCostReportResponse,
  UserToInactiveAdministrativeCostResponse,
} from '../../../src/controller/response/inactive-administrative-cost-response';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { INVALID_USER_ID } from '../../../src/controller/request/validators/validation-errors';
import Transfer from '../../../src/entity/transactions/transfer';
import sinon, { SinonSandbox } from 'sinon';
import { rootStubs } from '../../root-hooks';
import Mailer from '../../../src/mailer';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import VatGroup from '../../../src/entity/vat-group';
import { PdfError } from '../../../src/errors';
import Redis from 'ioredis';
import dinero from 'dinero.js';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import InactiveAdministrativeCostService from '../../../src/service/inactive-administrative-cost-service';
import TransferService from '../../../src/service/transfer-service';
import InactiveAdministrativeCostReport from '../../../src/entity/report/inactive-administrative-cost-report';
import InactiveAdministrativeCostReportPdf from '../../../src/entity/file/inactive-administrative-cost-report-pdf';
import { INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF_LOCATION } from '../../../src/files/storage';
import { toMySQLString } from '../../../src/helpers/timestamps';
import { splitVat } from '../../../src/helpers/vat';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import fs from 'fs';

describe('InactiveAdministrativeCostController', async () => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: InactiveAdministrativeCostController,
    adminUser: User,
    localUser: User,
    adminToken: string,
    validInactiveAdministrativeCostRequest: CreateInactiveAdministrativeCostRequest,
    token: string,
    inactiveAdministrativeCosts: InactiveAdministrativeCost[],
    users: User[],
    mailer: Mailer,
  };

  let sandbox: SinonSandbox;
  let redis: Redis;

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const begin = new Date(new Date().getFullYear() - 1, 1);
    const end = new Date();

    const adminUser = {
      id: 1,
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    } as User;

    const localUser = {
      id: 2,
      firstName: 'User',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User;

    await User.save(adminUser);
    await User.save(localUser);
    const users = await new UserSeeder().seed();

    await new TransferSeeder().seed(users, new Date(2019, 1), new Date(2020, 1));

    const { inactiveAdministrativeCosts } = await new InactiveAdministrativeCostSeeder().seed([localUser, adminUser], begin, end);

    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, tokenHandler);

    const controller = new InactiveAdministrativeCostController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/inactive-administrative-costs', controller.getRouter());

    await ServerSettingsStore.getInstance().initialize();

    const highVatGroup = await VatGroup.create({
      percentage: 21,
      deleted: false,
      hidden: false,
      name: 'High VAT',
    }).save();
    await ServerSettingsStore.getInstance().setSetting('highVatGroupId', highVatGroup.id);
    fs.mkdirSync(INACTIVE_ADMINISTRATIVE_COST_REPORT_PDF_LOCATION, { recursive: true });

    const validInactiveAdministrativeCostRequest: CreateInactiveAdministrativeCostRequest = {
      forId: localUser.id,
    };
    // Only users with a balance can be charged.
    await Transfer.save({
      toId: localUser.id, amountInclVat: dinero({ amount: 10000 }), description: 'top-up',
    } as Transfer);

    redis = new Redis({
      host: process.env.REDIS_HOST || 'localhost',
      port: Number(process.env.REDIS_PORT) || 6379,
      maxRetriesPerRequest: null,
    });

    const mailer = new Mailer(redis);

    ctx = {
      connection,
      app,
      validInactiveAdministrativeCostRequest,
      specification,
      controller,
      adminUser,
      localUser,
      token,
      adminToken,
      inactiveAdministrativeCosts,
      users,
      mailer,
    };
  });

  beforeEach(() => {
    rootStubs?.mail.restore();

    try {
      Mailer.getInstance();
    } catch (e) {
      new Mailer(redis);
    }

    sandbox = sinon.createSandbox();
  });

  afterAll(async () => {
    Mailer.reset();
    if (redis) await redis.quit();

    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe('GET /inactive-administrative-costs', ()=> {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedInactiveAdministrativeCostResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;

      const inactiveAdministrativeCosts = res.body.records as InactiveAdministrativeCostResponse[];
      for (const inactiveAdministrativeCost of inactiveAdministrativeCosts) {
        expect(inactiveAdministrativeCost.reported).to.be.a('boolean');
        expect(inactiveAdministrativeCost.reported).to.be.false;
        expect(ctx.specification.validateModel(
          'InactiveAdministrativeCostResponse',
          inactiveAdministrativeCost,
          false,
          true,
        ).valid).to.be.true;
      }
    });
    it('should return an HTTP 200 and all existing inactive administrative costs if admin', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const inactiveAdministrativeCosts = res.body.records as InactiveAdministrativeCostResponse[];
      const pagination = res.body._pagination as PaginationResult;

      const inactiveAdministrativeCostsCount = await InactiveAdministrativeCost.count();
      expect(inactiveAdministrativeCosts.length).to.equal(Math.min(inactiveAdministrativeCostsCount, defaultPagination()));

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(inactiveAdministrativeCostsCount);
    });
    it('should return an HTTP 403 if not an admin', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return all inactive administrative costs for a user', async () => {
      const userId = ctx.users[0].id;

      const res = await request(ctx.app)
        .get('/inactive-administrative-costs')
        .query({ fromId: userId })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const inactiveAdministrativeCosts = res.body.records as InactiveAdministrativeCostResponse[];
      for (const inactiveAdministrativeCost of inactiveAdministrativeCosts) {
        expect(inactiveAdministrativeCost.from.id).to.equal(userId);
      }
    });
    it('should return 400 for invalid number query', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs')
        .query({ fromId: 'notANumber' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const inactiveAdministrativeCosts = res.body.records as InactiveAdministrativeCostResponse[];
      const pagination = res.body._pagination as PaginationResult;

      const inactiveAdministrativeCostsCount = await InactiveAdministrativeCost.count();
      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(inactiveAdministrativeCostsCount);
      expect(inactiveAdministrativeCosts.length).to.be.at.most(take);
    });
  });
  describe('POST /inactive-administrative-costs', () => {
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validInactiveAdministrativeCostRequest);

      expect(res.status).to.equal(403);
    });
    it('should create an InactiveAdministrativeCost and return an HTTP 201 if admin.', async () => {
      const count = await InactiveAdministrativeCost.count();
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validInactiveAdministrativeCostRequest);

      expect(await InactiveAdministrativeCost.count()).to.equal(count + 1);
      expect(res.status).to.equal(201);
    });
    it('should record the created cost in the audit log', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validInactiveAdministrativeCostRequest);
      expect(res.status).to.equal(201);

      const cost = await InactiveAdministrativeCost.findOne({ where: { id: res.body.id } });
      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_CREATE, entityId: String(cost.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.INACTIVE_ADMINISTRATIVE_COST);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({
        forId: ctx.validInactiveAdministrativeCostRequest.forId,
        amount: cost.amount.toObject(),
      });
    });
    it('should return an HTTP 409 and create nothing if the user has no balance', async () => {
      const user = await User.save({ firstName: 'Broke', type: UserType.LOCAL_USER, active: true } as User);
      const count = await InactiveAdministrativeCost.count();

      const res = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ forId: user.id });

      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('INSUFFICIENT_BALANCE');
      expect(await InactiveAdministrativeCost.count()).to.equal(count);

      await User.delete(user.id);
    });
    it('should verify that forId is a valid user', async () => {
      const req: CreateInactiveAdministrativeCostRequest = { forId: -1 };

      const res = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);

      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include(INVALID_USER_ID().value);
    });
    it('should return 400 when verifyValidUserId returns a fail object', async () => {
      const lastUserId = ctx.users[ctx.users.length - 1].id;

      const res = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ forId: lastUserId + 1 });

      expect(res.status).to.equal(400);
    });
  });
  describe('GET /inactive-administrative-costs/{id}', () => {
    it('should return the correct model', async () => {
      const inactiveAdministrativeCost = (await InactiveAdministrativeCost.find())[0];
      const res = await request(ctx.app)
        .get(`/inactive-administrative-costs/${inactiveAdministrativeCost.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      expect((res.body as InactiveAdministrativeCostResponse).reported).to.be.a('boolean');
      expect((res.body as InactiveAdministrativeCostResponse).reported).to.be.false;
    });
    it('should return an HTTP 200 and the requested inactive administrative cost if exists and admin', async () => {
      const inactiveAdministrativeCost = (await InactiveAdministrativeCost.find())[0];
      const res = await request(ctx.app)
        .get(`/inactive-administrative-costs/${inactiveAdministrativeCost.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect((res.body as InactiveAdministrativeCostResponse).id).to.be.equal(inactiveAdministrativeCost.id);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const inactiveAdministrativeCost = (await InactiveAdministrativeCost.find())[0];
      const res = await request(ctx.app)
        .get(`/inactive-administrative-costs/${inactiveAdministrativeCost.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.be.equal(403);
    });
    it('should return an HTTP 404 if inactive administrative cost does not exist', async () => {
      const count = await InactiveAdministrativeCost.count();
      const inactiveAdministrativeCost = (await InactiveAdministrativeCost.findOne({ where: { id: count + 1 } }));
      expect(inactiveAdministrativeCost).to.be.null;

      const res = await request(ctx.app)
        .get(`/inactive-administrative-costs/${count + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.be.equal(404);
    });
  });
  describe('DELETE /inactiveAdministrativeCost/{id}',  () => {
    it('should return an HTTP 204 and delete the requested invoice if exists and admin', async () => {
      const inactiveAdministrativeCost = (await InactiveAdministrativeCost.find())[0];

      const res = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${inactiveAdministrativeCost.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
    });
    it('should record the deleted cost in the audit log', async () => {
      // Create a cost of our own, so the seeded costs stay as the other tests expect.
      const created = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validInactiveAdministrativeCostRequest);
      expect(created.status).to.equal(201);
      const cost = await InactiveAdministrativeCost.findOne({ where: { id: created.body.id } });

      const res = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${cost.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_DELETE, entityId: String(cost.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.INACTIVE_ADMINISTRATIVE_COST);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({ forId: cost.fromId, amount: cost.amount.toObject() });
    });
    it('should return an HTTP 409 and keep the cost if the user is deleted', async () => {
      const user = await User.save({ firstName: 'Closed', type: UserType.LOCAL_USER, active: true } as User);
      await Transfer.save({
        toId: user.id, amountInclVat: dinero({ amount: 1000 }), description: 'top-up',
      } as Transfer);
      const created = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ forId: user.id });
      expect(created.status).to.equal(201);
      await User.update(user.id, { deleted: true });

      const res = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${created.body.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('USER_DELETED');
      expect(await InactiveAdministrativeCost.findOne({ where: { id: created.body.id } })).to.not.be.null;
      expect(await Transfer.findOne({ where: { id: created.body.transfer.id } })).to.not.be.null;

      await User.update(user.id, { deleted: false });
      const cleanup = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${created.body.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(cleanup.status).to.equal(204);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const inactiveAdministrativeCost = (await InactiveAdministrativeCost.find())[0];
      const res = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${inactiveAdministrativeCost.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.be.equal(403);
    });
    it('should return an HTTP 404 if inactive administrative cost does not exist', async () => {
      const count = await InactiveAdministrativeCost.count();
      const inactiveAdministrativeCost = await InactiveAdministrativeCost.findOne({ where: { id: count + 2 } });
      expect(inactiveAdministrativeCost).to.be.null;

      const res = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${count + 2}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.be.equal(404);
    });
  });
  describe('GET /inactive-administrative-costs/eligible-users',  () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/eligible-users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send('true');

      expect(res.status).to.be.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedUserToInactiveAdministrativeCostResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should include each eligible user\'s balance, last activity and charge amount', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/eligible-users')
        .query({ notification: true, take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as UserToInactiveAdministrativeCostResponse[];
      expect(records.length).to.be.greaterThan(0);
      for (const record of records) {
        expect(record.balance.amount).to.be.a('number');
        expect(record.balance.currency).to.be.a('string');
        expect(record.balance.precision).to.be.a('number');
        expect(record.chargeAmount.amount).to.be.a('number');
        expect(record.chargeAmount.currency).to.be.a('string');
        expect(record.chargeAmount.precision).to.be.a('number');
        expect(Number.isNaN(Date.parse(record.lastActivityAt))).to.be.false;
      }
    });
    it('should return the configured fee, also when nobody is on the page', async () => {
      const store = ServerSettingsStore.getInstance();
      const original = store.getSetting('administrativeCostValue') as number;
      await store.setSetting('administrativeCostValue', 1250);
      try {
        const res = await request(ctx.app)
          .get('/inactive-administrative-costs/eligible-users')
          .query({ skip: 100000 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(res.body.records).to.be.empty;
        expect(res.body.administrativeCostValue).to.deep.equal(dinero({ amount: 1250 }).toObject());
      } finally {
        await store.setSetting('administrativeCostValue', original);
      }
    });
    it('should paginate eligible users and return the full count', async () => {
      const fullRes = await request(ctx.app)
        .get('/inactive-administrative-costs/eligible-users')
        .query({ notification: true, take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(fullRes.status).to.equal(200);
      const all = fullRes.body.records as UserToInactiveAdministrativeCostResponse[];
      expect(all.length).to.be.greaterThan(1);

      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/eligible-users')
        .query({ notification: true, take: 1, skip: 1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.records).to.deep.equal(all.slice(1, 2));
      expect(res.body._pagination).to.deep.equal({ take: 1, skip: 1, count: all.length });
    });
    it('should return 400 for invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/eligible-users')
        .query({ take: 'invalid' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/eligible-users')
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.be.equal(403);
    });
  });
  describe('POST /inactive-administrative-costs/notify', () => {
    it('should notify users with given ID', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id) });
      expect(res.status).to.equal(204);

      expect(rootStubs.queueAdd.called).to.be.true;
    });
    it('should return 403 if user is not an admin', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/notify')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ userIds: ctx.users.map((u) => u.id) });
      expect(res.status).to.equal(403);
    });
    it('should return 400 if userIds is not an array', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/notify')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ userIds: '42Vo' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if array of userIds is invalid', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/notify')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ userIds: ['WieDitLeestTrektBak'] });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if userIds is not an array', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/notify')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ userIds: '42Vo' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if userIds array contains non-existing users', async () => {
      const validId = ctx.users[0].id;
      const invalidId = 999999;

      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [validId, invalidId] });

      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include('userIds is not a valid array of user IDs');
    });
  });
  describe('POST /inactive-administrative-costs/handout', () => {
    it('should charge the eligible users among the given IDs, and nobody in a second run', async () => {
      const userIds = ctx.users.map((u) => u.id);
      const warnedAt = new Date();
      warnedAt.setMonth(warnedAt.getMonth() - 13);
      await User.update(userIds, { inactiveNotificationSentAt: warnedAt });
      const eligible = await request(ctx.app)
        .get('/inactive-administrative-costs/eligible-users')
        .query({ take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const eligibleIds = (eligible.body.records as UserToInactiveAdministrativeCostResponse[]).map((u) => u.id);
      expect(eligibleIds.length).to.be.greaterThan(0);
      expect(eligibleIds.length).to.be.lessThan(userIds.length);

      const handOut = () => request(ctx.app)
        .post('/inactive-administrative-costs/handout')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds });
      const first = await handOut();
      expect(first.status).to.equal(201);
      expect((first.body as InactiveAdministrativeCostResponse[]).map((c) => c.from.id)).to.have.members(eligibleIds);
      expect(rootStubs.queueAdd.callCount).to.equal(eligibleIds.length);

      const second = await handOut();
      expect(second.status).to.equal(201);
      expect(second.body).to.deep.equal([]);
    });
    it('should return 403 if user is not an admin', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/handout')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ userIds: ctx.users.map((u) => u.id) });
      expect(res.status).to.equal(403);
    });
    it('should return 400 if userIds is not an array', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/handout')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: '42Vo' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if array of userIds is invalid', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/handout')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ['WieDitLeestTrektBak'] });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if array of userIds is not an array', async () => {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/handout')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: '42Vo' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if userIds array contains non-existing users', async () => {
      const validId = ctx.users[0].id;
      const invalidId = 999999;

      const res = await request(ctx.app)
        .post('/inactive-administrative-costs/handout')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [validId, invalidId] });

      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      expect(res.body.errors[0]).to.include('userIds is not a valid array of user IDs');
    });
  });
  describe('GET /inactive-administrative-costs/report', () => {
    it('should return correct model', async () => {
      const fromDate = new Date('2021-01-01');
      const tillDate = new Date();

      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostReportPreviewResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should return report', async () => {
      const fromDate = new Date('2021-01-01');
      const tillDate = new Date();

      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });

      expect(res.status).to.equal(200);

      const report = res.body as InactiveAdministrativeCostReportPreviewResponse;
      expect(report.fromDate).to.equal(fromDate.toISOString());
      expect(report.toDate).to.equal(tillDate.toISOString());
      expect(report).to.have.property('totalAmountInclVat');
      expect(report).to.have.property('totalAmountExclVat');
      expect(report).to.have.property('vatAmount');
      expect(report).to.have.property('vatPercentage');
      expect(report).to.have.property('count');
      expect(report.vatPercentage).to.equal(21);
      expect(report.totalAmountInclVat).to.be.an('object');
      expect(report.totalAmountExclVat).to.be.an('object');
      expect(report.vatAmount).to.be.an('object');
      const expectedSplit = splitVat(report.totalAmountInclVat.amount, 21);
      expect(report.totalAmountExclVat.amount).to.equal(expectedSplit.exclVat);
      expect(report.vatAmount.amount).to.equal(expectedSplit.vat);
      expect(report.count).to.be.a('number');
    });

    it('should return 400 if fromDate is not a valid date', async () => {
      const fromDate = '39Vooooo';
      const tillDate = new Date();
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(400);
    });

    it('should return 400 if tillDate is not a valid date', async () => {
      const fromDate = new Date();
      const tillDate = '39Vooooo';
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(400);
    });

    it.each([
      { missing: 'both dates', query: {} },
      { missing: 'fromDate', query: { tillDate: '2021-02-01' } },
      { missing: 'tillDate', query: { fromDate: '2021-01-01' } },
    ])('should return 400 without $missing', async ({ query }) => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query(query);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_FILTER',
        message: 'fromDate and tillDate are required.',
      });
    });

    it('should return 400 if fromDate is not before tillDate', async () => {
      const fromDate = new Date();
      const tillDate = new Date(fromDate.getTime());
      tillDate.setDate(tillDate.getDate() - 1);
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(400);
    });

    it('should return 403 if not admin', async () => {
      const fromDate = new Date();
      const tillDate = new Date(fromDate.getTime() + 1000 * 60 * 60 * 24);
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report')
        .set('Authorization', `Bearer ${ctx.token}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(403);
    });
  });

  describe('report endpoints', () => {
    const forbidden = {
      code: 'INSUFFICIENT_PERMISSIONS',
      message: 'You have insufficient permissions for the requested action.',
    };

    async function setTransferCreatedAt(transferId: number, date: Date): Promise<void> {
      await ctx.connection.query(
        'UPDATE `transfer` SET `createdAt` = ? WHERE `id` = ?',
        [toMySQLString(date), transferId],
      );
    }

    async function firstCostWithTransfer(): Promise<InactiveAdministrativeCost> {
      const costs = await InactiveAdministrativeCost.find({
        relations: { transfer: true },
        order: { id: 'ASC' },
      });
      expect(costs).to.have.length.greaterThan(0);
      expect(costs[0].transfer).to.not.be.undefined;
      return costs[0];
    }

    async function createCost(): Promise<InactiveAdministrativeCostResponse> {
      const res = await request(ctx.app)
        .post('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validInactiveAdministrativeCostRequest);
      expect(res.status).to.equal(201);
      return res.body as InactiveAdministrativeCostResponse;
    }

    function postReport(fromDate: Date, toDate: Date, reference: string) {
      return request(ctx.app)
        .post('/inactive-administrative-costs/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          fromDate: fromDate.toISOString(),
          toDate: toDate.toISOString(),
          reference,
        });
    }

    it('should no longer serve the old report pdf endpoint', async () => {
      const res = await request(ctx.app)
        .get('/inactive-administrative-costs/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({
          fromDate: new Date('2021-01-01'),
          tillDate: new Date(),
        });
      expect(res.status).to.be.oneOf([404, 405]);
      expect(res.status).to.not.equal(200);
    });

    it('should store a report with figures, reference, audit entry and PDF', async () => {
      const fromDate = new Date('2010-01-01T00:00:00.000Z');
      const toDate = new Date('2010-03-01T00:00:00.000Z');
      const cost = await firstCostWithTransfer();
      await setTransferCreatedAt(cost.transfer.id, new Date('2010-02-01T12:00:00.000Z'));
      const totalIncl = cost.amount.getAmount();
      const expectedSplit = splitVat(totalIncl, 21);
      const compileStub = sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

      const res = await postReport(fromDate, toDate, 'Annual report');
      expect(res.status).to.equal(201);

      const report = res.body as InactiveAdministrativeCostReportResponse;
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostReportResponse',
        report,
        false,
        true,
      ).valid).to.be.true;
      expect(report.id).to.be.a('number');
      expect(report.createdAt).to.be.a('string');
      expect(report.updatedAt).to.be.a('string');
      expect(report.version).to.be.a('number');
      expect(report.fromDate).to.equal(fromDate.toISOString());
      expect(report.toDate).to.equal(toDate.toISOString());
      expect(report.reference).to.equal('Annual report');
      expect(report.createdBy.id).to.equal(ctx.adminUser.id);
      expect(report.count).to.equal(1);
      expect(report.totalAmountInclVat.amount).to.equal(totalIncl);
      expect(report.totalAmountExclVat.amount).to.equal(expectedSplit.exclVat);
      expect(report.vatAmount.amount).to.equal(expectedSplit.vat);
      expect(report.vatPercentage).to.equal(21);

      expect(compileStub).to.have.been.calledOnce;
      const stored = await InactiveAdministrativeCostReport.findOne({
        where: { id: report.id },
        relations: { pdfs: true },
      });
      expect(stored).to.not.be.null;
      expect(stored.pdfs).to.have.lengthOf(1);
      expect(stored.pdfs[0].downloadName).to.be.a('string').and.not.be.empty;

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.INACTIVE_ADMINISTRATIVE_COST_REPORT_CREATE,
          entityId: String(report.id),
        },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.INACTIVE_ADMINISTRATIVE_COST_REPORT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
    });

    it('should return 400 for invalid report bodies and periods', async () => {
      const before = await InactiveAdministrativeCostReport.count();
      const invalidBodies = [
        { fromDate: '2014-01-01T00:00:00.000Z', toDate: '2014-02-01T00:00:00.000Z' },
        { fromDate: 'not-a-date', toDate: '2014-02-01T00:00:00.000Z', reference: 'Reference' },
        // JavaScript would read this as the year 2001.
        { fromDate: '1', toDate: '2014-02-01T00:00:00.000Z', reference: 'Reference' },
        { fromDate: '2014-01-01T00:00:00.000Z', toDate: '2014-02-01T00:00:00.000Z', reference: '   ' },
        { fromDate: '2014-01-01T00:00:00.000Z', toDate: '2014-02-01T00:00:00.000Z', reference: 'x'.repeat(256) },
      ];
      for (const body of invalidBodies) {
        const res = await request(ctx.app)
          .post('/inactive-administrative-costs/reports')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(body);
        expect(res.status).to.equal(400);
      }

      const reversed = await request(ctx.app)
        .post('/inactive-administrative-costs/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ fromDate: '2014-02-01T00:00:00.000Z', toDate: '2014-01-01T00:00:00.000Z', reference: 'Reference' });
      expect(reversed.status).to.equal(400);
      expect(reversed.body.code).to.equal('INVALID_DATE_RANGE');

      expect(await InactiveAdministrativeCostReport.count()).to.equal(before);
    });

    it('should return 400 INVALID_DATE_RANGE for a period ending in the future', async () => {
      const fromDate = new Date(Date.now() - 86400000);
      const toDate = new Date(Date.now() + 86400000);
      const res = await postReport(fromDate, toDate, 'Future report');
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_DATE_RANGE',
        message: 'The report period is invalid or in the future.',
      });
    });

    it('should reject overlapping reports with 409 and allow adjacent periods', async () => {
      const baseFrom = new Date('2016-01-01T00:00:00.000Z');
      const baseTo = new Date('2016-03-01T00:00:00.000Z');
      await new InactiveAdministrativeCostService().createInactiveAdministrativeCostReport({
        fromDate: baseFrom,
        toDate: baseTo,
        reference: 'Base report',
      }, ctx.adminUser);

      const overlap = await postReport(
        new Date('2016-02-01T00:00:00.000Z'),
        new Date('2016-04-01T00:00:00.000Z'),
        'Overlapping report',
      );
      expect(overlap.status).to.equal(409);
      expect(overlap.body).to.deep.equal({
        code: 'OVERLAPPING_REPORT',
        message: 'The report period overlaps an existing inactive administrative cost report.',
      });

      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const adjacent = await postReport(
        baseTo,
        new Date('2016-05-01T00:00:00.000Z'),
        'Adjacent report',
      );
      expect(adjacent.status).to.equal(201);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostReportResponse',
        adjacent.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should list stored reports newest first and paginate', async () => {
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const firstRes = await postReport(
        new Date('2012-01-01T00:00:00.000Z'),
        new Date('2012-02-01T00:00:00.000Z'),
        'List older',
      );
      expect(firstRes.status).to.equal(201);
      const first = firstRes.body as InactiveAdministrativeCostReportResponse;
      const secondRes = await postReport(
        new Date('2012-02-01T00:00:00.000Z'),
        new Date('2012-03-01T00:00:00.000Z'),
        'List newer',
      );
      expect(secondRes.status).to.equal(201);
      const second = secondRes.body as InactiveAdministrativeCostReportResponse;

      const all = await request(ctx.app)
        .get('/inactive-administrative-costs/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 500 });
      expect(all.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedInactiveAdministrativeCostReportResponse',
        all.body,
        false,
        true,
      ).valid).to.be.true;
      const records = all.body.records as InactiveAdministrativeCostReportResponse[];
      expect(records[0].id).to.equal(second.id);
      expect(records[1].id).to.equal(first.id);
      for (const record of records) {
        expect(record.createdBy.id).to.equal(ctx.adminUser.id);
        expect(ctx.specification.validateModel(
          'InactiveAdministrativeCostReportResponse',
          record,
          false,
          true,
        ).valid).to.be.true;
      }

      const page = await request(ctx.app)
        .get('/inactive-administrative-costs/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 1, skip: 1 });
      expect(page.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedInactiveAdministrativeCostReportResponse',
        page.body,
        false,
        true,
      ).valid).to.be.true;
      expect(page.body.records).to.deep.equal([records[1]]);
      expect(page.body._pagination).to.deep.equal({ take: 1, skip: 1, count: records.length });
    });

    it('should return a stored report by id and 404 when unknown', async () => {
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const created = await postReport(
        new Date('2011-01-01T00:00:00.000Z'),
        new Date('2011-02-01T00:00:00.000Z'),
        'Lookup report',
      );
      expect(created.status).to.equal(201);
      const report = created.body as InactiveAdministrativeCostReportResponse;

      const res = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostReportResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      expect(res.body.id).to.equal(report.id);
      expect(res.body.reference).to.equal('Lookup report');
      expect(res.body.createdBy.id).to.equal(ctx.adminUser.id);

      const missing = await request(ctx.app)
        .get('/inactive-administrative-costs/reports/9999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'COST_REPORT_NOT_FOUND',
        message: 'Inactive administrative cost report not found.',
      });
    });

    it('should download the stored pdf and reuse it', async () => {
      const pdfBytes = Buffer.from('%PDF-1.4 inactive cost report');
      const compileStub = sandbox.stub(PdfCompiler, 'compile').resolves(pdfBytes);
      const created = await postReport(
        new Date('2009-01-01T00:00:00.000Z'),
        new Date('2009-02-01T00:00:00.000Z'),
        'Pdf report',
      );
      expect(created.status).to.equal(201);
      const report = created.body as InactiveAdministrativeCostReportResponse;
      expect(compileStub).to.have.been.calledOnce;

      const res = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.include('application/pdf');
      expect(res.headers['content-disposition']).to.include(`inactive-cost-report-${report.id}.pdf`);
      expect(Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text)).to.deep.equal(pdfBytes);
      expect(compileStub).to.have.been.calledOnce;
      const stored = await InactiveAdministrativeCostReport.findOne({
        where: { id: report.id },
        relations: { pdfs: true },
      });
      expect(stored).to.not.be.null;
      expect(stored.pdfs).to.have.lengthOf(1);

      const second = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(second.status).to.equal(200);
      expect(Buffer.isBuffer(second.body) ? second.body : Buffer.from(second.text)).to.deep.equal(pdfBytes);
      expect(compileStub).to.have.been.calledOnce;

      const missing = await request(ctx.app)
        .get('/inactive-administrative-costs/reports/9999999/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'COST_REPORT_NOT_FOUND',
        message: 'Inactive administrative cost report not found.',
      });
    });

    it('should return 502 if pdf generation fails', async () => {
      const report = await new InactiveAdministrativeCostService().createInactiveAdministrativeCostReport({
        fromDate: new Date('2008-01-01T00:00:00.000Z'),
        toDate: new Date('2008-02-01T00:00:00.000Z'),
        reference: 'Broken pdf',
      }, ctx.adminUser);
      sandbox.stub(PdfCompiler, 'compile').rejects(new PdfError('Failed to generate PDF'));

      const res = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(502);
      expect(res.body).to.deep.equal({
        code: 'PDF_SERVICE_FAILED',
        message: 'PDF Generator service failed.',
      });
    });

    it('should return 403 for non-admin report requests', async () => {
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const created = await postReport(
        new Date('2017-01-01T00:00:00.000Z'),
        new Date('2017-02-01T00:00:00.000Z'),
        'Admin only',
      );
      expect(created.status).to.equal(201);
      const report = created.body as InactiveAdministrativeCostReportResponse;

      const list = await request(ctx.app)
        .get('/inactive-administrative-costs/reports')
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(list.status).to.equal(403);
      expect(list.body).to.deep.equal(forbidden);

      const single = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(single.status).to.equal(403);
      expect(single.body).to.deep.equal(forbidden);

      const pdf = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(pdf.status).to.equal(403);
      expect(pdf.body).to.deep.equal(forbidden);

      const patch = await request(ctx.app)
        .patch(`/inactive-administrative-costs/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ reference: 'Changed' });
      expect(patch.status).to.equal(403);
      expect(patch.body).to.deep.equal(forbidden);

      const pdfs = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(pdfs.status).to.equal(403);
      expect(pdfs.body).to.deep.equal(forbidden);

      const download = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${report.id}/pdfs/1/download`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(download.status).to.equal(403);
      expect(download.body).to.deep.equal(forbidden);

      const create = await request(ctx.app)
        .post('/inactive-administrative-costs/reports')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({
          fromDate: new Date('2017-03-01T00:00:00.000Z').toISOString(),
          toDate: new Date('2017-04-01T00:00:00.000Z').toISOString(),
          reference: 'Admin only',
        });
      expect(create.status).to.equal(403);
      expect(create.body).to.deep.equal(forbidden);

      const del = await request(ctx.app)
        .delete(`/inactive-administrative-costs/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(del.status).to.equal(403);
      expect(del.body).to.deep.equal(forbidden);
      expect(await InactiveAdministrativeCostReport.findOne({ where: { id: report.id } })).to.not.be.null;
    });

    it('should cancel a stored report, keep its PDFs and allow its period to be reported again', async () => {
      const fromDate = new Date('2005-01-01T00:00:00.000Z');
      const toDate = new Date('2005-02-01T00:00:00.000Z');
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const created = await postReport(fromDate, toDate, 'Mistake');
      expect(created.status).to.equal(201);
      const { id } = created.body as InactiveAdministrativeCostReportResponse;
      const stored = await InactiveAdministrativeCostReport.findOne({ where: { id }, relations: { pdfs: true } });
      expect(stored.pdfs).to.have.lengthOf(1);
      const { id: pdfId, location } = stored.pdfs[0];
      expect(fs.existsSync(location)).to.be.true;

      const del = () => request(ctx.app)
        .delete(`/inactive-administrative-costs/reports/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect((await del()).status).to.equal(204);
      expect(await InactiveAdministrativeCostReportPdf.findOne({ where: { id: pdfId } })).to.not.be.null;
      expect(fs.existsSync(location)).to.be.true;

      const cancelled = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(cancelled.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostReportResponse', cancelled.body, false, true,
      ).valid).to.be.true;
      const cancelledAt = cancelled.body.cancelledAt as string;
      expect(new Date(cancelledAt).toISOString()).to.equal(cancelledAt);

      const list = await request(ctx.app)
        .get('/inactive-administrative-costs/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 500 });
      const listed = (list.body.records as InactiveAdministrativeCostReportResponse[]).find((record) => record.id === id);
      expect(listed.cancelledAt).to.equal(cancelledAt);

      const versions = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(versions.status).to.equal(200);
      expect(versions.body).to.have.lengthOf(2);
      expect(versions.body[1].id).to.equal(pdfId);

      const conflict = {
        code: 'COST_REPORT_CANCELLED',
        message: 'Inactive administrative cost report is cancelled.',
      };
      const again = await del();
      expect(again.status).to.equal(409);
      expect(again.body).to.deep.equal(conflict);
      const patch = await request(ctx.app)
        .patch(`/inactive-administrative-costs/reports/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: 'Changed after cancel' });
      expect(patch.status).to.equal(409);
      expect(patch.body).to.deep.equal(conflict);

      const missing = await request(ctx.app)
        .delete('/inactive-administrative-costs/reports/9999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'COST_REPORT_NOT_FOUND',
        message: 'Inactive administrative cost report not found.',
      });
      expect((await postReport(fromDate, toDate, 'Corrected')).status).to.equal(201);
    });

    it('should return 409 VAT_GROUP_NOT_CONFIGURED for the preview and a new report without a VAT group', async () => {
      const settings = ServerSettingsStore.getInstance();
      const vatGroupId = settings.getSetting('highVatGroupId') as number;
      const fromDate = new Date('2006-01-01T00:00:00.000Z');
      const toDate = new Date('2006-02-01T00:00:00.000Z');
      await settings.setSetting('highVatGroupId', -1);
      try {
        const preview = await request(ctx.app)
          .get('/inactive-administrative-costs/report')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query({ fromDate: fromDate.toISOString(), tillDate: toDate.toISOString() });
        expect(preview.status).to.equal(409);
        expect(preview.body.code).to.equal('VAT_GROUP_NOT_CONFIGURED');

        const created = await postReport(fromDate, toDate, 'No VAT group');
        expect(created.status).to.equal(409);
        expect(created.body.code).to.equal('VAT_GROUP_NOT_CONFIGURED');
      } finally {
        await settings.setSetting('highVatGroupId', vatGroupId);
      }
    });

    it('should correct the reference of a stored report and keep every pdf version', async () => {
      const bytesA = Buffer.from('%PDF-1.4 first version');
      const bytesB = Buffer.from('%PDF-1.4 second version');
      const compileStub = sandbox.stub(PdfCompiler, 'compile');
      compileStub.onFirstCall().resolves(bytesA);
      compileStub.onSecondCall().resolves(bytesB);
      const created = await postReport(
        new Date('2007-01-01T00:00:00.000Z'),
        new Date('2007-02-01T00:00:00.000Z'),
        'First reference',
      );
      expect(created.status).to.equal(201);
      const before = created.body as InactiveAdministrativeCostReportResponse;
      expect(before.cancelledAt).to.be.null;

      const patch = await request(ctx.app)
        .patch(`/inactive-administrative-costs/reports/${before.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: '  Second reference  ' });
      expect(patch.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostReportResponse', patch.body, false, true,
      ).valid).to.be.true;
      expect(patch.body).to.deep.equal({
        ...before,
        reference: 'Second reference',
        version: before.version + 1,
        updatedAt: patch.body.updatedAt,
      });

      const list = await request(ctx.app)
        .get(`/inactive-administrative-costs/reports/${before.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(list.status).to.equal(200);
      expect(list.body).to.have.lengthOf(2);
      const [newer, older] = list.body;
      expect(newer.id).to.be.greaterThan(older.id);
      expect(Object.keys(newer).sort()).to.deep.equal(['createdAt', 'id']);

      const getPdf = async (path: string, filename: string) => {
        const res = await request(ctx.app)
          .get(`/inactive-administrative-costs/reports/${before.id}/${path}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .buffer(true);
        expect(res.status).to.equal(200);
        expect(res.headers['content-type']).to.include('application/pdf');
        expect(res.headers['content-disposition']).to.include(filename);
        return Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text);
      };
      const name = `inactive-cost-report-${before.id}`;
      expect(await getPdf(`pdfs/${newer.id}/download`, `${name}-${newer.id}.pdf`)).to.deep.equal(bytesB);
      expect(await getPdf(`pdfs/${older.id}/download`, `${name}-${older.id}.pdf`)).to.deep.equal(bytesA);
      expect(await getPdf('pdf', `${name}.pdf`)).to.deep.equal(bytesB);
      expect(compileStub).to.have.been.calledTwice;
    });

    it('should return 400 for invalid reference updates and 404 for an unknown report', async () => {
      const report = await new InactiveAdministrativeCostService().createInactiveAdministrativeCostReport({
        fromDate: new Date('1998-01-01T00:00:00.000Z'),
        toDate: new Date('1998-02-01T00:00:00.000Z'),
        reference: 'Original',
      }, ctx.adminUser);
      const patch = (id: number, body: object) => request(ctx.app)
        .patch(`/inactive-administrative-costs/reports/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body);

      for (const body of [{}, { reference: '' }, { reference: '   ' }, { reference: 'x'.repeat(256) }]) {
        expect((await patch(report.id, body)).status).to.equal(400);
      }
      const stored = await InactiveAdministrativeCostReport.findOne({ where: { id: report.id } });
      expect(stored.reference).to.equal('Original');

      const missing = await patch(9999999, { reference: 'Missing' });
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'COST_REPORT_NOT_FOUND',
        message: 'Inactive administrative cost report not found.',
      });
    });

    it('should return 404 for unknown pdfs and pdfs of another report', async () => {
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const first = await postReport(new Date('1997-01-01T00:00:00.000Z'), new Date('1997-02-01T00:00:00.000Z'), 'First');
      const second = await postReport(new Date('1997-02-01T00:00:00.000Z'), new Date('1997-03-01T00:00:00.000Z'), 'Second');
      expect(first.status).to.equal(201);
      expect(second.status).to.equal(201);
      const otherPdf = await InactiveAdministrativeCostReportPdf.findOneOrFail({
        where: { inactiveAdministrativeCostReport: { id: second.body.id } },
      });

      const reportNotFound = {
        code: 'COST_REPORT_NOT_FOUND',
        message: 'Inactive administrative cost report not found.',
      };
      const pdfNotFound = {
        code: 'PDF_NOT_FOUND',
        message: 'Inactive administrative cost report PDF not found.',
      };
      for (const [path, body] of [
        ['9999999/pdfs', reportNotFound],
        [`9999999/pdfs/${otherPdf.id}/download`, reportNotFound],
        [`${first.body.id}/pdfs/9999999/download`, pdfNotFound],
        [`${first.body.id}/pdfs/${otherPdf.id}/download`, pdfNotFound],
      ]) {
        const res = await request(ctx.app)
          .get(`/inactive-administrative-costs/reports/${path}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal(body);
      }
    });

    it('should keep a change and a cancel when storing the pdf fails', async () => {
      const compileStub = sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      compileStub.onCall(0).rejects(new PdfError('Failed to generate PDF'));
      compileStub.onCall(1).rejects(new PdfError('Failed to generate PDF'));
      const { id } = await new InactiveAdministrativeCostService().createInactiveAdministrativeCostReport({
        fromDate: new Date('1996-01-01T00:00:00.000Z'),
        toDate: new Date('1996-02-01T00:00:00.000Z'),
        reference: 'Before failure',
      }, ctx.adminUser);
      const url = `/inactive-administrative-costs/reports/${id}`;

      const patch = await request(ctx.app)
        .patch(url)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: 'After failure' });
      expect(patch.status).to.equal(200);
      expect(patch.body.reference).to.equal('After failure');
      const del = await request(ctx.app).delete(url).set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(del.status).to.equal(204);
      expect(compileStub).to.have.been.calledTwice;

      // The next download stores the version that failed before.
      const pdf = await request(ctx.app).get(`${url}/pdf`).set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(pdf.status).to.equal(200);
      const versions = await request(ctx.app).get(`${url}/pdfs`).set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(versions.body).to.have.lengthOf(1);
    });

    it('should mark costs covered by a stored report as reported', async () => {
      const fromDate = new Date('2014-01-01T00:00:00.000Z');
      const toDate = new Date('2014-03-01T00:00:00.000Z');
      const cost = await firstCostWithTransfer();
      await setTransferCreatedAt(cost.transfer.id, new Date('2014-02-01T12:00:00.000Z'));
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

      const created = await postReport(fromDate, toDate, 'Reported period');
      expect(created.status).to.equal(201);
      const report = created.body as InactiveAdministrativeCostReportResponse;
      expect(report.count).to.equal(1);

      const unreported = await createCost();

      const singleReported = await request(ctx.app)
        .get(`/inactive-administrative-costs/${cost.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(singleReported.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostResponse',
        singleReported.body,
        false,
        true,
      ).valid).to.be.true;
      expect(singleReported.body.reported).to.be.true;

      const singleUnreported = await request(ctx.app)
        .get(`/inactive-administrative-costs/${unreported.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(singleUnreported.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'InactiveAdministrativeCostResponse',
        singleUnreported.body,
        false,
        true,
      ).valid).to.be.true;
      expect(singleUnreported.body.reported).to.be.false;

      const list = await request(ctx.app)
        .get('/inactive-administrative-costs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 500 });
      expect(list.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedInactiveAdministrativeCostResponse',
        list.body,
        false,
        true,
      ).valid).to.be.true;
      const records = list.body.records as InactiveAdministrativeCostResponse[];
      const reportedRecord = records.find((record) => record.id === cost.id);
      const unreportedRecord = records.find((record) => record.id === unreported.id);
      expect(reportedRecord).to.not.be.undefined;
      expect(reportedRecord.reported).to.be.true;
      expect(unreportedRecord).to.not.be.undefined;
      expect(unreportedRecord.reported).to.be.false;

      const [transfers] = await new TransferService().getTransfers({}, { take: 500 });
      const reportedTransfer = transfers.find((t) => t.inactiveAdministrativeCost?.id === cost.id);
      const unreportedTransfer = transfers.find((t) => t.inactiveAdministrativeCost?.id === unreported.id);
      expect(reportedTransfer?.inactiveAdministrativeCost?.reported).to.be.true;
      expect(unreportedTransfer?.inactiveAdministrativeCost?.reported).to.be.false;
    });

    it('should protect reported costs from deletion and delete unreported costs', async () => {
      const reportedCost = await createCost();
      const costEntity = await InactiveAdministrativeCost.findOne({
        where: { id: reportedCost.id },
        relations: { transfer: true },
      });
      expect(costEntity).to.not.be.null;
      await setTransferCreatedAt(costEntity.transfer.id, new Date('2015-02-01T12:00:00.000Z'));
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

      const created = await postReport(
        new Date('2015-01-01T00:00:00.000Z'),
        new Date('2015-03-01T00:00:00.000Z'),
        'Protected cost',
      );
      expect(created.status).to.equal(201);

      const del = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${reportedCost.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(del.status).to.equal(409);
      expect(del.body).to.deep.equal({
        code: 'REPORTED_COST',
        message: 'Inactive administrative cost is included in a stored report.',
      });
      expect(await InactiveAdministrativeCost.findOne({ where: { id: reportedCost.id } })).to.not.be.null;

      const unreported = await createCost();
      const delUnreported = await request(ctx.app)
        .delete(`/inactive-administrative-costs/${unreported.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(delUnreported.status).to.equal(204);
      expect(await InactiveAdministrativeCost.findOne({ where: { id: unreported.id } })).to.be.null;
    });
  });
});