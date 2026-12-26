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
import express from 'express';
import sinon from 'sinon';
import { DefaultContext, defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { request } from '../../helpers/request';
import ServiceMessageController from '../../../src/controller/service-message-controller';
import RootController from '../../../src/controller/root-controller';
import AuditController from '../../../src/controller/audit-controller';
import ServerSettingsController from '../../../src/controller/server-settings-controller';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import ServiceMessage, { ServiceMessageLevel } from '../../../src/entity/service-message';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import Role from '../../../src/entity/rbac/role';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import WebSocketService from '../../../src/service/websocket-service';
import seedDatabase from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';

const FUTURE = '2999-01-01T00:00:00.000Z';
const PAST = '2000-01-01T00:00:00.000Z';
const TIMEFRAME_START = '2999-01-02T00:00:00.000Z';
const TIMEFRAME_END = '2999-01-03T00:00:00.000Z';

interface MessageRequestInput {
  level: string;
  titleEn: string;
  textEn: string;
  titleNl?: string | null;
  textNl?: string | null;
  showUntil: string;
  maintenance?: boolean;
  timeframeStart?: string | null;
  timeframeEnd?: string | null;
}

interface MessageResponse {
  id: number;
  createdAt: string;
  updatedAt: string;
  version: number;
  level: string;
  titleEn: string;
  textEn: string;
  titleNl?: string;
  textNl?: string;
  showUntil: string;
  maintenance: boolean;
  timeframeStart?: string;
  timeframeEnd?: string;
}

interface PublicMessageResponse {
  id: number;
  level: string;
  titleEn: string;
  textEn: string;
  titleNl?: string;
  textNl?: string;
  timeframeStart?: string;
  timeframeEnd?: string;
  maintenance: boolean;
}

interface AuditFieldChange {
  before: unknown;
  after: unknown;
}

function validPayload(overrides: Partial<MessageRequestInput> = {}): MessageRequestInput {
  return {
    level: 'information',
    titleEn: 'Scheduled maintenance',
    textEn: 'The service is unavailable tonight.',
    showUntil: FUTURE,
    ...overrides,
  };
}

function without(payload: MessageRequestInput, key: keyof MessageRequestInput): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...payload };
  delete copy[key];
  return copy;
}

function invalidCases(): Array<{ name: string; field: string; payload: Record<string, unknown> }> {
  const base = validPayload();
  return [
    { name: 'a missing level', field: 'level', payload: without(base, 'level') },
    { name: 'an invalid level', field: 'level', payload: { ...base, level: 'critical' } },
    { name: 'a missing EN title', field: 'titleEn', payload: without(base, 'titleEn') },
    { name: 'a null EN title', field: 'titleEn', payload: { ...base, titleEn: null } },
    { name: 'a blank EN title', field: 'titleEn', payload: { ...base, titleEn: '   ' } },
    { name: 'an EN title over 120 characters', field: 'titleEn', payload: { ...base, titleEn: 'a'.repeat(121) } },
    { name: 'a missing EN text', field: 'textEn', payload: without(base, 'textEn') },
    { name: 'a null EN text', field: 'textEn', payload: { ...base, textEn: null } },
    { name: 'a blank EN text', field: 'textEn', payload: { ...base, textEn: '   ' } },
    { name: 'an EN text over 2000 characters', field: 'textEn', payload: { ...base, textEn: 'a'.repeat(2001) } },
    { name: 'an NL title over 120 characters', field: 'titleNl', payload: { ...base, titleNl: 'a'.repeat(121) } },
    { name: 'an NL text over 2000 characters', field: 'textNl', payload: { ...base, textNl: 'a'.repeat(2001) } },
    { name: 'a missing showUntil', field: 'showUntil', payload: without(base, 'showUntil') },
    { name: 'an invalid showUntil', field: 'showUntil', payload: { ...base, showUntil: 'not-a-date' } },
    { name: 'a showUntil in the past', field: 'showUntil', payload: { ...base, showUntil: PAST } },
    { name: 'a string maintenance flag', field: 'maintenance', payload: { ...base, maintenance: 'true' } },
    { name: 'a numeric maintenance flag', field: 'maintenance', payload: { ...base, maintenance: 1 } },
    { name: 'only a timeframe start', field: 'timeframeStart', payload: { ...base, timeframeStart: TIMEFRAME_START } },
    { name: 'only a timeframe end', field: 'timeframeEnd', payload: { ...base, timeframeEnd: TIMEFRAME_END } },
    {
      name: 'a timeframe end equal to its start',
      field: 'timeframeEnd',
      payload: { ...base, timeframeStart: TIMEFRAME_START, timeframeEnd: TIMEFRAME_START },
    },
    {
      name: 'a timeframe end before its start',
      field: 'timeframeEnd',
      payload: { ...base, timeframeStart: TIMEFRAME_END, timeframeEnd: TIMEFRAME_START },
    },
    {
      name: 'an invalid timeframe end',
      field: 'timeframeEnd',
      payload: { ...base, timeframeStart: TIMEFRAME_START, timeframeEnd: 'not-a-date' },
    },
  ];
}

