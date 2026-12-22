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

import dinero from 'dinero.js';
import express, { Application, json } from 'express';
import { DataSource } from 'typeorm';
import { SwaggerSpecification } from 'swagger-model-validator';
import sinon from 'sinon';
import TokenHandler from '../../../src/authentication/token-handler';
import TransferRequest from '../../../src/controller/request/transfer-request';
import { TransferResponse } from '../../../src/controller/response/transfer-response';
import TransferController from '../../../src/controller/transfer-controller';
import Database from '../../../src/database/database';
import Transfer from '../../../src/entity/transactions/transfer';
import User, { UserType } from '../../../src/entity/user/user';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import RoleManager from '../../../src/rbac/role-manager';
import Swagger from '../../../src/start/swagger';
import { defaultPagination, PaginationResult } from '../../../src/helpers/pagination';
import { finishTestDB } from '../../helpers/test-helpers';
import { TransferSeeder, UserSeeder } from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import WriteOff from '../../../src/entity/transactions/write-off';
import VatGroup from '../../../src/entity/vat-group';
import Invoice from '../../../src/entity/invoices/invoice';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import Fine from '../../../src/entity/fine/fine';
import FineHandoutEvent from '../../../src/entity/fine/fineHandoutEvent';
import UserFineGroup from '../../../src/entity/fine/userFineGroup';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import TransferPdfService from '../../../src/service/pdf/transfer-pdf-service';
import { PdfError } from '../../../src/errors';
import AuditService from '../../../src/service/audit-service';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('TransferController', async (): Promise<void> => {
  let connection: DataSource;
  let app: Application;
  let ctx: {
    users: User[],
    transfers: Transfer[],
  };

  let adminAccountDeposit: Transfer;
  let localAccountDeposit: Transfer;
  let adminAccountWithdraw: Transfer;
  let localAccountWithdraw: Transfer;

  let specification: SwaggerSpecification;
  let adminToken: String;
  let token: String;
  let organMemberToken: String;
  let validRequest: TransferRequest;
  let invalidRequest: TransferRequest;

  beforeAll(async () => {
    // initialize test database
    connection = await Database.initialize();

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

    const sellerUser = {
      id: 3,
      firstName: 'Seller',
      type: UserType.LOCAL_USER,
      active: true,
      tosRequired: true,
    } as User;

    await User.save(adminUser);
    await User.save(localUser);
    await User.save(sellerUser);

    const users = await new UserSeeder().seed();
    await new TransferSeeder().seed(users);

    adminAccountDeposit = await Transfer.findOne({ where: { to: { id: adminUser.id } } });
    localAccountDeposit = await Transfer.findOne({ where: { to: { id: localUser.id } } });
    adminAccountWithdraw = await Transfer.findOne({ where: { from: { id: adminUser.id } } });
    localAccountWithdraw = await Transfer.findOne({ where: { from: { id: localUser.id } } });

    // create valid and invaled request
    validRequest = {
      amount: {
        amount: 10,
        precision: dinero.defaultPrecision,
        currency: dinero.defaultCurrency,
      },
      description: 'cool',
      fromId: 1,
      toId: null,
    };

    invalidRequest = {
      amount: {
        amount: 10,
        precision: dinero.defaultPrecision,
        currency: dinero.defaultCurrency,
      },
      description: 'cool',
      fromId: null,
      toId: null,
    };

    // start app
    app = express();
    specification = await Swagger.initialize(app);

    await ensureProductionRoles();
    const roleManager = await new RoleManager().initialize();

    // create bearer tokens
    const tokenHandler = new TokenHandler({
      algorithm: 'HS256', publicKey: 'test', privateKey: 'test', expiry: 3600,
    });
    adminToken = await signTokenFor(adminUser, tokenHandler, 'nonce admin');
    token = await signTokenFor(localUser, tokenHandler);
    organMemberToken = await signTokenFor(sellerUser, tokenHandler, '1', [adminUser]);

    const controller = new TransferController({ specification, roleManager });
    app.use(json());
    app.use(new TokenMiddleware({ tokenHandler, refreshFactor: 0.5 }).getMiddleware());
    app.use('/transfers', controller.getRouter());

    // initialize context
    ctx = {
      users,
      transfers: await Transfer.find(),
    };
  });

  afterAll(async () => {
    await finishTestDB(connection);
  });

  describe('GET /transfers', () => {
    it('should return correct model', async () => {
      const res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).to.equal(200);
      expect(specification.validateModel(
        'PaginatedTransferResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });
    it('should adhere to pagination', async () => {
      const take = 5;
      const skip = 3;
      const res = await request(app)
        .get('/transfers')
        .query({ take, skip })
        .set('Authorization', `Bearer ${adminToken}`);

      // number of banners returned is number of banners in database
      const transfers = res.body.records as TransferResponse[];
      // eslint-disable-next-line no-underscore-dangle
      const pagination = res.body._pagination as PaginationResult;

      const TransferCount = await Transfer.count();
      expect(pagination.take).to.equal(take);
      expect(pagination.skip).to.equal(skip);
      expect(pagination.count).to.equal(TransferCount);
      expect(transfers.length).to.be.at.most(take);
    });
    it('should return an HTTP 200 and all existing transfers in the database if admin', async () => {
      const res = await request(app)
        .get('/transfers/')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);

      const TransferCount = await Transfer.count();
      expect((res.body.records as TransferResponse[]).length)
        .to.equal(Math.min(TransferCount, defaultPagination()));
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${token}`);

      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
      expect(res.status).to.equal(403);
    });

    // New tests for fromDate and tillDate filtering
    it('should return correct transfers when fromDate is set', async () => {
      let fromDate = new Date(ctx.transfers[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      let res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ fromDate });
      expect(res.status).to.equal(200);

      let transfers = res.body.records as TransferResponse[];
      const pagination = parseInt(process.env.PAGINATION_DEFAULT, 10) || defaultPagination();
      expect(transfers.length).to.equal(pagination);
      transfers.forEach((t) => {
        expect(new Date(t.createdAt)).to.be.greaterThan(fromDate);
      });

      fromDate = new Date(ctx.transfers[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ fromDate });
      expect(res.status).to.equal(200);
      transfers = res.body.records as TransferResponse[];

      expect(transfers.length).to.equal(0);
    });

    it('should return 400 when fromDate is not a date', async () => {
      const res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ fromDate: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return correct transfers when tillDate is set', async () => {
      let tillDate = new Date(ctx.transfers[0].createdAt.getTime() + 1000 * 60 * 60 * 24);
      let res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ tillDate });
      expect(res.status).to.equal(200);

      let transfers = res.body.records as TransferResponse[];
      const pagination = parseInt(process.env.PAGINATION_DEFAULT, 10) || defaultPagination();
      expect(transfers.length).to.equal(pagination);
      transfers.forEach((t) => {
        expect(new Date(t.createdAt)).to.be.lessThan(tillDate);
      });

      tillDate = new Date(ctx.transfers[0].createdAt.getTime() - 1000 * 60 * 60 * 24);
      res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ tillDate });
      expect(res.status).to.equal(200);
      transfers = res.body.records as TransferResponse[];

      expect(transfers.length).to.equal(0);
    });

    it('should return 400 when tillDate is not a date', async () => {
      const res = await request(app)
        .get('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .query({ tillDate: 'Wie dit leest trekt een bak' });
      expect(res.status).to.equal(400);
    });

    it('should return only transfers from the given fromId', async () => {
      const fromId = adminAccountWithdraw.fromId;
      const res = await request(app)
        .get('/transfers')
        .query({ fromId, take: 100 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as TransferResponse[];
      expect(records.length).to.be.greaterThan(0);
      records.forEach((t) => expect(t.from.id).to.equal(fromId));
    });

    it('should return only transfers to the given toId', async () => {
      const toId = adminAccountDeposit.toId;
      const res = await request(app)
        .get('/transfers')
        .query({ toId, take: 100 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as TransferResponse[];
      expect(records.length).to.be.greaterThan(0);
      records.forEach((t) => expect(t.to.id).to.equal(toId));
    });

    it('should return 400 for an invalid category', async () => {
      const res = await request(app)
        .get('/transfers')
        .query({ category: 'notARealCategory' })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
    });

    it('should filter transfers by deposit category', async () => {
      const depositTransfer = await Transfer.save({
        fromId: null,
        toId: ctx.users[0].id,
        amountInclVat: DineroTransformer.Instance.from(300),
        description: 'Deposit category filter test',
        version: 1,
      });

      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: 'pi_category_filter_test',
        amount: DineroTransformer.Instance.from(300),
        paymentIntentStatuses: [],
        version: 1,
      });

      const deposit = await StripeDeposit.save({
        transfer: depositTransfer,
        to: ctx.users[0],
        stripePaymentIntent,
        version: 1,
      });

      depositTransfer.deposit = deposit;
      await Transfer.save(depositTransfer);

      const allDeposits = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.deposit', 'deposit')
        .getMany();

      const res = await request(app)
        .get('/transfers')
        .query({ category: 'deposit', take: 100 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      const records = res.body.records as TransferResponse[];
      expect(records.length).to.equal(allDeposits.length);
      records.forEach((r) => expect(r.deposit).to.not.be.null);
    });

    it('should return empty list for a category with no matching transfers', async () => {
      const res = await request(app)
        .get('/transfers')
        .query({ category: 'inactiveAdministrativeCost', take: 100 })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect((res.body.records as TransferResponse[]).length).to.equal(0);
    });
  });

  describe('GET /transfers/:id', () => {
    it('should return correct model', async () => {
      const res = await request(app)
        .get(`/transfers/${localAccountWithdraw.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).to.equal(200);
      const validation = specification.validateModel(
        'TransferResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
    });
    it('should return an HTTP 200 and the withdraw transfer with given id if admin', async () => {
      const res = await request(app)
        .get(`/transfers/${localAccountWithdraw.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect((res.body as TransferResponse).id).to.equal(localAccountWithdraw.id);
      expect(res.status).to.equal(200);
    });
    it('should return an HTTP 200 and the transfer with the given id if connected via organ', async () => {
      const transfer = await Transfer.findOne({ where: { to: { id: 1 } } });
      expect(transfer).to.not.be.undefined;
      const res = await request(app)
        .get(`/transfers/${transfer.id}`)
        .set('Authorization', `Bearer ${organMemberToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as TransferResponse).id).to.equal(transfer.id);
    });
    it('should return an HTTP 403 if not involved in withdraw transaction not admin', async () => {
      const res = await request(app)
        .get(`/transfers/${adminAccountWithdraw.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 200 and the deposit transfer with given id if admin', async () => {
      const res = await request(app)
        .get(`/transfers/${localAccountDeposit.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect((res.body as TransferResponse).id).to.equal(localAccountDeposit.id);
      expect(res.status).to.equal(200);
    });
    it('should return an HTTP 403 if not involved in deposit transaction not admin', async () => {
      const res = await request(app)
        .get(`/transfers/${adminAccountDeposit.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
      expect(res.status).to.equal(403);
    });
    it('should return an HTTP 404 if the transfer with the given id does not exist for admin', async () => {
      const transferCount = await Transfer.count();
      const res = await request(app)
        .get(`/transfers/${transferCount + 1}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(await Transfer.findOne({ where: { id: transferCount + 1 } })).to.be.null;
      expect(res.body).to.deep.equal({
        code: 'TRANSFER_NOT_FOUND',
        message: 'Transfer not found.',
      });
      expect(res.status).to.equal(404);
    });
    it('should return an HTTP 403 if the transfer with the given id does not exist and user is not admin', async () => {
      const transferCount = await Transfer.count();
      const res = await request(app)
        .get(`/transfers/${transferCount + 1}`)
        .set('Authorization', `Bearer ${token}`);

      expect(await Transfer.findOne({ where: { id: transferCount + 1 } })).to.be.null;
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
      expect(res.status).to.equal(403);
    });
  });

  describe('POST /transfers', () => {
    it('should store the given transfer in the database and return an HTTP 200 and the product if admin', async () => {
      const transferCount = await Transfer.count();
      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validRequest);

      expect(res.status).to.equal(201);
      const validation = specification.validateModel(
        'TransferResponse',
        res.body,
        false,
        true,
      );
      expect(validation.valid).to.be.true;
      expect(await Transfer.count()).to.equal(transferCount + 1);
      const databaseEntry = await Transfer.findOne({
        where: { id: (res.body as TransferResponse).id },
      });
      expect(databaseEntry).to.exist;
    });
    it('should clear the inactive notification flag of the sender', async () => {
      await User.update(validRequest.fromId, { inactiveNotificationSend: true });

      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validRequest);

      expect(res.status).to.equal(201);
      const sender = await User.findOne({ where: { id: validRequest.fromId } });
      expect(sender.inactiveNotificationSend).to.be.false;
    });
    it('should record the creation in the audit log', async () => {
      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(validRequest);
      expect(res.status).to.equal(201);
      const { id } = res.body as TransferResponse;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TRANSFER_CREATE, entityId: String(id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TRANSFER);
      expect(entry.actor.id).to.equal(1);
      expect(entry.changes).to.deep.equal({
        fromId: validRequest.fromId,
        toId: validRequest.toId,
        amount: validRequest.amount,
        description: validRequest.description,
        vatId: null,
        createdAt: null,
      });
    });
    it('should record the description, VAT group and date in the audit log', async () => {
      const vat = await VatGroup.save({ name: 'Audit VAT', percentage: 21, deleted: false, hidden: false });
      const createdAt = new Date('2026-01-01T12:00:00Z').toISOString();
      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...validRequest, description: '  Correction  ', vatId: vat.id, createdAt });
      expect(res.status).to.equal(201);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TRANSFER_CREATE, entityId: String((res.body as TransferResponse).id) },
      });
      expect(entry.changes).to.deep.include({ description: 'Correction', vatId: vat.id, createdAt });
    });
    it('should roll back the transfer when its audit entry fails to record', async () => {
      const transferCount = await Transfer.count();
      const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit insert failed'));
      try {
        const res = await request(app)
          .post('/transfers')
          .set('Authorization', `Bearer ${adminToken}`)
          .send(validRequest);
        expect(res.status).to.equal(500);
      } finally {
        stub.restore();
      }

      expect(await Transfer.count()).to.equal(transferCount);
    });
    it('should return an HTTP 400 if the given transfer is invalid', async () => {
      const transferCount = await Transfer.count();
      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send(invalidRequest);

      expect(await Transfer.count()).to.equal(transferCount);
      expect(res.body).to.deep.equal({
        code: 'MISSING_PARTY',
        message: 'A transfer needs a sender, a receiver or both.',
      });
      expect(res.status).to.equal(400);
    });
    it('should return an HTTP 400 with the reason for a transfer to the sender itself', async () => {
      const transferCount = await Transfer.count();
      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...validRequest, toId: validRequest.fromId });

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('SAME_PARTY');
      expect(await Transfer.count()).to.equal(transferCount);
    });
    it('should return an HTTP 400 instead of a database error for an over-long description', async () => {
      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ ...validRequest, description: 'a'.repeat(256) });

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('DESCRIPTION_TOO_LONG');
    });
    it('should return an HTTP 403 if not admin', async () => {
      const transferCount = await Transfer.count();
      const res = await request(app)
        .post('/transfers')
        .set('Authorization', `Bearer ${token}`)
        .send(validRequest);

      expect(await Transfer.count()).to.equal(transferCount);
      expect(res.body).to.deep.equal({
        code: 'INSUFFICIENT_PERMISSIONS',
        message: 'You have insufficient permissions for the requested action.',
      });
      expect(res.status).to.equal(403);
    });
  });
  describe('DELETE /transfers/{id}', () => {
    it('should return HTTP 204 and keep the transfer next to its reversal', async () => {
      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer for deletion',
        version: 1,
      });

      const transferCount = await Transfer.count();
      const res = await request(app)
        .delete(`/transfers/${transfer.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(204);
      expect(await Transfer.count()).to.equal(transferCount + 1);
      const original = await request(app)
        .get(`/transfers/${transfer.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const reversal = await Transfer.findOneOrFail({ where: { reversesId: transfer.id } });
      expect(original.body.reversedById).to.equal(reversal.id);

      const again = await request(app)
        .delete(`/transfers/${transfer.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(again.status).to.equal(409);
      expect(again.body).to.deep.equal({
        code: 'TRANSFER_ALREADY_REVERSED',
        message: 'Transfer is already reversed.',
      });
    });

    it('should record the deletion in the audit log', async () => {
      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        toId: ctx.users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer for audited deletion',
        version: 1,
      });

      const res = await request(app)
        .delete(`/transfers/${transfer.id}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.TRANSFER_DELETE, entityId: String(transfer.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.TRANSFER);
      expect(entry.actor.id).to.equal(1);
      const reversal = await Transfer.findOneOrFail({ where: { reversesId: transfer.id } });
      expect(entry.changes).to.deep.equal({
        fromId: ctx.users[0].id,
        toId: ctx.users[1].id,
        amount: DineroTransformer.Instance.from(100).toObject(),
        description: 'Test transfer for audited deletion',
        reversedById: reversal.id,
      });
    });

    it('should return HTTP 409 when trying to delete a transfer with relations', async () => {
      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer for deletion',
        version: 1,
      });

      await WriteOff.save({
        to: ctx.users[0],
        transfer: transfer,
        amount: DineroTransformer.Instance.from(100),
        version: 1,
      });

      const transferCount = await Transfer.count();
      const res = await request(app)
        .delete(`/transfers/${transfer.id}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'TRANSFER_REFERENCED',
        message: 'Cannot delete transfer because it is referenced by another entity.',
      });
      expect(await Transfer.count()).to.equal(transferCount);
      expect(await Transfer.findOne({ where: { id: transfer.id } })).to.not.be.null;
    });

    it('should return HTTP 404 when trying to delete a non-existent transfer', async () => {
      const maxId = ctx.transfers.reduce((max, t) => Math.max(max, t.id), 0);
      const nonExistentId = maxId + 100;

      const res = await request(app)
        .delete(`/transfers/${nonExistentId}`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TRANSFER_NOT_FOUND',
        message: 'Transfer not found.',
      });
    });

    it('should return HTTP 403 if not authorized to delete', async () => {
      const transfer = ctx.transfers.find((t) => !t.invoice && !t.deposit && !t.payoutRequest && !t.fine && !t.writeOff && !t.waivedFines && !t.inactiveAdministrativeCost);
      expect(transfer).to.not.be.undefined;

      const res = await request(app)
        .delete(`/transfers/${transfer.id}`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).to.equal(403);
      expect(await Transfer.findOne({ where: { id: transfer.id } })).to.not.be.null;
    });
  });

  describe('GET /transfers/{id}/pdf', () => {
    let createPdfStub: sinon.SinonStub;
    let compileStub: sinon.SinonStub;

    beforeEach(() => {
      // Stub TransferPdfService.pdf for tests that don't need real validation
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').resolves(Buffer.from('PDF content'));
    });

    afterEach(() => {
      sinon.restore();
    });

    it('should return HTTP 200 with PDF for undecorated transfer', async () => {
      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        toId: ctx.users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.header['content-type']).to.include('application/pdf');
      expect(res.header['content-disposition']).to.include(`transfer-${transfer.id}.pdf`);
    });

    it('should return HTTP 404 if transfer does not exist', async () => {
      const maxId = ctx.transfers.reduce((max, t) => Math.max(max, t.id), 0);
      const nonExistentId = maxId + 100;

      const res = await request(app)
        .get(`/transfers/${nonExistentId}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'TRANSFER_NOT_FOUND',
        message: 'Transfer not found.',
      });
    });

    it('should return HTTP 400 if transfer is a reversal', async () => {
      createPdfStub.restore();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const transfer = await Transfer.save({
        toId: ctx.users[0].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer to reverse',
        version: 1,
      });
      await request(app).delete(`/transfers/${transfer.id}`).set('Authorization', `Bearer ${adminToken}`);
      const reversal = await Transfer.findOneOrFail({ where: { reversesId: transfer.id } });

      const res = await request(app)
        .get(`/transfers/${reversal.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('DECORATED_TRANSFER');
      expect(compileStub).to.not.have.been.called;
    });

    it('should return HTTP 400 if transfer has invoice', async () => {
      // Restore the stub so the real pdf method runs and validation can occur
      createPdfStub.restore();
      // Stub PdfCompiler.compile to avoid actual PDF generation
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      
      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        toId: ctx.users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer with invoice',
        version: 1,
      });

      const invoice = await Invoice.save({
        to: ctx.users[1],
        transfer,
        addressee: 'Test Addressee',
        reference: 'TEST-REF-001',
        street: 'Test Street',
        postalCode: '1234AB',
        city: 'Test City',
        country: 'Netherlands',
        version: 1,
      });

      transfer.invoice = invoice;
      await Transfer.save(transfer);

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'DECORATED_TRANSFER',
        message: `Transfer ${transfer.id} belongs to another record that has its own document.`,
      });
      
      // Restore the compile stub
      if (compileStub) compileStub.restore();
      // Re-stub pdf for other tests
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').resolves(Buffer.from('PDF content'));
    });

    it('should return HTTP 400 if transfer has writeOff', async () => {
      createPdfStub.restore();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const transfer = await Transfer.save({
        fromId: null,
        toId: ctx.users[0].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer with writeOff',
        version: 1,
      });

      const writeOff = await WriteOff.save({
        to: ctx.users[0],
        transfer,
        amount: DineroTransformer.Instance.from(100),
        version: 1,
      });

      transfer.writeOff = writeOff;
      await Transfer.save(transfer);

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'DECORATED_TRANSFER',
        message: `Transfer ${transfer.id} belongs to another record that has its own document.`,
      });
      
      if (compileStub) compileStub.restore();
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').resolves(Buffer.from('PDF content'));
    });

    it('should return HTTP 400 if transfer has deposit', async () => {
      createPdfStub.restore();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const transfer = await Transfer.save({
        fromId: null,
        toId: ctx.users[0].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer with deposit',
        version: 1,
      });

      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: 'test_pi_123',
        amount: DineroTransformer.Instance.from(100),
        paymentIntentStatuses: [],
        version: 1,
      });

      const deposit = await StripeDeposit.save({
        transfer,
        to: ctx.users[0],
        stripePaymentIntent,
        version: 1,
      });

      transfer.deposit = deposit;
      await Transfer.save(transfer);

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'DECORATED_TRANSFER',
        message: `Transfer ${transfer.id} belongs to another record that has its own document.`,
      });
      
      if (compileStub) compileStub.restore();
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').resolves(Buffer.from('PDF content'));
    });

    it('should return HTTP 400 if transfer has payoutRequest', async () => {
      createPdfStub.restore();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        toId: null,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer with payoutRequest',
        version: 1,
      });

      const payoutRequest = await PayoutRequest.save({
        requestedBy: ctx.users[0],
        transfer,
        amount: DineroTransformer.Instance.from(100),
        bankAccountNumber: 'NL91ABNA0417164300',
        bankAccountName: 'Test Account',
        version: 1,
      });

      transfer.payoutRequest = payoutRequest;
      await Transfer.save(transfer);

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'DECORATED_TRANSFER',
        message: `Transfer ${transfer.id} belongs to another record that has its own document.`,
      });
      
      if (compileStub) compileStub.restore();
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').resolves(Buffer.from('PDF content'));
    });

    it('should return HTTP 400 if transfer has fine', async () => {
      createPdfStub.restore();
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        toId: null,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer with fine',
        version: 1,
      });

      const fineHandoutEvent = await FineHandoutEvent.save({
        referenceDate: new Date(),
        createdBy: ctx.users[0],
        version: 1,
      });

      const userFineGroup = await UserFineGroup.save({
        user: ctx.users[0],
        userId: ctx.users[0].id,
        version: 1,
      });

      const fine = await Fine.save({
        fineHandoutEvent,
        userFineGroup,
        transfer,
        amount: DineroTransformer.Instance.from(100),
        version: 1,
      });

      transfer.fine = fine;
      await Transfer.save(transfer);

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'DECORATED_TRANSFER',
        message: `Transfer ${transfer.id} belongs to another record that has its own document.`,
      });
      
      if (compileStub) compileStub.restore();
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').resolves(Buffer.from('PDF content'));
    });

    it('should return HTTP 403 if not authorized', async () => {
      const adminUser = await User.findOne({ where: { id: 1 } });
      const sellerUser = await User.findOne({ where: { id: 3 } });
      const transfer = await Transfer.save({
        fromId: adminUser.id,
        toId: sellerUser.id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).to.equal(403);
    });

    it('should return HTTP 502 if PDF generation fails with PdfError', async () => {
      createPdfStub.restore();
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').rejects(new PdfError('HTML PDF generation failed'));

      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        toId: ctx.users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(502);
      expect(res.body).to.deep.equal({
        code: 'PDF_SERVICE_FAILED',
        message: 'PDF Generator service failed.',
      });
    });

    it('should return HTTP 500 if PDF generation fails', async () => {
      createPdfStub.restore();
      createPdfStub = sinon.stub(TransferPdfService.prototype, 'pdf').rejects(new Error('PDF generation failed'));

      const transfer = await Transfer.save({
        fromId: ctx.users[0].id,
        toId: ctx.users[1].id,
        amountInclVat: DineroTransformer.Instance.from(100),
        description: 'Test transfer',
        version: 1,
      });

      const res = await request(app)
        .get(`/transfers/${transfer.id}/pdf`)
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });

  describe('GET /transfers/aggregate', () => {
    let creditInvoiceTransfer: Transfer;

    beforeAll(async () => {
      const user1 = ctx.users[0];

      // Create a deposit-linked transfer for category filtering tests
      const depositTransferEntity = await Transfer.save({
        fromId: null,
        toId: user1.id,
        amountInclVat: DineroTransformer.Instance.from(500),
        description: 'Aggregate test deposit transfer',
        version: 1,
      });

      const stripePaymentIntent = await StripePaymentIntent.save({
        stripeId: 'pi_aggregate_test',
        amount: DineroTransformer.Instance.from(500),
        paymentIntentStatuses: [],
        version: 1,
      });

      const deposit = await StripeDeposit.save({
        transfer: depositTransferEntity,
        to: user1,
        stripePaymentIntent,
        version: 1,
      });

      depositTransferEntity.deposit = deposit;
      await Transfer.save(depositTransferEntity);

      // Create a credited invoice so that creditInvoice category tests have data
      const invoiceTransfer = await Transfer.save(Object.assign(new Transfer(), {
        toId: user1.id,
        amountInclVat: DineroTransformer.Instance.from(750),
        description: 'Invoice transfer for credit aggregate test',
        version: 1,
      }));

      creditInvoiceTransfer = await Transfer.save(Object.assign(new Transfer(), {
        fromId: user1.id,
        amountInclVat: DineroTransformer.Instance.from(750),
        description: 'Credit invoice transfer for aggregate test',
        version: 1,
      }));

      const invoice = Object.assign(new Invoice(), {
        to: user1,
        addressee: user1.firstName,
        reference: 'CTRL-AGG-CREDIT-001',
        city: 'Eindhoven',
        country: 'Netherlands',
        postalCode: '5612 AE',
        street: 'Test Street 1',
        description: 'Aggregate test credited invoice',
        transfer: invoiceTransfer,
        creditTransfer: creditInvoiceTransfer,
        date: new Date(),
        subTransactionRows: [],
        invoiceStatus: [],
      });
      const savedInvoice = await Invoice.save(invoice);
      invoiceTransfer.invoice = savedInvoice;
      await Transfer.save(invoiceTransfer);
    });

    it('should return HTTP 200 with a valid model', async () => {
      const res = await request(app)
        .get('/transfers/aggregate')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(specification.validateModel(
        'TransferAggregateResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should return correct total and count for all transfers', async () => {
      const allTransfers = await Transfer.find();
      const expectedTotal = allTransfers.reduce(
        (sum, t) => sum + t.amountInclVat.getAmount(), 0,
      );

      const res = await request(app)
        .get('/transfers/aggregate')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.count).to.equal(allTransfers.length);
      expect(res.body.total.amount).to.equal(expectedTotal);
    });

    it('should filter by fromId', async () => {
      const user1 = ctx.users[0];
      const fromUser1 = await Transfer.find({ where: { fromId: user1.id } });
      const expectedTotal = fromUser1.reduce(
        (sum, t) => sum + t.amountInclVat.getAmount(), 0,
      );

      const res = await request(app)
        .get('/transfers/aggregate')
        .query({ fromId: user1.id })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.count).to.equal(fromUser1.length);
      expect(res.body.total.amount).to.equal(expectedTotal);
    });

    it('should filter by toId', async () => {
      const user1 = ctx.users[0];
      const toUser1 = await Transfer.find({ where: { toId: user1.id } });
      const expectedTotal = toUser1.reduce(
        (sum, t) => sum + t.amountInclVat.getAmount(), 0,
      );

      const res = await request(app)
        .get('/transfers/aggregate')
        .query({ toId: user1.id })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.count).to.equal(toUser1.length);
      expect(res.body.total.amount).to.equal(expectedTotal);
    });

    it('should filter by deposit category', async () => {
      const depositTransfers = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.deposit', 'deposit')
        .getMany();
      const expectedCount = depositTransfers.length;
      const expectedTotal = depositTransfers.reduce(
        (sum, t) => sum + t.amountInclVat.getAmount(), 0,
      );

      const res = await request(app)
        .get('/transfers/aggregate')
        .query({ category: 'deposit' })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.count).to.equal(expectedCount);
      expect(res.body.total.amount).to.equal(expectedTotal);
    });

    it('should return zero total when no transfers match the date range', async () => {
      const futureDate = new Date();
      futureDate.setFullYear(futureDate.getFullYear() + 100);

      const res = await request(app)
        .get('/transfers/aggregate')
        .query({ fromDate: futureDate.toISOString() })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.count).to.equal(0);
      expect(res.body.total.amount).to.equal(0);
    });

    it('should return fewer results when a date range is applied', async () => {
      const allRes = await request(app)
        .get('/transfers/aggregate')
        .set('Authorization', `Bearer ${adminToken}`);

      const totalCount: number = allRes.body.count;

      // A till-date in the past should yield zero results
      const pastDate = new Date('2000-01-01T00:00:00.000Z');
      const restrictedRes = await request(app)
        .get('/transfers/aggregate')
        .query({ tillDate: pastDate.toISOString() })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(restrictedRes.status).to.equal(200);
      expect(restrictedRes.body.count).to.equal(0);
      expect(restrictedRes.body.count).to.be.lessThan(totalCount);
    });

    it('should filter by creditInvoice category', async () => {
      const creditInvoiceTransfers = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.creditInvoice', 'creditInvoice')
        .getMany();
      const expectedCount = creditInvoiceTransfers.length;
      const expectedTotal = creditInvoiceTransfers.reduce(
        (sum, t) => sum + t.amountInclVat.getAmount(), 0,
      );

      const res = await request(app)
        .get('/transfers/aggregate')
        .query({ category: 'creditInvoice' })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.count).to.equal(expectedCount);
      expect(res.body.count).to.be.greaterThan(0);
      expect(res.body.total.amount).to.equal(expectedTotal);
    });

    it('should return all invoice transfers under the invoice category', async () => {
      const invoiceTransfers = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.invoice', 'invoice')
        .getMany();

      const res = await request(app)
        .get('/transfers/aggregate')
        .query({ category: 'invoice' })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.count).to.equal(invoiceTransfers.length);
      // The creditInvoiceTransfer itself (the reversal) must not appear here
      expect(invoiceTransfers.map((t) => t.id)).to.not.include(creditInvoiceTransfer.id);
    });

    it('should return HTTP 400 for an invalid category', async () => {
      const res = await request(app)
        .get('/transfers/aggregate')
        .query({ category: 'notARealCategory' })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(400);
    });

    it('should return HTTP 403 if user does not have Transfer:get:all permission', async () => {
      const res = await request(app)
        .get('/transfers/aggregate')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).to.equal(403);
    });
  });

  describe('GET /transfers/summary', () => {
    it('should return HTTP 200 with a valid model', async () => {
      const res = await request(app)
        .get('/transfers/summary')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(specification.validateModel(
        'TransferSummaryResponse',
        res.body,
        false,
        true,
      ).valid).to.be.true;
    });

    it('should return HTTP 403 if user does not have Transfer:get:all permission', async () => {
      const res = await request(app)
        .get('/transfers/summary')
        .set('Authorization', `Bearer ${token}`);

      expect(res.status).to.equal(403);
    });

    it('should return overall total matching the unfiltered aggregate', async () => {
      const allTransfers = await Transfer.find();
      const expectedTotal = allTransfers.reduce(
        (sum, t) => sum + t.amountInclVat.getAmount(), 0,
      );

      const res = await request(app)
        .get('/transfers/summary')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.total.count).to.equal(allTransfers.length);
      expect(res.body.total.total.amount).to.equal(expectedTotal);
    });

    it('should report all invoice transfers under invoices and credit transfers under creditInvoices', async () => {
      const invoiceTransfers = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.invoice', 'invoice')
        .getMany();
      const creditInvoiceTransfers = await Transfer.createQueryBuilder('transfer')
        .innerJoin('transfer.creditInvoice', 'creditInvoice')
        .getMany();

      const res = await request(app)
        .get('/transfers/summary')
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.invoices.count).to.equal(invoiceTransfers.length);
      expect(res.body.creditInvoices.count).to.equal(creditInvoiceTransfers.length);
      expect(res.body.creditInvoices.count).to.be.greaterThan(0);
    });

    it('should filter by fromId across all categories', async () => {
      const user1 = ctx.users[0];
      const fromUser1 = await Transfer.find({ where: { fromId: user1.id } });

      const res = await request(app)
        .get('/transfers/summary')
        .query({ fromId: user1.id })
        .set('Authorization', `Bearer ${adminToken}`);

      expect(res.status).to.equal(200);
      expect(res.body.total.count).to.equal(fromUser1.length);
    });
  });
});
