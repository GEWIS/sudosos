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
  FineHandoutEventResponse, FineReportResponse,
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
import DebtorService from '../../../src/service/debtor-service';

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
    // initialize test database
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    // create dummy users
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

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    // create bearer tokens
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    const adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(localUser, tokenHandler);

    const controller = new DebtorController({ specification, roleManager });
    app.use(express.json());
    app.use(fileUpload());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/fines', controller.getRouter());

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
    // Restore the default stub
    rootStubs?.mail.restore();

    // Reset the mailer, because it was created with an old, expired stub
    Mailer.reset();

    sandbox = sinon.createSandbox();
    sendNotifyFake = sandbox.spy();
    sandbox.stub(Notifier, 'getInstance').returns({
      notify: sendNotifyFake,
    } as any);
  });

  // close database connection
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
        const validation = ctx.specification.validateModel('BaseFineHandoutResponse', event, false, true);
        expect(validation.valid).to.be.true;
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

      const validation = ctx.specification.validateModel('FineHandoutResponse', fineHandoutEventResponse, false, true);
      expect(validation.valid).to.be.true;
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

      // Cleanup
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

      const validation = ctx.specification.validateModel('FineHandoutResponse', fineHandoutEventResponse, false, true);
      expect(validation.valid).to.be.true;
      expect(fineHandoutEventResponse.createdBy.id).to.equal(ctx.adminUser.id);

      const single = await request(ctx.app)
        .get(`/fines/handouts/${fineHandoutEventResponse.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(single.body.createdBy.id).to.equal(ctx.adminUser.id);
      const all = await request(ctx.app)
        .get('/fines/handouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const listed = (all.body.records as BaseFineHandoutEventResponse[])
        .find((event) => event.id === fineHandoutEventResponse.id);
      expect(listed.createdBy.id).to.equal(ctx.adminUser.id);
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

      const report = res.body as FineReportResponse;
      expect(report.fromDate).to.equal(fromDate.toISOString());
      expect(report.toDate).to.equal(tillDate.toISOString());
    });

    it('should return correct model', async () => {
      const fromDate = new Date('2021-01-01');
      const tillDate = new Date();
      const res = await request(ctx.app)
        .get('/fines/report')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(200);

      const report = res.body as FineReportResponse;
      const validation = ctx.specification.validateModel('FineReportResponse', report, false, true);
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

  describe('GET /fines/report/pdf', () => {
    let compileStub: sinon.SinonStub;

    afterEach(() => {
      if (compileStub) compileStub.restore();
      sinon.restore();
    });


    it('should return 200 if admin', async () => {
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const fromDate = new Date();
      const tillDate = new Date(fromDate.getTime() + 1000 * 60 * 60 * 24);
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate, fileType: 'PDF' });
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.equal('application/pdf');
      expect(res.headers['content-disposition']).to.match(/\.pdf"; filename\*=UTF-8''[^;]*\.pdf$/);
    });
    it('should return raw HTML without compiling when fileType is HTML', async () => {
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const fromDate = new Date();
      const tillDate = new Date(fromDate.getTime() + 1000 * 60 * 60 * 24);
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate, fileType: 'HTML' });
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.match(/^text\/html/);
      expect(res.headers['content-disposition']).to.match(/\.html"; filename\*=UTF-8''[^;]*\.html$/);
      expect(compileStub).to.not.have.been.called;
    });
    it('should default to PDF if fileType is omitted', async () => {
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const fromDate = new Date();
      const tillDate = new Date(fromDate.getTime() + 1000 * 60 * 60 * 24);
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate });
      expect(res.status).to.equal(200);
      expect(res.headers['content-type']).to.equal('application/pdf');
    });
    it('should return 502 if pdf generation fails', async () => {
      compileStub = sinon.stub(PdfCompiler, 'compile').rejects(new PdfError('Failed to generate PDF'));
      const fromDate = new Date();
      const tillDate = new Date(fromDate.getTime() + 1000 * 60 * 60 * 24);
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate, fileType: 'PDF' });
      expect(res.status).to.equal(502);
    });
    it('should return 403 if not admin', async () => {
      const fromDate = new Date();
      const tillDate = new Date();
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .query({ fromDate, tillDate, fileType: 'PDF' });
      expect(res.status).to.equal(403);
    });
    it('should return 400 if fromDate is not a valid date', async () => {
      const fromDate = '41Vooooo';
      const tillDate = new Date();
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate, fileType: 'PDF' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if tillDate is not a valid date', async () => {
      const fromDate = new Date();
      const tillDate = '41Vooooo';
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate, fileType: 'PDF' });
      expect(res.status).to.equal(400);
    });
    it('should return 400 if fromDate is not before tillDate', async () => {
      const fromDate = new Date();
      const tillDate = new Date(fromDate.getTime());
      tillDate.setDate(tillDate.getDate() - 1);
      const res = await request(ctx.app)
        .get('/fines/report/pdf')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate, tillDate, fileType: 'PDF' });
      expect(res.status).to.equal(400);
    });
  });
});
