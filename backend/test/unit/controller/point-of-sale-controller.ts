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

import { DataSource, In, IsNull, Not } from 'typeorm';
import { expect } from 'chai';
import { request } from '../../helpers/request';
import sinon from 'sinon';

import PointOfSaleController from '../../../src/controller/point-of-sale-controller';
import TransactionController from '../../../src/controller/transaction-controller';
import User, { TermsOfServiceStatus, UserType } from '../../../src/entity/user/user';
import TokenMiddleware, { RequestWithToken } from '../../../src/middleware/token-middleware';
import ServerSetting from '../../../src/entity/server-setting';
import OrganSetting from '../../../src/entity/organ-setting';
import OrganSettingsStore from '../../../src/organ-settings/organ-settings-store';
import PointOfSale from '../../../src/entity/point-of-sale/point-of-sale';
import {
  PointOfSaleAssociateUsersResponse,
  PointOfSaleResponse,
  PointOfSaleWithContainersResponse,
} from '../../../src/controller/response/point-of-sale-response';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { ContainerResponse, ContainerWithProductsResponse } from '../../../src/controller/response/container-response';
import { ProductResponse } from '../../../src/controller/response/product-response';
import {
  CreatePointOfSaleParams,
  CreatePointOfSaleRequest,
  UpdatePointOfSaleRequest,
} from '../../../src/controller/request/point-of-sale-request';
import {
  CONTAINER_NOT_PUBLIC,
  INVALID_CONTAINER_ID,
  INVALID_CUSTOM_ROLE_ID,
  INVALID_ORGAN_ID,
  INVALID_ROLE_ID,
  INVALID_THEME_KEY,
} from '../../../src/controller/request/validators/validation-errors';
import { finishTestDB } from '../../helpers/test-helpers';
import { UpdateContainerRequest } from '../../../src/controller/request/container-request';
import ContainerController from '../../../src/controller/container-controller';
import PointOfSaleRevision from '../../../src/entity/point-of-sale/point-of-sale-revision';
import Container from '../../../src/entity/container/container';
import ContainerRevision from '../../../src/entity/container/container-revision';
import ProductRevision from '../../../src/entity/product/product-revision';
import Product from '../../../src/entity/product/product';
import express, { Express } from 'express';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import Database from '../../../src/database/database';
import TokenHandler from '../../../src/authentication/token-handler';
import { SwaggerSpecification } from 'swagger-model-validator';
import PointOfSaleService from '../../../src/service/point-of-sale-service';
import OrganMembership from '../../../src/entity/organ/organ-membership';
import { ContainerSeeder, PointOfSaleSeeder, UserSeeder } from '../../seed';
import Role from '../../../src/entity/rbac/role';
import AssignedRole from '../../../src/entity/rbac/assigned-role';
import RoleUserType from '../../../src/entity/rbac/role-user-type';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import MemberUser from '../../../src/entity/user/member-user';
import UserService from '../../../src/service/user-service';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';
import AuthenticationService from '../../../src/service/authentication-service';
import KeyAuthenticator from '../../../src/entity/authenticator/key-authenticator';
import Permission from '../../../src/entity/rbac/permission';
import QRService from '../../../src/service/qr-service';
import QRAuthenticator, { QRAuthenticatorStatus } from '../../../src/entity/authenticator/qr-authenticator';
import Transaction from '../../../src/entity/transactions/transaction';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import SubTransactionRow from '../../../src/entity/transactions/sub-transaction-row';
import { BaseTransactionResponse } from '../../../src/controller/response/transaction-response';

/**
 * Tests if a POS response is equal to the request.
 * @param source - The source from which the POS was created.
 * @param response - The received POS.
 */
function pointOfSaleEq(source: CreatePointOfSaleRequest, response: PointOfSaleResponse) {
  expect(source.name).to.eq(response.name);
  expect(source.ownerId).to.eq(response.owner.id);
  expect(source.useAuthentication).to.eq(response.useAuthentication);
}

function updatePointOfSaleEq(source: UpdatePointOfSaleRequest, response: PointOfSaleWithContainersResponse) {
  expect(source.name).to.eq(response.name);
  expect(source.useAuthentication).to.eq(response.useAuthentication);
  expect(source.containers).to.deep.equalInAnyOrder(response.containers.map((c) => c.id));
}

