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
import express from 'express';
import { DefaultContext, defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { ADMIN_USER, ensureProductionRoles, signTokenFor, UserFactory } from '../../helpers/user-factory';
import User from '../../../src/entity/user/user';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import AuditController from '../../../src/controller/audit-controller';
import AuditService from '../../../src/service/audit-service';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import AuditLogEntry, { AuditAction, AuditEntityType, SystemActor } from '../../../src/entity/audit/audit-log-entry';
import { AuditLogEntryResponse } from '../../../src/controller/response/audit-log-response';

describe('AuditController', () => {
  let ctx: DefaultContext & {
    admin: User;
    localUser: User;
    adminToken: string;
    token: string;
  };

  beforeAll(async () => {
    const c = { ...(await defaultContext()) };
    await truncateAllTables(c.connection);

    const admin = await (await UserFactory(await ADMIN_USER())).get();
    const localUser = await (await UserFactory()).get();

    await ensureProductionRoles();

    const adminToken = await signTokenFor(admin, c.tokenHandler, 'nonce admin');
    const token = await signTokenFor(localUser, c.tokenHandler);

    // As in src/index.ts, because this parser changes shape above 20 repeated values.
    c.app.set('query parser', 'extended');
    c.app.use(express.json());
    c.app.use(new TokenMiddleware({ tokenHandler: c.tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    c.app.use('/audit-logs', new AuditController({
      specification: c.specification, roleManager: c.roleManager,
    }).getRouter());

    ctx = { ...c, admin, localUser, adminToken, token };
  });

  beforeEach(async () => {
    await new AuditService().log(ctx.admin, {
      action: AuditAction.INVOICE_CREATE,
      entityType: AuditEntityType.INVOICE,
      entityId: 1,
    });
    await new AuditService().log(ctx.localUser, {
      action: AuditAction.INVOICE_DELETE,
      entityType: AuditEntityType.INVOICE,
      entityId: 1,
      changes: { state: 'DELETED' },
    });
    await new AuditService().log(ctx.admin, {
      action: AuditAction.PRODUCT_DELETE,
      entityType: AuditEntityType.PRODUCT,
      entityId: 2,
    });
  });

  afterEach(async () => {
    await AuditLogEntry.createQueryBuilder().delete().execute();
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  // The enum values are repeated in the JSDoc of the response and the endpoint,
  // which is what puts them in the Swagger spec and therefore in the generated
  // client. These guard against that copy drifting from the enum it mirrors.
  describe('specification', () => {
    function schemaOf(model: string): { properties: Record<string, { enum?: string[] }> } {
      return (ctx.specification as unknown as {
        components: { schemas: Record<string, { properties: Record<string, { enum?: string[] }> }> },
      }).components.schemas[model];
    }

    it('should offer every action as an enum value', () => {
      const { properties } = schemaOf('AuditLogEntryResponse');
      expect(properties.action.enum).to.have.members(Object.values(AuditAction));
    });

    it('should offer every entity type as an enum value', () => {
      const { properties } = schemaOf('AuditLogEntryResponse');
      expect(properties.entityType.enum).to.have.members(Object.values(AuditEntityType));
    });

    it('should offer every system actor as an enum value', () => {
      const { properties } = schemaOf('AuditLogEntryResponse');
      expect(properties.systemActor.enum).to.have.members(Object.values(SystemActor));
    });

    it('should offer every action and entity type on ExportedAuditLogEntryResponse', () => {
      const { properties } = schemaOf('ExportedAuditLogEntryResponse');
      expect(properties.action.enum).to.have.members(Object.values(AuditAction));
      expect(properties.entityType.enum).to.have.members(Object.values(AuditEntityType));
    });

    it('should offer the same values as query parameters', () => {
      const parameters = (ctx.specification as unknown as {
        paths: Record<string, { get: {
          parameters: { name: string, schema?: { enum?: string[], items?: { enum?: string[] } } }[],
        } }>,
      }).paths['/audit-logs'].get.parameters;
      const schemaOfParameter = (name: string) => parameters.find((p) => p.name === name)?.schema;

      expect(schemaOfParameter('action')?.items?.enum).to.have.members(Object.values(AuditAction));
      expect(schemaOfParameter('entityType')?.items?.enum).to.have.members(Object.values(AuditEntityType));
      expect(schemaOfParameter('systemActor')?.enum).to.have.members(Object.values(SystemActor));
    });
  });

  describe('GET /audit-logs', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/audit-logs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const validator = ctx.specification.validateModel(
        'PaginatedAuditLogEntryResponse',
        res.body,
        false,
        true,
      );
      expect(validator.valid).to.be.true;
    });

    it('should return an HTTP 200 and all entries if admin', async () => {
      const res = await request(ctx.app)
        .get('/audit-logs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body._pagination.count).to.equal(3);

      const entries = res.body.records as AuditLogEntryResponse[];
      expect(entries.map((e) => e.action)).to.deep.equal([
        AuditAction.PRODUCT_DELETE,
        AuditAction.INVOICE_DELETE,
        AuditAction.INVOICE_CREATE,
      ]);
      expect(entries[1].actor.id).to.equal(ctx.localUser.id);
      expect(entries[1].actorName).to.equal(`${ctx.localUser.firstName} ${ctx.localUser.lastName}`);
      expect(entries[1].changes).to.deep.equal({ state: 'DELETED' });
    });

    it('should name the system actor of an automated change', async () => {
      await new AuditService().log(SystemActor.STRIPE, {
        action: AuditAction.STRIPE_DEPOSIT_SETTLE,
        entityType: AuditEntityType.STRIPE_DEPOSIT,
        entityId: 1,
      });

      const res = await request(ctx.app)
        .get('/audit-logs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const [entry, byUser] = res.body.records as AuditLogEntryResponse[];
      expect(entry.actor).to.be.undefined;
      expect(entry.actorName).to.equal('Stripe');
      expect(entry.systemActor).to.equal(SystemActor.STRIPE);
      expect(byUser.systemActor).to.be.undefined;
      expect(ctx.specification.validateModel('PaginatedAuditLogEntryResponse', res.body, false, true).valid).to.be.true;
    });

    describe('point of sale actors', () => {
      async function createPointOfSale(name: string) {
        const { pointOfSale } = await new PointOfSaleService().createPointOfSale({
          name, useAuthentication: false, ownerId: ctx.admin.id, containers: [], cashierRoleIds: [],
        }, ctx.admin);
        return pointOfSale;
      }

      async function logAs(actor: User | SystemActor) {
        await new AuditService().log(actor, {
          action: AuditAction.TERMINAL_PAYMENT_CREATE,
          entityType: AuditEntityType.TERMINAL_PAYMENT,
          entityId: 1,
        });
      }

      async function getEntries(): Promise<AuditLogEntryResponse[]> {
        const res = await request(ctx.app)
          .get('/audit-logs?entityType=TerminalPayment')
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(ctx.specification.validateModel('PaginatedAuditLogEntryResponse', res.body, false, true).valid).to.be.true;
        return res.body.records;
      }

      it('should tell apart the entries of two points of sale, and only name those', async () => {
        const bar = await createPointOfSale('Bar');
        const stand = await createPointOfSale('Stand');
        for (const actor of [bar.user, stand.user, ctx.localUser, SystemActor.STRIPE, bar.user]) {
          await logAs(actor);
        }

        const entries = await getEntries();
        expect(entries.map((e) => e.pointOfSale && { id: e.pointOfSale.id, name: e.pointOfSale.name })).to.deep.equal([
          { id: bar.id, name: 'Bar' },
          undefined,
          undefined,
          { id: stand.id, name: 'Stand' },
          { id: bar.id, name: 'Bar' },
        ]);
        expect(entries[2]).to.not.have.property('pointOfSale');
        expect(entries[0].actor).to.not.have.property('pos');
      });

      it('should still name a deleted point of sale', async () => {
        const pointOfSale = await createPointOfSale('Closed bar');
        await logAs(pointOfSale.user);
        await new PointOfSaleService().deletePointOfSale(pointOfSale.id, ctx.admin);

        const [entry] = await getEntries();
        expect(entry.pointOfSale.id).to.equal(pointOfSale.id);
        expect(entry.pointOfSale.name).to.equal('Closed bar');
      });

      it('should show the current name after a rename and keep the recorded actor name', async () => {
        const pointOfSale = await createPointOfSale('Old name');
        await logAs(pointOfSale.user);
        const [before] = await getEntries();
        await new PointOfSaleService().updatePointOfSale({
          id: pointOfSale.id, revision: 1, name: 'New name', useAuthentication: false, containers: [], cashierRoleIds: [],
        }, ctx.admin);

        const entries = await getEntries();
        expect(entries).to.have.length(1);
        expect(entries[0].pointOfSale.name).to.equal('New name');
        expect(entries[0].actorName).to.equal(before.actorName);
      });
    });

    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/audit-logs')
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });

    it('should filter on the mutated object', async () => {
      const res = await request(ctx.app)
        .get('/audit-logs?entityType=Invoice&entityId=1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body._pagination.count).to.equal(2);
      const entries = res.body.records as AuditLogEntryResponse[];
      expect(entries.every((e) => e.entityType === AuditEntityType.INVOICE)).to.be.true;
    });

    it('should filter on the actor', async () => {
      const res = await request(ctx.app)
        .get(`/audit-logs?actorId=${ctx.localUser.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body._pagination.count).to.equal(1);
    });

    describe('system actor filters', () => {
      // Next to the three entries by users: two by the system and one by a user that was removed.
      beforeEach(async () => {
        for (const systemActor of [SystemActor.STRIPE, SystemActor.LDAP_SYNC]) {
          await new AuditService().log(systemActor, {
            action: AuditAction.USER_UPDATE, entityType: AuditEntityType.USER, entityId: 1,
          });
        }
        const removed = await new AuditService().log(ctx.admin, {
          action: AuditAction.BANNER_DELETE, entityType: AuditEntityType.BANNER, entityId: 1,
        });
        await AuditLogEntry.update(removed.id, { actor: null });
      });

      it.each([
        { query: 'systemActor=STRIPE', expected: ['STRIPE'] },
        { query: 'systemActor=USER_EXPIRY', expected: [] },
        { query: 'automated=true', expected: ['LDAP_SYNC', 'STRIPE'] },
        { query: 'automated=false', expected: [undefined, undefined, undefined, undefined] },
        { query: 'automated=true&systemActor=STRIPE', expected: ['STRIPE'] },
        { query: 'automated=false&systemActor=STRIPE', expected: [] },
        { query: 'automated=false&entityType=Banner', expected: [undefined] },
        { query: 'automated=true&entityType=Invoice', expected: [] },
      ])('should filter on $query', async ({ query, expected }) => {
        const res = await request(ctx.app)
          .get(`/audit-logs?${query}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect((res.body.records as AuditLogEntryResponse[]).map((e) => e.systemActor)).to.deep.equal(expected);
        expect(res.body._pagination.count).to.equal(expected.length);
      });

      it('should count and page only the matching entries', async () => {
        const res = await request(ctx.app)
          .get('/audit-logs?automated=false&take=1&skip=1')
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(res.body._pagination).to.deep.equal({ take: 1, skip: 1, count: 4 });
        expect((res.body.records as AuditLogEntryResponse[]).map((e) => e.action))
          .to.deep.equal([AuditAction.PRODUCT_DELETE]);
      });
    });

    it('should filter on the action', async () => {
      const res = await request(ctx.app)
        .get('/audit-logs?action=invoice.delete')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body._pagination.count).to.equal(1);
    });

    describe('repeated filters', () => {
      it.each([
        { query: 'action=invoice.create&action=product.delete', expected: ['product.delete', 'invoice.create'] },
        { query: 'entityType=Invoice&entityType=Product', expected: ['product.delete', 'invoice.delete', 'invoice.create'] },
        { query: 'entityType=Product&entityType=Banner', expected: ['product.delete'] },
        { query: 'entityType=Invoice&action=invoice.create&action=product.delete', expected: ['invoice.create'] },
        { query: 'entityType=Invoice&entityType=Invoice&entityId=1', expected: ['invoice.delete', 'invoice.create'] },
      ])('should match any of the values of $query', async ({ query, expected }) => {
        const res = await request(ctx.app)
          .get(`/audit-logs?${query}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect((res.body.records as AuditLogEntryResponse[]).map((e) => e.action)).to.deep.equal(expected);
        expect(res.body._pagination.count).to.equal(expected.length);
      });

      it('should accept every action but one', async () => {
        const query = Object.values(AuditAction)
          .filter((action) => action !== AuditAction.PRODUCT_DELETE)
          .map((action) => `action=${action}`).join('&');
        const res = await request(ctx.app)
          .get(`/audit-logs?${query}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(res.body._pagination.count).to.equal(2);
      });
    });

    it('should adhere to pagination', async () => {
      const res = await request(ctx.app)
        .get('/audit-logs?take=2&skip=1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body._pagination).to.deep.equal({ take: 2, skip: 1, count: 3 });
      expect(res.body.records).to.be.length(2);
    });

    it('should filter on a uuid entity id', async () => {
      const uuid = '6f1c1e2a-9a4b-4c1d-8f0e-3b2a1c0d9e8f';
      await new AuditService().log(ctx.admin, {
        action: AuditAction.PAYMENT_REQUEST_CANCEL,
        entityType: AuditEntityType.PAYMENT_REQUEST,
        entityId: uuid,
      });

      const res = await request(ctx.app)
        .get(`/audit-logs?entityType=PaymentRequest&entityId=${uuid}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body._pagination.count).to.equal(1);
      expect((res.body.records as AuditLogEntryResponse[])[0].entityId).to.equal(uuid);
    });

    describe('date filters', () => {
      // Moves the invoice.create entry back in time, so the date filters have
      // something to tell apart from the two entries recorded just now.
      // createdAt is a CreateDateColumn, which TypeORM leaves out of updates, hence raw SQL.
      beforeEach(async () => {
        await ctx.connection.query(
          'UPDATE audit_log_entry SET createdAt = ? WHERE action = ?',
          ['2020-01-01 00:00:00.000', AuditAction.INVOICE_CREATE],
        );
      });

      it('should only return entries on or after fromDate', async () => {
        const res = await request(ctx.app)
          .get('/audit-logs?fromDate=2021-01-01T00:00:00.000Z')
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        const actions = (res.body.records as AuditLogEntryResponse[]).map((e) => e.action);
        expect(actions).to.have.members([AuditAction.PRODUCT_DELETE, AuditAction.INVOICE_DELETE]);
      });

      it('should only return entries before tillDate', async () => {
        const res = await request(ctx.app)
          .get('/audit-logs?tillDate=2021-01-01T00:00:00.000Z')
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        const actions = (res.body.records as AuditLogEntryResponse[]).map((e) => e.action);
        expect(actions).to.deep.equal([AuditAction.INVOICE_CREATE]);
      });

      it('should combine fromDate and tillDate', async () => {
        const res = await request(ctx.app)
          .get('/audit-logs?fromDate=2019-01-01T00:00:00.000Z&tillDate=2021-01-01T00:00:00.000Z')
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(res.body._pagination.count).to.equal(1);

        const empty = await request(ctx.app)
          .get('/audit-logs?fromDate=2021-01-01T00:00:00.000Z&tillDate=2021-06-01T00:00:00.000Z')
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(empty.status).to.equal(200);
        expect(empty.body._pagination.count).to.equal(0);
      });
    });

    it('should return an HTTP 400 if pagination is invalid', async () => {
      const res = await request(ctx.app)
        .get('/audit-logs?take=invalid')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
      expect(res.body.message).to.be.a('string');
    });

    [
      ['actorId is not a number', 'actorId=abc'],
      ['systemActor is unknown', 'systemActor=GREMLIN'],
      ['systemActor is empty', 'systemActor='],
      ['systemActor is given twice', 'systemActor=STRIPE&systemActor=LDAP_SYNC'],
      ['automated is not a boolean', 'automated=nope'],
      ['automated is empty', 'automated='],
      ['action is unknown', 'action=invoice.explode'],
      ['one of several actions is unknown', 'action=invoice.create&action=invoice.explode'],
      ['action is empty', 'action='],
      ['entityType is unknown', 'entityType=Unicorn'],
      ['one of several entityTypes is unknown', 'entityType=Invoice&entityType=Unicorn'],
      ['entityId has no entityType', 'entityId=1'],
      ['entityId has several entityTypes', 'entityType=Invoice&entityType=Product&entityId=1'],
      ['entityId is given twice', 'entityType=Invoice&entityId=1&entityId=2'],
      ['entityId is empty', 'entityType=Invoice&entityId='],
      ['entityId is too long', `entityType=Invoice&entityId=${'x'.repeat(65)}`],
      ['fromDate is not a date', 'fromDate=yesterday-ish'],
      ['tillDate is not a date', 'tillDate=tomorrow-ish'],
    ].forEach(([reason, query]) => {
      it(`should return an HTTP 400 if ${reason}`, async () => {
        const res = await request(ctx.app)
          .get(`/audit-logs?${query}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
        expect(res.body.message).to.be.a('string');
      });
    });
  });
});
