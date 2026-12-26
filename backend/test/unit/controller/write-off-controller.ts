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
import WriteOff from '../../../src/entity/transactions/write-off';
import User, { UserType } from '../../../src/entity/user/user';
import { ADMIN_USER, ensureProductionRoles, inUserContext, signTokenFor, UserFactory } from '../../helpers/user-factory';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import { WriteOffResponse } from '../../../src/controller/response/write-off-response';
import WriteOffController from '../../../src/controller/write-off-controller';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import BalanceService from '../../../src/service/balance-service';
import express from 'express';
import VatGroup from '../../../src/entity/vat-group';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';
import { WriteOffSeeder } from '../../seed';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { PdfError } from '../../../src/errors';
import sinon from 'sinon';
import AuditService from '../../../src/service/audit-service';
import StripeDeposit from '../../../src/entity/stripe/stripe-deposit';
import StripePaymentIntent from '../../../src/entity/stripe/stripe-payment-intent';
import DineroTransformer from '../../../src/entity/transformer/dinero-transformer';
import { StripeFactory } from '../../../src/service/stripe-service';
import { WRITE_OFF_PDF_LOCATION } from '../../../src/files/storage';
import WriteOffPdf from '../../../src/entity/file/write-off-pdf';
import fs from 'fs';

function writeOffEq(a: WriteOff, b: WriteOffResponse): Boolean {
  return a.to.id === b.to.id
    && a.amount.getAmount() === b.amount.amount
    && a.createdAt.toISOString() === b.createdAt
    && a.updatedAt.toISOString() === b.updatedAt;
}

