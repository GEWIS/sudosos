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

import { DataSource, IsNull } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import VatGroupController from '../../../src/controller/vat-group-controller';
import User, { UserType } from '../../../src/entity/user/user';
import VatGroup from '../../../src/entity/vat-group';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import { UpdateVatGroupRequest, VatGroupRequest } from '../../../src/controller/request/vat-group-request';
import Database from '../../../src/database/database';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import {
  ProductSeeder,
  UserSeeder,
  VatGroupSeeder,
} from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import ProductRevision from '../../../src/entity/product/product-revision';
import ProductService from '../../../src/service/product-service';
import VatGroupService from '../../../src/service/vat-group-service';
import { InvalidVatGroupError, VatGroupNotDeletableError } from '../../../src/errors';

describe('VatGroupController', () => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: VatGroupController,
    user: User,
    token: string,
    vatGroups: VatGroup[],
    validVatGroupReq: VatGroupRequest,
    validUpdateVatGroupReq: UpdateVatGroupRequest,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const user = await User.save({
      id: 1,
      firstName: 'Admin',
      type: UserType.LOCAL_ADMIN,
      active: true,
      tosRequired: true,
    } as User);

    const users = await new UserSeeder().seed();
    const vatGroups = await new VatGroupSeeder().seed();
    await new ProductSeeder().seed(users, undefined, vatGroups, 100);
    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();

    const validUpdateVatGroupReq: UpdateVatGroupRequest = {
      name: 'CustomVATGroup',
      deleted: false,
      hidden: false,
    };
    const validVatGroupReq: VatGroupRequest = {
      ...validUpdateVatGroupReq,
      percentage: 39,
    };

    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const token = await signTokenFor(user, tokenHandler, 'nonce admin');

    const controller = new VatGroupController({ specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/vat-groups', controller.getRouter());

    ctx = {
      connection,
      app,
      specification,
      controller,
      user,
      token,
      vatGroups,
      validVatGroupReq,
      validUpdateVatGroupReq,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  const invalidNames = [
    { name: '   ', reason: 'blank' },
    { name: 'a'.repeat(256), reason: 'over 255 characters' },
    { name: null, reason: 'null' },
  ];
  const longestName = 'a'.repeat(255);

  describe('GET /vat-groups', () => {
    it('should return an HTTP 200 and all VAT groups', async () => {
      const res = await request(ctx.app)
        .get('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(200);

      const validation1 = ctx.specification.validateModel('PaginatedVatGroupResponse', res.body, false, true);
      expect(validation1.valid).to.be.true;

      const vatGroups = res.body.records as VatGroup[];
      const pagination = res.body._pagination as PaginationResult;

      expect(vatGroups.length).to.equal(ctx.vatGroups.length);
      vatGroups.forEach((vatGroup) => {
        const validation2 = ctx.specification.validateModel('VatGroup', vatGroup, false, true);
        expect(validation2.valid).to.be.true;
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(ctx.vatGroups.length);
    });
    it('should adhere to pagination', async () => {
      const take = 3;
      const skip = 2;
      const res = await request(ctx.app)
        .get('/vat-groups')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(200);

      const vatGroups = res.body.records as VatGroup[];
      const pagination = res.body._pagination as PaginationResult;

      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(ctx.vatGroups.length);
      expect(vatGroups.length).to.be.at.most(take);
    });
    it('should filter on VAT group name', async () => {
      const { name } = ctx.vatGroups[0];
      const actualNrOfGroups = ctx.vatGroups.filter((g) => g.name === name).length;

      const res = await request(ctx.app)
        .get('/vat-groups')
        .query({ name })
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(200);

      const vatGroups = res.body.records as VatGroup[];

      expect(vatGroups.length).to.equal(actualNrOfGroups);
      vatGroups.forEach((g) => {
        expect(g.name).to.equal(name);
      });
    });
    it('should filter on VAT group percentage', async () => {
      const { percentage } = ctx.vatGroups[1];
      const actualNrOfGroups = ctx.vatGroups.filter((g) => g.percentage === percentage).length;

      const res = await request(ctx.app)
        .get('/vat-groups')
        .query({ percentage })
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(200);

      const vatGroups = res.body.records as VatGroup[];

      expect(vatGroups.length).to.equal(actualNrOfGroups);
      vatGroups.forEach((g) => {
        expect(g.percentage).to.equal(percentage);
      });
    });
    it('should filter on VAT group deleted', async () => {
      const deleted = true;
      const actualNrOfGroups = ctx.vatGroups.filter((g) => g.deleted === deleted).length;

      const res = await request(ctx.app)
        .get('/vat-groups')
        .query({ deleted })
        .set('Authorization', `Bearer ${ctx.token}`);

      const vatGroups = res.body.records as VatGroup[];

      expect(vatGroups.length).to.equal(actualNrOfGroups);
      vatGroups.forEach((g) => {
        expect(g.deleted).to.equal(deleted);
      });
    });
    it('should filter on VAT group hidden', async () => {
      for (const hidden of [true, false]) {
        const expected = ctx.vatGroups.filter((g) => g.hidden === hidden).length;
        expect(expected).to.be.greaterThan(0);

        const res = await request(ctx.app)
          .get('/vat-groups')
          .query({ hidden, take: 100 })
          .set('Authorization', `Bearer ${ctx.token}`);

        expect(res.status).to.equal(200);
        const vatGroups = res.body.records as VatGroup[];
        expect(vatGroups.length).to.equal(expected);
        vatGroups.forEach((g) => {
          expect(g.hidden).to.equal(hidden);
        });
      }
    });
  });

  describe('POST /vat-groups', () => {
    it('should store the given VAT group in the database and return an HTTP 201 and the VAT group', async () => {
      const count = await VatGroup.count();
      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validVatGroupReq);

      expect(res.status).to.equal(201);
      expect(await VatGroup.count()).to.equal(count + 1);

      const validation = ctx.specification.validateModel('VatGroup', res.body, false, true);
      expect(validation.valid).to.be.true;
    });
    it('should record the calling user as the actor of the audit entry', async () => {
      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validVatGroupReq);

      expect(res.status).to.equal(201);
      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.VAT_GROUP_CREATE,
          entityType: AuditEntityType.VAT_GROUP,
          entityId: String(res.body.id),
        },
      });
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.user.id);
    });
    it('should return an HTTP 400 if VAT group has negative percentage', async () => {
      const invalidVatGroupReq = {
        ...ctx.validVatGroupReq,
        percentage: -39,
      };

      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(invalidVatGroupReq);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_VAT_GROUP',
        message: 'Invalid VAT group.',
      });
    });
    it('should return an HTTP 400 if VAT group has empty name', async () => {
      const invalidVatGroupReq = {
        ...ctx.validVatGroupReq,
        name: '',
      };

      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(invalidVatGroupReq);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_VAT_GROUP',
        message: 'Invalid VAT group.',
      });
    });
    it.each(invalidNames)('should return an HTTP 400 if the name is $reason', async ({ name }) => {
      const count = await VatGroup.count();
      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ ...ctx.validVatGroupReq, name });

      expect(res.status).to.equal(400);
      expect(await VatGroup.count()).to.equal(count);
    });
    it('should return an HTTP 400 if the percentage is above 100', async () => {
      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ ...ctx.validVatGroupReq, percentage: 100.01 });

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_VAT_GROUP');
    });
    it.each([0, 100])('should accept a percentage of %i', async (percentage) => {
      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ ...ctx.validVatGroupReq, percentage });

      expect(res.status).to.equal(201);
      expect(res.body.percentage).to.equal(percentage);
    });
    it('should store the trimmed name and the hidden flag', async () => {
      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ ...ctx.validVatGroupReq, name: `  ${longestName} `, hidden: true });

      expect(res.status).to.equal(201);
      const stored = await VatGroup.findOneByOrFail({ id: res.body.id });
      expect(stored.name).to.equal(longestName);
      expect(stored.hidden).to.be.true;
    });
    it('should return an HTTP 400 if property missing', async () => {
      const invalidVatGroupReq: VatGroupRequest = {
        ...ctx.validVatGroupReq,
        name: undefined,
      };

      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(invalidVatGroupReq);

      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 400 if already soft deleted', async () => {
      const invalidVatGroupReq: VatGroupRequest = {
        ...ctx.validVatGroupReq,
        deleted: true,
      };

      const res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(invalidVatGroupReq);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'CANNOT_CREATE_DELETED',
        message: 'Don\'t already soft delete a new VAT group, that\'s stupid.',
      });
    });
  });

  describe('GET /vat-groups/{id}', () => {
    it('should return an HTTP 200 and the VAT group with the given ID', async () => {
      const { id } = ctx.vatGroups[0];

      const res = await request(ctx.app)
        .get(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(200);

      const validation = ctx.specification.validateModel('VatGroup', res.body, false, true);
      expect(validation.valid).to.be.true;
    });
    it('should return an HTTP 404 if VAT group does not exist', async () => {
      const id = ctx.vatGroups[0].id + 1000;

      const res = await request(ctx.app)
        .get(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'VAT_GROUP_NOT_FOUND',
        message: 'VAT group not found.',
      });
    });
  });

  describe('PUT /vat-groups/{id}', () => {
    it('should update and return an HTTP 200 with the VAT group with the given id', async () => {
      const { id } = ctx.vatGroups[1];

      const res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validUpdateVatGroupReq);

      expect(res.status).to.equal(200);

      const vatGroup = res.body as VatGroup;
      expect(vatGroup.name).to.equal(ctx.validUpdateVatGroupReq.name);
      expect(vatGroup.deleted).to.equal(ctx.validUpdateVatGroupReq.deleted);
    });
    it('should return HTTP 200 and soft delete VAT group if it has no products', async () => {
      let res = await request(ctx.app)
        .post('/vat-groups')
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validVatGroupReq);

      expect(res.status).to.equal(201);

      let vatGroup = res.body as VatGroup;
      expect(vatGroup.deleted).to.be.false;
      const { id } = vatGroup;

      res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({
          ...ctx.validUpdateVatGroupReq,
          deleted: true,
        } as UpdateVatGroupRequest);

      expect(res.status).to.equal(200);

      vatGroup = res.body as VatGroup;
      expect(vatGroup.deleted).to.equal(true);
    });
    it.each([{ name: '', reason: 'empty' }, ...invalidNames])('should return HTTP 400 if the name is $reason', async ({ name }) => {
      const { id } = ctx.vatGroups[1];
      const before = await VatGroup.findOneByOrFail({ id });

      const res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ ...ctx.validUpdateVatGroupReq, name });

      expect(res.status).to.equal(400);
      expect((await VatGroup.findOneByOrFail({ id })).name).to.equal(before.name);
    });
    it('should store the trimmed name', async () => {
      const { id } = ctx.vatGroups[1];
      const res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ ...ctx.validUpdateVatGroupReq, name: `  ${longestName} ` });

      expect(res.status).to.equal(200);
      expect((await VatGroup.findOneByOrFail({ id })).name).to.equal(longestName);
    });
    it('should return HTTP 400 VALIDATION_ERROR if a required field is missing', async () => {
      const { id } = ctx.vatGroups[1];
      const { hidden, ...body } = ctx.validUpdateVatGroupReq;

      const res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(body);

      expect(hidden).to.not.be.undefined;
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('VALIDATION_ERROR');
    });
    it('should return HTTP 400 if changing percentage', async () => {
      const { id } = ctx.vatGroups[0];

      const res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ percentage: 21 });

      expect(res.status).to.equal(400);
    });
    it('should return HTTP 409 if soft deleting when VAT group has products', async () => {
      const id = 1;

      const res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({
          ...ctx.validUpdateVatGroupReq,
          deleted: true,
        } as UpdateVatGroupRequest);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'VAT_GROUP_IN_USE',
        message: 'Cannot set "deleted" to true, because the VAT group is still used by one or more products.',
      });
    });
    describe('the high VAT group', () => {
      let highVatGroup: VatGroup;
      const put = (body: Partial<UpdateVatGroupRequest>) => request(ctx.app)
        .put(`/vat-groups/${highVatGroup.id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send({ ...ctx.validUpdateVatGroupReq, ...body });

      beforeEach(async () => {
        highVatGroup = await VatGroup.save({ name: 'Write-offs', percentage: 21 } as VatGroup);
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', highVatGroup.id);
      });

      afterEach(async () => {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', -1);
      });

      it('should return HTTP 409 when deleting it, and change nothing', async () => {
        const res = await put({ name: 'Renamed', deleted: true });

        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('VAT_GROUP_CONFIGURED');
        const stored = await VatGroup.findOneByOrFail({ id: highVatGroup.id });
        expect(stored.deleted).to.be.false;
        expect(stored.name).to.equal('Write-offs');
        expect(await AuditLogEntry.countBy({
          action: AuditAction.VAT_GROUP_UPDATE, entityId: String(highVatGroup.id),
        })).to.equal(0);
      });

      it('should still rename and hide it', async () => {
        const res = await put({ name: 'Renamed', hidden: true });

        expect(res.status).to.equal(200);
        expect(res.body).to.include({ name: 'Renamed', hidden: true, deleted: false });
      });

      it('should delete it once another group is configured', async () => {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', ctx.vatGroups[0].id);

        const res = await put({ deleted: true });

        expect(res.status).to.equal(200);
        expect(res.body.deleted).to.be.true;
      });
    });

    // Only MariaDB (the coverage-mariadb CI job) interleaves these; SQLite runs them one by one.
    it.each(['created', 'moved'])('should never leave a product %s at the same moment with a deleted VAT group', async (how) => {
      const sample = await ProductRevision.findOneOrFail({
        where: { product: { deletedAt: IsNull() } },
        relations: { product: { owner: true }, category: true, vat: true },
      });
      const fields = {
        name: 'Race', alcoholPercentage: 0, category: sample.category.id, priceInclVat: sample.priceInclVat.toObject(),
      };
      const products = new ProductService();
      const create = (vat: number) => products.createProduct({ ...fields, vat, ownerId: sample.product.owner.id }, ctx.user);
      const move = (id: number, vat: number) => products.updateProduct({ ...fields, vat, id }, ctx.user);
      const deleteGroup = (id: number) => new VatGroupService()
        .updateVatGroup(id, { name: 'Raced', deleted: true, hidden: false }, ctx.user);
      const { id: otherVat } = await VatGroup.save({ name: 'Other', percentage: 9 } as VatGroup);

      for (let round = 0; round < 6; round += 1) {
        const { id: vat } = await VatGroup.save({ name: 'Raced', percentage: 9 } as VatGroup);
        const moved = how === 'moved' ? await create(otherVat) : undefined;

        // Alternate who goes first.
        const deleteFirst = round % 2 === 1 ? deleteGroup(vat) : undefined;
        const [used, deleted] = await Promise.allSettled([
          moved ? move(moved.productId, vat) : create(vat),
          deleteFirst ?? deleteGroup(vat),
        ]);

        const inUse = await ProductRevision.countBy({ vat: { id: vat } });
        const group = await VatGroup.findOneByOrFail({ id: vat });
        if (used.status === 'fulfilled') {
          expect((deleted as PromiseRejectedResult).reason).to.be.instanceOf(VatGroupNotDeletableError);
          expect({ inUse, deleted: group.deleted }).to.deep.equal({ inUse: 1, deleted: false });
        } else {
          expect(used.reason).to.be.instanceOf(InvalidVatGroupError);
          expect(deleted.status).to.equal('fulfilled');
          expect({ inUse, deleted: group.deleted }).to.deep.equal({ inUse: 0, deleted: true });
        }
      }
    });
    it('should return HTTP 404 if VAT group does not exist with given id', async () => {
      const id = ctx.vatGroups[0].id + 1000;

      const res = await request(ctx.app)
        .put(`/vat-groups/${id}`)
        .set('Authorization', `Bearer ${ctx.token}`)
        .send(ctx.validUpdateVatGroupReq);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'VAT_GROUP_NOT_FOUND',
        message: 'VAT group not found.',
      });
    });
  });
});
