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
import DebtorController from '../../../src/controller/debtor-controller';
import User, { UserType } from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import Transaction from '../../../src/entity/transactions/transaction';
import Transfer from '../../../src/entity/transactions/transfer';
import Fine from '../../../src/entity/fine/fine';
import TokenHandler from '../../../src/authentication/token-handler';
import Swagger from '../../../src/start/swagger';
import RoleManager from '../../../src/rbac/role-manager';
import fileUpload from 'express-fileupload';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import FineHandoutEvent from '../../../src/entity/fine/fineHandoutEvent';
import {
  BaseFineHandoutEventResponse,
  FineHandoutEventResponse,
  FineReportPreviewResponse,
  FineReportResponse,
  UserToFineResponse,
} from '../../../src/controller/response/debtor-response';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { calculateBalance, calculateFine } from '../../helpers/balance';
import Mailer from '../../../src/mailer';
import sinon, { SinonSandbox, SinonSpy } from 'sinon';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { PdfError } from '../../../src/errors';
import { FineSeeder, TransactionSeeder, TransferSeeder, UserSeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import { rootStubs } from '../../root-hooks';
import Notifier from '../../../src/notifications';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';
import AuditService from '../../../src/service/audit-service';
import UserController from '../../../src/controller/user-controller';
import FineReport from '../../../src/entity/report/fine-report';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import VatGroup from '../../../src/entity/vat-group';
import DebtorService from '../../../src/service/debtor-service';
import { FINE_REPORT_PDF_LOCATION } from '../../../src/files/storage';
import { toMySQLString } from '../../../src/helpers/timestamps';
import { splitVat } from '../../../src/helpers/vat';
import fs from 'fs';

describe('DebtorController', () => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    controller: DebtorController,
    adminUser: User,
    localUser: User,
    adminToken: string;
    userToken: string;
    users: User[],
    transactions: Transaction[],
    subTransactions: SubTransaction[],
    transfers: Transfer[],
    transfersInclFines: Transfer[],
    fines: Fine[],
    fineHandoutEvents: FineHandoutEvent[],
  };

  let sandbox: SinonSandbox;
  let sendNotifyFake: SinonSpy;

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    ServerSettingsStore.deleteInstance();
    await ServerSettingsStore.getInstance().initialize();
    const highVatGroup = await VatGroup.create({
      percentage: 21,
      deleted: false,
      hidden: false,
      name: 'High VAT',
    }).save();
    await ServerSettingsStore.getInstance().setSetting('highVatGroupId', highVatGroup.id);
    fs.mkdirSync(FINE_REPORT_PDF_LOCATION, { recursive: true });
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
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    } as User;

    await User.save(adminUser);
    await User.save(localUser);

    const users = await new UserSeeder().seed();
    const { transactions } = await new TransactionSeeder().seed(users, undefined, new Date('2020-02-12'), new Date('2021-11-30'), 10);
    const transfers = await new TransferSeeder().seed(users, new Date('2020-02-12'), new Date('2021-11-30'));
    const subTransactions: SubTransaction[] = Array.prototype.concat(...transactions
      .map((t) => t.subTransactions));
    const { fines, fineTransfers, fineHandoutEvents } = await new FineSeeder().seed(users, transactions, transfers);

    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(localUser, tokenHandler);

    const controller = new DebtorController({ specification, roleManager });
    const userController = new UserController({ specification, roleManager });
    app.use(express.json());
    app.use(fileUpload());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/fines', controller.getRouter());
    app.use('/users', userController.getRouter());

    ctx = {
      connection,
      app,
      specification,
      controller,
      adminUser,
      localUser,
      adminToken,
      userToken,
      users,
      transactions,
      subTransactions,
      transfers,
      transfersInclFines: transfers.concat(fineTransfers),
      fines,
      fineHandoutEvents,
    };
  });

  beforeEach(() => {
    rootStubs?.mail.restore();

    // Reset the mailer, because it was created with an old, expired stub
    Mailer.reset();

    sandbox = sinon.createSandbox();
    sendNotifyFake = sandbox.spy();
    sandbox.stub(Notifier, 'getInstance').returns({
      notify: sendNotifyFake,
    } as any);
  });

  afterAll( async () => {
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    sandbox.restore();
  });

  describe('GET /fines/handouts', () => {
    it('should correctly return all fine handout events', async () => {
      const res = await request(ctx.app)
        .get('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const events = res.body.records as BaseFineHandoutEventResponse[];
      const pagination = res.body._pagination as PaginationResult;

      expect(events.length).to.equal(ctx.fineHandoutEvents.length);
      events.forEach((event) => {
        const validation = ctx.specification.validateModel('BaseFineHandoutEventResponse', event, false, true);
        expect(validation.valid).to.be.true;
        const stored = ctx.fineHandoutEvents.find(({ id }) => id === event.id);
        expect(event.createdBy.id).to.equal(stored.createdBy.id);
      });

      expect(pagination.take).to.equal(defaultPagination());
      expect(pagination.skip).to.equal(0);
      expect(pagination.count).to.equal(ctx.fineHandoutEvents.length);
    });
    it('should return fine handout events in order from newest to oldest', async () => {
      const res = await request(ctx.app)
        .get('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const events = res.body.records as BaseFineHandoutEventResponse[];

      expect(events).to.be.sortedBy('createdAt', { descending: true });
    });
    it('should return forbidden if not admin', async () => {
      const res = await request(ctx.app)
        .get('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
  });

  describe('GET /fines/handouts/{id}', () => {
    it('should correctly return single fine handout event', async () => {
      const fineHandoutEvent = ctx.fineHandoutEvents[0];
      const res = await request(ctx.app)
        .get(`/fines/handouts/${fineHandoutEvent.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const fineHandoutEventResponse = res.body as FineHandoutEventResponse;

      const validation = ctx.specification.validateModel('FineHandoutEventResponse', fineHandoutEventResponse, false, true);
      expect(validation.valid).to.be.true;
      expect(fineHandoutEventResponse.createdBy.id).to.equal(fineHandoutEvent.createdBy.id);
    });
    it('should include all fines', async () => {
      const fineHandoutEvent = ctx.fineHandoutEvents[0];
      const fines = ctx.fines.filter((fine) => fine.fineHandoutEvent.id === fineHandoutEvent.id);
      const res = await request(ctx.app)
        .get(`/fines/handouts/${fineHandoutEvent.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const fineHandoutEventResponse = res.body as FineHandoutEventResponse;
      expect(fineHandoutEventResponse.fines.length).to.equal(fines.length);
      fineHandoutEventResponse.fines.forEach((fine) => {
        const validation = ctx.specification.validateModel('FineResponse', fine, false, true);
        expect(validation.valid).to.be.true;
      });
    });
    it('should return forbidden if not admin', async () => {
      const fineHandoutEvent = ctx.fineHandoutEvents[0];
      const res = await request(ctx.app)
        .get(`/fines/handouts/${fineHandoutEvent.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
  });

  describe('GET /fines/eligible', () => {
    it('should return list of fines', async () => {
      const referenceDates = [new Date('2021-02-12')];
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({
          referenceDates,
        })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const fines = res.body.records as UserToFineResponse[];
      fines.forEach((f) => {
        const user = ctx.users.find((u) => u.id === f.id);
        expect(user).to.not.be.undefined;
        const balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines, referenceDates[0]).amount.getAmount();
        expect(f.fineAmount.amount).to.equal(calculateFine(balance));
        expect(f.balances.length).to.equal(1);
        expect(f.balances[0].amount.amount).to.equal(balance);
        expect(f.balances[0].date).to.equal(referenceDates[0].toISOString());
      });
    });
    it('should return list of fines having multiple reference dates', async () => {
      const referenceDates = [new Date('2021-02-12'), new Date()];
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({
          referenceDates,
          take: 500,
        })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const fines = res.body.records as UserToFineResponse[];
      expect(res.body._pagination.count).to.equal(fines.length);
      const actualUsers = ctx.users.filter((u) => [UserType.MEMBER, UserType.LOCAL_USER].includes(u.type) && referenceDates.every((date) =>
        calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfers, date).amount.getAmount() < -500));
      expect(fines.length).to.equal(actualUsers.length);
      expect(fines.map((f) => f.id)).to.deep.equalInAnyOrder(actualUsers.map((u) => u.id));

      fines.forEach((f) => {
        const user = ctx.users.find((u) => u.id === f.id);
        expect(user).to.not.be.undefined;

        referenceDates.forEach((date, i) => {
          const balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines, date).amount.getAmount();
          expect(f.balances[i].date).to.equal(date.toISOString());
          expect(f.balances[i].amount.amount).to.equal(balance);

          if (i === 0) {
            expect(f.fineAmount.amount).to.equal(calculateFine(balance));
          }
        });
      });
    });
    it('should return list of fines for users of given userType', async () => {
      const userTypes = [UserType.LOCAL_USER, UserType.MEMBER];
      const referenceDates = [new Date('2021-02-12')];
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({
          userTypes: userTypes.map((t) => UserType[t]),
          referenceDates,
          take: 500,
        })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const fines = res.body.records as UserToFineResponse[];
      expect(res.body._pagination.count).to.equal(fines.length);
      const actualUsers = ctx.users.filter((u) => userTypes.includes(u.type) && referenceDates.every((date) =>
        calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfers, date).amount.getAmount() < -500));
      expect(fines.length).to.equal(actualUsers.length);
      expect(fines.map((f) => f.id)).to.deep.equalInAnyOrder(actualUsers.map((u) => u.id));

      fines.forEach((f) => {
        const user = ctx.users.find((u) => u.id === f.id);
        expect(user).to.not.be.undefined;
        const balance = calculateBalance(user, ctx.transactions, ctx.subTransactions, ctx.transfersInclFines, referenceDates[0]).amount.getAmount();
        expect(f.fineAmount.amount).to.equal(calculateFine(balance));
        expect(userTypes).to.include(user.type);
      });
    });
    it('should only return members and local users when userTypes is omitted', async () => {
      const referenceDates = [new Date('2021-02-12')];
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({ referenceDates, take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const debtors = await new DebtorService().calculateFinesOnDate({ referenceDates });
      const fineable = debtors.filter((d) => [UserType.MEMBER, UserType.LOCAL_USER].includes(d.balances[0].type));
      expect(fineable.length).to.be.greaterThan(0).and.lessThan(debtors.length);
      expect(res.body.records.map((f: UserToFineResponse) => f.id)).to.deep.equal(fineable.map((d) => d.id));
    });
    it('should filter eligible fines on active and inactive users', async () => {
      const referenceDates = [new Date('2021-02-12')];
      const getEligible = async (query: object) => {
        const res = await request(ctx.app)
          .get('/fines/eligible')
          .query({ referenceDates, take: 500, ...query })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        return res.body.records as UserToFineResponse[];
      };

      const all = await getEligible({});
      const active = await getEligible({ active: true });
      const inactive = await getEligible({ active: false });

      expect(active.length).to.be.greaterThan(0);
      expect(inactive.length).to.be.greaterThan(0);
      active.forEach((f) => expect(f.balances[0].active).to.be.true);
      inactive.forEach((f) => expect(f.balances[0].active).to.be.false);
      expect([...active, ...inactive].map((f) => f.id)).to.deep.equalInAnyOrder(all.map((f) => f.id));
    });
    it('should paginate eligible fines and return the full count', async () => {
      const referenceDates = [new Date('2021-02-12')];
      const fullRes = await request(ctx.app)
        .get('/fines/eligible')
        .query({ referenceDates, take: 500 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(fullRes.status).to.equal(200);
      const all = fullRes.body.records as UserToFineResponse[];
      expect(all.length).to.be.greaterThan(1);

      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({ referenceDates, take: 1, skip: 1 })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.records).to.deep.equal(all.slice(1, 2));
      expect(res.body._pagination).to.deep.equal({ take: 1, skip: 1, count: all.length });
    });
    it('should return 400 for invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({ referenceDates: [new Date('2021-02-12')], take: 'invalid' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_FILTER');
    });
    it('should return 400 when userType is not an array', async () => {
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({ userTypes: '39Vooooo' })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
    });
    it('should return 400 when userType is not a valid array', async () => {
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({ userTypes: ['39Voooo'] })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
    });
    it('should return 400 when referenceDate is not a valid date', async () => {
      const userTypes = [UserType.LOCAL_USER, UserType.MEMBER];
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({
          userTypes: userTypes.map((t) => UserType[t]),
          referenceDate: '39Vooooo',
        })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
    });
    it('should return 403 if not admin', async () => {
      const userTypes = [UserType.LOCAL_USER, UserType.MEMBER];
      const res = await request(ctx.app)
        .get('/fines/eligible')
        .query({ userTypes: userTypes.map((t) => UserType[t]) })
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });

  describe('DELETE /fines/{id}', () => {
    it('should delete fine if admin', async () => {
      const fine = ctx.fines[0];
      const res = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
    });
    it('should record the deleted fine in the audit log', async () => {
      // Take a fine from the handout event that DELETE /fines/handouts/{id} removes anyway.
      const fine = await Fine.findOne({
        where: { fineHandoutEvent: { id: ctx.fineHandoutEvents[1].id } },
        relations: { userFineGroup: true },
      });
      expect(fine).to.not.be.null;

      const res = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.FINE_DELETE, entityId: String(fine.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.FINE);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes).to.deep.equal({ userId: fine.userFineGroup.userId, amount: fine.amount.toObject() });

      const count = await AuditLogEntry.count({ where: { action: AuditAction.FINE_DELETE } });
      const res2 = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res2.status).to.equal(404);
      expect(await AuditLogEntry.count({ where: { action: AuditAction.FINE_DELETE } })).to.equal(count);
    });
    it('should return 404 if fine does not exist', async () => {
      const id = 9999999;
      const fine = await Fine.findOne({ where: { id } });
      expect(fine).to.be.null;

      const res = await request(ctx.app)
        .delete(`/fines/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'FINE_NOT_FOUND',
        message: 'Fine not found.',
      });
    });
    it('should return 403 if not admin', async () => {
      const fine = ctx.fines[1];
      const res = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
  });

  describe('DELETE /fines/handouts/{id}', () => {
    it('should delete fine handout event if admin', async () => {
      const fineHandoutEvent = ctx.fineHandoutEvents[1];
      const res = await request(ctx.app)
        .delete(`/fines/handouts/${fineHandoutEvent.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
    });

    it('should record the deleted handout and its fines in the audit log', async () => {
      // Hand out fines of our own, so deleting them leaves the seeded state as it was.
      const created = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date() });
      expect(created.status).to.equal(201);
      const event = created.body as FineHandoutEventResponse;
      expect(event.fines.length).to.be.greaterThan(0);
      // MariaDB stores the reference date without milliseconds.
      const { referenceDate } = await FineHandoutEvent.findOneByOrFail({ id: event.id });

      const res = await request(ctx.app)
        .delete(`/fines/handouts/${event.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.FINE_HANDOUT_DELETE, entityId: String(event.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.FINE_HANDOUT_EVENT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      expect(entry.changes.referenceDate).to.equal(referenceDate.toISOString());
      const expectedFines = event.fines.map((f) => ({ fineId: f.id, userId: f.user.id, amount: f.amount }));
      const sortById = (a: { fineId: number }, b: { fineId: number }) => a.fineId - b.fineId;
      expect((entry.changes.fines as { fineId: number }[]).slice().sort(sortById))
        .to.deep.equal(expectedFines.sort(sortById));
    });

    it('should return 409 and delete nothing if a fined user is deleted', async () => {
      // Hand out fines of our own, so deleting them leaves the seeded state as it was.
      const created = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date() });
      expect(created.status).to.equal(201);
      const event = created.body as FineHandoutEventResponse;
      expect(event.fines.length).to.be.greaterThan(1);

      // The last fine, so the other fines are already removed when the deletion is refused.
      const fine = event.fines[event.fines.length - 1];
      const nrTransfers = await Transfer.count();
      await User.update(fine.user.id, { deleted: true });

      const fineRes = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(fineRes.status).to.equal(409);
      expect(fineRes.body.code).to.equal('USER_DELETED');

      const handoutRes = await request(ctx.app)
        .delete(`/fines/handouts/${event.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(handoutRes.status).to.equal(409);
      expect(handoutRes.body.code).to.equal('USER_DELETED');

      expect(await Fine.count({ where: { fineHandoutEvent: { id: event.id } } })).to.equal(event.fines.length);
      expect(await Transfer.count()).to.equal(nrTransfers);

      // A fine of another user in the same round can still be deleted.
      const otherRes = await request(ctx.app)
        .delete(`/fines/${event.fines[0].id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(otherRes.status).to.equal(204);

      await User.update(fine.user.id, { deleted: false });
      const cleanup = await request(ctx.app)
        .delete(`/fines/handouts/${event.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(cleanup.status).to.equal(204);
    });

    it('should return 404 if fine handout event does not exist', async () => {
      const id = 9999999;
      const fineHandoutEvent = await FineHandoutEvent.findOne({ where: { id } });
      expect(fineHandoutEvent).to.be.null;

      const res = await request(ctx.app)
        .delete(`/fines/handouts/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'FINE_HANDOUT_EVENT_NOT_FOUND',
        message: 'Fine handout event not found.',
      });
    });

    it('should return 403 if not admin', async () => {
      const fineHandoutEvent = ctx.fineHandoutEvents[0];
      const res = await request(ctx.app)
        .delete(`/fines/handouts/${fineHandoutEvent.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
    });
  });

  describe('POST /fines/handouts', () => {
    it('should return 400 for a deleted user', async () => {
      const deleted = await User.save(Object.assign(new User(), {
        firstName: 'Deleted', type: UserType.MEMBER, active: false, deleted: true,
      }));
      try {
        const res = await request(ctx.app)
          .post('/fines/handouts')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ userIds: [deleted.id], referenceDate: new Date() });
        expect(res.status).to.equal(400);
      } finally {
        await User.delete(deleted.id);
      }
    });
    it('should correctly hand out fines to given users', async () => {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date() });
      expect(res.status).to.equal(201);

      const fineHandoutEventResponse = res.body as FineHandoutEventResponse;

      const validation = ctx.specification.validateModel('FineHandoutEventResponse', fineHandoutEventResponse, false, true);
      expect(validation.valid).to.be.true;
      expect(fineHandoutEventResponse.createdBy.id).to.equal(ctx.adminUser.id);
      const total = fineHandoutEventResponse.fines.reduce((sum, fine) => sum + fine.amount.amount, 0);
      expect(total).to.be.greaterThan(0);
      expect(fineHandoutEventResponse.totalAmount.amount).to.equal(total);

      const single = await request(ctx.app)
        .get(`/fines/handouts/${fineHandoutEventResponse.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(single.body.createdBy.id).to.equal(ctx.adminUser.id);
      expect(single.body.totalAmount).to.deep.equal(fineHandoutEventResponse.totalAmount);
      const all = await request(ctx.app)
        .get('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const listed = (all.body.records as BaseFineHandoutEventResponse[])
        .find((event) => event.id === fineHandoutEventResponse.id);
      expect(listed.createdBy.id).to.equal(ctx.adminUser.id);
      expect(listed.totalAmount).to.deep.equal(fineHandoutEventResponse.totalAmount);
    });
    it('should record the handout in the audit log', async () => {
      const userIds = ctx.users.map((u) => u.id);
      const referenceDate = new Date();
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds, referenceDate });
      expect(res.status).to.equal(201);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.FINE_HANDOUT, entityId: String(res.body.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.FINE_HANDOUT_EVENT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
      const finedIds = (res.body as FineHandoutEventResponse).fines.map((f) => f.user.id);
      expect(finedIds.length).to.be.greaterThan(0);
      expect(finedIds.length).to.be.lessThan(userIds.length);
      expect(entry.changes).to.deep.equal({ userIds: finedIds, referenceDate: referenceDate.toISOString() });
    });
    it('should hand out no fines when the audit entry cannot be written', async () => {
      const eventCount = await FineHandoutEvent.count();
      const fineCount = await Fine.count();
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit insert failed'));
      try {
        const res = await request(ctx.app)
          .post('/fines/handouts')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date() });
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }
      expect(await FineHandoutEvent.count()).to.equal(eventCount);
      expect(await Fine.count()).to.equal(fineCount);
    });
    it('should return 403 if user is not admin', async () => {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date() });
      expect(res.status).to.equal(403);
    });
    it('should return 400 if userIds is not a list', async () => {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: '39Vooo' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if list of userIds is invalid', async () => {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ['WieDitLeestTrektBak'] });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if userIds contains a non-existent user ID', async () => {
      const validId = ctx.users[0].id;
      const invalidId = 9999999;
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [validId, invalidId], referenceDate: new Date() });
      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors[0]).to.include(`User with ID ${invalidId} does not exist.`);
    });
    it('should accept the moment of the previous handout as reference date', async () => {
      const previous = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [], referenceDate: new Date() });
      expect(previous.status).to.equal(201);

      const referenceDate = (previous.body as FineHandoutEventResponse).createdAt;
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate });
      expect(res.status).to.equal(201);

      const fineHandoutEventResponse = res.body as FineHandoutEventResponse;
      expect(fineHandoutEventResponse.referenceDate).to.equal(referenceDate);
    });
    it('should return 409 if fines were already handed out after the reference date', async () => {
      const eventCount = await FineHandoutEvent.count();
      const fineCount = await Fine.count();
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date('2021-02-12') });
      expect(res.status).to.equal(409);
      expect(res.body.code).to.equal('FINES_ALREADY_HANDED_OUT');
      expect(ctx.specification.validateModel('DebtorErrorResponse', res.body, false, true).valid).to.be.true;
      expect(await FineHandoutEvent.count()).to.equal(eventCount);
      expect(await Fine.count()).to.equal(fineCount);
    });
    it('should return 400 if the reference date is in the future', async () => {
      const eventCount = await FineHandoutEvent.count();
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date(Date.now() + 60 * 60 * 1000) });
      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(await FineHandoutEvent.count()).to.equal(eventCount);
    });
    it('should return 400 if no reference date', async () => {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id) });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if invalid reference date', async () => {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: 'InvalidDate' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if reference date is a list', async () => {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: ['InvalidDate'] });
      expect(res.status).to.equal(400);
    });
    it('should return empty list of fines if no userIds given', async function () {
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [], referenceDate: new Date()  });
      expect(res.status).to.equal(201);

      const fineHandoutEventResponse = res.body as FineHandoutEventResponse;
      expect(fineHandoutEventResponse.fines.length).to.equal(0);
    });
  });

  describe('POST /fines/notify', () => {
    it('should notify users with given ID', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date() });
      expect(res.status).to.equal(204);

      const body = res.body as FineHandoutEventResponse;
      expect(body).to.be.empty;
      expect(sendNotifyFake.callCount).to.be.at.least(1);
    });
    it('should return 403 if user is not admin', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: new Date() });
      expect(res.status).to.equal(403);
    });
    it('should return 400 if userIds is not a list', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: '39Vooo' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if list of userIds is invalid', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ['WieDitLeestTrektBak'] });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if userIds contains a non-existent user ID', async () => {
      const validId = ctx.users[0].id;
      const invalidId = 9999999;
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [validId, invalidId], referenceDate: new Date() });
      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors[0]).to.include(`User with ID ${invalidId} does not exist.`);
    });
    it('should return 400 if no reference date', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id) });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if invalid reference date', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: 'InvalidDate' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if reference date is a list', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id), referenceDate: ['InvalidDate'] });
      expect(res.status).to.equal(400);
    });
  });

  describe('POST /fines/notify/debt', () => {
    it('should remind users with given ID', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify/debt')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ctx.users.map((u) => u.id) });
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;
      expect(sendNotifyFake.callCount).to.be.at.least(1);
    });
    it('should return 403 if user is not admin', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify/debt')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ userIds: ctx.users.map((u) => u.id) });
      expect(res.status).to.equal(403);
    });
    it('should return 400 if userIds is not a list', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify/debt')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: '39Vooo' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if list of userIds is invalid', async () => {
      const res = await request(ctx.app)
        .post('/fines/notify/debt')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: ['WieDitLeestTrektBak'] });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if userIds contains a non-existent user ID', async () => {
      const validId = ctx.users[0].id;
      const invalidId = 9999999;
      const res = await request(ctx.app)
        .post('/fines/notify/debt')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [validId, invalidId] });
      expect(res.status).to.equal(400);
      expect(res.body.valid).to.be.false;
      expect(res.body.errors[0]).to.include(`User with ID ${invalidId} does not exist.`);
    });
  });

  describe('GET /fines/report', () => {
    it('should return report', async () => {
      const fromDate = new Date('2021-01-01');
      const tillDate = new Date();

      const res = await request(ctx.app)
        .get('/fines/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(200);

      const report = res.body as FineReportPreviewResponse;
      expect(report.fromDate).to.equal(fromDate.toISOString());
      expect(report.toDate).to.equal(tillDate.toISOString());
      expect(report).to.not.have.property('id');
      expect(report).to.not.have.property('reference');
      expect(report).to.not.have.property('createdBy');
      expect(report.totalInclVat).to.be.an('object');
      expect(report.totalExclVat).to.be.an('object');
      expect(report.vatAmount).to.be.an('object');
      expect(report.vatPercentage).to.equal(21);
      expect(report.handedOut).to.be.an('object');
      expect(report.waived).to.be.an('object');
      expect(report.count).to.be.a('number');
      expect(report.waivedCount).to.be.a('number');
    });

    it('should return correct model', async () => {
      const fromDate = new Date('2021-01-01');
      const tillDate = new Date();
      const res = await request(ctx.app)
        .get('/fines/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(200);

      const report = res.body as FineReportPreviewResponse;
      const validation = ctx.specification.validateModel('FineReportPreviewResponse', report, false, true);
      expect(validation.valid).to.be.true;
    });

    it('should return 400 if fromDate is not a valid date', async () => {
      const fromDate = '39Vooooo';
      const tillDate = new Date();
      const res = await request(ctx.app)
        .get('/fines/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(400);
    });

    it('should return 400 if tillDate is not a valid date', async () => {
      const fromDate = new Date();
      const tillDate = '39Vooooo';
      const res = await request(ctx.app)
        .get('/fines/report')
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
        .get('/fines/report')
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
        .get('/fines/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(400);
    });

    it('should return 403 if not admin', async () => {
      const fromDate = new Date();
      const tillDate = new Date();
      const res = await request(ctx.app)
        .get('/fines/report')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(403);
    });
  });

  describe('fine report endpoints', () => {
    const referenceDate = new Date('2021-02-12');

    async function setTransferCreatedAt(transferId: number, date: Date): Promise<void> {
      await ctx.connection.query(
        'UPDATE `transfer` SET `createdAt` = ? WHERE `id` = ?',
        [toMySQLString(date), transferId],
      );
    }

    function eligibleUsers(): User[] {
      return ctx.users.filter((user) => calculateBalance(
        user,
        ctx.transactions,
        ctx.subTransactions,
        ctx.transfersInclFines,
        referenceDate,
      ).amount.getAmount() <= -500);
    }

    async function makeFineEvent(transferDate?: Date, userIndex = 0) {
      const users = eligibleUsers();
      expect(users.length).to.be.greaterThan(userIndex);
      const user = users[userIndex];
      await ctx.connection.query(
        'UPDATE `fine_handout_event` SET `createdAt` = ?',
        [toMySQLString(new Date('2020-01-01'))],
      );
      const res = await request(ctx.app)
        .post('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ userIds: [user.id], referenceDate });
      expect(res.status).to.equal(201);
      const event = res.body as FineHandoutEventResponse;
      expect(event.fines).to.have.lengthOf(1);
      const fine = await Fine.findOne({
        where: { id: event.fines[0].id },
        relations: { transfer: true, userFineGroup: true },
      });
      expect(fine).to.not.be.null;
      if (transferDate) await setTransferCreatedAt(fine.transfer.id, transferDate);
      return { event, fine, user };
    }

    function postReport(fromDate: Date, toDate: Date, reference: string) {
      return request(ctx.app)
        .post('/fines/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          fromDate: fromDate.toISOString(),
          toDate: toDate.toISOString(),
          reference,
        });
    }

    afterEach(async () => {
      await ctx.connection.query('DELETE FROM `fine_report_pdf`');
      await ctx.connection.query('DELETE FROM `fine_report`');
    });

    it('should no longer serve the old report pdf endpoint', async () => {
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({
          fromDate: new Date(Date.now() - 86400000),
          tillDate: new Date(),
        });
      expect(res.status).to.be.oneOf([404, 405]);
      expect(res.status).to.not.equal(200);
    });

    it('should store a fine report with figures, reference, audit entry and PDF', async () => {
      const fromDate = new Date('2015-01-01T00:00:00.000Z');
      const toDate = new Date('2015-03-01T00:00:00.000Z');
      const { fine } = await makeFineEvent(new Date('2015-02-01T12:00:00.000Z'));
      const compileStub = sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

      const res = await postReport(fromDate, toDate, 'Annual report');
      expect(res.status).to.equal(201);

      const report = res.body as FineReportResponse;
      const validation = ctx.specification.validateModel('FineReportResponse', report, false, true);
      expect(validation.valid).to.be.true;
      expect(report.fromDate).to.equal(fromDate.toISOString());
      expect(report.toDate).to.equal(toDate.toISOString());
      expect(report.reference).to.equal('Annual report');
      expect(report.createdBy.id).to.equal(ctx.adminUser.id);
      expect(report.count).to.equal(1);
      expect(report.handedOut.amount).to.equal(fine.amount.getAmount());
      expect(report.waivedCount).to.equal(0);
      expect(report.waived.amount).to.equal(0);
      expect(report.vatPercentage).to.equal(21);
      const totalIncl = fine.amount.getAmount();
      const expectedSplit = splitVat(totalIncl, 21);
      expect(report.totalInclVat.amount).to.equal(totalIncl);
      expect(report.totalExclVat.amount).to.equal(expectedSplit.exclVat);
      expect(report.vatAmount.amount).to.equal(expectedSplit.vat);

      expect(compileStub).to.have.been.calledOnce;
      const stored = await FineReport.findOne({
        where: { id: report.id },
        relations: { pdfs: true },
      });
      expect(stored).to.not.be.null;
      expect(stored.pdfs).to.have.lengthOf(1);
      expect(stored.pdfs[0].downloadName).to.be.a('string').and.not.be.empty;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.FINE_REPORT_CREATE, entityId: String(report.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.FINE_REPORT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);
    });

    it('should return 400 for invalid report bodies and periods', async () => {
      const before = await FineReport.count();
      const invalidBodies = [
        { fromDate: '2014-01-01T00:00:00.000Z', toDate: '2014-02-01T00:00:00.000Z' },
        { fromDate: 'not-a-date', toDate: '2014-02-01T00:00:00.000Z', reference: 'Reference' },
        { fromDate: '2014-01-01T00:00:00.000Z', toDate: '2014-02-01T00:00:00.000Z', reference: '   ' },
        { fromDate: '2014-01-01T00:00:00.000Z', toDate: '2014-02-01T00:00:00.000Z', reference: 'x'.repeat(256) },
      ];
      for (const body of invalidBodies) {
        const res = await request(ctx.app)
          .post('/fines/reports')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(body);
        expect(res.status).to.equal(400);
      }

      const reversed = await request(ctx.app)
        .post('/fines/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ fromDate: '2014-02-01T00:00:00.000Z', toDate: '2014-01-01T00:00:00.000Z', reference: 'Reference' });
      expect(reversed.status).to.equal(400);
      expect(reversed.body.code).to.equal('INVALID_DATE_RANGE');

      expect(await FineReport.count()).to.equal(before);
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
      await new DebtorService().createFineReport({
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
        message: 'The report period overlaps an existing fine report.',
      });

      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const adjacent = await postReport(
        baseTo,
        new Date('2016-05-01T00:00:00.000Z'),
        'Adjacent report',
      );
      expect(adjacent.status).to.equal(201);
      expect(ctx.specification.validateModel('FineReportResponse', adjacent.body, false, true).valid).to.be.true;
    });

    it('should list stored reports newest first and paginate', async () => {
      const service = new DebtorService();
      const first = await service.createFineReport({
        fromDate: new Date('2012-01-01T00:00:00.000Z'),
        toDate: new Date('2012-02-01T00:00:00.000Z'),
        reference: 'List older',
      }, ctx.adminUser);
      const second = await service.createFineReport({
        fromDate: new Date('2012-02-01T00:00:00.000Z'),
        toDate: new Date('2012-03-01T00:00:00.000Z'),
        reference: 'List newer',
      }, ctx.adminUser);

      const all = await request(ctx.app)
        .get('/fines/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 500 });
      expect(all.status).to.equal(200);
      const validation = ctx.specification.validateModel('PaginatedFineReportResponse', all.body, false, true);
      expect(validation.valid).to.be.true;
      const records = all.body.records as FineReportResponse[];
      expect(records[0].id).to.equal(second.id);
      expect(records[1].id).to.equal(first.id);
      expect(records.every((record) => record.createdBy.id === ctx.adminUser.id)).to.be.true;

      const page = await request(ctx.app)
        .get('/fines/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 1, skip: 1 });
      expect(page.status).to.equal(200);
      expect(ctx.specification.validateModel('PaginatedFineReportResponse', page.body, false, true).valid).to.be.true;
      expect(page.body.records).to.deep.equal([records[1]]);
      expect(page.body._pagination).to.deep.equal({ take: 1, skip: 1, count: records.length });
    });

    it('should return a stored fine report by id and 404 when unknown', async () => {
      const report = await new DebtorService().createFineReport({
        fromDate: new Date('2011-01-01T00:00:00.000Z'),
        toDate: new Date('2011-02-01T00:00:00.000Z'),
        reference: 'Lookup report',
      }, ctx.adminUser);

      const res = await request(ctx.app)
        .get(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('FineReportResponse', res.body, false, true).valid).to.be.true;
      expect(res.body.id).to.equal(report.id);
      expect(res.body.reference).to.equal('Lookup report');
      expect(res.body.createdBy.id).to.equal(ctx.adminUser.id);

      const missing = await request(ctx.app)
        .get('/fines/reports/9999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'FINE_REPORT_NOT_FOUND',
        message: 'Fine report not found.',
      });
    });

    it('should download the stored pdf and reuse it', async () => {
      const report = await new DebtorService().createFineReport({
        fromDate: new Date('2010-01-01T00:00:00.000Z'),
        toDate: new Date('2010-02-01T00:00:00.000Z'),
        reference: 'Pdf report',
      }, ctx.adminUser);
      const pdfBytes = Buffer.from('%PDF-1.4 fine report');
      const compileStub = sandbox.stub(PdfCompiler, 'compile').resolves(pdfBytes);

      const res = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.include('application/pdf');
      expect(res.headers['content-disposition']).to.include(`fine-report-${report.id}.pdf`);
      expect(Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text)).to.deep.equal(pdfBytes);
      expect(compileStub).to.have.been.calledOnce;
      const stored = await FineReport.findOne({
        where: { id: report.id },
        relations: { pdfs: true },
      });
      expect(stored.pdfs).to.have.lengthOf(1);

      const second = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(second.status).to.equal(200);
      expect(Buffer.isBuffer(second.body) ? second.body : Buffer.from(second.text)).to.deep.equal(pdfBytes);
      expect(compileStub).to.have.been.calledOnce;

      const missing = await request(ctx.app)
        .get('/fines/reports/9999999/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'FINE_REPORT_NOT_FOUND',
        message: 'Fine report not found.',
      });
    });

    it('should return 502 if pdf generation fails', async () => {
      const report = await new DebtorService().createFineReport({
        fromDate: new Date('2009-01-01T00:00:00.000Z'),
        toDate: new Date('2009-02-01T00:00:00.000Z'),
        reference: 'Broken pdf',
      }, ctx.adminUser);
      sandbox.stub(PdfCompiler, 'compile').rejects(new PdfError('Failed to generate PDF'));

      const res = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(502);
      expect(res.body).to.deep.equal({
        code: 'PDF_SERVICE_FAILED',
        message: 'PDF Generator service failed.',
      });
    });

    it('should return 403 for non-admin report requests', async () => {
      const report = await new DebtorService().createFineReport({
        fromDate: new Date('2017-01-01T00:00:00.000Z'),
        toDate: new Date('2017-02-01T00:00:00.000Z'),
        reference: 'Admin only',
      }, ctx.adminUser);
      const forbidden = {
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      };

      const list = await request(ctx.app)
        .get('/fines/reports')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(list.status).to.equal(403);
      expect(list.body).to.deep.equal(forbidden);

      const single = await request(ctx.app)
        .get(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(single.status).to.equal(403);
      expect(single.body).to.deep.equal(forbidden);

      const pdf = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(pdf.status).to.equal(403);
      expect(pdf.body).to.deep.equal(forbidden);

      const patch = await request(ctx.app)
        .patch(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({ reference: 'Changed' });
      expect(patch.status).to.equal(403);
      expect(patch.body).to.deep.equal(forbidden);

      const pdfs = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(pdfs.status).to.equal(403);
      expect(pdfs.body).to.deep.equal(forbidden);

      const download = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs/1/download`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(download.status).to.equal(403);
      expect(download.body).to.deep.equal(forbidden);

      const create = await request(ctx.app)
        .post('/fines/reports')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send({
          fromDate: new Date('2017-03-01T00:00:00.000Z').toISOString(),
          toDate: new Date('2017-04-01T00:00:00.000Z').toISOString(),
          reference: 'Admin only',
        });
      expect(create.status).to.equal(403);
      expect(create.body).to.deep.equal(forbidden);
    });

    it('should correct the reference of a stored report and keep its period and totals', async () => {
      const fromDate = new Date('2001-01-01T00:00:00.000Z');
      const toDate = new Date('2001-03-01T00:00:00.000Z');
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const created = await postReport(fromDate, toDate, 'Initial reference');
      expect(created.status).to.equal(201);
      const before = created.body as FineReportResponse;

      const patch = await request(ctx.app)
        .patch(`/fines/reports/${before.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: '  Corrected reference  ' });
      expect(patch.status).to.equal(200);
      const updated = patch.body as FineReportResponse;
      const validation = ctx.specification.validateModel('FineReportResponse', updated, false, true);
      expect(validation.valid).to.be.true;
      expect(updated.reference).to.equal('Corrected reference');
      expect(updated.cancelledAt).to.be.null;
      expect(updated.version).to.equal(before.version + 1);
      expect(updated.fromDate).to.equal(before.fromDate);
      expect(updated.toDate).to.equal(before.toDate);
      expect(updated.totalInclVat).to.deep.equal(before.totalInclVat);
      expect(updated.totalExclVat).to.deep.equal(before.totalExclVat);
      expect(updated.vatAmount).to.deep.equal(before.vatAmount);
      expect(updated.vatPercentage).to.equal(before.vatPercentage);
      expect(updated.count).to.equal(before.count);
      expect(updated.handedOut).to.deep.equal(before.handedOut);
      expect(updated.waivedCount).to.equal(before.waivedCount);
      expect(updated.waived).to.deep.equal(before.waived);

      const put = await request(ctx.app)
        .put(`/fines/reports/${before.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: 'Changed again' });
      expect(put.status).to.be.oneOf([404, 405]);
    });

    it('should return 400 for invalid reference updates and 404 for an unknown report', async () => {
      const report = await new DebtorService().createFineReport({
        fromDate: new Date('2002-01-01T00:00:00.000Z'),
        toDate: new Date('2002-03-01T00:00:00.000Z'),
        reference: 'Original reference',
      }, ctx.adminUser);

      const invalidBodies = [
        {},
        { reference: '' },
        { reference: '   ' },
        { reference: 'x'.repeat(256) },
      ];
      const invalidResponses = await Promise.all(invalidBodies.map((body) => request(ctx.app)
        .patch(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(body)));
      invalidResponses.forEach((res) => {
        expect(res.status).to.equal(400);
      });

      const stored = await FineReport.findOne({ where: { id: report.id } });
      expect(stored.reference).to.equal('Original reference');

      const missing = await request(ctx.app)
        .patch('/fines/reports/9999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: 'Missing report' });
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'FINE_REPORT_NOT_FOUND',
        message: 'Fine report not found.',
      });
    });

    it('should keep every pdf version when the reference changes', async () => {
      const bytesA = Buffer.from('%PDF-1.4 first version');
      const bytesB = Buffer.from('%PDF-1.4 second version');
      const compileStub = sandbox.stub(PdfCompiler, 'compile');
      compileStub.onFirstCall().resolves(bytesA);
      compileStub.onSecondCall().resolves(bytesB);

      const created = await postReport(
        new Date('2003-01-01T00:00:00.000Z'),
        new Date('2003-03-01T00:00:00.000Z'),
        'First reference',
      );
      expect(created.status).to.equal(201);
      const report = created.body as FineReportResponse;

      const patched = await request(ctx.app)
        .patch(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: 'Second reference' });
      expect(patched.status).to.equal(200);
      expect(patched.body.reference).to.equal('Second reference');

      const list = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(list.status).to.equal(200);
      expect(list.body).to.have.lengthOf(2);
      const [newerVersion, olderVersion] = list.body;
      expect(newerVersion.id).to.be.greaterThan(olderVersion.id);
      [newerVersion, olderVersion].forEach((version) => {
        expect(Object.keys(version).sort()).to.deep.equal(['createdAt', 'id']);
        expect(version.createdAt).to.be.a('string');
      });

      const newer = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs/${newerVersion.id}/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(newer.status).to.equal(200);
      expect(newer.headers['content-type']).to.include('application/pdf');
      expect(newer.headers['content-disposition'])
        .to.include(`fine-report-${report.id}-${newerVersion.id}.pdf`);
      expect(Buffer.isBuffer(newer.body) ? newer.body : Buffer.from(newer.text)).to.deep.equal(bytesB);

      const older = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs/${olderVersion.id}/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(older.status).to.equal(200);
      expect(older.headers['content-type']).to.include('application/pdf');
      expect(older.headers['content-disposition'])
        .to.include(`fine-report-${report.id}-${olderVersion.id}.pdf`);
      expect(Buffer.isBuffer(older.body) ? older.body : Buffer.from(older.text)).to.deep.equal(bytesA);

      const current = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(current.status).to.equal(200);
      expect(Buffer.isBuffer(current.body) ? current.body : Buffer.from(current.text)).to.deep.equal(bytesB);
    });

    it('should return 404 for unknown fine report pdfs and pdfs of another report', async () => {
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const firstCreated = await postReport(
        new Date('2005-01-01T00:00:00.000Z'),
        new Date('2005-03-01T00:00:00.000Z'),
        'First pdf report',
      );
      expect(firstCreated.status).to.equal(201);
      const first = firstCreated.body as FineReportResponse;

      const secondCreated = await postReport(
        new Date('2005-03-01T00:00:00.000Z'),
        new Date('2005-05-01T00:00:00.000Z'),
        'Second pdf report',
      );
      expect(secondCreated.status).to.equal(201);
      const second = secondCreated.body as FineReportResponse;

      const missingList = await request(ctx.app)
        .get('/fines/reports/9999999/pdfs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missingList.status).to.equal(404);
      expect(missingList.body).to.deep.equal({
        code: 'FINE_REPORT_NOT_FOUND',
        message: 'Fine report not found.',
      });

      const missingDownload = await request(ctx.app)
        .get('/fines/reports/9999999/pdfs/1/download')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missingDownload.status).to.equal(404);
      expect(missingDownload.body).to.deep.equal({
        code: 'FINE_REPORT_NOT_FOUND',
        message: 'Fine report not found.',
      });

      const unknownPdf = await request(ctx.app)
        .get(`/fines/reports/${first.id}/pdfs/9999999/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(unknownPdf.status).to.equal(404);
      expect(unknownPdf.body).to.deep.equal({
        code: 'PDF_NOT_FOUND',
        message: 'Fine report PDF not found.',
      });

      const otherVersions = await request(ctx.app)
        .get(`/fines/reports/${second.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(otherVersions.status).to.equal(200);
      expect(otherVersions.body).to.have.lengthOf(1);

      const otherPdf = await request(ctx.app)
        .get(`/fines/reports/${first.id}/pdfs/${otherVersions.body[0].id}/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(otherPdf.status).to.equal(404);
      expect(otherPdf.body).to.deep.equal({
        code: 'PDF_NOT_FOUND',
        message: 'Fine report PDF not found.',
      });
    });

    it('should keep the change when storing the pdf fails', async () => {
      const compileStub = sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      compileStub.onCall(0).rejects(new PdfError('Failed to generate PDF'));
      compileStub.onCall(1).rejects(new PdfError('Failed to generate PDF'));
      const report = await new DebtorService().createFineReport({
        fromDate: new Date('2007-01-01T00:00:00.000Z'),
        toDate: new Date('2007-03-01T00:00:00.000Z'),
        reference: 'Before failure',
      }, ctx.adminUser);

      const patch = await request(ctx.app)
        .patch(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: 'After failure' });
      expect(patch.status).to.equal(200);
      expect(patch.body.reference).to.equal('After failure');

      const deleted = await request(ctx.app)
        .delete(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleted.status).to.equal(204);
      expect(compileStub).to.have.been.calledTwice;

      const pdf = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdf`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(pdf.status).to.equal(200);
      expect(pdf.headers['content-type']).to.include('application/pdf');
      expect(Buffer.isBuffer(pdf.body) ? pdf.body : Buffer.from(pdf.text))
        .to.deep.equal(Buffer.from('PDF content'));
      expect(compileStub).to.have.been.calledThrice;

      const versions = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(versions.status).to.equal(200);
      expect(versions.body).to.have.lengthOf(1);
      expect(Object.keys(versions.body[0]).sort()).to.deep.equal(['createdAt', 'id']);
    });

    it('should return 400 for dates that are not strict ISO 8601 and 201 for a plain date period', async () => {
      const invalidDates: unknown[] = [
        '1',
        '2026',
        '01/02/2020',
        '2020-02-30',
        '2020-01-01T12:00:00',
        20200101,
      ];
      for (const invalidDate of invalidDates) {
        const asFrom = await request(ctx.app)
          .post('/fines/reports')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            fromDate: invalidDate,
            toDate: '2014-02-01T00:00:00.000Z',
            reference: 'Invalid date',
          });
        expect(asFrom.status).to.equal(400);
        expect(asFrom.body.code).to.equal('VALIDATION_ERROR');

        const asTo = await request(ctx.app)
          .post('/fines/reports')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            fromDate: '2014-01-01T00:00:00.000Z',
            toDate: invalidDate,
            reference: 'Invalid date',
          });
        expect(asTo.status).to.equal(400);
        expect(asTo.body.code).to.equal('VALIDATION_ERROR');
      }

      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const valid = await request(ctx.app)
        .post('/fines/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({
          fromDate: '2006-01-01',
          toDate: '2006-02-01',
          reference: 'Plain dates',
        });
      expect(valid.status).to.equal(201);
      expect(valid.body.fromDate).to.equal('2006-01-01T00:00:00.000Z');
      expect(valid.body.toDate).to.equal('2006-02-01T00:00:00.000Z');
    });

    it('should return 409 VAT_GROUP_NOT_CONFIGURED for reports without a high VAT group', async () => {
      const originalHighVatGroupId = ServerSettingsStore.getInstance().getSetting('highVatGroupId');
      await ServerSettingsStore.getInstance().setSetting('highVatGroupId', -1);
      try {
        const expected = {
          code: 'VAT_GROUP_NOT_CONFIGURED',
          message: 'The high VAT group is not set in the server settings, or it is deleted.',
        };
        const preview = await request(ctx.app)
          .get('/fines/report')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query({ fromDate: '2022-01-01', tillDate: '2022-03-01' });
        expect(preview.status).to.equal(409);
        expect(preview.body).to.deep.equal(expected);

        const create = await request(ctx.app)
          .post('/fines/reports')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({
            fromDate: '2022-01-01',
            toDate: '2022-03-01',
            reference: 'No VAT group',
          });
        expect(create.status).to.equal(409);
        expect(create.body).to.deep.equal(expected);
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', originalHighVatGroupId);
      }
    });

    it('should cancel a stored fine report, keeping its pdfs and freeing its period and fines', async () => {
      const fromDate = new Date('2004-01-01T00:00:00.000Z');
      const toDate = new Date('2004-03-01T00:00:00.000Z');
      const { fine } = await makeFineEvent(new Date('2004-02-01T12:00:00.000Z'), 1);
      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));

      const created = await postReport(fromDate, toDate, 'Report to cancel');
      expect(created.status).to.equal(201);
      const report = created.body as FineReportResponse;
      const pdfRowsBefore = await ctx.connection.query(
        'SELECT `id` FROM `fine_report_pdf` WHERE `fineReportId` = ?',
        [report.id],
      );
      expect(pdfRowsBefore).to.have.lengthOf(1);

      const reportedFine = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(reportedFine.status).to.equal(409);
      expect(reportedFine.body).to.deep.equal({
        code: 'REPORTED_FINE',
        message: 'Fine is included in a stored fine report.',
      });

      const deleteReport = await request(ctx.app)
        .delete(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleteReport.status).to.equal(204);

      const cancelled = await request(ctx.app)
        .get(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(cancelled.status).to.equal(200);
      expect(ctx.specification.validateModel('FineReportResponse', cancelled.body, false, true).valid).to.be.true;
      const cancelledAt = cancelled.body.cancelledAt as string;
      expect(cancelledAt).to.be.a('string');
      expect(new Date(cancelledAt).toISOString()).to.equal(cancelledAt);

      const list = await request(ctx.app)
        .get('/fines/reports')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 500 });
      expect(list.status).to.equal(200);
      const listed = (list.body.records as FineReportResponse[]).find((record) => record.id === report.id);
      expect(listed).to.not.be.undefined;
      expect(listed.cancelledAt).to.be.a('string');

      const versions = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(versions.status).to.equal(200);
      expect(versions.body).to.have.lengthOf(2);

      const pdfRowsAfter = await ctx.connection.query(
        'SELECT `id` FROM `fine_report_pdf` WHERE `fineReportId` = ?',
        [report.id],
      );
      expect(pdfRowsAfter).to.have.lengthOf(2);

      const latestPdf = await request(ctx.app)
        .get(`/fines/reports/${report.id}/pdfs/${versions.body[0].id}/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);
      expect(latestPdf.status).to.equal(200);
      expect(latestPdf.headers['content-type']).to.include('application/pdf');
      expect(latestPdf.headers['content-disposition'])
        .to.include(`fine-report-${report.id}-${versions.body[0].id}.pdf`);

      const secondDelete = await request(ctx.app)
        .delete(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(secondDelete.status).to.equal(409);
      expect(secondDelete.body).to.deep.equal({
        code: 'FINE_REPORT_CANCELLED',
        message: 'Fine report is cancelled.',
      });

      const patchCancelled = await request(ctx.app)
        .patch(`/fines/reports/${report.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ reference: 'Changed after cancel' });
      expect(patchCancelled.status).to.equal(409);
      expect(patchCancelled.body).to.deep.equal({
        code: 'FINE_REPORT_CANCELLED',
        message: 'Fine report is cancelled.',
      });

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.FINE_REPORT_DELETE, entityId: String(report.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.FINE_REPORT);
      expect(entry.actor.id).to.equal(ctx.adminUser.id);

      const deleteFine = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleteFine.status).to.equal(204);
      expect(await Fine.findOne({ where: { id: fine.id } })).to.be.null;

      const recreated = await postReport(fromDate, toDate, 'Report again');
      expect(recreated.status).to.equal(201);
      const newReport = recreated.body as FineReportResponse;

      const forbidden = await request(ctx.app)
        .delete(`/fines/reports/${newReport.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(forbidden.status).to.equal(403);
      expect(forbidden.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
      expect(await FineReport.findOne({ where: { id: newReport.id } })).to.not.be.null;

      const missing = await request(ctx.app)
        .delete('/fines/reports/9999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(missing.status).to.equal(404);
      expect(missing.body).to.deep.equal({
        code: 'FINE_REPORT_NOT_FOUND',
        message: 'Fine report not found.',
      });
    });

    it('should return 409 REPORTED_WAIVER when deleting an unreported fine would lower a reported waiver', async () => {
      const reportFrom = new Date('2019-01-01T00:00:00.000Z');
      const reportTo = new Date('2019-03-01T00:00:00.000Z');
      const { fine, user } = await makeFineEvent(new Date('2017-02-01T12:00:00.000Z'), 2);
      const beforeWaive = await Fine.findOne({
        where: { id: fine.id },
        relations: { userFineGroup: { fines: true } },
      });
      const groupTotal = beforeWaive.userFineGroup.fines.reduce(
        (sum, groupFine) => sum + groupFine.amount.getAmount(),
        0,
      );

      const waive = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({});
      expect(waive.status).to.equal(204);
      const afterWaive = await Fine.findOne({
        where: { id: fine.id },
        relations: { userFineGroup: { waivedTransfers: true } },
      });
      const waiver = afterWaive.userFineGroup.waivedTransfers.reduce(
        (latest, transfer) => (transfer.id > latest.id ? transfer : latest),
      );
      expect(waiver.amountInclVat.getAmount()).to.equal(groupTotal);
      await setTransferCreatedAt(waiver.id, new Date('2019-02-05T12:00:00.000Z'));

      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const report = await postReport(reportFrom, reportTo, 'Only a waiver in period');
      expect(report.status).to.equal(201);
      expect(report.body.count).to.equal(0);
      expect(report.body.waivedCount).to.equal(1);

      const deleteFine = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleteFine.status).to.equal(409);
      expect(deleteFine.body).to.deep.equal({
        code: 'REPORTED_WAIVER',
        message: 'Deleting this fine would require lowering a waiver covered by a stored fine report.',
      });
      expect(await Fine.findOne({ where: { id: fine.id } })).to.not.be.null;
    });

    it('should mark reported fines and handouts, protect them, and reject lowering a reported waiver', async () => {
      const fromDate = new Date('2018-01-01T00:00:00.000Z');
      const toDate = new Date('2018-03-01T00:00:00.000Z');
      const { event, fine, user } = await makeFineEvent(new Date('2018-02-01T12:00:00.000Z'), 0);

      const waive = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ amount: { amount: 50, currency: 'EUR', precision: 2 } });
      expect(waive.status).to.equal(204);
      const dbUser = await User.findOne({
        where: { id: user.id },
        relations: { currentFines: { waivedTransfers: true } },
      });
      expect(dbUser.currentFines).to.not.be.null;
      const waiver = dbUser.currentFines.waivedTransfers.find(
        (transfer) => transfer.amountInclVat.getAmount() === 50,
      );
      expect(waiver).to.not.be.undefined;
      await setTransferCreatedAt(waiver.id, new Date('2018-02-05T12:00:00.000Z'));

      sandbox.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const createRes = await postReport(fromDate, toDate, 'Reported period');
      expect(createRes.status).to.equal(201);
      const report = createRes.body as FineReportResponse;
      expect(report.count).to.equal(1);
      expect(report.handedOut.amount).to.equal(fine.amount.getAmount());
      expect(report.waivedCount).to.equal(1);
      expect(report.waived.amount).to.equal(50);

      const single = await request(ctx.app)
        .get(`/fines/handouts/${event.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(single.status).to.equal(200);
      expect(ctx.specification.validateModel('FineHandoutEventResponse', single.body, false, true).valid).to.be.true;
      expect(single.body.reported).to.be.true;
      expect(single.body.fines).to.have.lengthOf(1);
      expect(single.body.fines[0].reported).to.be.true;
      expect(ctx.specification.validateModel('FineResponse', single.body.fines[0], false, true).valid).to.be.true;

      const list = await request(ctx.app)
        .get('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ take: 500 });
      expect(list.status).to.equal(200);
      const records = list.body.records as BaseFineHandoutEventResponse[];
      const reportedEvent = records.find((record) => record.id === event.id);
      expect(reportedEvent).to.not.be.undefined;
      expect(reportedEvent.reported).to.be.true;
      const unreportedEvent = records.find((record) => record.id === ctx.fineHandoutEvents[0].id);
      expect(unreportedEvent).to.not.be.undefined;
      expect(unreportedEvent.reported).to.be.false;

      const unreportedSingle = await request(ctx.app)
        .get(`/fines/handouts/${ctx.fineHandoutEvents[0].id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(unreportedSingle.status).to.equal(200);
      expect(unreportedSingle.body.reported).to.be.false;
      unreportedSingle.body.fines.forEach((entry: { reported: boolean }) => {
        expect(entry.reported).to.be.false;
      });

      const deleteFine = await request(ctx.app)
        .delete(`/fines/${fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleteFine.status).to.equal(409);
      expect(deleteFine.body).to.deep.equal({
        code: 'REPORTED_FINE',
        message: 'Fine is included in a stored fine report.',
      });

      const deleteHandout = await request(ctx.app)
        .delete(`/fines/handouts/${event.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleteHandout.status).to.equal(409);
      expect(deleteHandout.body).to.deep.equal({
        code: 'REPORTED_FINE_HANDOUT',
        message: 'Fine handout event is included in a stored fine report.',
      });

      expect(await Fine.findOne({ where: { id: fine.id } })).to.not.be.null;
      expect(await FineHandoutEvent.findOne({ where: { id: event.id } })).to.not.be.null;

      const lowerWaiver = await request(ctx.app)
        .post(`/users/${user.id}/fines/waive`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ amount: { amount: 25, currency: 'EUR', precision: 2 } });
      expect(lowerWaiver.status).to.equal(409);
      expect(ctx.specification.validateModel('UserErrorResponse', lowerWaiver.body, false, true).valid).to.be.true;
      expect(lowerWaiver.body).to.deep.equal({
        code: 'REPORTED_WAIVER',
        message: 'Waiver would remove a reported waiver.',
      });

      const unreported = await makeFineEvent(undefined, 1);
      const deleteUnreportedFine = await request(ctx.app)
        .delete(`/fines/${unreported.fine.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleteUnreportedFine.status).to.equal(204);
      expect(await Fine.findOne({ where: { id: unreported.fine.id } })).to.be.null;

      const deleteUnreportedHandout = await request(ctx.app)
        .delete(`/fines/handouts/${unreported.event.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleteUnreportedHandout.status).to.equal(204);
      expect(await FineHandoutEvent.findOne({ where: { id: unreported.event.id } })).to.be.null;
    });
  });
});
