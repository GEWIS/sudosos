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

import { DefaultContext, defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { ADMIN_USER, UserFactory, ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import User, { TermsOfServiceStatus } from '../../../src/entity/user/user';
import { expect } from 'chai';
import { request } from '../../helpers/request';
import sinon from 'sinon';

import Task, { TaskStatus, TaskType } from '../../../src/entity/task';
import TaskRunner from '../../../src/workers/task-runner';
import TaskService from '../../../src/service/task-service';
import UserSyncTaskService from '../../../src/service/sync/user/user-sync-task-service';
import UserSyncManager from '../../../src/service/sync/user/user-sync-manager';
import { ConflictError, RateLimitedError } from '../../../src/errors';
import SyncController from '../../../src/controller/sync-controller';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import LdapSyncService from '../../../src/service/sync/user/ldap-sync-service';
import GewisDBSyncService from '../../../src/gewis/service/gewisdb-sync-service';
import express from 'express';

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

describe('SyncController', () => {
  let ctx: DefaultContext & {
    adminToken: string;
    userToken: string;
  };

  beforeAll(async () => {
    const c = { ...await defaultContext() };
    await truncateAllTables(c.connection);

    const admin = await (await UserFactory(await ADMIN_USER())).get();
    const regularUser = await (await UserFactory()).get();

    await ensureProductionRoles();

    const adminToken = await signTokenFor(admin, c.tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(regularUser, c.tokenHandler, 'nonce user');

    const tokenMiddleware = new TokenMiddleware({ tokenHandler: c.tokenHandler, refreshFactor: 0.5 }).getMiddleware();
    c.app.set('query parser', 'extended');
    c.app.use(express.json());
    c.app.use(tokenMiddleware);
    const controller = new SyncController({ specification: c.specification, roleManager: c.roleManager });
    c.app.use('/sync', controller.getRouter());

    ctx = { ...c, adminToken, userToken };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('POST /sync/users', () => {
    let originalGewisdbApiKey: string | undefined;
    let originalGewisdbApiUrl: string | undefined;
    let originalEnableLdap: string | undefined;

    beforeEach(() => {
      originalGewisdbApiKey = process.env.GEWISDB_API_KEY;
      originalGewisdbApiUrl = process.env.GEWISDB_API_URL;
      originalEnableLdap = process.env.ENABLE_LDAP;
      process.env.ENABLE_LDAP = 'false';
      delete process.env.GEWISDB_API_KEY;
      delete process.env.GEWISDB_API_URL;
    });

    afterEach(() => {
      restoreEnv('GEWISDB_API_KEY', originalGewisdbApiKey);
      restoreEnv('GEWISDB_API_URL', originalGewisdbApiUrl);
      restoreEnv('ENABLE_LDAP', originalEnableLdap);
    });

    it('should return HTTP 403 if user lacks permissions', async () => {
      const res = await request(ctx.app)
        .post('/sync/users')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return HTTP 403 for a Seller role token with only User.get.all', async () => {
      const sellerUser = await (await UserFactory()).get();
      const sellerToken = await ctx.tokenHandler.signToken(
        { user: sellerUser, roles: ['Seller'], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED },
        'nonce seller',
      );
      const res = await request(ctx.app)
        .post('/sync/users')
        .set('Authorization', `Bearer ${sellerToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return HTTP 400 when no sync services are available', async () => {
      const res = await request(ctx.app)
        .post('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'NO_SYNC_SERVICES',
        message: 'No sync services are available. Check environment configuration.',
      });
    });

    it('should handle invalid service parameter', async () => {
      const res = await request(ctx.app)
        .post('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ service: 'invalid' });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_SERVICE',
        message: 'Invalid service: invalid.',
      });
    });

    it('should reject an empty service parameter', async () => {
      const res = await request(ctx.app)
        .post('/sync/users?service=')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_SERVICE',
        message: 'Invalid service: .',
      });
    });

    it('should reject a nested service query instead of throwing', async () => {
      const res = await request(ctx.app)
        .post('/sync/users?service[nested]=ldap')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_SERVICE',
        message: 'Invalid service: [object Object].',
      });
    });

    it('rejects a request for only disabled sources', async () => {
      process.env.ENABLE_LDAP = 'true';
      const res = await request(ctx.app).post('/sync/users?service=gewisdb')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('NO_SYNC_SERVICES');
    });
  });

  describe('queued user sync', () => {
    const start = () => request(ctx.app).post('/sync/users').set('Authorization', `Bearer ${ctx.adminToken}`);
    const poll = (id: number) => request(ctx.app).get(`/sync/users/${id}`).set('Authorization', `Bearer ${ctx.adminToken}`);

    beforeEach(async () => {
      await Task.clear();
      vi.stubEnv('ENABLE_LDAP', 'true');
      vi.stubEnv('GEWISDB_API_KEY', 'test-key');
      vi.stubEnv('GEWISDB_API_URL', 'http://example.invalid');
      sinon.stub(LdapSyncService.prototype, 'pre').resolves();
      sinon.stub(LdapSyncService.prototype, 'post').resolves();
      sinon.stub(GewisDBSyncService.prototype, 'pre').resolves();
      sinon.stub(GewisDBSyncService.prototype, 'post').resolves();
    });

    afterEach(() => {
      sinon.restore();
      vi.unstubAllEnvs();
    });

    it('accepts before directory access, reports progress while blocked and pages a read-only result', async () => {
      const first = await (await UserFactory()).get();
      const second = await (await UserFactory()).get();
      sinon.stub(UserSyncManager.prototype, 'getTargets').resolves([first, second]);
      let release: () => void;
      let signalStart: () => void;
      const gate = new Promise<void>((resolve) => { release = resolve; });
      const entered = new Promise<void>((resolve) => { signalStart = resolve; });
      const up = sinon.stub(LdapSyncService.prototype, 'up').callsFake(async (user, dry) => {
        signalStart();
        await gate;
        return { result: dry && user.id === first.id, skipped: false };
      });
      const down = sinon.stub(LdapSyncService.prototype, 'down').resolves();
      const res = await start().query({ service: ['ldap', 'LDAP'], dryRun: 'false' }).send({ apply: true });
      expect(res.status).to.equal(202);
      expect(res.body).to.include({ status: 'pending', type: 'user-sync-preview' });
      const { id } = res.body;
      expect(res.headers.location).to.equal(`/sync/users/${id}`);
      expect(LdapSyncService.prototype.pre).not.to.have.been.called;
      expect((await poll(id)).body.task.status).to.equal('pending');
      expect((await start()).status).to.equal(409);
      const running = new TaskRunner().runOne();
      try {
        await entered;
        const pending = await poll(id);
        expect(pending.body.task.status).to.equal('processing');
        expect(pending.body.task.progress.total).to.equal(2);
        expect(pending.body.records).to.deep.equal([]);
      } finally {
        release();
        await running;
      }
      expect(LdapSyncService.prototype.pre).to.have.been.calledOnce;
      expect(GewisDBSyncService.prototype.pre).not.to.have.been.called;
      expect(up.args.map((args) => args[1])).to.deep.equal([true, true]);
      expect(down.firstCall.args[1]).to.equal(true);
      const result = await poll(id).query({ take: 1 });
      expect(result.status).to.equal(200);
      expect(result.body.task.status).to.equal('completed');
      expect(result.body.task.progress).to.deep.equal({ total: 2, passed: 1, failed: 1, skipped: 0, unchecked: 0 });
      expect(result.body._pagination.count).to.equal(2);
      expect(result.body.records).to.have.length(1);
      expect(result.body.records[0]).to.include({ id: second.id, firstName: second.firstName, outcome: 'failed' });
      expect(result.body.records[0]).not.to.have.property('email');
      expect(ctx.specification.validateModel('UserSyncResponse', result.body, false, true).valid).to.equal(true);
      expect((await poll(id).query({ skip: 1 })).body.records[0].id).to.equal(first.id);
      expect((await new TaskService().get(id)).result).to.be.undefined;
      expect((await request(ctx.app).get(res.headers.location).set('Authorization', `Bearer ${ctx.userToken}`)).status)
        .to.equal(403);
      await Task.update(id, { finishedAt: new Date(0) });
      expect((await poll(id)).status).to.equal(404);
      await new UserSyncTaskService().expirePreviews();
      expect((await Task.createQueryBuilder('t').addSelect('t.result').where({ id }).getOneOrFail()).result).to.be.null;
    });

    it('keeps a large preview out of the polling response and pages across outcome groups', async () => {
      const targets = Array.from({ length: 3000 }, (_, i) => User.create({ id: 10000 + i }));
      sinon.stub(UserSyncManager.prototype, 'getTargets').resolves(targets);
      sinon.stub(LdapSyncService.prototype, 'up').callsFake(async ({ id }) => ({
        result: true, skipped: id % 2 === 0,
      }));
      const { body: { id } } = await start().query({ service: 'ldap' });
      await new TaskRunner().runOne();
      const page = await poll(id).query({ take: 2, skip: 1499 });
      expect(page.body.task.progress).to.deep.equal({ total: 3000, passed: 1500, failed: 0, skipped: 1500, unchecked: 0 });
      expect(page.body._pagination.count).to.equal(3000);
      expect(page.body.records).to.deep.equal([{ id: 12998, outcome: 'skipped' }, { id: 10001, outcome: 'passed' }]);
      const passed = await poll(id).query({ outcome: 'passed', take: 1 });
      expect(passed.body._pagination.count).to.equal(1500);
      expect(passed.body.records).to.deep.equal([{ id: 10001, outcome: 'passed' }]);
      expect((await poll(id).query({ outcome: 'unknown' })).status).to.equal(400);
      expect(page.text.length).to.be.lessThan(1024);
    });

    it('selects all available sources by default and isolates failed attempts', async () => {
      const sync = sinon.stub(UserSyncManager.prototype, 'getTargets').resolves([]);
      const { body: { id } } = await start();
      (GewisDBSyncService.prototype.pre as sinon.SinonStub).rejects(new Error('sensitive source detail'));
      await new TaskRunner().runOne();
      expect(sync).to.have.been.calledOnce;
      expect(LdapSyncService.prototype.pre).to.have.been.calledOnce;
      expect(GewisDBSyncService.prototype.pre).to.have.been.calledOnce;
      const result = await poll(id);
      expect(result.body.task).to.include({ status: 'pending', attempts: 1, lastError: 'SYNC_FAILED' });
      expect(result.text).not.to.include('sensitive source detail');
      expect((await poll(id).query({ take: -1 })).status).to.equal(400);
      expect((await poll(0)).status).to.equal(400);
    });

    it('tells how many users a rate-limited source could not check', async () => {
      const targets = [await (await UserFactory()).get(), await (await UserFactory()).get()];
      sinon.stub(UserSyncManager.prototype, 'getTargets').resolves(targets);
      sinon.stub(GewisDBSyncService.prototype, 'guard').resolves(true);
      sinon.stub(GewisDBSyncService.prototype, 'up').rejects(new RateLimitedError('Too many requests'));

      const { body: { id } } = await start().query({ service: 'gewisdb' });
      await new TaskRunner().runOne();

      const result = await poll(id);
      expect(result.body.task.status).to.equal('completed');
      expect(result.body.task.progress).to.deep.equal({ total: 2, passed: 0, failed: 0, skipped: 2, unchecked: 2 });
      expect(ctx.specification.validateModel('UserSyncResponse', result.body, false, true).valid).to.equal(true);
    });

    it('starts the next nightly sync with the first user that was not checked', async () => {
      const targets = [];
      for (let i = 0; i < 3; i++) targets.push(await (await UserFactory()).get());
      const [first, second, third] = targets.map(({ id }) => id);
      sinon.stub(UserSyncManager.prototype, 'getTargets').resolves(targets);
      sinon.stub(LdapSyncService.prototype, 'up').resolves({ skipped: true, result: false });
      sinon.stub(GewisDBSyncService.prototype, 'guard').resolves(true);
      const up = sinon.stub(GewisDBSyncService.prototype, 'up').resolves({ skipped: false, result: true });
      up.onSecondCall().rejects(new RateLimitedError('Too many requests'));
      const nightly = async () => {
        up.resetHistory();
        await new UserSyncTaskService().nightly();
        await new TaskRunner().runOne();
        return up.args.map(([user]) => user.id);
      };

      expect(await nightly()).to.deep.equal([first, second]);
      up.onSecondCall().resolves({ skipped: false, result: true });

      // A night that fails must not lose the starting point.
      vi.stubEnv('ENABLE_LDAP', 'false');
      const failed = await new UserSyncTaskService().nightly();
      await Task.update(failed.id, { attempts: 4 });
      vi.stubEnv('GEWISDB_API_KEY', '');
      await new TaskRunner().runOne();
      expect((await Task.findOneByOrFail({ id: failed.id })).status).to.equal(TaskStatus.Failed);
      vi.stubEnv('ENABLE_LDAP', 'true');
      vi.stubEnv('GEWISDB_API_KEY', 'test-key');

      expect(await nightly()).to.deep.equal([second, third, first]);
      expect(await nightly()).to.deep.equal([first, second, third]);
    });

    it('allows only the scheduled task to apply changes and releases its slot after failure', async () => {
      const tasks = new UserSyncTaskService();
      const { id } = await tasks.nightly();
      expect((await poll(id)).status).to.equal(404);
      await expect(tasks.nightly()).to.be.rejectedWith(ConflictError);
      const target = await (await UserFactory()).get();
      sinon.stub(UserSyncManager.prototype, 'getTargets').resolves([target]);
      const ldap = sinon.stub(LdapSyncService.prototype, 'up').resolves({ skipped: false, result: true });
      const gewis = sinon.stub(GewisDBSyncService.prototype, 'up').resolves({ skipped: true, result: false });
      await new TaskRunner().runOne();
      expect(ldap.firstCall.args[1]).to.equal(false);
      expect(gewis.firstCall.args[1]).to.equal(false);
      const task = await Task.createQueryBuilder('t').addSelect('t.result').where({ id }).getOneOrFail();
      expect(task.progress.passed).to.equal(1);
      expect(task.result).to.be.null;
      const failed = await tasks.nightly();
      await Task.update(failed.id, { attempts: 4 });
      vi.stubEnv('ENABLE_LDAP', 'false');
      await new TaskRunner().runOne();
      expect((await Task.findOneByOrFail({ id: failed.id })).status).to.equal(TaskStatus.Failed);
      await expect(new TaskService().retry(failed.id, target)).to.be.rejectedWith(ConflictError);
      expect((await tasks.nightly()).type).to.equal(TaskType.NightlyUserSync);
    });
  });
});