async function saveMessage(overrides: Partial<ServiceMessage> = {}): Promise<ServiceMessage> {
  return ServiceMessage.save(Object.assign(new ServiceMessage(), {
    level: ServiceMessageLevel.Information,
    titleEn: 'Saved title',
    textEn: 'Saved text',
    titleNl: null,
    textNl: null,
    showUntil: new Date(FUTURE),
    maintenance: false,
    timeframeStart: null,
    timeframeEnd: null,
    ...overrides,
  }));
}

function normalizedAuditValue(value: unknown): unknown {
  if (value instanceof Date) return value.toISOString();
  return value;
}

function expectAuditSnapshot(
  changes: Record<string, unknown> | null, expected: Record<string, unknown>,
): void {
  expect(changes).to.not.be.null;
  const actual = changes as Record<string, unknown>;
  for (const [field, value] of Object.entries(expected)) {
    expect(actual, field).to.have.property(field);
    expect(normalizedAuditValue(actual[field]), field).to.deep.equal(normalizedAuditValue(value));
  }
}

function expectAuditChange(
  changes: Record<string, unknown> | null, field: string, before: unknown, after: unknown,
): void {
  expect(changes).to.not.be.null;
  const actual = changes as Record<string, AuditFieldChange>;
  expect(actual, field).to.have.property(field);
  expect(normalizedAuditValue(actual[field].before), `${field}.before`)
    .to.deep.equal(normalizedAuditValue(before));
  expect(normalizedAuditValue(actual[field].after), `${field}.after`)
    .to.deep.equal(normalizedAuditValue(after));
}

