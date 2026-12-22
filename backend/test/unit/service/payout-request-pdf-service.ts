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

import fs from 'fs';
import sinon, { SinonStub } from 'sinon';
import chai, { expect } from 'chai';
import { DataSource } from 'typeorm';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import User from '../../../src/entity/user/user';
import Database from '../../../src/database/database';
import Swagger from '../../../src/start/swagger';
import { json } from 'body-parser';
import FileService from '../../../src/service/file-service';
import deepEqualInAnyOrder from 'deep-equal-in-any-order';
import { truncateAllTables } from '../../helpers/database-helpers';
import generateBalance, { finishTestDB } from '../../helpers/test-helpers';
import { inUserContext, UserFactory } from '../../helpers/user-factory';
import PayoutRequest from '../../../src/entity/transactions/payout/payout-request';
import PayoutRequestPdfService from '../../../src/service/pdf/payout-request-pdf-service';
import PayoutRequestService from '../../../src/service/payout-request-service';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import PayoutRequestPdf from '../../../src/entity/file/payout-request-pdf';
import { hashJSON } from '../../../src/helpers/hash';
import { PayoutRequestSeeder, UserSeeder } from '../../seed';
import { PdfError } from '../../../src/errors';
import { PAYOUT_REQUEST_PDF_LOCATION } from '../../../src/files/storage';
import { PayoutRequestState } from '../../../src/entity/transactions/payout/payout-request-status';

chai.use(deepEqualInAnyOrder);

const getPayoutRequest = (id: number) => PayoutRequest.findOne({
  where: { id },
  relations: { requestedBy: true, pdfs: true },
});

const createPayoutRequest = async (member: User): Promise<PayoutRequest> => {
  const payoutRequest = await new PayoutRequestSeeder().init(member, 1000);
  return getPayoutRequest(payoutRequest.id);
};

async function removePayoutRequestPdfFiles(payoutRequestId: number): Promise<void> {
  const pdfs = await PayoutRequestPdf.find({ where: { payoutRequest: { id: payoutRequestId } } });
  pdfs.forEach((pdf) => {
    if (pdf.location && fs.existsSync(pdf.location)) fs.rmSync(pdf.location);
  });
}

describe('PayoutRequestPdfService', async () => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    users: User[],
    payoutRequests: PayoutRequest[],
  };

  // Built after Database.initialize, which replaces AppDataSource and so its manager.
  let pdfService: PayoutRequestPdfService;

  beforeAll(async function test(): Promise<void> {
    const connection = await Database.initialize();
    await truncateAllTables(connection);
    pdfService = new PayoutRequestPdfService();

    fs.mkdirSync(PAYOUT_REQUEST_PDF_LOCATION, { recursive: true });

    const users = await new UserSeeder().seed();
    const { payoutRequests } = await new PayoutRequestSeeder().seed(users);

    // start app
    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(json());

    // initialize context
    ctx = {
      connection,
      app,
      specification,
      users,
      payoutRequests,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  let compileStub: SinonStub;
  let uploadStub: SinonStub;

  beforeEach(function () {
    compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    uploadStub = sinon.stub(FileService.prototype, 'uploadPdf');
  });

  afterEach(function () {
    sinon.restore();
  });

  describe('getOrCreate', () => {
    it('should store one version linked to the payout request and reuse it without compiling', async () => {
      await inUserContext((await UserFactory()).clone(1), async (member: User) => {
        const payoutRequest = await createPayoutRequest(member);
        uploadStub.restore();
        try {
          const first = await pdfService.getOrCreate(payoutRequest);
          const params = await pdfService.getParameters(payoutRequest);

          expect(compileStub).to.have.been.calledOnce;
          expect(first.documentVersion).to.eq(payoutRequest.version);
          expect(first.hash).to.eq(hashJSON(params));
          expect(fs.existsSync(first.location)).to.be.true;

          const row = await PayoutRequestPdf.findOne({
            where: { id: first.id },
            relations: { payoutRequest: true },
          });
          expect(row?.payoutRequest?.id).to.eq(payoutRequest.id);
          const versions = await pdfService.getVersions(payoutRequest.id);
          expect(versions.map((version) => version.id)).to.deep.equal([first.id]);

          compileStub.resetHistory();
          const reloaded = await getPayoutRequest(payoutRequest.id);
          const second = await pdfService.getOrCreate(reloaded);

          expect(second.id).to.eq(first.id);
          expect(compileStub).to.not.have.been.called;
          expect(await pdfService.getVersions(payoutRequest.id)).to.have.length(1);
        } finally {
          await removePayoutRequestPdfFiles(payoutRequest.id);
        }
      });
    });

    it('should keep the same PDF when the payout request is approved', async () => {
      await inUserContext((await UserFactory()).clone(2), async (member: User, approver: User) => {
        await generateBalance(1000, member.id);
        const payoutRequest = await createPayoutRequest(member);
        uploadStub.restore();
        try {
          const first = await pdfService.getOrCreate(payoutRequest);
          const htmlBefore = (await pdfService.html(payoutRequest)).toString('utf-8');
          compileStub.resetHistory();

          const approved = await new PayoutRequestService().updateStatus(
            payoutRequest.id, PayoutRequestState.APPROVED, approver,
          );

          const after = await pdfService.getOrCreate(approved);
          expect(after.id).to.eq(first.id);
          expect(compileStub).to.not.have.been.called;
          expect((await pdfService.html(approved)).toString('utf-8')).to.eq(htmlBefore);
          expect(hashJSON(await pdfService.getParameters(approved))).to.eq(first.hash);
          expect(await pdfService.getVersions(payoutRequest.id)).to.have.length(1);
          expect(fs.existsSync(first.location)).to.be.true;
        } finally {
          await removePayoutRequestPdfFiles(payoutRequest.id);
        }
      });
    });

    it('should throw an error if PDF generation fails', async () => {
      await inUserContext((await UserFactory()).clone(1), async (member: User) => {
        const payoutRequest = await createPayoutRequest(member);
        compileStub.rejects(new PdfError('Failed to generate PDF'));

        await expect(pdfService.getOrCreate(payoutRequest)).to.eventually.be.rejectedWith(PdfError);
        expect(uploadStub).to.not.have.been.called;
      });
    });
  });

  describe('getParameters and html', () => {
    it('should render the payout request details into the HTML', async () => {
      const payoutRequest = await PayoutRequest.findOne({ where: { id: 1 }, relations: { requestedBy: true } });
      const params = await pdfService.getParameters(payoutRequest);

      expect(params.reference).to.eq('SDS-PR-0001');
      expect(params.accountId).to.eq(String(payoutRequest.requestedBy.id));
      expect(params.bankAccountNumber).to.eq(payoutRequest.bankAccountNumber);
      expect(params.amount).to.eq(payoutRequest.amount.toFormat());

      const html = (await pdfService.html(payoutRequest)).toString('utf-8');
      expect(html).to.include('SDS-PR-0001');
      expect(html).to.include(payoutRequest.bankAccountNumber);
      expect(compileStub).to.not.have.been.called;
    });
  });
});
