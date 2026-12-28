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
import { request } from '../../helpers/request';
import { DefaultContext, defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { ADMIN_USER, ensureProductionRoles, signTokenFor, UserFactory } from '../../helpers/user-factory';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import TaskController from '../../../src/controller/task-controller';
import TaskService from '../../../src/service/task-service';
import Task, { TaskStatus, TaskType } from '../../../src/entity/task';
import AuditLogEntry, { AuditAction } from '../../../src/entity/audit/audit-log-entry';
import WebSocketService from '../../../src/service/websocket-service';
import { InvalidInputError } from '../../../src/errors';
import { TaskResponse } from '../../../src/controller/response/task-response';
import User, { TermsOfServiceStatus } from '../../../src/entity/user/user';
import { NotificationChannels } from '../../../src/entity/notifications/user-notification-preference';
import { NotificationTypes } from '../../../src/notifications/notification-types';
import { RbacSeeder } from '../../seed';

describe('Background tasks', () => {
  let ctx: DefaultContext;
  let admin: string;
  let adminId: number;
  let member: string;
  let reader: string;
  let recipient: User;
  let service: TaskService;
  let events: sinon.SinonStub;
  const enqueue = () => service.enqueue(TaskType.SendNotification, 'private-reset-token');
  const enqueueForRecipient = () => service.enqueue(TaskType.SendNotification, 'private-reset-token', {
    notification: { type: NotificationTypes.ChangedPin, channel: NotificationChannels.EMAIL, recipientId: recipient.id },
  });

  beforeAll(async () => {
    ctx = await defaultContext();
    await truncateAllTables(ctx.connection);
    const operator = await (await UserFactory(await ADMIN_USER())).get();
    const user = await (await UserFactory()).get();
    await ensureProductionRoles();
    adminId = operator.id;
    admin = `Bearer ${await signTokenFor(operator, ctx.tokenHandler)}`;
    member = `Bearer ${await signTokenFor(user, ctx.tokenHandler)}`;
    const taskReader = await (await UserFactory()).get();
    const [role] = await new RbacSeeder().seed([{
      name: 'Task reader',
      permissions: { Task: { get: { all: new Set(['*']) }, retry: { all: new Set(['*']) } } },
      assignmentCheck: async () => true,
    }]);
    reader = `Bearer ${await ctx.tokenHandler.signToken({
      user: taskReader, roles: [role.role.name], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
    }, 'nonce')}`;
    ctx.app.use(new TokenMiddleware({ tokenHandler: ctx.tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    ctx.app.use('/tasks', new TaskController(ctx).getRouter());
    service = new TaskService();
  });

  beforeEach(async () => {
    await Task.clear();
    recipient = await (await UserFactory()).get();
    recipient.email = 'recipient@example.invalid';
    await User.update(recipient.id, { email: recipient.email });
    events = sinon.stub(WebSocketService, 'emitTaskUpdated').resolves();
  });

  afterEach(() => events.restore());
  afterAll(async () => finishTestDB(ctx.connection));

  it('rolls back the task, audit entry and event with the producer', async () => {
    const count = await AuditLogEntry.count();
    await expect(ctx.connection.transaction(async (manager) => {
      await new TaskService(manager).enqueue(TaskType.SendNotification, 'secret');
      expect(events).not.to.have.been.called;
      throw new InvalidInputError('abort');
    })).to.be.rejectedWith('abort');
    expect(events).not.to.have.been.called;
    expect(await Task.count()).to.equal(0);
    expect(await AuditLogEntry.count()).to.equal(count);
  });

  it('grants one concurrent claim, renews it and scrubs private fields on completion', async () => {
    const { id } = await enqueue();
    const claims = await Promise.all([service.claim(), new TaskService().claim()]);
    expect(claims.filter(Boolean)).to.have.length(1);
    const claim = claims.find(Boolean);
    expect(claim.payload).to.equal('private-reset-token');
    expect(await service.renew(claim)).to.equal(true);
    expect(await service.complete(claim)).to.equal(true);
    expect(await service.reject(claim)).to.equal(false);
    const row = await Task.createQueryBuilder('t').addSelect(['t.payload', 't.lease']).where({ id }).getOneOrFail();
    expect(row).to.include({ status: 'completed', payload: null, lease: null });
    const updates = events.args.map(([task]: [TaskResponse]) => task);
    expect(updates.map((task) => task.status)).to.deep.equal(['pending', 'processing', 'completed']);
    expect(JSON.stringify(updates)).not.to.include('private-reset-token');
    expect(JSON.stringify(await AuditLogEntry.find())).not.to.include('private-reset-token');
  });

  it('counts crashes, rejects late results and gives manual retry a fresh budget only once', async () => {
    const { id } = await enqueue();
    const expired = await service.claim();
    await Task.update(id, { availableAt: new Date(0) });
    expect(await service.renew(expired)).to.equal(false);
    expect(await service.claim()).to.equal(null);
    expect(await service.get(id)).to.include({ status: 'pending', attempts: 1, lastError: 'LEASE_EXPIRED' });
    for (let attempt = 2; attempt <= 5; attempt++) {
      expect(await service.claim()).to.equal(null);
      await Task.update(id, { availableAt: new Date(0) });
      const claim = await service.claim();
      expect(claim.attempts).to.equal(attempt);
      expect(await service.complete(expired)).to.equal(false);
      if (attempt === 5) {
        await Task.update(id, { availableAt: new Date(0) });
        await service.claim();
      } else {
        const before = Date.now();
        await service.reject(claim);
        expect((await service.get(id)).availableAt.getTime()).to.be.at.least(before + 1000 * 2 ** attempt - 999);
      }
    }
    expect(await service.get(id)).to.include({ status: 'failed', attempts: 5 });
    const retry = () => request(ctx.app).post(`/tasks/${id}/retry`).set('Authorization', admin);
    const results = await Promise.all([retry(), retry()]);
    expect(results.map((r) => r.status)).to.have.members([200, 409]);
    expect(results.find((r) => r.status === 200).body).to.include({ status: 'pending', attempts: 0 });
    expect(results.find((r) => r.status === 409).body.code).to.equal('TASK_NOT_RETRYABLE');
    const entry = await AuditLogEntry.findOneByOrFail({ action: AuditAction.TASK_RETRY });
    expect(entry.actor.id).to.equal(adminId);
    expect((await service.claim()).payload).to.equal('private-reset-token');
  });

  it('filters before pagination and returns global counts and safe details', async () => {
    await enqueue();
    const { id } = await enqueue();
    await enqueue();
    await service.complete(await service.claim());
    const get = (path: string) => request(ctx.app).get(path).set('Authorization', admin);
    const page = await get('/tasks?type=send-notification&status=pending&status=failed&take=1&skip=1');
    expect(page.status).to.equal(200);
    expect(page.body._pagination).to.deep.equal({ count: 2, take: 1, skip: 1 });
    expect(page.body.records[0].id).to.equal(id);
    expect(ctx.specification.validateModel('PaginatedTaskResponse', page.body, false, true).valid).to.equal(true);
    expect((await get('/tasks?status=pending&take=0')).body).to.deep.equal({
      records: [], _pagination: { count: 2, take: 0, skip: 0 },
    });
    const detail = await get(`/tasks/${id}`);
    expect(detail.body).to.deep.equal(page.body.records[0]);
    expect(detail.body).not.to.have.any.keys('lease', 'payload', 'reservation');
    expect((await get('/tasks/stats')).body).to.deep.equal({ pending: 2, processing: 0, completed: 1, failed: 0 });
    expect((await get('/tasks?type=absent')).body.records).to.deep.equal([]);
    for (const path of ['?status=unknown', '?type=a&type=b', '?skip=-1', '/0', '/1abc']) {
      expect((await get('/tasks' + path)).status).to.equal(400);
    }
    expect((await get('/tasks/999999')).status).to.equal(404);
    expect((await request(ctx.app).post('/tasks/999999/retry').set('Authorization', admin)).status).to.equal(404);
  });

  it('shows the recipient only to someone who can read users', async () => {
    const { id } = await enqueueForRecipient();
    const details = { type: NotificationTypes.ChangedPin, channel: NotificationChannels.EMAIL };
    const read = async (path: string, token: string) => {
      const { body } = await request(ctx.app).get(path).set('Authorization', token);
      expect(JSON.stringify(body)).not.to.include(recipient.email).and.not.to.include('private-reset-token');
      return (body.records?.[0] ?? body).notification;
    };
    for (const path of ['/tasks', `/tasks/${id}`]) {
      const full = await read(path, admin);
      expect(full).to.include(details);
      expect(full.recipient).to.include({ id: recipient.id, firstName: recipient.firstName });
      expect(await read(path, reader)).to.deep.equal(details);
    }
    const list = await request(ctx.app).get('/tasks').set('Authorization', admin);
    expect(ctx.specification.validateModel('PaginatedTaskResponse', list.body, false, true).valid).to.equal(true);
    expect(JSON.parse(JSON.stringify(events.lastCall.args[0])).notification).to.deep.equal(details);
  });

  it('reads the current name, also of a deleted user', async () => {
    const { id } = await enqueueForRecipient();
    await User.update(recipient.id, { firstName: 'Redacted', deleted: true });
    const { body } = await request(ctx.app).get(`/tasks/${id}`).set('Authorization', admin);
    expect(body.notification.recipient.firstName).to.equal('Redacted');
  });

  it('applies the same recipient rule to a retry', async () => {
    const { id } = await enqueueForRecipient();
    const retry = async (token: string) => {
      await Task.update(id, { status: TaskStatus.Failed });
      const response = await request(ctx.app).post(`/tasks/${id}/retry`).set('Authorization', token);
      expect(response.status).to.equal(200);
      return response.body.notification;
    };
    expect((await retry(admin)).recipient.id).to.equal(recipient.id);
    expect(await retry(reader)).not.to.have.property('recipient');
    expect(JSON.stringify(events.args)).not.to.include('"recipient"');
  });

  it('leaves out notification details when a task has none', async () => {
    await enqueue();
    await service.enqueue(TaskType.NightlyUserSync, '[]');
    const { body } = await request(ctx.app).get('/tasks').set('Authorization', admin);
    expect(body.records).to.have.length(2);
    for (const record of body.records) expect(record).not.to.have.property('notification');
  });

  it('requires authentication and task permissions on every route', async () => {
    const { id } = await enqueue();
    for (const path of ['/tasks', '/tasks/stats', `/tasks/${id}`]) {
      expect((await request(ctx.app).get(path)).status).to.equal(401);
      expect((await request(ctx.app).get(path).set('Authorization', member)).status).to.equal(403);
    }
    expect((await request(ctx.app).post(`/tasks/${id}/retry`).set('Authorization', member)).status).to.equal(403);
  });
});