describe('PointOfSaleController', async () => {
  let ctx: {
    connection: DataSource,
    app: Express,
    specification: SwaggerSpecification,
    roleManager: RoleManager,
    tokenHandler: TokenHandler,
    controller: PointOfSaleController,
    adminUser: User,
    localUser: User,
    organUser: User,
    feut1: User,
    feut2: User,
    bestuur1: User,
    bacFeutenRole: Role,
    bestuurRole: Role,
    containers: Container[],
    deletedContainers: Container[],
    pointsOfSale: PointOfSale[],
    deletedPointsOfSale: PointOfSale[],
    pointOfSaleRevisions: PointOfSaleRevision[],
    validPOSRequest: CreatePointOfSaleRequest,
    adminToken: string,
    userToken: string,
    organMemberToken: string,
  };

  beforeAll(async () => {
    const connection = await Database.initialize();
    const app = express();
    const specification = await Swagger.initialize(app);
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });

    const userSeeder = new UserSeeder();
    const users = await userSeeder.seed();
    await userSeeder.seedMemberAuthenticators(
      users.filter((u) => u.type !== UserType.ORGAN),
      users.filter((u) => u.type === UserType.ORGAN),
    );
    const adminUser = users.filter((u => u.type === UserType.LOCAL_ADMIN))[0];
    const localUser = users.filter((u => u.type === UserType.LOCAL_USER))[0];
    const organUser = users.filter((u => u.type === UserType.ORGAN))[0];
    const feut1 = users.filter((u) => u.type === UserType.MEMBER)[0];
    const feut2 = users.filter((u) => u.type === UserType.MEMBER)[1];
    const bestuur1 = users.filter((u) => u.type === UserType.MEMBER)[2];

    const { containers, containerRevisions } = await new ContainerSeeder().seed([adminUser, organUser]);
    const { pointsOfSale, pointOfSaleRevisions } = await new PointOfSaleSeeder().seed([adminUser, organUser], containerRevisions);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    // Create cashier roles (no permissions, just role groupings for POS cashiers)
    const bacFeutenRole = await Role.save({ name: 'BAC Feuten', systemDefault: false } as Role);
    const bestuurRole = await Role.save({ name: 'Bestuur', systemDefault: false } as Role);

    await AssignedRole.save({ roleId: bacFeutenRole.id, userId: feut1.id } as AssignedRole);
    await AssignedRole.save({ roleId: bacFeutenRole.id, userId: feut2.id } as AssignedRole);
    await AssignedRole.save({ roleId: bestuurRole.id, userId: bestuur1.id } as AssignedRole);

    const validPOSRequest: CreatePointOfSaleRequest = {
      // A point of sale only gets public containers, or containers of its own owner.
      containers: containers.filter((c) => c.deletedAt == null && c.public).slice(0, 3).map((c) => c.id),
      name: 'Valid POS',
      useAuthentication: true,
      ownerId: organUser.id,
      cashierRoleIds: [bacFeutenRole.id],
    };

    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(localUser, tokenHandler);
    const organMemberToken = await signTokenFor(localUser, tokenHandler, 'nonce organ', [organUser]);

    const controller = new PointOfSaleController({ specification: specification, roleManager });
    const containerController = new ContainerController({ specification: specification, roleManager });
    const transactionController = new TransactionController({ specification: specification, roleManager });
    app.use(express.json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/points-of-sale', controller.getRouter());
    app.use('/containers', containerController.getRouter());
    app.use('/transactions', transactionController.getRouter());

    ctx = {
      connection,
      app,
      roleManager,
      controller,
      specification,
      tokenHandler,
      containers: containers.filter((c) => c.deletedAt == null),
      deletedContainers: containers.filter((c) => c.deletedAt != null),
      pointsOfSale: pointsOfSale.filter((p) => p.deletedAt == null),
      deletedPointsOfSale: pointsOfSale.filter((p) => p.deletedAt != null),
      pointOfSaleRevisions,
      validPOSRequest,
      adminToken,
      userToken,
      adminUser,
      localUser,
      organUser,
      organMemberToken,
      feut1,
      feut2,
      bestuur1,
      bacFeutenRole,
      bestuurRole,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /points-of-sale', () => {
    it('allows the global till picker only with the list-all grant', async () => {
      const tillId = ctx.pointsOfSale[0].id;
      const admin = await signTokenFor(ctx.adminUser, ctx.tokenHandler, 'operator', [], tillId);
      const res = await request(ctx.app).get('/points-of-sale').set('Authorization', `Bearer ${admin}`);
      expect(res.status).to.equal(200);
      expect(res.body.records).to.be.an('array').that.is.not.empty;

      const member = await signTokenFor(ctx.localUser, ctx.tokenHandler, 'operator', [], tillId);
      const denied = await request(ctx.app).get('/points-of-sale').set('Authorization', `Bearer ${member}`);
      expect(denied.status).to.equal(403);
    });

    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedPointOfSaleResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and all existing points of sale if admin', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);

      const pointsOfSale = res.body.records as PointOfSaleResponse[];
      const pagination = res.body._pagination as PaginationResult;

      const activePointOfSaleCount = await PointOfSale.count({
        where:
          { currentRevision: Not(IsNull()) },
      });
      expect(pointsOfSale.length).to.equal(Math.min(activePointOfSaleCount, defaultPagination()));

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(activePointOfSaleCount);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(ctx.app)
        .get('/points-of-sale')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      // The pagination count is the number of active points of sale in the database.
      const containers = res.body.records as ContainerResponse[];
      const pagination = res.body._pagination as PaginationResult;

      const activePointOfSaleCount = await PointOfSale.count({
        where: { currentRevision: Not(IsNull()) },
      });
      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(activePointOfSaleCount);
      expect(containers.length).to.be.at.most(take);
    });

    describe('filters and sorting', () => {
      const created: number[] = [];
      const list = async (query: Record<string, unknown>) => {
        const res = await request(ctx.app)
          .get('/points-of-sale')
          .query(query)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        return res.body as { records: PointOfSaleResponse[], _pagination: PaginationResult };
      };
      const idsOf = async (query: Record<string, unknown>) => (await list(query)).records.map((p) => p.id);
      const create = async (name: string, owner: User, useAuthentication: boolean, containers: number[]) => {
        const revision = await new PointOfSaleService().createPointOfSale({
          name, ownerId: owner.id, useAuthentication, containers,
        }, ctx.adminUser);
        created.push(revision.pointOfSaleId);
        return revision.pointOfSaleId;
      };
      let kiosk: number;
      let bar: number;
      let secondBar: number;

      beforeAll(async () => {
        const containers = ctx.validPOSRequest.containers;
        kiosk = await create('qzlist Kiosk', ctx.organUser, true, []);
        bar = await create('qzlist 100% Bar', ctx.organUser, false, containers.slice(0, 2));
        secondBar = await create('qzlist 100% Bar', ctx.adminUser, false, containers.slice(0, 1));
      });

      afterAll(async () => {
        for (const id of created) await new PointOfSaleService().deletePointOfSale(id, ctx.adminUser);
      });

      it('should filter on a partial name, without wildcards', async () => {
        expect(await idsOf({ name: ' qzlist ' })).to.deep.equal([bar, secondBar, kiosk]);
        expect(await idsOf({ name: 'list 100%' })).to.deep.equal([bar, secondBar]);
        expect(await idsOf({ name: 'qzlist%Bar' })).to.be.empty;
      });
      it('should filter on owner', async () => {
        expect(await idsOf({ name: 'qzlist', ownerId: ctx.organUser.id })).to.deep.equal([bar, kiosk]);
        expect(await idsOf({ ownerId: 0 })).to.be.empty;
      });
      it('should filter on authentication, also when false', async () => {
        expect(await idsOf({ name: 'qzlist', useAuthentication: true })).to.deep.equal([kiosk]);
        expect(await idsOf({ name: 'qzlist', useAuthentication: false })).to.deep.equal([bar, secondBar]);
      });
      it('should paginate the filtered points of sale', async () => {
        const page = await list({ name: 'qzlist', take: 1, skip: 1 });
        expect(page.records.map((p) => p.id)).to.deep.equal([secondBar]);
        expect(page._pagination.count).to.equal(3);
      });
      it('should return the number of containers', async () => {
        const { records } = await list({ name: 'qzlist' });
        expect(records.map((p) => p.containerCount)).to.deep.equal([2, 1, 0]);
      });
      it('should keep the order and only match the current name after an update', async () => {
        await new PointOfSaleService().updatePointOfSale({
          id: bar, name: 'qzlist 100% Bar', useAuthentication: false, containers: [],
          revision: (await PointOfSale.findOne({ where: { id: bar } })).currentRevision,
        }, ctx.adminUser);
        expect(await idsOf({ name: 'qzlist' })).to.deep.equal([bar, secondBar, kiosk]);

        await new PointOfSaleService().updatePointOfSale({
          id: kiosk, name: 'qzlist Annex', useAuthentication: true, containers: [],
          revision: (await PointOfSale.findOne({ where: { id: kiosk } })).currentRevision,
        }, ctx.adminUser);
        expect(await idsOf({ name: 'qzlist Kiosk' })).to.be.empty;
      });
      it('should return an HTTP 400 for invalid filters', async () => {
        for (const query of ['ownerId=abc', 'ownerId=1&ownerId=2', 'name=a&name=b']) {
          const res = await request(ctx.app)
            .get(`/points-of-sale?${query}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`);
          expect(res.status, query).to.equal(400);
          expect(res.body.code, query).to.equal('INVALID_FILTER');
        }
      });
    });
  });
  describe('GET /points-of-sale/:id', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PointOfSaleWithContainersResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and the point of sale with given id if admin', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect((res.body as PointOfSaleResponse).id).to.equal(1);
      expect(res.status).to.equal(200);
    });
    it('should include the dedicated point of sale user', async () => {
      const pos = await PointOfSale.findOne({
        where: { owner: { id: ctx.organUser.id } },
        relations: { user: true },
      });
      expect(pos).to.not.be.undefined;
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as PointOfSaleResponse).user.id).to.equal(pos.user.id);
    });
    it('should return an HTTP 200 and the point of sale if connected via organ', async () => {
      const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
      expect(pos).to.not.be.undefined;
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as PointOfSaleResponse).id).to.equal(pos.id);
    });
    describe('theme', () => {
      const setUseAuthentication = async (pos: PointOfSale, useAuthentication: boolean) => {
        await PointOfSaleRevision.update(
          { pointOfSale: { id: pos.id }, revision: pos.currentRevision },
          { useAuthentication },
        );
      };
      let pos: PointOfSale;
      let originalUseAuthentication: boolean;

      beforeAll(async () => {
        pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
        originalUseAuthentication = (await PointOfSaleRevision.findOne({
          where: { pointOfSale: { id: pos.id }, revision: pos.currentRevision },
        })).useAuthentication;
        await new OrganSettingsStore().setSettings(ctx.organUser.id, { theme: 'grolsch-green' }, ctx.adminUser);
      });

      afterAll(async () => {
        await setUseAuthentication(pos, originalUseAuthentication);
        await OrganSetting.clear();
      });

      it('should show the owner theme on a POS without authentication', async () => {
        await setUseAuthentication(pos, false);
        const res = await request(ctx.app)
          .get(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect((res.body as PointOfSaleResponse).theme).to.equal('grolsch-green');
      });

      it('should show the default theme on a POS with authentication', async () => {
        await setUseAuthentication(pos, true);
        const res = await request(ctx.app)
          .get(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect((res.body as PointOfSaleResponse).theme).to.be.null;
      });

      it('should include the theme in the list of points of sale', async () => {
        await setUseAuthentication(pos, false);
        const res = await request(ctx.app)
          .get('/points-of-sale')
          .query({ take: 1000 })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        const records = res.body.records as PointOfSaleResponse[];
        expect(records.find((r) => r.id === pos.id).theme).to.equal('grolsch-green');
        records.filter((r) => r.owner.id !== ctx.organUser.id)
          .forEach((r) => expect(r.theme).to.be.null);
      });
    });
    describe('opening categories', () => {
      const getPointOfSale = async () => {
        const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
        const res = await request(ctx.app)
          .get(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        return res.body as PointOfSaleWithContainersResponse;
      };

      afterEach(async () => {
        await ServerSetting.delete({ key: 'openingCategories' });
      });

      it('should be empty when they are not set', async () => {
        expect((await getPointOfSale()).openingCategories)
          .to.deep.equal({ beforeAlcoholTimeId: null, fromAlcoholTimeId: null });
      });

      it('should be the ones in the server settings', async () => {
        const openingCategories = { beforeAlcoholTimeId: 1, fromAlcoholTimeId: 2 };
        await ServerSetting.save({ key: 'openingCategories', value: openingCategories } as ServerSetting);
        expect((await getPointOfSale()).openingCategories).to.deep.equal(openingCategories);
      });
    });
    it('should return an HTTP 403 if not admin and not connected via organ', async () => {
      const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if the point of sale is soft deleted', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${ctx.deletedPointsOfSale[0].id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return an HTTP 404 if the point of sale with given id does not exist', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${(await PointOfSale.count({ withDeleted: true })) + 1}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1')
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return an HTTP 404 if the point of sale has no current revision', async () => {
      const { id, currentRevision } = ctx.pointsOfSale[0];
      await PointOfSale.update({ id }, { currentRevision: null });

      try {
        const res = await request(ctx.app)
          .get(`/points-of-sale/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'POS_NOT_FOUND',
          message: 'Point of sale not found.',
        });
      } finally {
        await PointOfSale.update({ id }, { currentRevision });
      }
    });
    it('should return an HTTP 200 if the point of sale has no containers', async () => {
      const create = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPOSRequest);
      expect(create.status).to.equal(201);
      const { id, revision } = create.body as PointOfSaleResponse;

      const update = await request(ctx.app)
        .patch(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          containers: [], name: ctx.validPOSRequest.name, useAuthentication: true, revision,
        } as UpdatePointOfSaleRequest);
      expect(update.status).to.equal(200);

      const res = await request(ctx.app)
        .get(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as PointOfSaleWithContainersResponse).containers).to.be.empty;
    });
  });
  describe('GET /points-of-sale/:id/:revision', () => {
    it('should return correct model', async () => {
      const pos = ctx.pointsOfSale[0];
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/${pos.currentRevision}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PointOfSaleWithContainersResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and the specific revision of the point of sale if admin', async () => {
      const pos = ctx.pointsOfSale[0];
      const revision = 1;
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/${revision}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      const body = res.body as PointOfSaleWithContainersResponse;
      expect(body.id).to.equal(pos.id);
      expect(body.revision).to.equal(revision);
    });
    it('should return an HTTP 200 and the specific revision if connected via organ', async () => {
      const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
      expect(pos).to.not.be.undefined;
      const revision = pos.currentRevision;
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/${revision}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);

      expect(res.status).to.equal(200);
      const body = res.body as PointOfSaleWithContainersResponse;
      expect(body.id).to.equal(pos.id);
      expect(body.revision).to.equal(revision);
    });
    it('should return different data for different revisions', async () => {
      const pos = ctx.pointsOfSale[0];
      if (pos.currentRevision < 2) {
        const updateRequest: UpdatePointOfSaleRequest = {
          name: 'Updated Name',
          containers: ctx.validPOSRequest.containers,
          useAuthentication: true,
          revision: pos.currentRevision,
        };
        await request(ctx.app)
          .patch(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(updateRequest);
      }

      const res1 = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/1`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const res2 = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/2`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res1.status).to.equal(200);
      expect(res2.status).to.equal(200);

      const body1 = res1.body as PointOfSaleWithContainersResponse;
      const body2 = res2.body as PointOfSaleWithContainersResponse;

      expect(body1.revision).to.equal(1);
      expect(body2.revision).to.equal(2);
      expect(body1.id).to.equal(body2.id);
    });
    it('should return an HTTP 403 if not admin and not connected via organ', async () => {
      const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/${pos.currentRevision}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if the point of sale is soft deleted', async () => {
      const pos = ctx.deletedPointsOfSale[0];
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/1`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return an HTTP 404 if the point of sale does not exist', async () => {
      const nonExistentId = (await PointOfSale.count({ withDeleted: true })) + 1;
      const res = await request(ctx.app)
        .get(`/points-of-sale/${nonExistentId}/1`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return an HTTP 404 if the revision does not exist', async () => {
      const pos = ctx.pointsOfSale[0];
      const nonExistentRevision = 999;
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/${nonExistentRevision}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_REVISION_NOT_FOUND',
        message: 'Point of sale revision not found.',
      });
    });
  });
  describe('GET /points-of-sale/:id/associates', () => {
    let pointOfSale: PointOfSaleWithContainersResponse;

    beforeAll(async () => {
      const revision = await new PointOfSaleService().createPointOfSale({
        ...ctx.validPOSRequest,
        ownerId: ctx.organUser.id,
      }, ctx.adminUser);
      pointOfSale = PointOfSaleService.asPointOfSaleResponse(revision) as PointOfSaleWithContainersResponse;
    });

    afterAll(async () => {
      await PointOfSaleRevision.delete({ pointOfSaleId: pointOfSale.id });
      await PointOfSale.delete({ id: pointOfSale.id });
    });

    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pointOfSale.id}/associates`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'PointOfSaleAssociateUsersResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
    });
    it('should return an HTTP 200 and all associate users if admin', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pointOfSale.id}/associates`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const pos = res.body as PointOfSaleAssociateUsersResponse;
      expect(pos.owner.id).to.equal(pointOfSale.owner.id);

      const memberships = await OrganMembership.find({
        where: { organId: pos.owner.id }, relations: { user: true },
      });
      const members = memberships.filter((membership) => membership.user.active && !membership.user.deleted);
      expect(pos.ownerMembers.length).to.be.at.least(1);
      expect(pos.ownerMembers).to.be.lengthOf(members.length);
      expect(pos.ownerMembers.map((r) => r.id)).to.deep.equalInAnyOrder(members.map((m) => m.userId));
      pos.ownerMembers.forEach((member) => {
        expect(member.index).to.be.a('number');
      });

      const indices = pos.ownerMembers.map((m) => m.index);
      expect(new Set(indices).size).to.equal(indices.length);

      expect(pos.cashiers).to.be.lengthOf(2);
      expect(pos.cashiers.map((r) => r.id)).to.deep.equalInAnyOrder([ctx.feut1.id, ctx.feut2.id]);
    });
    describe('with a deleted member and shuffled indices', () => {
      let original: OrganMembership[];
      let deletedId: number;
      let memberUserId: number;

      beforeAll(async () => {
        original = await OrganMembership.find({
          where: { organId: ctx.organUser.id }, order: { userId: 'ASC' },
        });
        expect(original.length).to.be.at.least(3);

        // The highest user id gets the lowest index, so id order and index order differ.
        await Promise.all(original.map((m, i) => OrganMembership.update(
          { userId: m.userId, organId: m.organId }, { index: original.length - 1 - i },
        )));
        deletedId = original[1].userId;
        await User.update(deletedId, { deleted: true });
        memberUserId = original[0].userId;
        await MemberUser.save({ userId: memberUserId, memberId: 987654 } as MemberUser);
      });

      afterAll(async () => {
        await MemberUser.delete({ userId: memberUserId });
        await User.update(deletedId, { deleted: false });
        await Promise.all(original.map((m) => OrganMembership.update(
          { userId: m.userId, organId: m.organId }, { index: m.index },
        )));
      });

      /**
       * Checks the complete body of the associates endpoint, so that any other personal data fails.
       */
      async function expectAssociates(token: string, { withEmail }: { withEmail: boolean }) {
        const res = await request(ctx.app)
          .get(`/points-of-sale/${pointOfSale.id}/associates`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).to.equal(200);

        const serialize = async (id: number) => {
          const user = await User.findOneOrFail({ where: { id } });
          return JSON.parse(JSON.stringify({
            id: user.id,
            firstName: user.firstName,
            lastName: user.lastName,
            nickname: user.nickname,
            type: user.type,
            email: withEmail ? user.email : undefined,
          }));
        };
        const current = await OrganMembership.find({
          where: { organId: ctx.organUser.id },
          relations: { user: true },
        });
        const members = current
          .filter((m) => m.user.active && !m.user.deleted)
          .sort((a, b) => a.index - b.index);

        expect(res.body.owner).to.deep.equal(await serialize(ctx.organUser.id));
        expect(res.body.ownerMembers).to.deep.equal(await Promise.all(
          members.map(async (m) => ({ ...await serialize(m.userId), index: m.index })),
        ));
        expect(res.body.cashiers).to.deep.equalInAnyOrder(
          await Promise.all([ctx.feut1.id, ctx.feut2.id].map(serialize)),
        );
        return res.body as PointOfSaleAssociateUsersResponse;
      }

      it('should return names and emails, sorted by index and without deleted members, if admin', async () => {
        const { owner, ownerMembers, cashiers } = await expectAssociates(ctx.adminToken, { withEmail: true });
        [owner, ...ownerMembers, ...cashiers].forEach((u) => {
          expect(u.email).to.be.a('string');
        });
      });
      it('should return emails to an organ member, who may read the email of all users', async () => {
        await expectAssociates(ctx.organMemberToken, { withEmail: true });
      });
      it('should return only names to a caller who may not read the email of all users', async () => {
        const role = await Role.save({ name: 'Till reader', systemDefault: false } as Role);
        await Permission.save({
          roleId: role.id, entity: 'PointOfSale', action: 'get', relation: 'all', attributes: ['*'],
        } as Permission);
        const token = await ctx.tokenHandler.signToken({
          user: ctx.localUser, roles: [role.name], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
        }, 'nonce till reader');
        try {
          await expectAssociates(token, { withEmail: false });
        } finally {
          await Permission.delete({ roleId: role.id });
          await Role.delete(role.id);
        }
      });
      it('should return only names to the point of sale itself', async () => {
        const posUser = await new UserService().getSingleUser(pointOfSale.user.id, { allowPos: true });
        const posToken = await signTokenFor(posUser, ctx.tokenHandler, 'nonce pos');
        await expectAssociates(posToken, { withEmail: false });
      });
    });
    it('should list a user whose type is bound to a cashier role', async () => {
      const user = await User.save(Object.assign(new User(), {
        firstName: 'Type bound cashier',
        lastName: 'Associates',
        type: UserType.INTEGRATION,
        active: true,
        tosRequired: false,
      }));
      await RoleUserType.save({ roleId: ctx.bacFeutenRole.id, userType: UserType.INTEGRATION } as RoleUserType);
      try {
        const res = await request(ctx.app)
          .get(`/points-of-sale/${pointOfSale.id}/associates`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        const pos = res.body as PointOfSaleAssociateUsersResponse;
        expect(pos.cashiers.map((r) => r.id)).to.include(user.id);
        expect(pos.cashiers.map((r) => r.id)).to.deep.equalInAnyOrder(
          [ctx.feut1.id, ctx.feut2.id, user.id],
        );
      } finally {
        await RoleUserType.delete({ roleId: ctx.bacFeutenRole.id, userType: UserType.INTEGRATION });
        await User.delete({ id: user.id });
      }
    });
    it('should return an HTTP 403 if not admin and not connected via organ', async () => {
      const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/associates`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if the point of sale is soft deleted', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${ctx.deletedPointsOfSale[0].id}/associates`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return an HTTP 404 if the point of sale with given id does not exist', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${(await PointOfSale.count({ withDeleted: true })) + 1}/associates`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
  });
  describe('GET /points-of-sale/:id/transactions', () => {
    let posRevision: PointOfSaleRevision;
    let saleForBuyerOne: Transaction;
    let saleForBuyerTwo: Transaction;
    let saleForBuyerOneAgain: Transaction;
    let deletedProduct: ProductRevision;
    let containerRevision: ContainerRevision;
    let seller: User;

    beforeAll(async () => {
      posRevision = ctx.pointOfSaleRevisions.find((p) => p.pointOfSale.deletedAt == null
        && p.containers.some((c) => c.products.some((product) => product.product.deletedAt != null)
          && c.products.some((product) => product.product.deletedAt == null)));
      expect(posRevision).to.not.be.undefined;
      containerRevision = posRevision.containers.find((c) => c.products
        .some((product) => product.product.deletedAt != null)
        && c.products.some((product) => product.product.deletedAt == null));
      expect(containerRevision).to.not.be.undefined;
      const activeProduct = containerRevision.products
        .find((product) => product.product.deletedAt == null);
      deletedProduct = containerRevision.products
        .find((product) => product.product.deletedAt != null);
      expect(activeProduct).to.not.be.undefined;
      expect(deletedProduct).to.not.be.undefined;
      seller = containerRevision.container.owner;

      const saveSale = async (
        from: User, createdBy: User, rows: { product: ProductRevision, amount: number }[],
      ): Promise<Transaction> => Transaction.save(Object.assign(new Transaction(), {
        from,
        createdBy,
        pointOfSale: posRevision,
        subTransactions: [Object.assign(new SubTransaction(), {
          to: seller,
          container: containerRevision,
          subTransactionRows: rows.map((row) => Object.assign(new SubTransactionRow(), row)),
        })],
      }));

      saleForBuyerOne = await saveSale(ctx.feut1, ctx.feut1, [
        { product: activeProduct, amount: 2 },
        { product: deletedProduct, amount: 1 },
      ]);
      saleForBuyerTwo = await saveSale(ctx.feut2, ctx.feut1, [
        { product: activeProduct, amount: 3 },
      ]);
      saleForBuyerOneAgain = await saveSale(ctx.feut1, ctx.feut2, [
        { product: activeProduct, amount: 1 },
      ]);
    });

    afterAll(async () => {
      const ids = [saleForBuyerOne, saleForBuyerTwo, saleForBuyerOneAgain]
        .filter((sale): sale is Transaction => sale !== undefined)
        .map((sale) => sale.id);
      if (ids.length > 0) await Transaction.delete({ id: In(ids) });
    });

    const fetchTransactions = (query: Record<string, string | number | boolean> = {}) => request(ctx.app)
      .get(`/points-of-sale/${posRevision.pointOfSale.id}/transactions`)
      .query({ take: 100, ...query })
      .set('Authorization', `Bearer ${ctx.adminToken}`);

    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedBaseTransactionResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and the transactions if admin', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1/transactions')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(ctx.specification.validateModel(
        'PaginatedBaseTransactionResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      expect(res.status).to.equal(200);
    });
    it('should return an HTTP 200 and the transactions if connected via organ', async () => {
      const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
      expect(pos).to.not.be.undefined;
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/transactions`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);

      expect(res.status).to.equal(200);
      const validation = ctx.specification.validateModel(
        'PaginatedBaseTransactionResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
    });
    it('should return an HTTP 403 if not admin and not connected via organ', async () => {
      const pos = await PointOfSale.findOne({ where: { owner: { id: ctx.organUser.id } } });
      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/transactions`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if the point of sale with given id does not exist', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${(await PointOfSale.count({ withDeleted: true })) + 1}/transactions`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1/transactions')
        .set('Authorization', `Bearer ${ctx.userToken}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('omits subTransactions without includeProducts and keeps the other fields unchanged with it', async () => {
      const plain = await fetchTransactions();
      const withProducts = await fetchTransactions({ includeProducts: true });
      expect(plain.status).to.equal(200);
      expect(withProducts.status).to.equal(200);

      const plainRecords = plain.body.records as BaseTransactionResponse[];
      const productRecords = withProducts.body.records as BaseTransactionResponse[];
      expect(ctx.specification.validateModel(
        'PaginatedBaseTransactionResponse',
        withProducts.body,
        false,
        true,
      ).valid).to.be.true;
      expect(plainRecords.some((record) => record.id === saleForBuyerOne.id)).to.be.true;
      plainRecords.forEach((record) => {
        expect(record).to.not.have.property('subTransactions');
      });
      productRecords.forEach((record) => {
        expect(record.subTransactions).to.be.an('array');
      });

      const unchanged = productRecords.map(({ subTransactions, ...record }) => record);
      expect(unchanged).to.deep.equal(plainRecords);
      expect(withProducts.body._pagination).to.deep.equal(plain.body._pagination);
    });
    it('returns the same products, amounts, sellers and totals as GET /transactions/:id', async () => {
      const res = await fetchTransactions({ includeProducts: true });
      expect(res.status).to.equal(200);
      const record = (res.body.records as BaseTransactionResponse[])
        .find((transaction) => transaction.id === saleForBuyerOne.id);
      expect(record).to.not.be.undefined;

      const single = await request(ctx.app)
        .get(`/transactions/${saleForBuyerOne.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(single.status).to.equal(200);

      expect(record.subTransactions).to.deep.equal(single.body.subTransactions);
      expect(record.value).to.deep.equal(single.body.totalPriceInclVat);
      const rows = record.subTransactions.flatMap((sub) => sub.subTransactionRows);
      const deletedRow = rows.find((row) => row.product.id === deletedProduct.productId
        && row.product.revision === deletedProduct.revision);
      expect(deletedRow).to.not.be.undefined;
      expect(deletedRow.amount).to.equal(1);
      expect(deletedRow.product.name).to.equal(deletedProduct.name);
      expect(record.subTransactions.every((sub) => sub.to.id === seller.id)).to.be.true;
      expect(record.subTransactions.every((sub) => sub.container.id === containerRevision.containerId)).to.be.true;
      const subIds = record.subTransactions.map((sub) => sub.id);
      expect(subIds).to.deep.equal([...subIds].sort((a, b) => a - b));
      record.subTransactions.forEach((sub) => {
        const rowIds = sub.subTransactionRows.map((row) => row.id);
        expect(rowIds).to.deep.equal([...rowIds].sort((a, b) => a - b));
      });
    });
    it('keeps ids, order, value and count the same with take and skip', async () => {
      const plain = await fetchTransactions({ take: 2, skip: 1 });
      const withProducts = await fetchTransactions({ take: 2, skip: 1, includeProducts: true });
      expect(plain.status).to.equal(200);
      expect(withProducts.status).to.equal(200);

      const plainRecords = plain.body.records as BaseTransactionResponse[];
      const productRecords = withProducts.body.records as BaseTransactionResponse[];
      expect(productRecords.map((record) => record.id)).to.deep.equal(plainRecords.map((record) => record.id));
      expect(productRecords.map((record) => record.value)).to.deep.equal(plainRecords.map((record) => record.value));
      expect(withProducts.body._pagination).to.deep.equal(plain.body._pagination);
    });
    it('filters by fromId and follows the count with and without includeProducts', async () => {
      const filtered = await fetchTransactions({ fromId: ctx.feut1.id });
      const filteredWithProducts = await fetchTransactions({ fromId: ctx.feut1.id, includeProducts: true });
      expect(filtered.status).to.equal(200);
      expect(filteredWithProducts.status).to.equal(200);

      const records = filtered.body.records as BaseTransactionResponse[];
      expect(records.map((record) => record.id)).to.have.members(
        [saleForBuyerOne.id, saleForBuyerOneAgain.id],
      );
      expect(records.every((record) => record.from.id === ctx.feut1.id)).to.be.true;
      expect(filtered.body._pagination.count).to.equal(2);
      expect((filteredWithProducts.body.records as BaseTransactionResponse[]).map((record) => record.id))
        .to.deep.equal(records.map((record) => record.id));
      expect((filteredWithProducts.body.records as BaseTransactionResponse[])
        .every((record) => Array.isArray(record.subTransactions))).to.be.true;
      expect(filteredWithProducts.body._pagination.count).to.equal(2);

      const unknownBuyer = await fetchTransactions({ fromId: ctx.feut1.id + 100000 });
      expect(unknownBuyer.status).to.equal(200);
      expect(unknownBuyer.body.records).to.deep.equal([]);
      expect(unknownBuyer.body._pagination.count).to.equal(0);
    });
    it.each([
      { includeProducts: 'maybe' },
      { fromId: 'not-a-number' },
      { fromId: '1.5' },
    ])('returns HTTP 400 INVALID_FILTER for invalid query %j', async (query) => {
      const res = await fetchTransactions(query);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
  });
  describe('GET /points-of-sale/:id/containers', async () => {
    it('should return HTTP 400 INVALID_FILTER for invalid pagination parameters', async () => {
      const badTake = await request(ctx.app)
        .get('/points-of-sale/1/containers')
        .query({ take: -1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badTake.status).to.equal(400);
      expect(badTake.body.code).to.equal('INVALID_FILTER');

      const badSkip = await request(ctx.app)
        .get('/points-of-sale/1/containers')
        .query({ skip: 'abc' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(badSkip.status).to.equal(400);
      expect(badSkip.body.code).to.equal('INVALID_FILTER');
    });
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedContainerResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should return an HTTP 200 and the containers in the given point of sale if admin', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1/containers')
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const containers = res.body.records as ContainerResponse[];
      const pagination = res.body._pagination as PaginationResult;

      expect(res.status).to.equal(200);
      expect(containers.length).to.be.at.least(1);

      // Never include deleted containers
      const deletedContainerIds = ctx.deletedContainers.map((c) => c.id);
      containers.forEach((container) => expect(deletedContainerIds).to.not.include(container.id));

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.be.at.least(1);
    });
    it('should return an HTTP 200 and the containers in the given point of sale if normal user', async () => {
      const pos = ctx.pointOfSaleRevisions.find((p) => p.pointOfSale.owner.id === ctx.organUser.id
        && p.revision === p.pointOfSale.currentRevision && p.containers.length > 0);
      expect(pos).to.not.be.undefined;
      const id = pos.pointOfSaleId;

      const res = await request(ctx.app)
        .get(`/points-of-sale/${id}/containers`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);

      const containers = res.body.records as ContainerResponse[];

      expect(res.status).to.equal(200);
      expect(containers.length).to.be.at.least(1);
    });
    it('should only return containers of the current point of sale revision', async () => {
      const pos = (await PointOfSale.find()).find((p) => p.currentRevision > 1);
      expect(pos).to.not.be.undefined;
      const currentRevision = await PointOfSaleRevision.findOne({
        where: { pointOfSaleId: pos.id, revision: pos.currentRevision },
        relations: { containers: true },
      });
      expect(currentRevision).to.not.be.null;
      const deletedContainerIds = new Set(ctx.deletedContainers.map((c) => c.id));

      const res = await request(ctx.app)
        .get(`/points-of-sale/${pos.id}/containers`)
        .query({ take: 1000 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const containers = res.body.records as ContainerResponse[];
      expect(res.status).to.equal(200);
      expect(containers.map((c) => `${c.id}-${c.revision}`))
        .to.deep.equalInAnyOrder(currentRevision.containers
          .filter((c) => !deletedContainerIds.has(c.containerId))
          .map((c) => `${c.containerId}-${c.revision}`));
    });
    it('should return an HTTP 200 and an empty list if point of sale does not exist', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${(await PointOfSale.count({ withDeleted: true })) + 1}/containers`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const containers = res.body.records as ContainerResponse[];

      expect(res.status).to.equal(200);
      expect(containers.length).to.equal(0);
    });
    it('should return an HTTP 200 and an empty list if point of sale is soft deleted', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${ctx.deletedPointsOfSale[0].id}/containers`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const containers = res.body.records as ContainerResponse[];

      expect(res.status).to.equal(200);
      expect(containers.length).to.equal(0);
    });
  });
  describe('GET /points-of-sale/:id/products', async () => {
    async function createProductsPointOfSale(productLists: ProductRevision[][]) {
      const user = await User.save(Object.assign(new User(), {
        firstName: 'Products POS user',
        type: UserType.POINT_OF_SALE,
        active: true,
        tosRequired: false,
      }));
      const pointOfSale = await PointOfSale.save(Object.assign(new PointOfSale(), {
        owner: ctx.adminUser,
        user,
      }));
      const containers: Container[] = [];
      const containerRevisions: ContainerRevision[] = [];
      for (const products of productLists) {
        const container = await Container.save(Object.assign(new Container(), {
          owner: ctx.adminUser,
          public: true,
        }));
        containers.push(container);
        containerRevisions.push(await ContainerRevision.save(Object.assign(new ContainerRevision(), {
          container,
          revision: 1,
          name: `Products container ${containers.length}`,
          products,
        })));
      }
      await PointOfSale.update(pointOfSale.id, { currentRevision: 1 });
      await PointOfSaleRevision.save(Object.assign(new PointOfSaleRevision(), {
        pointOfSale,
        revision: 1,
        name: 'Products POS',
        useAuthentication: false,
        containers: containerRevisions,
      }));
      return {
        pointOfSale,
        cleanup: async () => {
          await PointOfSaleRevision.delete({ pointOfSaleId: pointOfSale.id });
          await PointOfSale.delete({ id: pointOfSale.id });
          await User.delete(user.id);
          await ContainerRevision.delete({ containerId: In(containers.map((c) => c.id)) });
          await Container.delete({ id: In(containers.map((c) => c.id)) });
        },
      };
    }

    it('should return correct model', async () => {
      const pos = await PointOfSale.findOne({ relations: {
        owner: true,
      }, where: { owner: { id: ctx.adminUser.id } } });
      expect(pos).to.not.be.null;
      const { id } = pos;

      const res = await request(ctx.app)
        .get(`/points-of-sale/${id}/products`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel(
        'PaginatedProductResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
      res.body.records.forEach((p: ProductResponse) => {
        const validation = ctx.specification.validateModel(
          'ProductResponse',
          p,
          false,
          true,
        );
        expect(validation.valid).to.be.true;
      });
    });
    it('should return an HTTP 200 and the products in the given point of sale if admin', async () => {
      const take = 5;
      const skip = 1;
      const res = await request(ctx.app)
        .get('/points-of-sale/1/products')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const products = res.body.records as ProductResponse[];

      expect(res.status).to.equal(200);
      expect(products.length).to.be.at.least(1);
    });
    it('should adhere to pagination and return the full count', async () => {
      const all = await request(ctx.app)
        .get('/points-of-sale/1/products')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(all.status).to.equal(200);
      const records = all.body.records as ProductResponse[];
      expect(records.length).to.be.greaterThan(1);

      const take = 1;
      const skip = 1;
      const res = await request(ctx.app)
        .get('/points-of-sale/1/products')
        .query({ take, skip })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.records).to.deep.equal(records.slice(skip, skip + take));
      const pagination = res.body._pagination as PaginationResult;
      expect(pagination).to.deep.equal({ take, skip, count: records.length });
    });
    it('should return an HTTP 400 INVALID_FILTER on invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/points-of-sale/1/products')
        .query({ take: -1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
    it('should return the products in the given point of sale if owner', async () => {
      const pos = ctx.pointOfSaleRevisions.find((p) => p.pointOfSale.owner.id === ctx.organUser.id
        && p.revision === p.pointOfSale.currentRevision && p.containers.length > 0 && p.containers.some((c) => c.products.length > 0));
      expect(pos).to.not.be.null;
      const id = pos.pointOfSaleId;

      const res = await request(ctx.app)
        .get(`/points-of-sale/${id}/products`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`);

      const products = res.body.records as ProductResponse[];

      expect(res.status).to.equal(200);
      expect(products.length).to.be.at.least(1);
    });
    it('should return a product in two containers of a point of sale once', async () => {
      const productRevision = await ProductRevision.findOne({
        where: { product: { owner: { id: ctx.adminUser.id }, deletedAt: IsNull() } },
        relations: { product: true },
      });
      expect(productRevision).to.not.be.null;

      const fixture = await createProductsPointOfSale([[productRevision], [productRevision]]);
      try {
        const res = await request(ctx.app)
          .get(`/points-of-sale/${fixture.pointOfSale.id}/products`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(res.body.records.length).to.equal(1);
        expect(res.body.records[0].id).to.equal(productRevision.productId);
        expect(res.body.records[0].revision).to.equal(productRevision.revision);
        expect(res.body._pagination.count).to.equal(1);
      } finally {
        await fixture.cleanup();
      }
    });
    it('should leave out a soft-deleted product', async () => {
      const activeRevision = await ProductRevision.findOne({
        where: { product: { owner: { id: ctx.adminUser.id }, deletedAt: IsNull() } },
        relations: { product: true },
      });
      expect(activeRevision).to.not.be.null;
      const deletedProduct = await Product.findOne({
        where: { deletedAt: Not(IsNull()) },
        withDeleted: true,
      });
      expect(deletedProduct).to.not.be.null;
      const deletedRevision = await ProductRevision.findOne({
        where: { productId: deletedProduct.id, revision: deletedProduct.currentRevision },
      });
      expect(deletedRevision).to.not.be.null;

      const fixture = await createProductsPointOfSale([[activeRevision, deletedRevision]]);
      try {
        const res = await request(ctx.app)
          .get(`/points-of-sale/${fixture.pointOfSale.id}/products`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(200);
        expect(res.body.records.map((p: ProductResponse) => p.id)).to.deep.equal([activeRevision.productId]);
        expect(res.body._pagination.count).to.equal(1);
      } finally {
        await fixture.cleanup();
      }
    });
    it('should return an HTTP 200 and an empty list if point of sale does not exist', async () => {
      const res = await request(ctx.app)
        .get(`/points-of-sale/${(await PointOfSale.count({ withDeleted: true })) + 1}/products`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.records).to.deep.equal([]);
      expect(res.body._pagination.count).to.equal(0);
    });
  });

  function testValidationOnRoute(type: any, route: string, includeOwnerTest = true, extraFields: object = {}, omitFields: string[] = []) {
    async function expectError(req: CreatePointOfSaleRequest, error: string) {
      const body: Record<string, unknown> = { ...req, ...extraFields };
      omitFields.forEach((f) => delete body[f]);
      // @ts-expect-error - `type` is not typed as an HTTP method name
      const res = await ((request(ctx.app)[type])(route)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body));
      expect(res.status).to.eq(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors).to.be.an('array').with.length.greaterThan(0);
      if (error !== '') {
        expect(res.body.errors[0]).to.include(error);
      }
    }
    it('should verify Name', async () => {
      const req: CreatePointOfSaleRequest = { ...ctx.validPOSRequest, name: '' };
      await expectError(req, 'Name: must be a non-zero length string.');
    });
    it('should reject a name of only whitespace', async () => {
      await expectError({ ...ctx.validPOSRequest, name: '   ' }, 'Name: must be a non-zero length string.');
    });
    it('should reject a name longer than 64 characters', async () => {
      await expectError({ ...ctx.validPOSRequest, name: 'a'.repeat(65) }, 'Name: is too long.');
    });
    it('should reject a container object instead of an ID', async () => {
      const containers = [{ name: 'New container', products: [], public: true }] as unknown as number[];
      await expectError({ ...ctx.validPOSRequest, containers }, '');
    });
    it('should reject null as a container ID', async () => {
      await expectError({ ...ctx.validPOSRequest, containers: [null] }, `Containers: ${INVALID_CONTAINER_ID(null).value}`);
    });
    if (includeOwnerTest) {
      it('should verify Owner', async () => {
        const req: CreatePointOfSaleRequest = { ...ctx.validPOSRequest, ownerId: -1 };
        await expectError(req, `ownerId: ${INVALID_ORGAN_ID().value}`);
      });
      it('should verify Owner is an organ', async () => {
        const req: CreatePointOfSaleRequest = { ...ctx.validPOSRequest, ownerId: ctx.feut1.id };
        await expectError(req, `ownerId: ${INVALID_ORGAN_ID().value}`);
      });
    }
    it('should verify containers exist', async () => {
      const containerId = ctx.containers.length + ctx.deletedContainers.length + 10;
      const invalidRequest = {
        ...ctx.validPOSRequest,
        containers: [containerId],
      };
      await expectError(invalidRequest, `Containers: ${INVALID_CONTAINER_ID(containerId).value}`);
    });
    it('should verify containers are not soft deleted', async () => {
      const containerId = ctx.deletedContainers[0].id;
      const invalidRequest = {
        ...ctx.validPOSRequest,
        containers: [containerId],
      };
      await expectError(invalidRequest, `Containers: ${INVALID_CONTAINER_ID(containerId).value}`);
    });
    it('should verify cashier roles exist', async () => {
      const roleId = 99999;
      const invalidRequest = {
        ...ctx.validPOSRequest,
        cashierRoleIds: [roleId],
      };
      await expectError(invalidRequest, `cashierRoleIds: ${INVALID_ROLE_ID(roleId).value}`);
    });
    it('should verify cashier role is not system default', async () => {
      const systemDefaultRole = await Role.findOne({ where: { systemDefault: true } });
      const roleId = systemDefaultRole.id;
      const invalidRequest = {
        ...ctx.validPOSRequest,
        cashierRoleIds: [roleId],
      };
      await expectError(invalidRequest, `cashierRoleIds: ${INVALID_CUSTOM_ROLE_ID(roleId).value}`);
    });
    it('should verify the theme override is a theme key', async () => {
      for (const themeOverride of ['', 'Grolsch Green', 'grolsch-', 'a'.repeat(33)]) {
        await expectError({ ...ctx.validPOSRequest, themeOverride }, `themeOverride: ${INVALID_THEME_KEY().value}`);
      }
    });
  }
  describe('POST /points-of-sale', () => {
    describe('verifyPointOfSaleRequest Specification', async (): Promise<void> => {
      testValidationOnRoute('post', '/points-of-sale');
    });
    it('should store the given POS and return an HTTP 201 if admin', async () => {
      const count = await PointOfSale.count();
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPOSRequest);

      expect(res.status).to.equal(201);
      expect(res.body).to.not.be.empty;

      const validation = ctx.specification.validateModel(
        'PointOfSaleWithContainersResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;

      expect(await PointOfSale.count()).to.equal(count + 1);
      const body = res.body as PointOfSaleWithContainersResponse;
      pointOfSaleEq(ctx.validPOSRequest, body);
      const databaseProduct = await PointOfSale.findOne({
        where: { id: body.id, currentRevision: body.revision },
        relations: { user: true },
      });
      expect(databaseProduct).to.exist;
      expect(body.user.id).to.equal(databaseProduct.user.id);
    });
    it('should trim the name', async () => {
      const name = 'a'.repeat(64);
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validPOSRequest, name: `  ${name}  ` });

      expect(res.status).to.equal(201);
      expect((res.body as PointOfSaleResponse).name).to.equal(name);
    });
    it('should return an HTTP 404 if the owner disappears after validation', async () => {
      const stub = sinon.stub(PointOfSaleService.prototype, 'createPointOfSale').resolves(undefined);
      try {
        const res = await request(ctx.app)
          .post('/points-of-sale')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(ctx.validPOSRequest);

        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'OWNER_NOT_FOUND',
          message: 'Point of sale owner not found.',
        });
      } finally {
        stub.restore();
      }
    });
    it('should return an HTTP 403 if organ member (Seller has no POS create permission)', async () => {
      const count = await PointOfSale.count();
      const createPointOfSaleParams: CreatePointOfSaleParams = {
        ...ctx.validPOSRequest,
        ownerId: ctx.organUser.id,
      };
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send(createPointOfSaleParams);

      expect(await PointOfSale.count()).to.equal(count);
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 403 if not admin', async () => {
      const count = await PointOfSale.count();
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(ctx.validPOSRequest);

      expect(await PointOfSale.count()).to.equal(count);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });

      expect(res.status).to.equal(403);
    });
    it('should resolve postRelation to own, organ, or all appropriately', () => {
      const makeReq = (ownerId?: number, organs: number[] = []): RequestWithToken => ({
        body: { ownerId },
        token: { user: { id: 10 }, organs: organs.map((id) => ({ id })) },
      } as unknown as RequestWithToken);

      expect(PointOfSaleController.postRelation(makeReq(10))).to.equal('own');
      expect(PointOfSaleController.postRelation(makeReq(20, [20]))).to.equal('organ');
      expect(PointOfSaleController.postRelation(makeReq(99, [20]))).to.equal('all');
      expect(PointOfSaleController.postRelation(makeReq(undefined, [20]))).to.equal('all');
    });
  });
  describe('container visibility', () => {
    const privateContainerOf = (ownerId: number, notOwner = false) => ctx.containers.find((c) => !c.public
      && (notOwner ? c.owner.id !== ownerId : c.owner.id === ownerId));

    it('should not create a POS with a private container of another owner', async () => {
      const container = privateContainerOf(ctx.organUser.id, true);
      const count = await PointOfSale.count();
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validPOSRequest, ownerId: ctx.organUser.id, containers: [container.id] });

      expect(res.status).to.equal(400);
      expect(res.body.errors[0]).to.include(`Containers: ${CONTAINER_NOT_PUBLIC(container.id).value}`);
      expect(await PointOfSale.count()).to.equal(count);
    });
    it('should create a POS with a private container of its own owner', async () => {
      const container = privateContainerOf(ctx.organUser.id);
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validPOSRequest, ownerId: ctx.organUser.id, containers: [container.id] });

      expect(res.status).to.equal(201);
      const body = res.body as PointOfSaleWithContainersResponse;
      expect(body.containers.map((c) => c.id)).to.deep.equal([container.id]);

      await PointOfSaleRevision.delete({ pointOfSaleId: body.id });
      await PointOfSale.delete({ id: body.id });
    });
    it('should not add a private container of another owner to a POS', async () => {
      const create = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validPOSRequest, ownerId: ctx.organUser.id });
      expect(create.status).to.equal(201);
      const pos = create.body as PointOfSaleWithContainersResponse;

      try {
        const container = privateContainerOf(ctx.organUser.id, true);
        const res = await request(ctx.app)
          .patch(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            containers: [...pos.containers.map((c) => c.id), container.id],
            name: pos.name,
            useAuthentication: pos.useAuthentication,
            revision: pos.revision,
          });

        expect(res.status).to.equal(400);
        expect(res.body.errors[0]).to.include(`Containers: ${CONTAINER_NOT_PUBLIC(container.id).value}`);
        const base = await PointOfSale.findOne({ where: { id: pos.id } });
        expect(base.currentRevision).to.equal(pos.revision);
      } finally {
        await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
        await PointOfSale.delete({ id: pos.id });
      }
    });
    it('should not keep a private container of another owner when updating a POS', async () => {
      const container = privateContainerOf(ctx.organUser.id, true);
      const created = await new PointOfSaleService().createPointOfSale({
        containers: [container.id], name: 'POS with foreign private container', useAuthentication: true, ownerId: ctx.organUser.id,
      }, ctx.adminUser);

      try {
        const res = await request(ctx.app)
          .patch(`/points-of-sale/${created.pointOfSaleId}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            containers: [container.id], name: 'POS renamed', useAuthentication: true,
            revision: created.revision,
          });

        expect(res.status).to.equal(400);
        expect(res.body.errors[0]).to.include(`Containers: ${CONTAINER_NOT_PUBLIC(container.id).value}`);
        const base = await PointOfSale.findOne({ where: { id: created.pointOfSaleId } });
        expect(base.currentRevision).to.equal(created.revision);
      } finally {
        await PointOfSaleRevision.delete({ pointOfSaleId: created.pointOfSaleId });
        await PointOfSale.delete({ id: created.pointOfSaleId });
      }
    });
  });
  describe('PATCH /points-of-sale/{id}', () => {
    describe('verifyPointOfSaleRequest Specification', async (): Promise<void> => {
      testValidationOnRoute('patch', '/points-of-sale/1', false, { revision: 1 }, ['ownerId']);
    });
    it('should patch the use authentication', async () => {
      const { id } = ctx.pointsOfSale[0];
      let res = await request(ctx.app)
        .get(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const pos = res.body as PointOfSaleWithContainersResponse;
      const req: UpdatePointOfSaleRequest = {
        containers: pos.containers.map((c) => c.id),
        name: pos.name,
        useAuthentication: !pos.useAuthentication,
        revision: pos.revision,
      };
      res = await request(ctx.app)
        .patch(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.eq(200);
      updatePointOfSaleEq(req, res.body as PointOfSaleWithContainersResponse);
    });
    it('should patch the containers', async () => {
      const { id } = ctx.pointsOfSale[0];
      let res = await request(ctx.app)
        .get(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const pos = res.body as PointOfSaleWithContainersResponse;
      const req: UpdatePointOfSaleRequest = {
        containers: [ctx.validPOSRequest.containers[0]],
        name: pos.name,
        useAuthentication: pos.useAuthentication,
        revision: pos.revision,
      };
      res = await request(ctx.app)
        .patch(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.eq(200);
      updatePointOfSaleEq(req, res.body as PointOfSaleWithContainersResponse);
    });
    it('should patch the name and trim it', async () => {
      const { id } = ctx.pointsOfSale[0];
      let res = await request(ctx.app)
        .get(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const pos = res.body as PointOfSaleWithContainersResponse;
      const req: UpdatePointOfSaleRequest = {
        containers: pos.containers.map((c) => c.id),
        name: 'New name',
        useAuthentication: pos.useAuthentication,
        revision: pos.revision,
      };
      res = await request(ctx.app)
        .patch(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...req, name: '  New name ' });
      expect(res.status).to.eq(200);
      updatePointOfSaleEq(req, res.body as PointOfSaleWithContainersResponse);
    });
    it('should return 400 when id is passed in the PATCH body', async () => {
      const { id } = ctx.pointsOfSale[0];
      const getRes = await request(ctx.app)
        .get(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const pos = getRes.body as PointOfSaleWithContainersResponse;

      const res = await request(ctx.app)
        .patch(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          id,
          containers: pos.containers.map((c) => c.id),
          name: pos.name,
          useAuthentication: pos.useAuthentication,
          revision: pos.revision,
        });
      expect(res.status).to.eq(400);
    });
    it('should return 400 when revision is missing', async () => {
      const { id } = ctx.pointsOfSale[0];
      const getRes = await request(ctx.app)
        .get(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const pos = getRes.body as PointOfSaleWithContainersResponse;

      const res = await request(ctx.app)
        .patch(`/points-of-sale/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          containers: pos.containers.map((c) => c.id),
          name: pos.name,
          useAuthentication: pos.useAuthentication,
        });
      expect(res.status).to.eq(400);
    });
    it('should accept the current revision and return the next revision', async () => {
      const create = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPOSRequest);
      expect(create.status).to.equal(201);
      const pos = create.body as PointOfSaleWithContainersResponse;

      try {
        const res = await request(ctx.app)
          .patch(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            containers: pos.containers.map((c) => c.id),
            name: pos.name,
            useAuthentication: pos.useAuthentication,
            revision: pos.revision,
          });
        expect(res.status).to.equal(200);
        expect((res.body as PointOfSaleWithContainersResponse).revision).to.equal(pos.revision + 1);
      } finally {
        await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
        await PointOfSale.delete({ id: pos.id });
      }
    });
    it('should reject an outdated revision and change nothing', async () => {
      const create = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPOSRequest);
      expect(create.status).to.equal(201);
      const pos = create.body as PointOfSaleWithContainersResponse;

      try {
        const first = await request(ctx.app)
          .patch(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            containers: pos.containers.map((c) => c.id),
            name: 'Fresh name',
            useAuthentication: pos.useAuthentication,
            cashierRoleIds: [ctx.bestuurRole.id],
            revision: pos.revision,
          });
        expect(first.status).to.equal(200);
        const current = first.body as PointOfSaleWithContainersResponse;
        const where = {
          action: AuditAction.POINT_OF_SALE_UPDATE,
          entityType: AuditEntityType.POINT_OF_SALE,
          entityId: String(pos.id),
        };
        const auditCount = await AuditLogEntry.count({ where });

        const rejected = await request(ctx.app)
          .patch(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            containers: [],
            name: 'Stale name',
            useAuthentication: !current.useAuthentication,
            cashierRoleIds: [ctx.bacFeutenRole.id],
            revision: pos.revision,
          });
        expect(rejected.status).to.equal(409);
        expect(rejected.body).to.deep.equal({
          code: 'POS_REVISION_OUTDATED',
          message: 'Point of sale was updated by someone else. Reload it and try again.',
        });

        const reloaded = await request(ctx.app)
          .get(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(reloaded.status).to.equal(200);
        const body = reloaded.body as PointOfSaleWithContainersResponse;
        expect(body.name).to.equal('Fresh name');
        expect(body.useAuthentication).to.equal(current.useAuthentication);
        expect(body.containers.map((c) => c.id)).to.deep.equalInAnyOrder(current.containers.map((c) => c.id));
        expect(body.cashierRoles.map((r) => r.id)).to.deep.equal([ctx.bestuurRole.id]);
        expect(body.revision).to.equal(current.revision);
        expect(await AuditLogEntry.count({ where })).to.equal(auditCount);
      } finally {
        await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
        await PointOfSale.delete({ id: pos.id });
      }
    });
    it('should let only one of two simultaneous updates with the same revision succeed', async () => {
      const create = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPOSRequest);
      expect(create.status).to.equal(201);
      const pos = create.body as PointOfSaleWithContainersResponse;

      try {
        const update = (name: string) => ({
          containers: pos.containers.map((c) => c.id),
          name,
          useAuthentication: pos.useAuthentication,
          cashierRoleIds: pos.cashierRoles.map((r) => r.id),
          revision: pos.revision,
        });
        const [first, second] = await Promise.all([
          request(ctx.app)
            .patch(`/points-of-sale/${pos.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(update('First name')),
          request(ctx.app)
            .patch(`/points-of-sale/${pos.id}`)
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send(update('Second name')),
        ]);

        expect([first.status, second.status].sort((a, b) => a - b)).to.deep.equal([200, 409]);
        const rejected = first.status === 409 ? first : second;
        expect(rejected.body.code).to.equal('POS_REVISION_OUTDATED');
        const base = await PointOfSale.findOne({ where: { id: pos.id } });
        expect(base.currentRevision).to.equal(pos.revision + 1);
        expect(await PointOfSaleRevision.count({ where: { pointOfSaleId: pos.id } })).to.equal(2);
      } finally {
        await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
        await PointOfSale.delete({ id: pos.id });
      }
    });
  });
  describe('relations', () => {
    let pos: PointOfSale;
    let managerRole: Role;
    let managerToken: string;

    const fakeRequest = (userId: number, organs: User[] = []): RequestWithToken => ({
      params: { id: String(pos.id) }, token: { user: { id: userId }, organs },
    } as unknown as RequestWithToken);

    beforeAll(async () => {
      const { pointOfSaleId } = await new PointOfSaleService().createPointOfSale({
        ...ctx.validPOSRequest, ownerId: ctx.organUser.id,
      }, ctx.adminUser);
      pos = await new PointOfSaleService().getSinglePointOfSaleWithUser(pointOfSaleId);

      managerRole = await Role.save({ name: 'POS manager', systemDefault: false } as Role);
      await Permission.save(['get', 'update', 'delete'].map((action) => ({
        roleId: managerRole.id, action, relation: 'organ', entity: 'PointOfSale', attributes: ['*'],
      } as Permission)));
      managerToken = await ctx.tokenHandler.signToken({
        user: ctx.localUser,
        roles: [managerRole.name],
        organs: [ctx.organUser],
        acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
      }, 'nonce manager');
    });

    afterAll(async () => {
      await Permission.delete({ roleId: managerRole.id });
      await Role.delete(managerRole.id);
      await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
      await PointOfSale.delete(pos.id);
    });

    it('should resolve own for the owner, organ for a member and all for anyone else', async () => {
      const { localUser, organUser } = ctx;
      for (const relation of [PointOfSaleController.getRelation, PointOfSaleController.mutateRelation]) {
        expect(await relation(fakeRequest(organUser.id))).to.equal('own');
        expect(await relation(fakeRequest(localUser.id, [organUser]))).to.equal('organ');
        expect(await relation(fakeRequest(localUser.id))).to.equal('all');
      }
    });
    it('should let the user of a point of sale read it as own, but not change it', async () => {
      expect(await PointOfSaleController.getRelation(fakeRequest(pos.user.id))).to.equal('own');
      expect(await PointOfSaleController.mutateRelation(fakeRequest(pos.user.id))).to.equal('all');
    });
    it('should return 404 instead of 403 with organ rights if the point of sale is missing or deleted', async () => {
      const missingId = (await PointOfSale.count({ withDeleted: true })) + 1000;
      const { name, containers, useAuthentication } = ctx.validPOSRequest;
      for (const id of [missingId, ctx.deletedPointsOfSale[0].id]) {
        const responses = [
          await request(ctx.app).get(`/points-of-sale/${id}`).set('Authorization', `Bearer ${managerToken}`),
          await request(ctx.app).patch(`/points-of-sale/${id}`).set('Authorization', `Bearer ${managerToken}`)
            .send({ name, containers, useAuthentication, revision: 1 }),
          await request(ctx.app).delete(`/points-of-sale/${id}`).set('Authorization', `Bearer ${managerToken}`),
          // The default Seller role reads transactions with organ rights only.
          await request(ctx.app).get(`/points-of-sale/${id}/transactions`).set('Authorization', `Bearer ${ctx.organMemberToken}`),
        ];
        responses.forEach((res) => {
          expect(res.status).to.equal(404);
          expect(res.body.code).to.equal('POS_NOT_FOUND');
        });
      }
    });
    it('should still return 403 with organ rights for a point of sale of another owner', async () => {
      const other = ctx.pointsOfSale.find((p) => p.owner.id !== ctx.organUser.id);
      const { name, containers, useAuthentication } = ctx.validPOSRequest;
      const patch = await request(ctx.app).patch(`/points-of-sale/${other.id}`)
        .set('Authorization', `Bearer ${managerToken}`)
        .send({ name, containers, useAuthentication, revision: other.currentRevision });
      const remove = await request(ctx.app).delete(`/points-of-sale/${other.id}`)
        .set('Authorization', `Bearer ${managerToken}`);
      expect([patch.status, remove.status]).to.deep.equal([403, 403]);
    });
  });
  describe('theme override', () => {
    let pos: PointOfSaleWithContainersResponse;

    const update = async (changes: Partial<UpdatePointOfSaleRequest>) => {
      const res = await request(ctx.app)
        .patch(`/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          name: pos.name,
          useAuthentication: pos.useAuthentication,
          containers: pos.containers.map((c) => c.id),
          revision: pos.revision,
          ...changes,
        });
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('PointOfSaleWithContainersResponse', res.body, false, true).valid).to.be.true;
      pos = res.body as PointOfSaleWithContainersResponse;
    };

    beforeAll(async () => {
      await new OrganSettingsStore().setSettings(ctx.organUser.id, { theme: 'grolsch-green' }, ctx.adminUser);
    });

    afterAll(async () => {
      await OrganSetting.clear();
    });

    beforeEach(async () => {
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...ctx.validPOSRequest, ownerId: ctx.organUser.id, useAuthentication: false, themeOverride: 'ivv-navy' });
      expect(res.status).to.equal(201);
      pos = res.body as PointOfSaleWithContainersResponse;
    });

    afterEach(async () => {
      await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
      await PointOfSale.delete({ id: pos.id });
    });

    it('should win over the owner theme and apply with authentication', async () => {
      expect(pos).to.include({ theme: 'ivv-navy', themeOverride: 'ivv-navy' });
      await update({ useAuthentication: true });
      expect(pos).to.include({ theme: 'ivv-navy', themeOverride: 'ivv-navy' });
    });
    it('should be kept when left out and return to the automatic theme when null', async () => {
      await update({ name: 'Renamed' });
      expect(pos.themeOverride).to.equal('ivv-navy');
      await update({ themeOverride: null });
      expect(pos).to.include({ theme: 'grolsch-green', themeOverride: null });
      await update({ useAuthentication: true });
      expect(pos).to.include({ theme: null, themeOverride: null });
    });
    it('should be kept when another change makes a new revision', async () => {
      await new PointOfSaleService().revisePointOfSale({
        id: pos.id, name: pos.name, useAuthentication: false, containers: [],
      });
      const base = await PointOfSale.findOne({ where: { id: pos.id } });
      expect(base.currentRevision).to.equal(pos.revision + 1);
      expect(base.themeOverride).to.equal('ivv-navy');
    });
    it('should be recorded in the audit log', async () => {
      await update({ themeOverride: 'boom-mango' });
      const entry = await AuditLogEntry.findOne({
        where: {
          action: AuditAction.POINT_OF_SALE_UPDATE,
          entityType: AuditEntityType.POINT_OF_SALE,
          entityId: String(pos.id),
        },
        order: { id: 'DESC' },
      });
      expect(entry.changes).to.deep.equal({
        revision: { before: 1, after: 2 },
        themeOverride: { before: 'ivv-navy', after: 'boom-mango' },
      });
    });
  });
  describe('audit log', () => {
    let pos: PointOfSaleWithContainersResponse;

    const latestEntry = (action: AuditAction, id: number) => AuditLogEntry.findOne({
      where: { action, entityType: AuditEntityType.POINT_OF_SALE, entityId: String(id) },
      order: { id: 'DESC' },
    });

    beforeEach(async () => {
      const res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPOSRequest);
      expect(res.status).to.equal(201);
      pos = res.body as PointOfSaleWithContainersResponse;
    });

    afterEach(async () => {
      await PointOfSaleRevision.delete({ pointOfSaleId: pos.id });
      await PointOfSale.delete({ id: pos.id });
    });

    it('should record the creation', async () => {
      const entry = await latestEntry(AuditAction.POINT_OF_SALE_CREATE, pos.id);
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({
        name: ctx.validPOSRequest.name,
        useAuthentication: ctx.validPOSRequest.useAuthentication,
        ownerId: ctx.validPOSRequest.ownerId,
        containers: [...ctx.validPOSRequest.containers].sort((a, b) => a - b),
        cashierRoles: [ctx.bacFeutenRole.id],
        themeOverride: null,
      });
      // Creating also makes the first revision, which is not an update.
      expect(await latestEntry(AuditAction.POINT_OF_SALE_UPDATE, pos.id)).to.be.null;
    });
    it('should record only the changed fields of an update', async () => {
      const [removed, ...kept] = [...ctx.validPOSRequest.containers].sort((a, b) => a - b);
      const res = await request(ctx.app)
        .patch(`/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          name: 'Audited POS',
          useAuthentication: pos.useAuthentication,
          containers: kept,
          cashierRoleIds: [ctx.bestuurRole.id],
          revision: pos.revision,
        });
      expect(res.status).to.equal(200);

      const entry = await latestEntry(AuditAction.POINT_OF_SALE_UPDATE, pos.id);
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({
        revision: { before: 1, after: 2 },
        name: { before: ctx.validPOSRequest.name, after: 'Audited POS' },
        containers: { before: [removed, ...kept], after: kept },
        cashierRoles: { before: [ctx.bacFeutenRole.id], after: [ctx.bestuurRole.id] },
      });
    });
    it('should record the deletion', async () => {
      const res = await request(ctx.app)
        .delete(`/points-of-sale/${pos.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await latestEntry(AuditAction.POINT_OF_SALE_DELETE, pos.id);
      expect(entry).to.not.be.null;
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({ revision: 1 });
    });
    it('should not record a revision propagated from a container', async () => {
      const container = pos.containers[0];
      const res = await request(ctx.app)
        .put(`/containers/${container.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ name: container.name, public: true, products: container.products.map((p) => p.id) });
      expect(res.status).to.equal(200);

      expect((await PointOfSale.findOne({ where: { id: pos.id } })).currentRevision).to.equal(2);
      expect(await latestEntry(AuditAction.POINT_OF_SALE_UPDATE, pos.id)).to.be.null;
    });
    it('should change nothing if the audit entry cannot be written', async () => {
      const count = await PointOfSale.count();
      const posUsers = await User.count({ where: { type: UserType.POINT_OF_SALE } });
      const posUserBefore = await new UserService().getSingleUser(pos.user.id, { allowPos: true });
      await new AuthenticationService().setUserAuthenticationHash(posUserBefore, 'rollback key', KeyAuthenticator, ctx.adminUser);

      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit failed'));
      try {
        const created = await request(ctx.app)
          .post('/points-of-sale')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(ctx.validPOSRequest);
        const updated = await request(ctx.app)
          .patch(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ name: 'Rolled back', useAuthentication: true, containers: [], revision: pos.revision });
        const deleted = await request(ctx.app)
          .delete(`/points-of-sale/${pos.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect([created.status, updated.status, deleted.status]).to.deep.equal([500, 500, 500]);

        const posUser = await new UserService().getSingleUser(pos.user.id, { allowPos: true });
        expect(posUser.active).to.be.true;
        expect(await KeyAuthenticator.exists({ where: { userId: pos.user.id } })).to.be.true;
        // Also shows the point of sale is not deleted: a soft-deleted one is not counted.
        expect(await PointOfSale.count()).to.equal(count);
        expect(await User.count({ where: { type: UserType.POINT_OF_SALE } })).to.equal(posUsers);
        expect((await PointOfSale.findOne({ where: { id: pos.id } })).currentRevision).to.equal(1);
        expect(await PointOfSaleRevision.count({ where: { pointOfSaleId: pos.id } })).to.equal(1);
      } finally {
        stub.restore();
        await KeyAuthenticator.delete({ userId: pos.user.id });
      }
    });
  });
  describe('Propagating updates', () => {
    it('should propagate updates', async () => {
      let res = await request(ctx.app)
        .post('/points-of-sale')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(ctx.validPOSRequest);
      const posid = res.body.id;
      res = await request(ctx.app)
        .get(`/points-of-sale/${posid}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const oldPos = res.body as PointOfSaleWithContainersResponse;
      const containerIds = (res.body.containers as ContainerWithProductsResponse[]).map((c) => c.id);
      const container = res.body.containers[0] as ContainerWithProductsResponse;
      const containerId = container.id;

      const containerUpdate: UpdateContainerRequest = {
        name: 'Cool new container',
        products: [container.products[0].id],
        public: container.public,
      };


      const pointOfSaleUpdate: UpdatePointOfSaleRequest = {
        containers: containerIds,
        name: oldPos.name,
        useAuthentication: oldPos.useAuthentication,
        revision: oldPos.revision,
      };

      res = await request(ctx.app)
        .patch(`/points-of-sale/${posid}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(pointOfSaleUpdate);
      expect(res.status).to.equal(200);

      const newPos = res.body as PointOfSaleWithContainersResponse;
      expect(newPos.revision).to.equal(oldPos.revision + 1);


      res = await request(ctx.app)
        .put(`/containers/${containerId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(containerUpdate);
      expect(res.status).to.equal(200);


      res = await request(ctx.app)
        .get(`/points-of-sale/${posid}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const newerPos = res.body as PointOfSaleWithContainersResponse;
      const newContainer = newerPos.containers.find((c) => c.id === containerId);

      expect(newerPos.revision).to.equal(newPos.revision + 1);
      expect(newContainer.name).to.eq(containerUpdate.name);
      expect(newContainer.products.map((p) => p.id)).to.deep.equalInAnyOrder(containerUpdate.products);
    });
  });
  describe('DELETE /points-of-sale/:id', () => {
    it('should revoke the tokens and API key of the deleted point of sale only', async () => {
      const create = async () => {
        const { pointOfSaleId } = await new PointOfSaleService().createPointOfSale(ctx.validPOSRequest, ctx.adminUser);
        const { user } = await new PointOfSaleService().getSinglePointOfSaleWithUser(pointOfSaleId);
        await new AuthenticationService().setUserAuthenticationHash(user, 'api key', KeyAuthenticator, ctx.adminUser);
        return { id: pointOfSaleId, user, token: await signTokenFor(user, ctx.tokenHandler, 'nonce till') };
      };
      const [deleted, kept] = [await create(), await create()];
      const authService = new AuthenticationService();
      const context = { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler };
      const deletedLesserToken = (await authService.getSaltedToken({
        user: ctx.adminUser, context, posId: deleted.id,
      })).token;
      const keptLesserToken = (await authService.getSaltedToken({
        user: ctx.adminUser, context, posId: kept.id,
      })).token;
      // Both tills read the kept point of sale, so only the token decides the outcome.
      const readWith = (token: string) => request(ctx.app)
        .get(`/points-of-sale/${kept.id}`)
        .set('Authorization', `Bearer ${token}`);
      const listWith = (token: string) => request(ctx.app)
        .get('/points-of-sale')
        .set('Authorization', `Bearer ${token}`);

      try {
        expect((await readWith(deleted.token)).status).to.equal(200);
        expect((await listWith(deletedLesserToken)).status).to.equal(200);

        const res = await request(ctx.app)
          .delete(`/points-of-sale/${deleted.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(204);

        const revoked = await readWith(deleted.token);
        expect(revoked.status).to.equal(401);
        expect(revoked.body.code).to.equal('INVALID_TOKEN');
        const revokedLesser = await listWith(deletedLesserToken);
        expect(revokedLesser.status).to.equal(401);
        expect(revokedLesser.body.code).to.equal('INVALID_TOKEN');
        expect((await readWith(kept.token)).status).to.equal(200);
        expect((await listWith(keptLesserToken)).status).to.equal(200);

        const closed = await new UserService().getSingleUser(deleted.user.id, { allowPos: true, allowDeleted: true });
        expect(closed.deleted).to.be.true;
        expect(closed.active).to.be.false;
        expect(await KeyAuthenticator.exists({ where: { userId: deleted.user.id } })).to.be.false;
        expect(await KeyAuthenticator.exists({ where: { userId: kept.user.id } })).to.be.true;
      } finally {
        await PointOfSaleRevision.delete({ pointOfSaleId: In([deleted.id, kept.id]) });
        await PointOfSale.delete([deleted.id, kept.id]);
        await KeyAuthenticator.delete([deleted.user.id, kept.user.id]);
        await User.delete([deleted.user.id, kept.user.id]);
      }
    });
    it('should return 403 if organ member (Seller has no POS delete permission)', async () => {
      const pointOfSale = ctx.pointsOfSale.find((p) => p.owner.id === ctx.organUser.id && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/points-of-sale/${pointOfSale.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send();

      expect(res.status).to.equal(403);
    });
    it('should return 204 for any point of sale if admin', async () => {
      const pointOfSale = ctx.pointsOfSale.find((p) => p.owner.id !== ctx.adminUser.id && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/points-of-sale/${pointOfSale.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const dbPointOfSale = await PointOfSale.findOne({
        where: { id: pointOfSale.id },
        withDeleted: true,
        relations: { user: true },
      });
      expect(dbPointOfSale).to.not.be.null;
      expect(dbPointOfSale.deletedAt).to.not.be.null;

      await dbPointOfSale.recover();
      await User.update(dbPointOfSale.user.id, { deleted: false, active: true });
    });
    it('should return 403 if not owner', async () => {
      const pointOfSale = ctx.pointsOfSale.find((p) => p.owner.id !== ctx.organUser.id && p.deletedAt == null);
      const res = await request(ctx.app)
        .delete(`/points-of-sale/${pointOfSale.id}`)
        .set('Authorization', `Bearer ${ctx.organMemberToken}`)
        .send();

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
    it('should return 404 if point of sale does not exist', async () => {
      const pointOfSaleId = (await PointOfSale.count({ withDeleted: true })) + 100;

      const res = await request(ctx.app)
        .delete(`/points-of-sale/${pointOfSaleId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
    it('should return 404 if point of sale is soft deleted', async () => {
      const pointOfSaleId = ctx.deletedPointsOfSale[0].id;

      const res = await request(ctx.app)
        .delete(`/points-of-sale/${pointOfSaleId}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send();

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'POS_NOT_FOUND',
        message: 'Point of sale not found.',
      });
    });
  });
  describe('POST /points-of-sale/:id/unpair', () => {
    const cleanupQueue: (() => Promise<void>)[] = [];

    const createTill = async (name: string) => {
      const revision = await new PointOfSaleService().createPointOfSale({
        containers: [], name, useAuthentication: true, ownerId: ctx.organUser.id, cashierRoleIds: [],
      }, ctx.adminUser);
      const pointOfSale = await new PointOfSaleService().getSinglePointOfSaleWithUser(revision.pointOfSaleId);
      const cleanup = async () => {
        await KeyAuthenticator.delete({ userId: pointOfSale.user.id });
        await PointOfSaleRevision.delete({ pointOfSaleId: pointOfSale.id });
        await PointOfSale.delete({ id: pointOfSale.id });
        await User.delete({ id: pointOfSale.user.id });
      };
      cleanupQueue.push(cleanup);
      return { pointOfSale, cleanup };
    };

    afterEach(async () => {
      while (cleanupQueue.length > 0) {
        await cleanupQueue.pop()();
      }
    });

    const readWith = (token: string, pointOfSaleId: number) => request(ctx.app)
      .get(`/points-of-sale/${pointOfSaleId}`)
      .set('Authorization', `Bearer ${token}`);

    it('should revoke the till token, lesser tokens and legacy tokens only', async () => {
      const { pointOfSale: till } = await createTill('Till to unpair');
      const { pointOfSale: otherTill } = await createTill('Other till');
      const authService = new AuthenticationService();
      const context = { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler };

      const tillToken = (await authService.getSaltedToken({ user: till.user, context })).token;
      const lesserToken = (await authService.getSaltedToken({
        user: ctx.localUser, context, posId: till.id,
      })).token;
      const legacyToken = await signTokenFor(till.user, ctx.tokenHandler, 'legacy till');
      const otherTillToken = (await authService.getSaltedToken({ user: otherTill.user, context })).token;

      expect((await readWith(tillToken, till.id)).status).to.equal(200);
      expect((await readWith(otherTillToken, otherTill.id)).status).to.equal(200);

      const unpair = await request(ctx.app)
        .post(`/points-of-sale/${till.id}/unpair`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(unpair.status).to.equal(204);

      for (const token of [tillToken, lesserToken, legacyToken]) {
        const res = await readWith(token, till.id);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
      }
      expect((await readWith(otherTillToken, otherTill.id)).status).to.equal(200);
      expect((await readWith(ctx.adminToken, otherTill.id)).status).to.equal(200);

      const signedAfter = (await authService.getSaltedToken({ user: till.user, context })).token;
      expect((await readWith(signedAfter, till.id)).status).to.equal(200);
    });

    it('should remove the API key, cancel pending QR sessions and record one audit entry', async () => {
      const { pointOfSale: till } = await createTill('Till to clean up');
      const { pointOfSale: otherTill } = await createTill('Other till to keep');
      await new AuthenticationService().setUserAuthenticationHash(
        till.user, 'api key', KeyAuthenticator, ctx.adminUser,
      );
      const session = await new QRService().create(till);
      const otherSession = await new QRService().create(otherTill);
      try {
        const res = await request(ctx.app)
          .post(`/points-of-sale/${till.id}/unpair`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);

        expect(res.status).to.equal(204);
        expect(res.body).to.be.empty;
        expect(await KeyAuthenticator.exists({ where: { userId: till.user.id } })).to.be.false;
        expect((await QRAuthenticator.findOne({ where: { sessionId: session.sessionId } })).status)
          .to.equal(QRAuthenticatorStatus.CANCELLED);
        expect((await QRAuthenticator.findOne({ where: { sessionId: otherSession.sessionId } })).status)
          .to.equal(QRAuthenticatorStatus.PENDING);

        const entries = await AuditLogEntry.find({
          where: {
            action: AuditAction.POINT_OF_SALE_UNPAIR,
            entityType: AuditEntityType.POINT_OF_SALE,
            entityId: String(till.id),
          },
        });
        expect(entries).to.have.length(1);
        expect(entries[0].actor.id).to.equal(ctx.adminUser.id);

        const dbPointOfSale = await PointOfSale.findOne({ where: { id: till.id }, withDeleted: true });
        expect(dbPointOfSale).to.not.be.null;
        expect(dbPointOfSale.deletedAt).to.be.null;
      } finally {
        await QRAuthenticator.delete({ sessionId: session.sessionId });
        await QRAuthenticator.delete({ sessionId: otherSession.sessionId });
      }
    });

    it('should allow unpairing twice and increase the version each time', async () => {
      const { pointOfSale: till } = await createTill('Till to unpair twice');

      for (let i = 0; i < 2; i += 1) {
        const res = await request(ctx.app)
          .post(`/points-of-sale/${till.id}/unpair`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(204);
      }

      const dbPointOfSale = await PointOfSale.findOne({
        where: { id: till.id }, select: { id: true, tokenVersion: true },
      });
      expect(dbPointOfSale.tokenVersion).to.equal(2);
    });

    it('should return 404 for an unknown or soft-deleted point of sale', async () => {
      const missingId = (await PointOfSale.count({ withDeleted: true })) + 100;
      for (const id of [missingId, ctx.deletedPointsOfSale[0].id]) {
        const res = await request(ctx.app)
          .post(`/points-of-sale/${id}/unpair`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(404);
        expect(res.body).to.deep.equal({
          code: 'POS_NOT_FOUND',
          message: 'Point of sale not found.',
        });
      }
    });

    it('should return 403 without update permission, also for the till itself', async () => {
      const { pointOfSale: till } = await createTill('Till without permission');
      const organMember = await signTokenFor(ctx.localUser, ctx.tokenHandler, 'nonce organ', [ctx.organUser]);
      const tillToken = (await new AuthenticationService().getSaltedToken({
        user: till.user,
        context: { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler },
      })).token;

      for (const token of [organMember, tillToken]) {
        const res = await request(ctx.app)
          .post(`/points-of-sale/${till.id}/unpair`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).to.equal(403);
      }
    });

    it('should let a till token unpair itself when its role has update permission', async () => {
      const { pointOfSale: till } = await createTill('Till that manages itself');
      const role = await Role.save({ name: 'Till manager', systemDefault: false } as Role);
      await Permission.save({
        roleId: role.id, entity: 'PointOfSale', action: 'update', relation: 'all', attributes: ['*'],
      } as Permission);
      try {
        const token = await ctx.tokenHandler.signToken({
          user: till.user,
          roles: [role.name],
          acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
        }, 'nonce till manager');

        const res = await request(ctx.app)
          .post(`/points-of-sale/${till.id}/unpair`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).to.equal(204);
      } finally {
        await Permission.delete({ roleId: role.id });
        await Role.delete({ id: role.id });
      }
    });

    it('should reject a lesser token even for an admin', async () => {
      const { pointOfSale: till } = await createTill('Till for lesser check');
      const lesserAdminToken = (await new AuthenticationService().getSaltedToken({
        user: ctx.adminUser,
        context: { roleManager: ctx.roleManager, tokenHandler: ctx.tokenHandler },
        posId: till.id,
      })).token;

      const res = await request(ctx.app)
        .post(`/points-of-sale/${till.id}/unpair`)
        .set('Authorization', `Bearer ${lesserAdminToken}`);
      expect(res.status).to.equal(403);
      expect(res.body.code).to.equal('LESSER_TOKEN_FORBIDDEN');

      const stored = await PointOfSale.findOne({
        where: { id: till.id }, select: { id: true, tokenVersion: true },
      });
      expect(stored.tokenVersion).to.equal(0);
    });

    it('should allow an organ member with update:organ:PointOfSale permission to unpair', async () => {
      const { pointOfSale: till } = await createTill('Till for organ manager');
      const role = await Role.save({ name: 'Organ till manager', systemDefault: false } as Role);
      await Permission.save({
        roleId: role.id, entity: 'PointOfSale', action: 'update', relation: 'organ', attributes: ['*'],
      } as Permission);
      try {
        const token = await ctx.tokenHandler.signToken({
          user: ctx.localUser,
          roles: [role.name],
          organs: [ctx.organUser],
          acceptedToS: TermsOfServiceStatus.NOT_REQUIRED,
        }, 'nonce organ till manager');

        const res = await request(ctx.app)
          .post(`/points-of-sale/${till.id}/unpair`)
          .set('Authorization', `Bearer ${token}`);
        expect(res.status).to.equal(204);

        const stored = await PointOfSale.findOne({
          where: { id: till.id }, select: { id: true, tokenVersion: true },
        });
        expect(stored.tokenVersion).to.equal(1);
      } finally {
        await Permission.delete({ roleId: role.id });
        await Role.delete({ id: role.id });
      }
    });
  });
});