describe('ServiceMessageController', (): void => {
  let ctx: DefaultContext & {
    admin: User;
    member: User;
    bacPmUser: User;
    adminToken: string;
    memberToken: string;
    bacPmToken: string;
    bacPmRole: Role;
  };

  const stubs: sinon.SinonStub[] = [];

  beforeAll(async () => {
    const c = await defaultContext();
    await truncateAllTables(c.connection);

    const database = await seedDatabase();
    await ensureProductionRoles();

    const admin = await User.save({
      firstName: 'Service',
      lastName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    } as User);
    const member = await User.save({
      firstName: 'Service',
      lastName: 'Member',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User);
    const bacPmUser = await User.save({
      firstName: 'Service',
      lastName: 'Treasurer',
      type: UserType.MEMBER,
      active: true,
      tosRequired: true,
    } as User);
    const bacPmRole = database.roles.find((role) => role.name === 'BAC PM') as Role;
    expect(bacPmRole, 'seeded BAC PM role').to.not.be.undefined;
    await AssignedRole.save({ userId: bacPmUser.id, roleId: bacPmRole.id } as AssignedRole);

    const adminToken = await signTokenFor(admin, c.tokenHandler, 'nonce service admin');
    const memberToken = await signTokenFor(member, c.tokenHandler, 'nonce service member');
    const bacPmToken = await c.tokenHandler.signToken({
      user: bacPmUser,
      roles: ['BAC PM'],
      acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
    }, 'nonce service bac pm');

    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    c.app.use(express.json());
    // The root controller is public and mounted before the token middleware, as in src/index.ts.
    c.app.use('/v1', new RootController({
      specification: c.specification,
      roleManager: c.roleManager,
    }).getRouter());
    c.app.use(new TokenMiddleware({
      tokenHandler: c.tokenHandler,
      refreshFactor: 0.5,
    }).getMiddleware());
    c.app.use('/v1/service-messages', new ServiceMessageController({
      specification: c.specification,
      roleManager: c.roleManager,
    }).getRouter());
    c.app.use('/v1/audit-logs', new AuditController({
      specification: c.specification,
      roleManager: c.roleManager,
    }).getRouter());
    c.app.use('/v1/server-settings', new ServerSettingsController({
      specification: c.specification,
      roleManager: c.roleManager,
    }).getRouter());

    ctx = {
      ...c,
      admin,
      member,
      bacPmUser,
      adminToken,
      memberToken,
      bacPmToken,
      bacPmRole,
    };
  });

  afterAll(async () => {
    try {
      await ServerSettingsStore.getInstance().setSetting('maintenanceMode', false);
    } finally {
      await finishTestDB(ctx.connection);
    }
  });

  beforeEach(async () => {
    await ServiceMessage.clear();
    await AuditLogEntry.clear();
  });

  afterEach(async () => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
    await ServerSettingsStore.getInstance().setSetting('maintenanceMode', false);
  });

  describe('permissions', () => {
    it('should reject unauthenticated requests with 401 on every authenticated route', async () => {
      const message = await saveMessage();
      const responses = [
        await request(ctx.app).get('/v1/service-messages'),
        await request(ctx.app).post('/v1/service-messages').send(validPayload()),
        await request(ctx.app).put(`/v1/service-messages/${message.id}`).send(validPayload()),
        await request(ctx.app).delete(`/v1/service-messages/${message.id}`),
      ];

      responses.forEach((res) => {
        expect(res.status).to.equal(401);
        expect(res.body.code).to.equal('MISSING_TOKEN');
      });
    });

    it('should reject a member with 403 on every authenticated route', async () => {
      const message = await saveMessage();
      const responses = [
        await request(ctx.app).get('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.memberToken}`),
        await request(ctx.app).post('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.memberToken}`)
          .send(validPayload()),
        await request(ctx.app).put(`/v1/service-messages/${message.id}`)
          .set('Authorization', `Bearer ${ctx.memberToken}`)
          .send(validPayload()),
        await request(ctx.app).delete(`/v1/service-messages/${message.id}`)
          .set('Authorization', `Bearer ${ctx.memberToken}`),
      ];

      responses.forEach((res) => {
        expect(res.status).to.equal(403);
        expect(res.body.code).to.equal('INSUFFICIENT_PERMISSIONS');
      });
    });

    it('should let a Super admin create, list, update and delete service messages', async () => {
      const create = await request(ctx.app).post('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(validPayload());
      expect(create.status).to.equal(201);
      const id = (create.body as MessageResponse).id;

      const list = await request(ctx.app).get('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(list.status).to.equal(200);
      expect((list.body.records as MessageResponse[]).map((message) => message.id)).to.include(id);

      const update = await request(ctx.app).put(`/v1/service-messages/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(validPayload({ titleEn: 'Updated by admin' }));
      expect(update.status).to.equal(200);
      expect((update.body as MessageResponse).titleEn).to.equal('Updated by admin');

      const remove = await request(ctx.app).delete(`/v1/service-messages/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(remove.status).to.equal(204);
    });

    it('should let the seeded BAC PM role create, list, update and delete service messages', async () => {
      const create = await request(ctx.app).post('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.bacPmToken}`)
        .send(validPayload());
      expect(create.status).to.equal(201);
      const id = (create.body as MessageResponse).id;

      const list = await request(ctx.app).get('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.bacPmToken}`);
      expect(list.status).to.equal(200);
      expect((list.body.records as MessageResponse[]).map((message) => message.id)).to.include(id);

      const update = await request(ctx.app).put(`/v1/service-messages/${id}`)
        .set('Authorization', `Bearer ${ctx.bacPmToken}`)
        .send(validPayload({ titleEn: 'Updated by BAC PM' }));
      expect(update.status).to.equal(200);
      expect((update.body as MessageResponse).titleEn).to.equal('Updated by BAC PM');

      const remove = await request(ctx.app).delete(`/v1/service-messages/${id}`)
        .set('Authorization', `Bearer ${ctx.bacPmToken}`);
      expect(remove.status).to.equal(204);
    });

    it('should give the seeded BAC PM role no Maintenance update or override permission', async () => {
      expect(await ctx.roleManager.can(['BAC PM'], 'get', 'all', 'ServiceMessage', ['*'])).to.be.true;
      expect(await ctx.roleManager.can(['BAC PM'], 'create', 'all', 'ServiceMessage', ['*'])).to.be.true;
      expect(await ctx.roleManager.can(['BAC PM'], 'update', 'all', 'ServiceMessage', ['*'])).to.be.true;
      expect(await ctx.roleManager.can(['BAC PM'], 'delete', 'all', 'ServiceMessage', ['*'])).to.be.true;
      expect(await ctx.roleManager.can(['BAC PM'], 'update', 'all', 'Maintenance', ['*'])).to.be.false;
      expect(await ctx.roleManager.can(['BAC PM'], 'override', 'all', 'Maintenance', ['*'])).to.be.false;

      const emit = sinon.stub(WebSocketService, 'emitMaintenanceMode').returns(undefined);
      stubs.push(emit);
      const res = await request(ctx.app).put('/v1/server-settings/maintenance-mode')
        .set('Authorization', `Bearer ${ctx.bacPmToken}`)
        .send({ enabled: true });

      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('INSUFFICIENT_PERMISSIONS');
      expect(emit.called).to.be.false;
      expect(await ServerSettingsStore.getInstance().getSettingFromDatabase('maintenanceMode')).to.be.false;
    });
  });

  describe('validation', () => {
    invalidCases().forEach((testCase) => {
      it(`should reject ${testCase.name} on create and update with 400 VALIDATION_ERROR`, async () => {
        const beforeCount = await ServiceMessage.count();
        const beforeAudit = await AuditLogEntry.count();
        const create = await request(ctx.app).post('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(testCase.payload);

        expect(create.status, `POST with ${testCase.name}`).to.equal(400);
        expect(create.body.code).to.equal('VALIDATION_ERROR');
        expect(create.body.valid).to.be.false;
        expect(create.body.message).to.be.a('string').and.not.be.empty;
        expect(create.body.message).to.include(testCase.field);
        expect(await ServiceMessage.count()).to.equal(beforeCount);
        expect(await AuditLogEntry.count()).to.equal(beforeAudit);

        const existing = await saveMessage({ titleEn: 'Keep title' });
        const update = await request(ctx.app).put(`/v1/service-messages/${existing.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(testCase.payload);

        expect(update.status, `PUT with ${testCase.name}`).to.equal(400);
        expect(update.body.code).to.equal('VALIDATION_ERROR');
        expect(update.body.valid).to.be.false;
        expect(update.body.message).to.be.a('string').and.not.be.empty;
        expect(update.body.message).to.include(testCase.field);
        expect((await ServiceMessage.findOne({ where: { id: existing.id } }))?.titleEn)
          .to.equal('Keep title');
        expect(await AuditLogEntry.count()).to.equal(beforeAudit);
      });
    });

    it('should reject unknown properties on create and update with 400 VALIDATION_ERROR', async () => {
      const payload = { ...validPayload(), unexpectedField: 'nope' };
      const create = await request(ctx.app).post('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(payload);
      expect(create.status).to.equal(400);
      expect(create.body.code).to.equal('VALIDATION_ERROR');
      expect(create.body.valid).to.be.false;

      const existing = await saveMessage();
      const update = await request(ctx.app).put(`/v1/service-messages/${existing.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(payload);
      expect(update.status).to.equal(400);
      expect(update.body.code).to.equal('VALIDATION_ERROR');
      expect(update.body.valid).to.be.false;
    });

    it('should reject showUntil equal to the current time on create and update', async () => {
      const now = new Date();
      const clock = sinon.useFakeTimers({ now, toFake: ['Date'] });
      try {
        const payload = validPayload({ showUntil: now.toISOString() });
        const create = await request(ctx.app).post('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(payload);
        expect(create.status).to.equal(400);
        expect(create.body.code).to.equal('VALIDATION_ERROR');
        expect(create.body.valid).to.be.false;

        const existing = await saveMessage();
        const update = await request(ctx.app).put(`/v1/service-messages/${existing.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(payload);
        expect(update.status).to.equal(400);
        expect(update.body.code).to.equal('VALIDATION_ERROR');
        expect(update.body.valid).to.be.false;
      } finally {
        clock.restore();
      }
    });
  });

  describe('lifecycle', () => {
    it('should create a message with default maintenance false and normalized optional fields', async () => {
      const payload = validPayload({
        level: 'warning',
        titleEn: '  Trimmed title  ',
        textEn: '  Trimmed text  ',
        titleNl: '   ',
        textNl: '',
        timeframeStart: '   ',
        timeframeEnd: '',
      });

      const res = await request(ctx.app).post('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(payload);

      expect(res.status).to.equal(201);
      expect(ctx.specification.validateModel('ServiceMessageResponse', res.body, false, true).valid)
        .to.be.true;

      const body = res.body as MessageResponse;
      expect(body.level).to.equal('warning');
      expect(body.titleEn).to.equal('Trimmed title');
      expect(body.textEn).to.equal('Trimmed text');
      expect(body.maintenance).to.be.false;
      expect(body.createdAt).to.be.a('string');
      expect(body.updatedAt).to.be.a('string');
      expect(body.version).to.be.a('number');
      expect(new Date(body.showUntil).getTime()).to.equal(new Date(payload.showUntil).getTime());
      expect(body).to.not.have.any.keys('titleNl', 'textNl', 'timeframeStart', 'timeframeEnd');

      const stored = await ServiceMessage.findOne({ where: { id: body.id } });
      expect(stored).to.not.be.null;
      expect(stored.titleNl).to.be.null;
      expect(stored.textNl).to.be.null;
      expect(stored.timeframeStart).to.be.null;
      expect(stored.timeframeEnd).to.be.null;
    });

    it('should return every provided field and keep the trimmed length limits', async () => {
      const titleEn = 'a'.repeat(120);
      const textEn = 'b'.repeat(2000);
      const titleNl = 'c'.repeat(120);
      const textNl = 'd'.repeat(2000);
      const payload = validPayload({
        level: 'danger',
        titleEn: `  ${titleEn}  `,
        textEn: `  ${textEn}  `,
        titleNl: `  ${titleNl}  `,
        textNl: `  ${textNl}  `,
        showUntil: '2999-02-03T04:05:06.000Z',
        maintenance: true,
        timeframeStart: TIMEFRAME_START,
        timeframeEnd: TIMEFRAME_END,
      });

      const res = await request(ctx.app).post('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(payload);

      expect(res.status).to.equal(201);
      const body = res.body as MessageResponse;
      expect(body.level).to.equal('danger');
      expect(body.titleEn).to.equal(titleEn);
      expect(body.textEn).to.equal(textEn);
      expect(body.titleNl).to.equal(titleNl);
      expect(body.textNl).to.equal(textNl);
      expect(body.maintenance).to.be.true;
      expect(body.showUntil).to.equal(payload.showUntil);
      expect(body.timeframeStart).to.equal(TIMEFRAME_START);
      expect(body.timeframeEnd).to.equal(TIMEFRAME_END);
    });

    it('should list active and expired messages paginated and ordered by createdAt then id descending', async () => {
      const first = await saveMessage({ titleEn: 'First', showUntil: new Date(FUTURE) });
      const second = await saveMessage({ titleEn: 'Second', showUntil: new Date(FUTURE) });
      const expired = await saveMessage({ titleEn: 'Expired', showUntil: new Date(PAST) });

      const res = await request(ctx.app).get('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('PaginatedServiceMessageResponse', res.body, false, true).valid)
        .to.be.true;
      const records = res.body.records as MessageResponse[];
      expect(res.body._pagination.count).to.equal(3);
      expect(records.map((message) => message.id)).to.have.members([first.id, second.id, expired.id]);

      const expectedOrder = [...records]
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || b.id - a.id)
        .map((message) => message.id);
      expect(records.map((message) => message.id)).to.deep.equal(expectedOrder);

      const page = await request(ctx.app).get('/v1/service-messages?take=1&skip=1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(page.status).to.equal(200);
      expect(page.body._pagination).to.include({ take: 1, skip: 1, count: 3 });
      expect((page.body.records as MessageResponse[]).map((message) => message.id))
        .to.deep.equal([expectedOrder[1]]);

      const badFilter = await request(ctx.app).get('/v1/service-messages?take=-1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badFilter.status).to.equal(400);
      expect(badFilter.body.code).to.equal('INVALID_FILTER');
    });

    it('should replace all editable fields on PUT, clearing omitted optional fields and maintenance', async () => {
      const message = await saveMessage({
        level: ServiceMessageLevel.Danger,
        titleEn: 'Before',
        textEn: 'Before text',
        titleNl: 'Voor',
        textNl: 'Voor tekst',
        showUntil: new Date('2999-03-01T00:00:00.000Z'),
        maintenance: true,
        timeframeStart: new Date(TIMEFRAME_START),
        timeframeEnd: new Date(TIMEFRAME_END),
      });

      const replacement = validPayload({
        level: 'information',
        titleEn: '  After  ',
        textEn: '  After text  ',
        showUntil: '2999-04-01T00:00:00.000Z',
      });
      const res = await request(ctx.app).put(`/v1/service-messages/${message.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(replacement);

      expect(res.status).to.equal(200);
      const body = res.body as MessageResponse;
      expect(body.id).to.equal(message.id);
      expect(body.level).to.equal('information');
      expect(body.titleEn).to.equal('After');
      expect(body.textEn).to.equal('After text');
      expect(body.maintenance).to.be.false;
      expect(new Date(body.showUntil).getTime()).to.equal(new Date(replacement.showUntil).getTime());
      expect(body).to.not.have.any.keys('titleNl', 'textNl', 'timeframeStart', 'timeframeEnd');

      const stored = await ServiceMessage.findOne({ where: { id: message.id } });
      expect(stored).to.not.be.null;
      expect(stored.titleNl).to.be.null;
      expect(stored.textNl).to.be.null;
      expect(stored.maintenance).to.be.false;
      expect(stored.timeframeStart).to.be.null;
      expect(stored.timeframeEnd).to.be.null;
    });

    it('should set optional fields again on a later PUT', async () => {
      const message = await saveMessage();
      const replacement = validPayload({
        titleNl: '  Nederlandse titel  ',
        textNl: '  Nederlandse tekst  ',
        maintenance: true,
        timeframeStart: TIMEFRAME_START,
        timeframeEnd: TIMEFRAME_END,
      });
      const res = await request(ctx.app).put(`/v1/service-messages/${message.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(replacement);

      expect(res.status).to.equal(200);
      const body = res.body as MessageResponse;
      expect(body.titleNl).to.equal('Nederlandse titel');
      expect(body.textNl).to.equal('Nederlandse tekst');
      expect(body.maintenance).to.be.true;
      expect(body.timeframeStart).to.equal(TIMEFRAME_START);
      expect(body.timeframeEnd).to.equal(TIMEFRAME_END);
    });

    it('should delete a message immediately from the list and the public endpoint', async () => {
      const message = await saveMessage({ titleEn: 'Delete me' });
      const beforePublic = await request(ctx.app).get('/v1/public/service-messages');
      expect(beforePublic.status).to.equal(200);
      expect((beforePublic.body as PublicMessageResponse[]).map((item) => item.id))
        .to.include(message.id);

      const res = await request(ctx.app).delete(`/v1/service-messages/${message.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
      expect(await ServiceMessage.findOne({ where: { id: message.id } })).to.be.null;

      const list = await request(ctx.app).get('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(list.status).to.equal(200);
      expect((list.body.records as MessageResponse[]).map((item) => item.id)).to.not.include(message.id);

      const publicRes = await request(ctx.app).get('/v1/public/service-messages');
      expect(publicRes.status).to.equal(200);
      expect((publicRes.body as PublicMessageResponse[]).map((item) => item.id))
        .to.not.include(message.id);
    });

    it('should return 404 SERVICE_MESSAGE_NOT_FOUND for a missing message on PUT and DELETE', async () => {
      const update = await request(ctx.app).put('/v1/service-messages/999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(validPayload());
      expect(update.status).to.equal(404);
      expect(update.body).to.deep.equal({
        code: 'SERVICE_MESSAGE_NOT_FOUND',
        message: 'Service message not found.',
      });

      const remove = await request(ctx.app).delete('/v1/service-messages/999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(remove.status).to.equal(404);
      expect(remove.body).to.deep.equal({
        code: 'SERVICE_MESSAGE_NOT_FOUND',
        message: 'Service message not found.',
      });
    });
  });

  describe('GET /v1/public/service-messages', () => {
    it('should return active messages without authentication and hide internal fields', async () => {
      const full = await saveMessage({
        level: ServiceMessageLevel.Danger,
        titleEn: 'Full active',
        textEn: 'Body EN',
        titleNl: 'Volledig',
        textNl: 'Tekst NL',
        showUntil: new Date('2999-05-01T00:00:00.000Z'),
        maintenance: true,
        timeframeStart: new Date(TIMEFRAME_START),
        timeframeEnd: new Date(TIMEFRAME_END),
      });
      const minimal = await saveMessage({
        titleEn: 'Minimal active',
        textEn: 'Minimal body',
        showUntil: new Date('2999-06-01T00:00:00.000Z'),
        maintenance: false,
      });
      const expired = await saveMessage({
        titleEn: 'Expired',
        showUntil: new Date(PAST),
      });

      const res = await request(ctx.app).get('/v1/public/service-messages');
      expect(res.status).to.equal(200);
      const body = res.body as PublicMessageResponse[];
      expect(body.map((message) => message.id)).to.deep.equal([minimal.id, full.id]);
      expect(body.map((message) => message.id)).to.not.include(expired.id);

      const stored = await ServiceMessage.find();
      const expectedOrder = stored
        .filter((message) => message.id === full.id || message.id === minimal.id)
        .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id - a.id)
        .map((message) => message.id);
      expect(body.map((message) => message.id)).to.deep.equal(expectedOrder);
      body.forEach((message) => {
        expect(ctx.specification.validateModel('PublicServiceMessageResponse', message, false, true).valid)
          .to.be.true;
        expect(message).to.not.have.any.keys('showUntil', 'createdAt', 'updatedAt', 'version');
      });

      const fullResponse = body.find((message) => message.id === full.id) as PublicMessageResponse;
      expect(fullResponse).to.have.all.keys(
        'id', 'level', 'titleEn', 'textEn', 'titleNl', 'textNl',
        'timeframeStart', 'timeframeEnd', 'maintenance',
      );
      expect(fullResponse.level).to.equal('danger');
      expect(fullResponse.titleNl).to.equal('Volledig');
      expect(fullResponse.textNl).to.equal('Tekst NL');
      expect(fullResponse.timeframeStart).to.equal(TIMEFRAME_START);
      expect(fullResponse.timeframeEnd).to.equal(TIMEFRAME_END);
      expect(fullResponse.maintenance).to.be.true;

      const minimalResponse = body.find((message) => message.id === minimal.id) as PublicMessageResponse;
      expect(minimalResponse).to.have.all.keys('id', 'level', 'titleEn', 'textEn', 'maintenance');
      expect(minimalResponse.maintenance).to.be.false;
    });

    it('should exclude a message whose showUntil is exactly now or in the past', async () => {
      const now = new Date();
      const clock = sinon.useFakeTimers({ now, toFake: ['Date'] });
      try {
        const active = await saveMessage({
          titleEn: 'Future',
          showUntil: new Date(now.getTime() + 60000),
        });
        const boundary = await saveMessage({
          titleEn: 'Boundary',
          showUntil: now,
        });
        const expired = await saveMessage({
          titleEn: 'Past',
          showUntil: new Date(now.getTime() - 60000),
        });

        const res = await request(ctx.app).get('/v1/public/service-messages');
        expect(res.status).to.equal(200);
        const ids = (res.body as PublicMessageResponse[]).map((message) => message.id);
        expect(ids).to.deep.equal([active.id]);
        expect(ids).to.not.include(boundary.id);
        expect(ids).to.not.include(expired.id);
      } finally {
        clock.restore();
      }
    });
  });

  describe('maintenance mode', () => {
    it('should keep every service message route and the public route available during maintenance for BAC PM', async () => {
      const store = ServerSettingsStore.getInstance();
      const previous = await store.getSettingFromDatabase('maintenanceMode');
      await store.setSetting('maintenanceMode', true);
      try {
        const create = await request(ctx.app).post('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.bacPmToken}`)
          .send(validPayload({ maintenance: true }));
        expect(create.status).to.equal(201);
        const id = (create.body as MessageResponse).id;

        const list = await request(ctx.app).get('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.bacPmToken}`);
        expect(list.status).to.equal(200);
        expect((list.body.records as MessageResponse[]).map((message) => message.id)).to.include(id);

        const publicRes = await request(ctx.app).get('/v1/public/service-messages');
        expect(publicRes.status).to.equal(200);
        expect((publicRes.body as PublicMessageResponse[]).map((message) => message.id))
          .to.include(id);

        const update = await request(ctx.app).put(`/v1/service-messages/${id}`)
          .set('Authorization', `Bearer ${ctx.bacPmToken}`)
          .send(validPayload({ titleEn: 'Updated during maintenance' }));
        expect(update.status).to.equal(200);

        const remove = await request(ctx.app).delete(`/v1/service-messages/${id}`)
          .set('Authorization', `Bearer ${ctx.bacPmToken}`);
        expect(remove.status).to.equal(204);
      } finally {
        await store.setSetting('maintenanceMode', previous);
      }
    });

    it('should never enable maintenance or emit a maintenance event while maintenance is off', async () => {
      const store = ServerSettingsStore.getInstance();
      const previous = await store.getSettingFromDatabase('maintenanceMode');
      expect(previous).to.be.false;
      const emit = sinon.stub(WebSocketService, 'emitMaintenanceMode').returns(undefined);
      stubs.push(emit);
      try {
        const create = await request(ctx.app).post('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(validPayload({ maintenance: true }));
        expect(create.status).to.equal(201);
        const id = (create.body as MessageResponse).id;
        expect(await store.getSettingFromDatabase('maintenanceMode')).to.be.false;

        const update = await request(ctx.app).put(`/v1/service-messages/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(validPayload({ titleEn: 'Still informational', maintenance: false }));
        expect(update.status).to.equal(200);
        expect(await store.getSettingFromDatabase('maintenanceMode')).to.be.false;

        const remove = await request(ctx.app).delete(`/v1/service-messages/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(remove.status).to.equal(204);
        expect(await store.getSettingFromDatabase('maintenanceMode')).to.be.false;
        expect(emit.called).to.be.false;
      } finally {
        await store.setSetting('maintenanceMode', previous);
      }
    });

    it('should keep maintenance enabled and emit nothing while updating or deleting a message', async () => {
      const store = ServerSettingsStore.getInstance();
      const previous = await store.getSettingFromDatabase('maintenanceMode');
      await store.setSetting('maintenanceMode', true);
      const emit = sinon.stub(WebSocketService, 'emitMaintenanceMode').returns(undefined);
      stubs.push(emit);
      try {
        const create = await request(ctx.app).post('/v1/service-messages')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(validPayload({ maintenance: true }));
        expect(create.status).to.equal(201);
        const id = (create.body as MessageResponse).id;
        expect(await store.getSettingFromDatabase('maintenanceMode')).to.be.true;

        const update = await request(ctx.app).put(`/v1/service-messages/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(validPayload({ titleEn: 'Still in maintenance', maintenance: false }));
        expect(update.status).to.equal(200);
        expect(await store.getSettingFromDatabase('maintenanceMode')).to.be.true;

        const remove = await request(ctx.app).delete(`/v1/service-messages/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(remove.status).to.equal(204);
        expect(await store.getSettingFromDatabase('maintenanceMode')).to.be.true;
        expect(emit.called).to.be.false;
      } finally {
        await store.setSetting('maintenanceMode', previous);
      }
    });
  });

  describe('audit log', () => {
    it('should record the full fields of a created message', async () => {
      const payload = validPayload({
        level: 'danger',
        titleEn: '  Audit title  ',
        textEn: '  Audit text  ',
        titleNl: '  Audit titel  ',
        textNl: '  Audit tekst  ',
        showUntil: '2999-02-03T04:05:06.000Z',
        maintenance: true,
        timeframeStart: TIMEFRAME_START,
        timeframeEnd: TIMEFRAME_END,
      });

      const res = await request(ctx.app).post('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(payload);
      expect(res.status).to.equal(201);
      const id = (res.body as MessageResponse).id;

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.SERVICE_MESSAGE_CREATE,
          entityType: AuditEntityType.SERVICE_MESSAGE,
          entityId: String(id),
        },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor?.id).to.equal(ctx.admin.id);
      expectAuditSnapshot(entry.changes, {
        level: 'danger',
        titleEn: 'Audit title',
        textEn: 'Audit text',
        titleNl: 'Audit titel',
        textNl: 'Audit tekst',
        showUntil: '2999-02-03T04:05:06.000Z',
        maintenance: true,
        timeframeStart: TIMEFRAME_START,
        timeframeEnd: TIMEFRAME_END,
      });
    });

    it('should record changed fields before and after on update', async () => {
      const message = await saveMessage({
        level: ServiceMessageLevel.Information,
        titleEn: 'Old title',
        textEn: 'Old text',
        titleNl: 'Oud',
        textNl: 'Oude tekst',
        showUntil: new Date('2999-05-01T00:00:00.000Z'),
        maintenance: false,
        timeframeStart: new Date(TIMEFRAME_START),
        timeframeEnd: new Date(TIMEFRAME_END),
      });

      const payload = validPayload({
        level: 'danger',
        titleEn: 'New title',
        textEn: 'New text',
        titleNl: 'Nieuw',
        textNl: 'Nieuwe tekst',
        showUntil: '2999-06-01T00:00:00.000Z',
        maintenance: true,
        timeframeStart: '2999-07-01T00:00:00.000Z',
        timeframeEnd: '2999-07-02T00:00:00.000Z',
      });
      const res = await request(ctx.app).put(`/v1/service-messages/${message.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(payload);
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.SERVICE_MESSAGE_UPDATE,
          entityType: AuditEntityType.SERVICE_MESSAGE,
          entityId: String(message.id),
        },
      });
      expect(entry).to.not.be.null;
      expectAuditChange(entry.changes, 'level', 'information', 'danger');
      expectAuditChange(entry.changes, 'titleEn', 'Old title', 'New title');
      expectAuditChange(entry.changes, 'textEn', 'Old text', 'New text');
      expectAuditChange(entry.changes, 'titleNl', 'Oud', 'Nieuw');
      expectAuditChange(entry.changes, 'textNl', 'Oude tekst', 'Nieuwe tekst');
      expectAuditChange(
        entry.changes, 'showUntil', '2999-05-01T00:00:00.000Z', '2999-06-01T00:00:00.000Z',
      );
      expectAuditChange(entry.changes, 'maintenance', false, true);
      expectAuditChange(entry.changes, 'timeframeStart', TIMEFRAME_START, '2999-07-01T00:00:00.000Z');
      expectAuditChange(entry.changes, 'timeframeEnd', TIMEFRAME_END, '2999-07-02T00:00:00.000Z');
    });

    it('should not write an audit log entry when no field changed', async () => {
      const message = await saveMessage({
        level: ServiceMessageLevel.Warning,
        titleEn: 'Unchanged title',
        textEn: 'Unchanged text',
        maintenance: true,
      });
      await AuditLogEntry.clear();

      const payload: MessageRequestInput = {
        level: message.level,
        titleEn: message.titleEn,
        textEn: message.textEn,
        titleNl: message.titleNl,
        textNl: message.textNl,
        showUntil: message.showUntil.toISOString(),
        maintenance: message.maintenance,
        timeframeStart: message.timeframeStart ? message.timeframeStart.toISOString() : null,
        timeframeEnd: message.timeframeEnd ? message.timeframeEnd.toISOString() : null,
      };
      const res = await request(ctx.app).put(`/v1/service-messages/${message.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(payload);
      expect(res.status).to.equal(200);

      const entries = await AuditLogEntry.find({
        where: {
          action: AuditAction.SERVICE_MESSAGE_UPDATE,
          entityType: AuditEntityType.SERVICE_MESSAGE,
          entityId: String(message.id),
        },
      });
      expect(entries).to.have.length(0);
    });

    it('should record a snapshot of a deleted message', async () => {
      const message = await saveMessage({
        level: ServiceMessageLevel.Danger,
        titleEn: 'Deleted title',
        textEn: 'Deleted text',
        titleNl: 'Verwijderd',
        textNl: 'Verwijderde tekst',
        showUntil: new Date('2999-08-01T00:00:00.000Z'),
        maintenance: true,
        timeframeStart: new Date(TIMEFRAME_START),
        timeframeEnd: new Date(TIMEFRAME_END),
      });

      const res = await request(ctx.app).delete(`/v1/service-messages/${message.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.SERVICE_MESSAGE_DELETE,
          entityType: AuditEntityType.SERVICE_MESSAGE,
          entityId: String(message.id),
        },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor?.id).to.equal(ctx.admin.id);
      expectAuditSnapshot(entry.changes, {
        level: 'danger',
        titleEn: 'Deleted title',
        textEn: 'Deleted text',
        titleNl: 'Verwijderd',
        textNl: 'Verwijderde tekst',
        showUntil: '2999-08-01T00:00:00.000Z',
        maintenance: true,
        timeframeStart: TIMEFRAME_START,
        timeframeEnd: TIMEFRAME_END,
      });
    });

    it('should filter audit logs on the ServiceMessage entity type and service_message actions', async () => {
      const create = await request(ctx.app).post('/v1/service-messages')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(validPayload());
      expect(create.status).to.equal(201);
      const id = (create.body as MessageResponse).id;

      const update = await request(ctx.app).put(`/v1/service-messages/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(validPayload({ titleEn: 'Filtered update' }));
      expect(update.status).to.equal(200);

      const remove = await request(ctx.app).delete(`/v1/service-messages/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(remove.status).to.equal(204);

      const byEntity = await request(ctx.app).get('/v1/audit-logs?entityType=ServiceMessage')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(byEntity.status).to.equal(200);
      expect(ctx.specification.validateModel('PaginatedAuditLogEntryResponse', byEntity.body, false, true).valid)
        .to.be.true;
      expect(byEntity.body.records.map((record: { action: string }) => record.action))
        .to.deep.equal([
          AuditAction.SERVICE_MESSAGE_DELETE,
          AuditAction.SERVICE_MESSAGE_UPDATE,
          AuditAction.SERVICE_MESSAGE_CREATE,
        ]);
      byEntity.body.records.forEach((record: { entityType: string }) => {
        expect(record.entityType).to.equal(AuditEntityType.SERVICE_MESSAGE);
      });

      const byAction = await request(ctx.app)
        .get('/v1/audit-logs?entityType=ServiceMessage&action=service_message.create')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(byAction.status).to.equal(200);
      expect(byAction.body.records).to.have.length(1);
      expect(byAction.body.records[0].action).to.equal(AuditAction.SERVICE_MESSAGE_CREATE);
      expect(byAction.body.records[0].entityId).to.equal(String(id));

      const actionOnly = await request(ctx.app)
        .get('/v1/audit-logs?action=service_message.update')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(actionOnly.status).to.equal(200);
      expect(actionOnly.body.records.map((record: { action: string }) => record.action))
        .to.deep.equal([AuditAction.SERVICE_MESSAGE_UPDATE]);
    });
  });
});
