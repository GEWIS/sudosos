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
import { request } from '../../helpers/request';

import RootController from '../../../src/controller/root-controller';
import { BannerResponse } from '../../../src/controller/response/banner-response';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import Banner from '../../../src/entity/banner';
import ServiceMessage, { ServiceMessageLevel } from '../../../src/entity/service-message';
import { bannerEq } from '../../helpers/banner-helpers';
import { DefaultContext, defaultContext, finishTestDB } from '../../helpers/test-helpers';
import User from '../../../src/entity/user/user';
import { ADMIN_USER, UserFactory } from '../../helpers/user-factory';
import sinon from 'sinon';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import BannerSeeder from '../../seed/banner-seeder';
import TermsOfServiceService, { TermsOfService } from '../../../src/service/terms-of-service-service';
import { TermsOfServiceResponse } from '../../../src/controller/response/terms-of-service-response';
import express from 'express';
import Redis from 'ioredis';
import { AppDataSource } from '../../../src/database/app-data-source';
import HealthService, { READINESS_CHECK_TIMEOUT_MS } from '../../../src/service/health-service';

describe('RootController', async (): Promise<void> => {
  let ctx: DefaultContext & {
    controller: RootController,
    banners: Banner[]
  };

  beforeAll(async () => {
    ctx = {
      ...(await defaultContext()),
    } as any;
    const admin: User = await (await UserFactory(await ADMIN_USER())).get();
    const user: User = await (await UserFactory()).get();
    const { banners } = await new BannerSeeder().seed([user, admin]);

    const controller = new RootController({ specification: ctx.specification, roleManager: ctx.roleManager });
    ctx.app.use(express.json());
    ctx.app.use('', controller.getRouter());

    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    ctx = {
      ...ctx,
      controller,
      banners,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
    ServerSettingsStore.deleteInstance();
  });

  describe('GET /public/banners', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/public/banners');
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBannerResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all banners in the database if admin', async () => {
      const res = await request(ctx.app)
        .get('/public/banners');

      const banners = res.body.records as BannerResponse[];
      const pagination = res.body._pagination as PaginationResult;

      expect(banners.length).to.equal(await Banner.count());
      banners.forEach((bannerResponse) => {
        expect(
          bannerEq(ctx.banners.find((b) => b.id === bannerResponse.id), bannerResponse),
          `bannerResponse ${bannerResponse.id} to be correct`,
        ).to.be.true;
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(ctx.banners.length);
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/public/banners')
        .query({ take, skip });

      const banners = res.body.records as BannerResponse[];
      const pagination = res.body._pagination as PaginationResult;

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(ctx.banners.length);
      expect(banners.length).to.be.at.most(take);
    });
    it('should return 400 INVALID_FILTER for invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/public/banners')
        .query({ take: 'invalid' });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
      expect(res.body.message).to.be.a('string');
    });
  });

  describe('GET /public/service-messages', () => {
    const created: ServiceMessage[] = [];

    afterEach(async () => {
      for (const message of created) {
        await ServiceMessage.delete(message.id);
      }
      created.splice(0, created.length);
      await ServerSettingsStore.getInstance().setSetting('maintenanceMode', false);
    });

    async function saveMessage(showUntil: Date): Promise<ServiceMessage> {
      const message = await ServiceMessage.save(Object.assign(new ServiceMessage(), {
        level: ServiceMessageLevel.Information,
        titleEn: 'Public title',
        textEn: 'Public text',
        titleNl: null,
        textNl: null,
        showUntil,
        maintenance: false,
        timeframeStart: null,
        timeframeEnd: null,
      }));
      created.push(message);
      return message;
    }

    it('should return active messages without authentication', async () => {
      const active = await saveMessage(new Date('2999-01-01T00:00:00.000Z'));
      await saveMessage(new Date('2000-01-01T00:00:00.000Z'));

      const res = await request(ctx.app)
        .get('/public/service-messages');

      expect(res.status).to.equal(200);
      expect(res.body).to.be.an('array');
      expect(res.body).to.have.length(1);
      expect(res.body[0].id).to.equal(active.id);
      expect(ctx.specification.validateModel(
        'PublicServiceMessageResponse',
        res.body[0],
        false,
        true,
      ).valid).to.be.true;
      expect(res.body[0]).to.not.have.any.keys('showUntil', 'createdAt', 'updatedAt', 'version');
    });

    it('should stay available during maintenance mode', async () => {
      const active = await saveMessage(new Date('2999-01-01T00:00:00.000Z'));
      await ServerSettingsStore.getInstance().setSetting('maintenanceMode', true);

      const res = await request(ctx.app)
        .get('/public/service-messages');

      expect(res.status).to.equal(200);
      expect(res.body.map((message: { id: number }) => message.id)).to.deep.equal([active.id]);
    });
  });

  describe('GET /ping', () => {
    it('should return an HTTP 200 if nothing is wrong', async () => {
      let res = await request(ctx.app)
        .get('/ping');
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ maintenanceMode: false });

      await ServerSettingsStore.getInstance().setSetting('maintenanceMode', true);

      res = await request(ctx.app)
        .get('/ping');
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ maintenanceMode: true });

      await ServerSettingsStore.getInstance().setSetting('maintenanceMode', false);
    });
    it('should return an HTTP 200 without querying the database', async () => {
      const instanceStub = sinon.stub(ServerSettingsStore.prototype, 'getSettingFromDatabase')
        .throws(new Error('Mock database error'));
      const staticStub = sinon.stub(ServerSettingsStore, 'getSettingFromDatabase')
        .throws(new Error('Mock database error'));

      const res = await request(ctx.app)
        .get('/ping');

      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ maintenanceMode: false });
      expect(instanceStub).to.not.be.called;
      expect(staticStub).to.not.be.called;
      instanceStub.restore();
      staticStub.restore();
    });
    it('should return an HTTP 500 if something is wrong', async function () {
      // Stubs the live /ping route handler by replacing it on the nested router's stack.
      let stub;
      ctx.app.router.stack.forEach((s: any) => {
        if (s.name === 'router') {
          stub = sinon.stub(s.handle.stack[0], 'handle').callsFake(async (req: any, res: any) => {
            const err = new Error('Internal server error.');
            res.status(500).json(err.message);
          });
        }
      });

      expect(stub).to.not.be.undefined;

      const res = await request(ctx.app)
        .get('/ping');

      expect(res.status).to.equal(500);
      expect(res.body).to.equal('Internal server error.');
      // @ts-expect-error - TypeScript does not see the assignment inside the `forEach` callback
      stub.restore();
    });
  });

  describe('GET /ready', () => {
    afterEach(() => {
      sinon.restore();
    });

    const appWithRedis = (redis?: Redis) => {
      const app = express();
      app.use('', new RootController({ specification: ctx.specification, roleManager: ctx.roleManager }, redis).getRouter());
      return app;
    };

    it('should return an HTTP 200 if the database is up and Redis is disabled', async () => {
      const res = await request(ctx.app)
        .get('/ready');
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ ready: true, database: 'up', redis: 'disabled' });
      expect(ctx.specification.validateModel('ReadinessResponse', res.body, false, true).valid).to.be.true;
    });
    it('should return an HTTP 200 if the database and Redis are up', async () => {
      const redis = { status: 'ready', ping: sinon.stub().resolves('PONG') } as unknown as Redis;

      const res = await request(appWithRedis(redis))
        .get('/ready');
      expect(res.status).to.equal(200);
      expect(res.body).to.deep.equal({ ready: true, database: 'up', redis: 'up' });
    });
    it('should return an HTTP 503 if the database is down', async () => {
      sinon.stub(AppDataSource, 'query').rejects(new Error('Mock database error'));

      const res = await request(ctx.app)
        .get('/ready');
      expect(res.status).to.equal(503);
      expect(res.body).to.deep.equal({ ready: false, database: 'down', redis: 'disabled' });
      expect(ctx.specification.validateModel('ReadinessResponse', res.body, false, true).valid).to.be.true;
    });
    it('should return an HTTP 503 without pinging if the Redis connection is not ready', async () => {
      const ping = sinon.stub().resolves('PONG');
      const redis = { status: 'reconnecting', ping } as unknown as Redis;

      const res = await request(appWithRedis(redis))
        .get('/ready');
      expect(res.status).to.equal(503);
      expect(res.body).to.deep.equal({ ready: false, database: 'up', redis: 'down' });
      expect(ping).to.not.be.called;
    });
    it('should report Redis as down if it does not answer in time', async () => {
      // A real database round-trip on MariaDB can outlast the faked timeout, so keep the database check in-process.
      sinon.stub(AppDataSource, 'query').resolves([]);
      const clock = sinon.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
      const redis = { status: 'ready', ping: () => new Promise(() => undefined) } as unknown as Redis;

      const pending = HealthService.getReadiness(redis);
      await clock.tickAsync(READINESS_CHECK_TIMEOUT_MS);

      expect(await pending).to.deep.equal({ ready: false, database: 'up', redis: 'down' });
    });
  });

  describe('GET /terms-of-service/latest', () => {
    let tosStub: sinon.SinonStub;

    afterEach(() => {
      if (tosStub) tosStub.restore();
    });

    it('should return correct model', async () => {
      const tosResponse: TermsOfService = { versionNumber: '1.0', date: new Date('2026-06-06'), content: '# TOS v1.0' };
      tosStub = sinon.stub(TermsOfServiceService, 'getLatestTermsOfService').resolves(tosResponse);

      const res = await request(ctx.app)
        .get('/terms-of-service/latest');

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'TermsOfServiceResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should return 200 with the latest TOS content', async () => {
      const tosResponse: TermsOfService = { versionNumber: '2.0', date: new Date('2026-06-06'), content: '# Terms of Service v2.0' };
      tosStub = sinon.stub(TermsOfServiceService, 'getLatestTermsOfService').resolves(tosResponse);

      const res = await request(ctx.app)
        .get('/terms-of-service/latest');

      expect(res.status).to.equal(200);
      const body = res.body as TermsOfServiceResponse;
      expect(body.versionNumber).to.equal('2.0');
      expect(body.content).to.equal('# Terms of Service v2.0');
    });

    it('should be publicly accessible without authentication', async () => {
      const tosResponse: TermsOfService = { versionNumber: '1.0', date: new Date('2026-06-06'), content: '# TOS' };
      tosStub = sinon.stub(TermsOfServiceService, 'getLatestTermsOfService').resolves(tosResponse);

      const res = await request(ctx.app)
        .get('/terms-of-service/latest');

      expect(res.status).to.equal(200);
    });

    it('should remain accessible while maintenance mode is enabled', async () => {
      const tosResponse: TermsOfService = { versionNumber: '1.0', date: new Date('2026-06-06'), content: '# TOS' };
      tosStub = sinon.stub(TermsOfServiceService, 'getLatestTermsOfService').resolves(tosResponse);
      const store = ServerSettingsStore.getInstance();
      await store.setSetting('maintenanceMode', true);
      try {
        const res = await request(ctx.app)
          .get('/terms-of-service/latest');
        expect(res.status).to.equal(200);
      } finally {
        await store.setSetting('maintenanceMode', false);
      }
    });

    it('should return 500 when the service throws an error', async () => {
      tosStub = sinon.stub(TermsOfServiceService, 'getLatestTermsOfService')
        .rejects(new Error('No terms of service versions found'));

      const res = await request(ctx.app)
        .get('/terms-of-service/latest');

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });
});
