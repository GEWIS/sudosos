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

import { defaultContext, DefaultContext, finishTestDB } from '../../helpers/test-helpers';
import User, { UserType } from '../../../src/entity/user/user';
import Transaction from '../../../src/entity/transactions/transaction';
import SubTransaction from '../../../src/entity/transactions/sub-transaction';
import Transfer from '../../../src/entity/transactions/transfer';
import SellerPayout from '../../../src/entity/transactions/payout/seller-payout';
import SellerPayoutPdf from '../../../src/entity/file/seller-payout-pdf';
import { IsNull, Not } from 'typeorm';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import TokenMiddleware from '../../../src/middleware/token-middleware';
import express from 'express';
import SellerPayoutController from '../../../src/controller/seller-payout-controller';
import {
  PaginatedSellerPayoutResponse,
  SellerPayoutPreviewResponse,
  SellerPayoutReportResponse,
  SellerPayoutResponse,
} from '../../../src/controller/response/seller-payout-response';
import { calculateBalance } from '../../helpers/balance';
import {
  CreateSellerPayoutRequest,
  UpdateSellerPayoutRequest,
} from '../../../src/controller/request/seller-payout-request';
import { PdfVersionResponse } from '../../../src/controller/response/simple-file-response';
import SellerPayoutService from '../../../src/service/seller-payout-service';
import dinero from 'dinero.js';
import sinon from 'sinon';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import SellerPayoutPdfService from '../../../src/service/pdf/seller-payout-pdf-service';
import { PdfError } from '../../../src/errors';
import {
  SellerPayoutSeeder, TransactionSeeder, TransferSeeder,
  UserSeeder,
} from '../../seed';
import { ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import { SELLER_PAYOUT_PDF_LOCATION } from '../../../src/files/storage';
import fs from 'fs';
import AuditLogEntry, { AuditAction, AuditEntityType } from '../../../src/entity/audit/audit-log-entry';

describe('SellerPayoutController', () => {
  let ctx: DefaultContext & {
    users: User[];
    transactions: Transaction[];
    subTransactions: SubTransaction[];
    transfers: Transfer[];
    sellerPayouts: SellerPayout[];
    admin: User;
    adminToken: string;
    user: User;
    userToken: string;
  };

  beforeAll(async () => {
    const c = { ...(await defaultContext()) };

    const users = await new UserSeeder().seed();

    const { transactions, subTransactions } = await new TransactionSeeder().seed(users, undefined, new Date('2020-01-01'), new Date());
    const transfers = await new TransferSeeder().seed(users, new Date('2020-01-01'), new Date());
    const { sellerPayouts, transfers: sellerPayoutTransfers } = await new SellerPayoutSeeder().seed(users, transactions, subTransactions, transfers);

    await ensureProductionRoles();

    const admin = users.find((u) => u.type === UserType.LOCAL_ADMIN);
    const user = users.find((u) => u.type === UserType.LOCAL_USER);
    const adminToken = await signTokenFor(admin, c.tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(user, c.tokenHandler);

    const tokenMiddleware = new TokenMiddleware({ tokenHandler: c.tokenHandler, refreshFactor: 0.5 }).getMiddleware();
    c.app.use(express.json());
    c.app.use(tokenMiddleware);
    const controller = new SellerPayoutController({ specification: c.specification, roleManager: c.roleManager });
    c.app.use('/seller-payouts', controller.getRouter());

    ctx = {
      ...c,
      users,
      transactions,
      subTransactions,
      transfers: transfers.concat(sellerPayoutTransfers),
      sellerPayouts,
      admin,
      adminToken,
      user,
      userToken,
    };

    expect(sellerPayouts.length).to.be.at.least(2);
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /seller-payouts', () => {
    it('should return HTTP 200 with all seller payouts', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const validation = ctx.specification.validateModel('PaginatedSellerPayoutResponse', res.body, false, true);
      expect(validation.valid).to.be.true;

      const sellerPayouts = res.body as PaginatedSellerPayoutResponse;
      expect(sellerPayouts.records).to.be.lengthOf(ctx.sellerPayouts.length);
      expect(sellerPayouts.records.map((r) => r.id)).to.deep.equalInAnyOrder(ctx.sellerPayouts.map((r) => r.id));
    });
    it('should return HTTP 200 when filtering on user', async () => {
      const user = ctx.sellerPayouts[0].requestedBy;
      const res = await request(ctx.app)
        .get(`/seller-payouts?requestedById=${user.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const actualPayouts = ctx.sellerPayouts.filter((s) => s.requestedBy.id === user.id);
      const response = res.body as PaginatedSellerPayoutResponse;
      expect(response.records.map((s) => s.id)).to.deep
        .equalInAnyOrder(actualPayouts.map((s) => s.id));
      response.records.forEach((s) => {
        expect(s.requestedBy.id).to.equal(user.id);
      });
    });
    it('should return HTTP 200 when filtering on fromDate', async () => {
      let fromDate = ctx.sellerPayouts[0].endDate > ctx.sellerPayouts[1].endDate
        ? ctx.sellerPayouts[0].endDate
        : ctx.sellerPayouts[1].endDate;
      fromDate = new Date(fromDate.getTime() - 10000);

      const actualPayouts = ctx.sellerPayouts.filter((s) => s.endDate > fromDate);
      expect(actualPayouts.length).to.be.at.least(1);
      expect(actualPayouts.length).to.not.equal(ctx.sellerPayouts.length);

      const res = await request(ctx.app)
        .get(`/seller-payouts?fromDate=${fromDate.toISOString()}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const response = res.body as PaginatedSellerPayoutResponse;
      expect(response.records.map((s) => s.id)).to.deep
        .equalInAnyOrder(actualPayouts.map((s) => s.id));
    });
    it('should return HTTP 200 when filtering on tillDate', async () => {
      let tillDate = ctx.sellerPayouts[0].startDate > ctx.sellerPayouts[1].startDate
        ? ctx.sellerPayouts[0].startDate
        : ctx.sellerPayouts[1].startDate;
      tillDate = new Date(tillDate.getTime() - 10000);

      const actualPayouts = ctx.sellerPayouts.filter((s) => s.startDate < tillDate);
      expect(actualPayouts.length).to.be.at.least(1);
      expect(actualPayouts.length).to.not.equal(ctx.sellerPayouts.length);

      const res = await request(ctx.app)
        .get(`/seller-payouts?tillDate=${tillDate.toISOString()}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const response = res.body as PaginatedSellerPayoutResponse;
      expect(response.records.map((s) => s.id)).to.deep
        .equalInAnyOrder(actualPayouts.map((s) => s.id));
    });
    it('should return HTTP 200 and adhere to pagination', async () => {
      const skip = 1;
      const take = 2;
      const res = await request(ctx.app)
        .get(`/seller-payouts?take=${take}&skip=${skip}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const response = res.body as PaginatedSellerPayoutResponse;
      expect(response._pagination.skip).to.equal(skip);
      expect(response._pagination.take).to.equal(take);
      expect(response.records.length).to.be.at.most(take);
      expect(response._pagination.count).to.equal(ctx.sellerPayouts.length);
    });
    it('should return HTTP 400 if invalid pagination', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts?take=Yeet')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_FILTER',
        message: 'Invalid pagination parameters',
      });
    });
    it('should return HTTP 400 INVALID_FILTER if a filter is invalid', async () => {
      const queries = [
        { requestedById: 'Yeet' },
        { requestedById: '0' },
        { requestedById: '-1' },
        { requestedById: '1.5' },
        { fromDate: 'Yeet' },
        { tillDate: 'Yeet' },
        { reference: ['a', 'b'] },
        { reversed: 'Yeet' },
        { reversed: '' },
        { reversed: ['true', 'false'] },
        { fromDate: '2020-02-01T00:00:00.000Z', tillDate: '2020-01-01T00:00:00.000Z' },
      ];
      for (const query of queries) {
        const res = await request(ctx.app)
          .get('/seller-payouts')
          .query(query)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status, JSON.stringify(query)).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
      }
    });
    it('should filter by reference through HTTP', async () => {
      const payout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get('/seller-payouts')
        .query({ reference: payout.reference })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const body = res.body as PaginatedSellerPayoutResponse;
      expect(body.records.map((s) => s.id)).to.include(payout.id);
      expect(body._pagination.count).to.equal(body.records.length);
    });
    it('should return HTTP 200 when fromDate equals tillDate', async () => {
      const { id, startDate } = ctx.sellerPayouts[0];
      const moment = new Date(startDate.getTime() + 1000).toISOString();
      const res = await request(ctx.app)
        .get('/seller-payouts')
        .query({ fromDate: moment, tillDate: moment })
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as PaginatedSellerPayoutResponse).records.map((s) => s.id)).to.include(id);
    });
    it('should return HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });

  describe('GET /seller-payouts/preview', () => {
    const preview = (query: object, token = ctx.adminToken) => request(ctx.app)
      .get('/seller-payouts/preview')
      .query(query)
      .set('Authorization', `Bearer ${token}`);
    const window = () => ({
      requestedById: ctx.sellerPayouts[0].requestedBy.id,
      startDate: '2020-01-01T00:00:00.000Z',
      endDate: new Date(Date.now() + 1000).toISOString(),
    });

    it('should return HTTP 200 with the report and days that add up to it', async () => {
      const res = await preview(window());
      expect(res.status).to.equal(200);
      expect(ctx.specification.validateModel('SellerPayoutPreviewResponse', res.body, false, true).valid).to.be.true;

      const body = res.body as SellerPayoutPreviewResponse;
      expect(body.days).to.not.be.empty;
      expect(body.days.map((day) => day.date)).to.deep.equal(body.days.map((day) => day.date).sort());
      const total = body.days.reduce((sum, { paid, unpaid }) => sum + paid.totalInclVat.amount + unpaid.totalInclVat.amount, 0);
      expect(total).to.equal(body.totalInclVat.amount);
      expect(total).to.be.greaterThan(0);
    });
    it('should return HTTP 400 INVALID_FILTER if a parameter is missing or invalid', async () => {
      const { requestedById, startDate, endDate } = window();
      const queries = [
        { startDate, endDate }, { requestedById, endDate }, { requestedById, startDate },
        { requestedById: 'abc', startDate, endDate }, { requestedById: 0, startDate, endDate },
        { requestedById: -1, startDate, endDate }, { requestedById: 1.5, startDate, endDate },
        { requestedById, startDate: 'yesterday', endDate },
      ];
      for (const query of queries) {
        const res = await preview(query);
        expect(res.status, JSON.stringify(query)).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
      }
    });
    it('should return HTTP 400 INVALID_DATE_RANGE if the window is empty or reversed', async () => {
      const { requestedById, startDate, endDate } = window();
      for (const query of [{ startDate, endDate: startDate }, { startDate: endDate, endDate: startDate }]) {
        const res = await preview({ requestedById, ...query });
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('INVALID_DATE_RANGE');
      }
    });
    it('should return HTTP 400 USER_NOT_FOUND if the seller does not exist', async () => {
      const res = await preview({ ...window(), requestedById: 99999 });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('USER_NOT_FOUND');
    });
    it('should return HTTP 400 INVALID_USER_TYPE if the seller is not an organ', async () => {
      const member = ctx.users.find((u) => u.type === UserType.LOCAL_USER);
      const res = await preview({ ...window(), requestedById: member.id });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_USER_TYPE');
    });
    it('should return HTTP 403 if not admin', async () => {
      const res = await preview(window(), ctx.userToken);
      expect(res.status).to.equal(403);
    });
  });

  describe('GET /seller-payouts/{id}', () => {
    it('should return HTTP 200 and correct seller payout', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const validation = ctx.specification.validateModel('SellerPayoutResponse', res.body, false, true);
      expect(validation.valid).to.be.true;

      const body = res.body as SellerPayoutResponse;
      expect(body.id).to.equal(sellerPayout.id);
      expect(body.createdAt).to.equal(sellerPayout.createdAt.toISOString());
      expect(body.updatedAt).to.equal(sellerPayout.updatedAt.toISOString());
      expect(body.requestedBy.id).to.equal(sellerPayout.requestedBy.id);
      expect(body.amount).to.deep.equal(sellerPayout.amount.toObject());
      expect(body.startDate).to.equal(sellerPayout.startDate.toISOString());
      expect(body.endDate).to.equal(sellerPayout.endDate.toISOString());
      expect(body.reference).to.equal(sellerPayout.reference);
    });
    it('should return HTTP 404 if seller payout does not exist', async () => {
      const id = (await SellerPayout.count()) + 1;
      const res = await request(ctx.app)
        .get(`/seller-payouts/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SELLER_PAYOUT_NOT_FOUND',
        message: 'Seller Payout not found.',
      });
    });
    it('should return HTTP 403 if not admin', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });

  describe('GET /seller-payouts/{id}/report', () => {
    it('should return HTTP 200 with the sales report belonging to the seller payout', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const validation = ctx.specification.validateModel('SellerPayoutReportResponse', res.body, false, true);
      expect(validation.valid).to.be.true;

      const body = res.body as SellerPayoutReportResponse;
      expect(body.totalInclVat.amount).equals(sellerPayout.amount.getAmount());
    });
    it('should return HTTP 404 if seller payout does not exist', async () => {
      const id = (await SellerPayout.count()) + 1;
      const res = await request(ctx.app)
        .get(`/seller-payouts/${id}/report`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SELLER_PAYOUT_NOT_FOUND',
        message: 'Seller Payout not found.',
      });
    });
    it('should return HTTP 403 if not admin', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });

  describe('GET /seller-payouts/{id}/report/pdf/download', () => {
    let compileStub: sinon.SinonStub;

    afterEach(() => {
      if (compileStub) compileStub.restore();
      sinon.restore();
    });

    it('should return HTTP 200 with the sales report PDF belonging to the seller payout', async () => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);

      expect(res.status).to.equal(200);
      expect(res.header['content-type']).to.equal('application/pdf');
      expect(res.header['content-disposition']).to.include(`seller-payout-${sellerPayout.id}.pdf`);
      expect(Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text)).to.deep.equal(Buffer.from('PDF content'));
    });
    it('should return HTTP 404 if seller payout does not exist', async () => {
      const id = (await SellerPayout.count()) + 1;
      const res = await request(ctx.app)
        .get(`/seller-payouts/${id}/report/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SELLER_PAYOUT_NOT_FOUND',
        message: 'Seller Payout not found.',
      });
    });
    it('should return HTTP 403 if not admin', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report/pdf/download`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 502 if pdf generation fails', async () => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      compileStub = sinon.stub(PdfCompiler, 'compile').rejects(new PdfError('Failed to generate PDF'));
      const sellerPayout = ctx.sellerPayouts[1];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(502);
    });
  });

  describe('GET /seller-payouts/{id}/report/pdfs', () => {
    let compileStub: sinon.SinonStub;

    beforeEach(() => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(() => {
      compileStub.restore();
    });

    it('should return HTTP 200 with the stored pdf versions', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const versions = res.body as PdfVersionResponse[];
      expect(versions.length).to.be.at.least(1);
      versions.forEach((version) => {
        expect(version.id).to.be.a('number');
        expect(version.createdAt).to.be.a('string');
      });
    });
    it('should return HTTP 404 if seller payout does not exist', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts/99999/report/pdfs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SELLER_PAYOUT_NOT_FOUND',
        message: 'Seller Payout not found.',
      });
    });
    it('should return HTTP 404 PDF_NOT_FOUND for a pdf of another payout', async () => {
      const first = ctx.sellerPayouts[0];
      const second = ctx.sellerPayouts[1];
      await request(ctx.app)
        .get(`/seller-payouts/${first.id}/report/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const list = await request(ctx.app)
        .get(`/seller-payouts/${first.id}/report/pdfs`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      const [version] = list.body as PdfVersionResponse[];

      const res = await request(ctx.app)
        .get(`/seller-payouts/${second.id}/report/pdfs/${version.id}/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body.code).to.equal('PDF_NOT_FOUND');
    });
    it('should return HTTP 403 if not admin', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}/report/pdfs`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
  });

  describe('as a member of the requesting organ', () => {
    let organ: User;
    let otherOrgan: User;
    let memberToken: string;

    beforeAll(async () => {
      organ = ctx.sellerPayouts[0].requestedBy;
      otherOrgan = ctx.sellerPayouts[1].requestedBy;
      expect(organ.id).to.not.equal(otherOrgan.id);
      memberToken = await signTokenFor(ctx.user, ctx.tokenHandler, 'nonce member', [organ]);
    });

    afterEach(() => {
      sinon.restore();
    });

    it('should return HTTP 200 with only the organ\'s seller payouts when filtering on the organ', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts')
        .query({ requestedById: organ.id })
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(200);

      const body = res.body as PaginatedSellerPayoutResponse;
      const expected = ctx.sellerPayouts.filter((s) => s.requestedBy.id === organ.id);
      expect(body.records.length).to.equal(expected.length);
      body.records.forEach((r) => expect(r.requestedBy.id).to.equal(organ.id));
    });
    it('should return HTTP 403 when not filtering on an organ', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts')
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 403 when filtering on another organ', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts')
        .query({ requestedById: otherOrgan.id })
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 403 when previewing a seller payout of the organ', async () => {
      const res = await request(ctx.app)
        .get('/seller-payouts/preview')
        .query({ requestedById: organ.id, startDate: '2020-01-01', endDate: '2021-01-01' })
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 200 for a single seller payout of the organ', async () => {
      const res = await request(ctx.app)
        .get(`/seller-payouts/${ctx.sellerPayouts[0].id}`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as SellerPayoutResponse).id).to.equal(ctx.sellerPayouts[0].id);
    });
    it('should return HTTP 403 for a single seller payout of another organ', async () => {
      const res = await request(ctx.app)
        .get(`/seller-payouts/${ctx.sellerPayouts[1].id}`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 200 for the sales report of the organ\'s seller payout', async () => {
      const res = await request(ctx.app)
        .get(`/seller-payouts/${ctx.sellerPayouts[0].id}/report`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(200);
    });
    it('should return HTTP 403 for the sales report of another organ\'s seller payout', async () => {
      const res = await request(ctx.app)
        .get(`/seller-payouts/${ctx.sellerPayouts[1].id}/report`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 200 for the PDF of the organ\'s seller payout', async () => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const res = await request(ctx.app)
        .get(`/seller-payouts/${ctx.sellerPayouts[0].id}/report/pdf/download`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(200);
    });
    it('should return HTTP 200 when listing the PDFs of the organ\'s seller payout', async () => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const payout = ctx.sellerPayouts[0];
      await request(ctx.app)
        .get(`/seller-payouts/${payout.id}/report/pdf/download`)
        .set('Authorization', `Bearer ${memberToken}`);
      const res = await request(ctx.app)
        .get(`/seller-payouts/${payout.id}/report/pdfs`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(200);
      expect((res.body as PdfVersionResponse[]).length).to.be.at.least(1);
    });
    it('should return HTTP 200 when downloading a PDF of the organ\'s seller payout', async () => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const payout = ctx.sellerPayouts[0];
      await request(ctx.app)
        .get(`/seller-payouts/${payout.id}/report/pdf/download`)
        .set('Authorization', `Bearer ${memberToken}`);
      const list = await request(ctx.app)
        .get(`/seller-payouts/${payout.id}/report/pdfs`)
        .set('Authorization', `Bearer ${memberToken}`);
      const [version] = list.body as PdfVersionResponse[];

      const res = await request(ctx.app)
        .get(`/seller-payouts/${payout.id}/report/pdfs/${version.id}/download`)
        .set('Authorization', `Bearer ${memberToken}`)
        .buffer(true);
      expect(res.status).to.equal(200);
      expect(res.header['content-type']).to.equal('application/pdf');
    });
    it('should return HTTP 403 when listing the PDFs of another organ\'s seller payout', async () => {
      const res = await request(ctx.app)
        .get(`/seller-payouts/${ctx.sellerPayouts[1].id}/report/pdfs`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 403 when downloading a PDF of another organ\'s seller payout', async () => {
      const res = await request(ctx.app)
        .get(`/seller-payouts/${ctx.sellerPayouts[1].id}/report/pdfs/1/download`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 403 when updating the organ\'s seller payout', async () => {
      const res = await request(ctx.app)
        .patch(`/seller-payouts/${ctx.sellerPayouts[0].id}`)
        .set('Authorization', `Bearer ${memberToken}`)
        .send({ reference: 'NEW' });
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 403 when deleting the organ\'s seller payout', async () => {
      const res = await request(ctx.app)
        .delete(`/seller-payouts/${ctx.sellerPayouts[0].id}`)
        .set('Authorization', `Bearer ${memberToken}`);
      expect(res.status).to.equal(403);
    });
  });

  describe('POST /seller-payouts', () => {
    let organ: User;
    let req: CreateSellerPayoutRequest;
    let compileStub: sinon.SinonStub;

    beforeAll(() => {
      organ = ctx.users.find((u) => u.type === UserType.ORGAN
        && calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfers).amount.getAmount() > 0);
      expect(organ).to.not.be.undefined;
      const startDate = new Date(0);
      const endDate = new Date();
      startDate.setMilliseconds(0);
      endDate.setMilliseconds(0);

      req = {
        requestedById: organ.id,
        startDate: startDate.toISOString(),
        endDate: endDate.toISOString(),
        reference: 'TEST CASE',
      };
    });

    beforeEach(() => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(() => {
      compileStub.restore();
    });

    it('should return HTTP 200 and new seller payout', async () => {
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.equal(201);

      const validation = ctx.specification.validateModel('SellerPayoutResponse', res.body, false, true);
      expect(validation.valid).to.be.true;

      expect(await SellerPayout.count()).to.equal(ctx.sellerPayouts.length + 1);

      const body = res.body as SellerPayoutResponse;
      expect(body.requestedBy.id).to.equal(organ.id);
      expect(body.startDate).to.equal(req.startDate);
      expect(body.endDate).to.equal(req.endDate);
      expect(body.reference).to.equal(req.reference);

      const incomingTransactions = ctx.subTransactions.filter((s) => s.to.id === organ.id);
      const rows = incomingTransactions.map((s) => s.subTransactionRows).flat();
      const sellerPayoutValue = rows.reduce((total, r) => total.add(r.product.priceInclVat.multiply(r.amount)), dinero({ amount: 0 }));
      expect(body.amount.amount).to.equal(sellerPayoutValue.getAmount());

      await new SellerPayoutService().deleteSellerPayout(body.id, ctx.admin);
    });
    it('should return HTTP 201 when storing the PDF fails', async () => {
      compileStub.rejects(new PdfError('Failed to generate PDF'));
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.equal(201);

      const body = res.body as SellerPayoutResponse;
      await new SellerPayoutService().deleteSellerPayout(body.id, ctx.admin);
    });
    it('should record the creation in the audit log', async () => {
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.equal(201);
      const body = res.body as SellerPayoutResponse;

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.SELLER_PAYOUT_CREATE, entityId: String(body.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.SELLER_PAYOUT);
      expect(entry.actor.id).to.equal(ctx.admin.id);
      expect(entry.changes).to.deep.equal({ requestedById: organ.id, amount: body.amount });

      await new SellerPayoutService().deleteSellerPayout(body.id, ctx.admin);
    });
    it('should return HTTP 400 if user does not exist', async () => {
      const invalidReq: CreateSellerPayoutRequest = {
        ...req,
        requestedById: 9999,
      };
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidReq);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'RequestedBy user not found.',
      });
    });
    it('should return HTTP 400 if startDate is an invalid date', async () => {
      const invalidReq: CreateSellerPayoutRequest = {
        ...req,
        startDate: 'WieDitLeestMaaktSudoSOSAf',
      };
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidReq);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_DATE',
        message: 'StartDate is not a valid date.',
      });
    });
    it('should return HTTP 400 if endDate is an invalid date', async () => {
      const invalidReq: CreateSellerPayoutRequest = {
        ...req,
        endDate: 'WieDitLeestMaaktSudoSOSAf',
      };
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidReq);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_DATE',
        message: 'EndDate is not a valid date.',
      });
    });
    it('should return an HTTP 400 if startDate is after endDate', async () => {
      const invalidReq: CreateSellerPayoutRequest = {
        ...req,
        startDate: req.endDate,
        endDate: req.startDate,
      };
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidReq);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_DATE_RANGE',
        message: 'EndDate must be after startDate.',
      });
    });
    it('should return an HTTP 400 if startDate equals endDate', async () => {
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...req, startDate: req.endDate });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_DATE_RANGE');
    });
    it('should return an HTTP 400 if the reference is missing, blank or too long', async () => {
      for (const reference of [undefined, '', '   ', 'a'.repeat(241)]) {
        const res = await request(ctx.app)
          .post('/seller-payouts')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ ...req, reference });
        expect(res.status, `reference of length ${reference?.length}`).to.equal(400);
        expect(res.body.code).to.equal('VALIDATION_ERROR');
      }
    });
    it('should accept a reference of 240 characters', async () => {
      const reference = 'a'.repeat(240);
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...req, reference });
      expect(res.status).to.equal(201);
      const body = res.body as SellerPayoutResponse;
      expect(body.reference).to.equal(reference);

      await new SellerPayoutService().deleteSellerPayout(body.id, ctx.admin);
    });
    it('should return an HTTP 400 INVALID_USER_TYPE if the seller is not an organ', async () => {
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...req, requestedById: ctx.user.id });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('INVALID_USER_TYPE');
    });
    it('should return an HTTP 400 EMPTY_WINDOW if there are no sales in the window', async () => {
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ ...req, startDate: '1970-01-01T00:00:00.000Z', endDate: '1970-01-02T00:00:00.000Z' });
      expect(res.status).to.equal(400);
      expect(res.body.code).to.equal('EMPTY_WINDOW');
    });
    it('should return an HTTP 400 if endDate is in the future', async () => {
      const invalidReq: CreateSellerPayoutRequest = {
        ...req,
        endDate: new Date(new Date().getTime() + 60000).toISOString(),
      };
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidReq);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_DATE_RANGE',
        message: 'EndDate cannot be in the future.',
      });
    });
    it('should return an HTTP 409 if time window overlaps with other seller payout', async () => {
      const previousSellerPayout = ctx.sellerPayouts[0];
      const invalidReq: CreateSellerPayoutRequest = {
        ...req,
        requestedById: previousSellerPayout.requestedBy.id,
        startDate: new Date(previousSellerPayout.endDate.getTime() - 1000 * 60 * 60 * 24).toISOString(),
      };
      expect(new Date(invalidReq.startDate)).to.be.lessThan(previousSellerPayout.endDate);

      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(invalidReq);
      expect(res.status).to.equal(409);
      expect(res.body).to.deep.equal({
        code: 'OVERLAPPING_WINDOW',
        message: `New seller payout time window overlaps with the time windows of SellerPayouts "${previousSellerPayout.id}".`,
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .post('/seller-payouts')
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(req);
      expect(res.status).to.equal(403);
    });
  });

  describe('PATCH /seller-payouts/{id}', () => {
    const req: UpdateSellerPayoutRequest = { reference: 'NEW REFERENCE' };
    let compileStub: sinon.SinonStub;

    beforeEach(() => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(() => {
      compileStub.restore();
    });

    it('should return HTTP 200 and update the seller payout', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .patch(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.equal(200);

      const validation = ctx.specification.validateModel('SellerPayoutResponse', res.body, false, true);
      expect(validation.valid).to.equal(true);

      const body = res.body as SellerPayoutResponse;
      expect(body.requestedBy.id).to.equal(sellerPayout.requestedBy.id);
      expect(body.startDate).to.equal(sellerPayout.startDate.toISOString());
      expect(body.endDate).to.equal(sellerPayout.endDate.toISOString());
      expect(body.reference).to.equal(req.reference);
      expect(body.amount).to.deep.equal(sellerPayout.amount.toObject());

      await SellerPayout.save(sellerPayout);
    });
    it('should return HTTP 200 without a body', async () => {
      const { id, amount } = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .patch(`/seller-payouts/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      expect(res.body.amount).to.deep.equal(amount.toObject());
    });
    it('should return HTTP 400 if an amount is given or the reference is blank, null or too long', async () => {
      const bodies = [
        { amount: { amount: 3900, precision: 2, currency: 'EUR' } }, { reference: null }, { reference: ' ' }, { reference: 'a'.repeat(241) },
      ];
      for (const body of bodies) {
        const res = await request(ctx.app)
          .patch(`/seller-payouts/${ctx.sellerPayouts[0].id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(body);
        expect(res.status, JSON.stringify(body).slice(0, 40)).to.equal(400);
        expect(res.body.code).to.equal('VALIDATION_ERROR');
      }
    });
    it('should return HTTP 409 USER_DELETED if the seller is deleted', async () => {
      const { id, requestedBy } = ctx.sellerPayouts[0];
      await User.update(requestedBy.id, { deleted: true });
      try {
        const res = await request(ctx.app)
          .patch(`/seller-payouts/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(req);
        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({ code: 'USER_DELETED', message: 'The seller is deleted.' });
      } finally {
        await User.update(requestedBy.id, { deleted: false });
      }
    });
    it('should record the change in the audit log', async () => {
      const sellerPayout = ctx.sellerPayouts[1];
      const res = await request(ctx.app)
        .patch(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.equal(200);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.SELLER_PAYOUT_UPDATE, entityId: String(sellerPayout.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.SELLER_PAYOUT);
      expect(entry.actor.id).to.equal(ctx.admin.id);
      expect(entry.changes).to.deep.equal({
        reference: { before: sellerPayout.reference, after: req.reference },
      });

      await SellerPayout.save(sellerPayout);
    });
    it('should return HTTP 404 if seller payout does not exist', async () => {
      const id = (await SellerPayout.count()) + 1;
      const res = await request(ctx.app)
        .patch(`/seller-payouts/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send(req);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SELLER_PAYOUT_NOT_FOUND',
        message: 'Seller Payout not found.',
      });
    });
    it('should return HTTP 403 if not admin', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .patch(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`)
        .send(req);
      expect(res.status).to.equal(403);
    });
  });

  describe('PDF versions after PATCH', () => {
    it('should list two versions newest first and keep the older bytes downloadable', async () => {
      fs.mkdirSync(SELLER_PAYOUT_PDF_LOCATION, { recursive: true });
      const original = Buffer.from('original PDF');
      const updated = Buffer.from('updated PDF');
      const compileStub = sinon.stub(PdfCompiler, 'compile');
      compileStub.onFirstCall().resolves(original);
      compileStub.onSecondCall().resolves(updated);
      compileStub.resolves(updated);

      const organ = ctx.users.find((u) => u.type === UserType.ORGAN
        && calculateBalance(u, ctx.transactions, ctx.subTransactions, ctx.transfers).amount.getAmount() > 0);
      const endDate = new Date();
      endDate.setMilliseconds(0);
      const createReq: CreateSellerPayoutRequest = {
        requestedById: organ.id,
        startDate: new Date(0).toISOString(),
        endDate: endDate.toISOString(),
        reference: 'PDF VERSION TEST',
      };

      const movedSale = await SubTransaction.findOneOrFail({
        where: { to: { id: Not(organ.id) }, sellerPayoutId: IsNull() }, relations: { to: true },
      });

      let payoutId: number | undefined;
      try {
        const created = await request(ctx.app)
          .post('/seller-payouts')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send(createReq);
        expect(created.status).to.equal(201);
        payoutId = (created.body as SellerPayoutResponse).id;

        const firstList = await request(ctx.app)
          .get(`/seller-payouts/${payoutId}/report/pdfs`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(firstList.status).to.equal(200);
        const firstVersions = firstList.body as PdfVersionResponse[];
        expect(firstVersions).to.have.lengthOf(1);
        const originalVersion = firstVersions[0];

        // A sale that is moved to this seller after the payout is not paid out yet.
        await SubTransaction.update(movedSale.id, { to: organ });

        const patched = await request(ctx.app)
          .patch(`/seller-payouts/${payoutId}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({});
        expect(patched.status).to.equal(200);
        const live = await request(ctx.app)
          .get(`/seller-payouts/${payoutId}/report`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(patched.body.amount).to.deep.equal(live.body.totalInclVat);

        const list = await request(ctx.app)
          .get(`/seller-payouts/${payoutId}/report/pdfs`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(list.status).to.equal(200);
        const versions = list.body as PdfVersionResponse[];
        expect(versions).to.have.lengthOf(2);
        expect(versions[0].id).to.not.equal(originalVersion.id);
        expect(versions[1].id).to.equal(originalVersion.id);

        const older = await request(ctx.app)
          .get(`/seller-payouts/${payoutId}/report/pdfs/${originalVersion.id}/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .buffer(true);
        expect(older.status).to.equal(200);
        expect(Buffer.isBuffer(older.body) ? older.body : Buffer.from(older.text)).to.deep.equal(original);
        expect((await SubTransaction.findOneByOrFail({ id: movedSale.id })).sellerPayoutId).to.equal(payoutId);
      } finally {
        await SubTransaction.update(movedSale.id, { to: movedSale.to });
        compileStub.restore();
        if (payoutId !== undefined) {
          await new SellerPayoutService().deleteSellerPayout(payoutId, ctx.admin);
        }
      }
    });
  });

  describe('DELETE /seller-payouts/{id}', () => {
    it('should return HTTP 204 and keep the seller payout as reversed', async () => {
      const sellerPayout = ctx.sellerPayouts[0];
      const res = await request(ctx.app)
        .delete(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);
      expect(res.body).to.be.empty;

      const reversal = await Transfer.findOneOrFail({ where: { reversesId: sellerPayout.transfer.id } });
      const reversed = await request(ctx.app)
        .get(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(reversed.body.reversedAt).to.equal(reversal.createdAt.toISOString());
      expect(ctx.specification.validateModel('SellerPayoutResponse', reversed.body, false, true).valid).to.be.true;
    });
    it('should filter the list on reversed seller payouts', async () => {
      const list = async (reversed: boolean) => {
        const res = await request(ctx.app)
          .get('/seller-payouts')
          .query({ reversed })
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        return (res.body as PaginatedSellerPayoutResponse).records;
      };
      const [reversed, active] = [await list(true), await list(false)];
      expect(reversed.map((s) => s.id)).to.include(ctx.sellerPayouts[0].id);
      expect(reversed.every((s) => s.reversedAt !== null)).to.be.true;
      expect(active.map((s) => s.id)).to.include(ctx.sellerPayouts[1].id);
      expect(active.every((s) => s.reversedAt === null)).to.be.true;
    });
    it('should return HTTP 409 when changing, deleting or reporting a reversed seller payout', async () => {
      const { id } = ctx.sellerPayouts[0];
      const body = { code: 'SELLER_PAYOUT_REVERSED', message: 'Seller payout is reversed.' };

      const patched = await request(ctx.app)
        .patch(`/seller-payouts/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({});
      expect(patched.status).to.equal(409);
      expect(patched.body).to.deep.equal(body);

      const deleted = await request(ctx.app)
        .delete(`/seller-payouts/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(deleted.status).to.equal(409);
      expect(deleted.body).to.deep.equal(body);

      const report = await request(ctx.app)
        .get(`/seller-payouts/${id}/report`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(report.status).to.equal(409);
      expect(report.body).to.deep.equal(body);
    });
    it('should keep the PDF of a reversed seller payout, but not make a new one', async () => {
      const compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
      const readStub = sinon.stub(SellerPayoutPdfService.prototype, 'readVersion').resolves(Buffer.from('Issued PDF'));
      const { id, requestedBy } = ctx.sellerPayouts[0];
      const getPdf = () => request(ctx.app)
        .get(`/seller-payouts/${id}/report/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);

      await SellerPayoutPdf.delete({ sellerPayout: { id } });
      const without = await getPdf();
      expect(without.status).to.equal(409);
      expect(without.body.code).to.equal('SELLER_PAYOUT_REVERSED');

      // An older version, which a payout that is not reversed would render again.
      await SellerPayoutPdf.save(Object.assign(new SellerPayoutPdf(), {
        downloadName: 'issued.pdf', location: 'issued.pdf', createdBy: requestedBy, hash: 'issued',
        documentVersion: 0, sellerPayout: ctx.sellerPayouts[0],
      }));
      const stored = await getPdf();
      expect(stored.status).to.equal(200);
      expect(readStub).to.have.been.calledOnce;
      expect(readStub.firstCall.args[0].downloadName).to.equal('issued.pdf');
      expect(compileStub).to.not.have.been.called;
      readStub.restore();
      compileStub.restore();
    });
    it('should return HTTP 404 if seller payout does not exist', async () => {
      const id = (await SellerPayout.count()) + 1;
      const res = await request(ctx.app)
        .delete(`/seller-payouts/${id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'SELLER_PAYOUT_NOT_FOUND',
        message: 'Seller Payout not found.',
      });
    });
    it('should return HTTP 403 if not admin', async () => {
      const sellerPayout = ctx.sellerPayouts[1];
      const res = await request(ctx.app)
        .delete(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 409 when deleting a seller payout of a deleted seller', async () => {
      const sellerPayout = ctx.sellerPayouts[1];
      await User.update(sellerPayout.requestedBy.id, { deleted: true });
      try {
        const res = await request(ctx.app)
          .delete(`/seller-payouts/${sellerPayout.id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'USER_DELETED',
          message: 'The seller is deleted.',
        });
      } finally {
        await User.update(sellerPayout.requestedBy.id, { deleted: false });
      }
    });
    it('should record the deletion in the audit log', async () => {
      const sellerPayout = ctx.sellerPayouts[1];
      const res = await request(ctx.app)
        .delete(`/seller-payouts/${sellerPayout.id}`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(204);

      const entry = await AuditLogEntry.findOne({
        where: { action: AuditAction.SELLER_PAYOUT_DELETE, entityId: String(sellerPayout.id) },
        order: { id: 'DESC' },
      });
      expect(entry).to.not.be.null;
      expect(entry.entityType).to.equal(AuditEntityType.SELLER_PAYOUT);
      expect(entry.actor.id).to.equal(ctx.admin.id);
      const reversal = await Transfer.findOneOrFail({ where: { reversesId: sellerPayout.transfer.id } });
      expect(entry.changes).to.deep.equal({
        amount: sellerPayout.amount.toObject(),
        reference: sellerPayout.reference,
        reversedById: reversal.id,
      });
    });
  });
});