describe('WriteOffController', () => {
  let ctx: DefaultContext & {
    writeOffs: WriteOff[];
    admin: User;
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

    const tokenMiddleware = new TokenMiddleware({ tokenHandler: c.tokenHandler, refreshFactor: 0.5 }).getMiddleware();
    c.app.use(express.json());
    c.app.use(tokenMiddleware);
    const controller = new WriteOffController({ specification: c.specification, roleManager: c.roleManager });
    c.app.use('/write-offs', controller.getRouter());

    const vg = await (VatGroup.create({ percentage: 21, deleted: false, hidden: false, name: 'High VAT' })).save();
    ServerSettingsStore.deleteInstance();
    const serverSettingsStore = await ServerSettingsStore.getInstance().initialize();
    await serverSettingsStore.setSetting('highVatGroupId', vg.id);

    ctx = { ...c, admin, adminToken, token, writeOffs: await new WriteOffSeeder().seed() };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /write-offs', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);
      const validator = ctx.specification.validateModel(
        'PaginatedWriteOffResponse',
        res.body,
        false,
        true,
      );
      expect(validator.valid).to.be.true;
    });
    it('should return an HTTP 200 and all write-offs in the database if admin', async () => {
      const res = await request(ctx.app)
        .get('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const writeOffs = res.body.records as WriteOffResponse[];
      expect(res.body._pagination.count).to.equal(await WriteOff.count());
      writeOffs.forEach((writeOffResponse) => {
        const writeOff = ctx.writeOffs.find((w) => w.id === writeOffResponse.id);
        expect(writeOff).to.not.be.undefined;
        expect(
          writeOffEq(writeOff, writeOffResponse),
          `writeOffResponse ${writeOffResponse.id} to be correct`,
        ).to.be.true;
      });
    });
    it('should return an HTTP 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/write-offs')
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(res.status).to.equal(403);
    });
    it('should filter by fromDate', async () => {
      const onemin = 60000;
      const f = new Date(new Date(ctx.writeOffs[1].createdAt).getTime() - onemin);
      const res = await request(ctx.app)
        .get('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ fromDate: f.toISOString() });
      expect(res.status).to.equal(200);
      const records = res.body.records as WriteOffResponse[];
      expect(records.length).to.be.greaterThan(0);
      records.forEach(r => {
        const created = new Date(r.createdAt).getTime();
        expect(created).to.be.at.least(f.getTime());
      });
    });

    it('should filter by tillDate', async () => {
      // The till date is exclusive.
      const tillDate = new Date(ctx.writeOffs[1].createdAt).getTime() + 1000;
      const res = await request(ctx.app)
        .get('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ tillDate: new Date(tillDate).toISOString() });
      expect(res.status).to.equal(200);
      const records = res.body.records as WriteOffResponse[];
      expect(records.length).to.be.greaterThan(0);
      records.forEach(r => {
        const created = new Date(r.createdAt).getTime();
        expect(created).to.be.lessThan(tillDate);
      });
    });

    it('should filter by both fromDate and tillDate', async () => {
      const onemin = 60000;
      const f = new Date(new Date(ctx.writeOffs[1].createdAt).getTime() - onemin);
      const t = new Date(new Date(ctx.writeOffs[ctx.writeOffs.length - 1].createdAt).getTime() + onemin);

      const res = await request(ctx.app)
        .get('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({
          fromDate: f.toISOString(),
          tillDate: t.toISOString(),
        });

      expect(res.status).to.equal(200);
      const records = res.body.records as WriteOffResponse[];
      expect(records.length).to.be.greaterThan(0);
      records.forEach(r => {
        const created = new Date(r.createdAt).getTime();
        expect(created).to.be.at.least(f.getTime());
        expect(created).to.be.at.most(new Date(t).getTime());
      });
    });
    it('should filter by writeOffId', async () => {
      const { id } = ctx.writeOffs[1];
      const res = await request(ctx.app)
        .get('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ writeOffId: id });
      expect(res.status).to.equal(200);
      expect((res.body.records as WriteOffResponse[]).map((w) => w.id)).to.deep.equal([id]);
    });
    [{ toId: 'abc' }, { fromDate: 'abc' }].forEach((query) => {
      it(`should return an HTTP 400 for an invalid ${Object.keys(query)[0]}`, async () => {
        const res = await request(ctx.app)
          .get('/write-offs')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query(query);
        expect(res.status).to.equal(400);
        expect(res.body.code).to.equal('INVALID_FILTER');
      });
    });
  });
  describe('GET /write-offs/:id', () => {
    it('should return correct model', async () => {
      const res = await request(ctx.app)
        .get('/write-offs/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const validation = ctx.specification
        .validateModel('WriteOffResponse', res.body, false, true);
      expect(validation.valid).to.be.true;
    });
    it('should return single write-off', async () => {
      const res = await request(ctx.app)
        .get('/write-offs/1')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(200);

      const writeOff = res.body as WriteOffResponse;
      expect(writeOff.id).to.equal(1);
    });
    it('should return null for a missing transfer', async () => {
      const [{ id }] = await WriteOff.save([{ to: ctx.admin, amount: DineroTransformer.Instance.from(1000) } as WriteOff]);
      try {
        const res = await request(ctx.app)
          .get(`/write-offs/${id}`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect(res.body.transfer).to.be.null;
        const validation = ctx.specification.validateModel('WriteOffResponse', res.body, false, true);
        expect(validation.valid).to.be.true;
      } finally {
        await WriteOff.delete(id);
      }
    });
    it('should return 404 if write-off does not exist', async () => {
      const res = await request(ctx.app)
        .get('/write-offs/999999')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
    });
    it('should return 403 if not admin', async () => {
      const res = await request(ctx.app)
        .get('/write-offs/1')
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(res.status).to.equal(403);
    });
  });
  describe('POST /write-offs', () => {
    beforeAll(async () => {
      const vg = await VatGroup.findOne({ where: { percentage: 21 } });
      if (!vg) await VatGroup.create({ percentage: 21, name: 'High VAT', deleted: false, hidden: false }).save();
    });
    it('should return 404 for a point of sale user', async () => {
      const posUser = await User.save(Object.assign(new User(), {
        firstName: 'POS', type: UserType.POINT_OF_SALE, active: true, tosRequired: false,
      }));
      try {
        const res = await request(ctx.app)
          .post('/write-offs')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ toId: posUser.id });
        expect(res.status).to.equal(404);
      } finally {
        await User.delete(posUser.id);
      }
    });
    it('should create a write-off', async () => {
      const amount = 1000;
      const buider = await (await UserFactory()).addBalance(-amount);
      await inUserContext([await buider.get()], async (user: User) => {
        const res = await request(ctx.app)
          .post('/write-offs')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ toId: user.id });
        expect(res.status).to.equal(201);
        const writeOff = res.body as WriteOffResponse;

        expect(writeOff.to.id).to.equal(user.id);
        expect(writeOff.amount.amount).to.equal(amount);

        const newBalance = await new BalanceService().getBalance(user.id);
        expect(newBalance.amount.amount).to.equal(0);

        const newUser = await User.findOne({ where: { id: user.id } });
        expect(newUser).to.not.be.undefined;
        expect(newUser.deleted).to.be.true;
        expect(newUser.active).to.be.false;
      });
    });
    it('should roll back the write-off when its audit entry fails to record', async () => {
      const amount = 1000;
      const builder = await (await UserFactory()).addBalance(-amount);
      await inUserContext([await builder.get()], async (user: User) => {
        const countBefore = await WriteOff.count();
        const stub = sinon.stub(AuditService.prototype, 'log').rejects(new Error('audit insert failed'));
        try {
          const res = await request(ctx.app)
            .post('/write-offs')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ toId: user.id });
          expect(res.status).to.equal(500);
        } finally {
          stub.restore();
        }

        expect(await WriteOff.count()).to.equal(countBefore);
        const balance = await new BalanceService().getBalance(user.id);
        expect(balance.amount.amount).to.equal(-amount);
        const dbUser = await User.findOne({ where: { id: user.id } });
        expect(dbUser.deleted).to.be.false;
      });
    });
    it('should return a 409 and roll back while a deposit to the user is processing', async () => {
      const amount = 1000;
      const builder = await (await UserFactory()).addBalance(-amount);
      await inUserContext([await builder.get()], async (user: User) => {
        const stripePaymentIntent = await StripePaymentIntent.save({
          stripeId: 'pi_write_off_processing', amount: DineroTransformer.Instance.from(amount),
        });
        await StripeDeposit.save({ stripePaymentIntent, to: user });
        const retrieve = sinon.stub().resolves({ status: 'processing' });
        const factoryStub = sinon.stub(StripeFactory, 'create').returns({ paymentIntents: { retrieve } } as any);
        const countBefore = await WriteOff.count();

        try {
          const res = await request(ctx.app)
            .post('/write-offs')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ toId: user.id });
          expect(res.status).to.equal(409);
          expect(res.body.code).to.equal('DEPOSIT_PENDING');
        } finally {
          factoryStub.restore();
        }

        expect(await WriteOff.count()).to.equal(countBefore);
        const balance = await new BalanceService().getBalance(user.id);
        expect(balance.amount.amount).to.equal(-amount);
        expect((await User.findOne({ where: { id: user.id } })).deleted).to.be.false;
      });
    });
    it('should return a 400 for your own account', async () => {
      const res = await request(ctx.app)
        .post('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ toId: ctx.admin.id });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'CANNOT_WRITE_OFF_SELF',
        message: 'Cannot write off your own account.',
      });
    });
    it('should return a 400 for an invoice account', async () => {
      const builder = await (await UserFactory()).addBalance(-1000);
      builder.user.type = UserType.INVOICE;
      await inUserContext([await builder.get()], async (user: User) => {
        const res = await request(ctx.app)
          .post('/write-offs')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ toId: user.id });
        expect(res.status).to.equal(400);
        expect(res.body).to.deep.equal({
          code: 'INVALID_USER_TYPE',
          message: 'Cannot write off a user of type INVOICE.',
        });
      });
    });
    it('should return a 409 if the high VAT group is not set', async () => {
      const id = ServerSettingsStore.getInstance().getSetting('highVatGroupId');
      await ServerSettingsStore.getInstance().setSetting('highVatGroupId', -1);
      try {
        const builder = await (await UserFactory()).addBalance(-1000);
        await inUserContext([await builder.get()], async (user: User) => {
          const res = await request(ctx.app)
            .post('/write-offs')
            .set('Authorization', `Bearer ${ctx.adminToken}`)
            .send({ toId: user.id });
          expect(res.status).to.equal(409);
          expect(res.body).to.deep.equal({
            code: 'VAT_GROUP_NOT_CONFIGURED',
            message: 'The high VAT group is not set in the server settings, or it is deleted.',
          });
        });
      } finally {
        await ServerSettingsStore.getInstance().setSetting('highVatGroupId', id);
      }
    });
    it('should return a 404 if the user does not exist', async () => {
      const res = await request(ctx.app)
        .post('/write-offs')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .send({ toId: 999999 });
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'USER_NOT_FOUND',
        message: 'User not found.',
      });
    });
    it('should return a 409 if the user has positive balance', async () => {
      const amount = 1000;
      const buider = await (await UserFactory()).addBalance(amount);
      await inUserContext([await buider.get()], async (user: User) => {
        const res = await request(ctx.app)
          .post('/write-offs')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .send({ toId: user.id });
        expect(res.status).to.equal(409);
        expect(res.body).to.deep.equal({
          code: 'USER_HAS_BALANCE',
          message: 'User has balance, cannot create write off.',
        });
      });
    });
  });

  describe('GET /write-offs/{id}/pdf/download', () => {
    let compileStub: sinon.SinonStub;

    beforeEach(() => {
      compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    });

    afterEach(() => {
      sinon.restore();
    });

    it('should return the stored PDF, and render it only once', async () => {
      fs.mkdirSync(WRITE_OFF_PDF_LOCATION, { recursive: true });
      const { id } = ctx.writeOffs[0];
      const download = () => request(ctx.app)
        .get(`/write-offs/${id}/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .buffer(true);

      try {
        for (const res of [await download(), await download()]) {
          expect(res.status).to.equal(200);
          expect(res.header['content-type']).to.equal('application/pdf');
          expect(res.header['content-disposition']).to.include(`write-off-${id}.pdf`);
          expect(Buffer.isBuffer(res.body) ? res.body : Buffer.from(res.text)).to.deep.equal(Buffer.from('PDF content'));
        }
        expect(compileStub).to.have.been.calledOnce;
      } finally {
        const pdfs = await WriteOffPdf.find({ where: { writeOff: { id } } });
        pdfs.forEach((pdf) => fs.rmSync(pdf.location, { force: true }));
      }
    });
    it('should return HTTP 404 if write off does not exist', async () => {
      const res = await request(ctx.app)
        .get('/write-offs/999999/pdf/download')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'WRITE_OFF_NOT_FOUND',
        message: 'Write Off not found.',
      });
    });
    it('should return HTTP 403 if not admin', async () => {
      const writeOff = ctx.writeOffs[0];
      const res = await request(ctx.app)
        .get(`/write-offs/${writeOff.id}/pdf/download`)
        .set('Authorization', `Bearer ${ctx.token}`);
      expect(res.status).to.equal(403);
    });
    it('should return HTTP 409 if the write-off has no transfer', async () => {
      const [{ id }] = await WriteOff.save([{ to: ctx.admin, amount: DineroTransformer.Instance.from(1000) } as WriteOff]);
      try {
        const res = await request(ctx.app)
          .get(`/write-offs/${id}/pdf/download`)
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(409);
        expect(res.body.code).to.equal('WRITE_OFF_WITHOUT_TRANSFER');
        expect(compileStub).to.not.have.been.called;
      } finally {
        await WriteOff.delete(id);
      }
    });
    it('should return HTTP 502 if pdf generation fails', async () => {
      compileStub.rejects(new PdfError('Failed to generate PDF'));
      const writeOff = ctx.writeOffs[1];
      const res = await request(ctx.app)
        .get(`/write-offs/${writeOff.id}/pdf/download`)
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(502);
    });
  });
});
