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
import { defaultBefore, DefaultContext, finishTestDB } from '../../helpers/test-helpers';
import { WriteOffSeeder } from '../../seed';
import WriteOff from '../../../src/entity/transactions/write-off';
import FileService from '../../../src/service/file-service';
import { hashJSON } from '../../../src/helpers/hash';
import sinon, { SinonStub } from 'sinon';
import WriteOffPdfService from '../../../src/service/pdf/write-off-pdf-service';
import { PdfCompiler } from '../../../src/service/pdf/pdf-service';
import { PdfError } from '../../../src/errors';
import { expect } from 'chai';
import dinero from 'dinero.js';
import WriteOffPdf from '../../../src/entity/file/write-off-pdf';
import { WRITE_OFF_PDF_LOCATION } from '../../../src/files/storage';

const getWriteOff = (id: number) => WriteOff.findOne({
  where: { id },
  relations: { to: true, pdfs: true, transfer: { vat: true } },
});

async function removeWriteOffPdfFiles(writeOffId: number): Promise<void> {
  const pdfs = await WriteOffPdf.find({ where: { writeOff: { id: writeOffId } } });
  pdfs.forEach((pdf) => {
    if (pdf.location && fs.existsSync(pdf.location)) fs.rmSync(pdf.location);
  });
}
describe('WriteOffPdfService', () => {
  let ctx: DefaultContext & {
    writeOffs: WriteOff[],
  };

  // Built after the database is initialized, which replaces AppDataSource and so its manager.
  let pdfService: WriteOffPdfService;

  beforeAll(async function t(): Promise<void> {
    const defaultContext = await defaultBefore();
    pdfService = new WriteOffPdfService();
    fs.mkdirSync(WRITE_OFF_PDF_LOCATION, { recursive: true });

    const writeOffs = await new WriteOffSeeder().seed();

    ctx = {
      ...defaultContext,
      writeOffs,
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
    it('should store one version linked to the write-off and reuse it without compiling', async () => {
      const { writeOff } = await new WriteOffSeeder().init();
      const loaded = await getWriteOff(writeOff.id);
      uploadStub.restore();
      try {
        const first = await pdfService.getOrCreate(loaded);
        const params = await pdfService.getParameters(loaded);

        expect(compileStub).to.have.been.calledOnce;
        expect(first.documentVersion).to.eq(loaded.version);
        expect(first.hash).to.eq(hashJSON(params));
        expect(fs.existsSync(first.location)).to.be.true;

        const row = await WriteOffPdf.findOne({
          where: { id: first.id },
          relations: { writeOff: true },
        });
        expect(row?.writeOff?.id).to.eq(loaded.id);
        const versions = await pdfService.getVersions(loaded.id);
        expect(versions.map((version) => version.id)).to.deep.equal([first.id]);

        compileStub.resetHistory();
        const reloaded = await getWriteOff(loaded.id);
        const second = await pdfService.getOrCreate(reloaded);

        expect(second.id).to.eq(first.id);
        expect(compileStub).to.not.have.been.called;
        expect(await pdfService.getVersions(loaded.id)).to.have.length(1);
      } finally {
        await removeWriteOffPdfFiles(writeOff.id);
      }
    });

    it('should throw an error if PDF generation fails', async () => {
      const { writeOff } = await new WriteOffSeeder().init();
      const loaded = await getWriteOff(writeOff.id);
      compileStub.rejects(new PdfError('Failed to generate PDF'));

      await expect(pdfService.getOrCreate(loaded)).to.eventually.be.rejectedWith(PdfError);
      expect(uploadStub).to.not.have.been.called;
    });
  });

  describe('getParameters and html', () => {
    it('should render the write-off details into the HTML', async () => {
      const writeOff = await getWriteOff(1);
      writeOff.amount = dinero({ amount: 750 });
      const params = await pdfService.getParameters(writeOff);

      expect(params.reference).to.eq('SDS-WR-0001');
      expect(params.accountId).to.eq(String(writeOff.to.id));
      expect(params.amount).to.eq(writeOff.amount.toFormat());
      expect(params.vat).to.deep.equal({
        percentage: 21,
        exclVat: dinero({ amount: 620 }).toFormat(),
        vat: dinero({ amount: 130 }).toFormat(),
      });

      const html = (await pdfService.html(writeOff)).toString('utf-8');
      expect(html).to.include('SDS-WR-0001');
      expect(compileStub).to.not.have.been.called;
    });
  });
});
