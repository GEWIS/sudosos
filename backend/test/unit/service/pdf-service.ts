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
import sinon, { SinonStub } from 'sinon';
import log4js from 'log4js';
import { EntityManager } from 'typeorm';
import { PdfCompiler, PdfService, StoredPdfService } from '../../../src/service/pdf/pdf-service';
import Pdf from '../../../src/entity/file/pdf-file';
import User from '../../../src/entity/user/user';
import FileService from '../../../src/service/file-service';
import { NotFoundError, PdfError } from '../../../src/errors';
import { currentPdf, ReturnFileType } from '../../../src/helpers/pdf';
import { hashJSON } from '../../../src/helpers/hash';

class TestEntity {
  id = 1;

  version = 1;

  issued = true;

  pdfs?: Pdf[];
}

type TestParams = { id: number };

class TestPdfService extends PdfService<TestEntity, TestParams> {
  async getParameters(entity: TestEntity): Promise<TestParams> {
    return { id: entity.id };
  }

  render(params: TestParams): string {
    return `<html>${params.id}</html>`;
  }
}

const owner = Object.assign(new User(), { id: 1 });

class TestStoredPdfService extends StoredPdfService<TestEntity, Pdf, TestParams> {
  readonly location = './test-location';

  readonly pdfConstructor = Pdf;

  readonly documentRelation = 'document';

  getOwner(): User {
    return owner;
  }

  isIssued(entity: TestEntity): boolean {
    return entity.issued;
  }

  async getParameters(entity: TestEntity): Promise<TestParams> {
    return { id: entity.id };
  }

  render(params: TestParams): string {
    return `<html>${params.id}</html>`;
  }
}

describe('PdfService', () => {
  let compileStub: SinonStub;

  beforeEach(() => {
    compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
  });

  afterEach(() => {
    sinon.restore();
  });

  it('html should return the rendered HTML', async () => {
    const result = await new TestPdfService().html(new TestEntity());

    expect(result.toString('utf-8')).to.equal('<html>1</html>');
    expect(compileStub).to.not.have.been.called;
  });

  it('pdf should compile the rendered HTML', async () => {
    const result = await new TestPdfService().pdf(new TestEntity());

    expect(result).to.deep.equal(Buffer.from('PDF content'));
    expect(compileStub).to.have.been.calledOnceWith('<html>1</html>');
  });

  it('output should return the PDF or HTML depending on the file type', async () => {
    const service = new TestPdfService();

    expect(await service.output(new TestEntity(), ReturnFileType.PDF)).to.deep.equal(Buffer.from('PDF content'));
    expect((await service.output(new TestEntity(), ReturnFileType.HTML)).toString('utf-8')).to.equal('<html>1</html>');
  });
});

describe('StoredPdfService', () => {
  let compileStub: SinonStub;
  let uploadStub: SinonStub;
  let findStub: SinonStub;
  let updateStub: SinonStub;
  let existsByStub: SinonStub;
  let manager: EntityManager;

  beforeEach(() => {
    compileStub = sinon.stub(PdfCompiler, 'compile').resolves(Buffer.from('PDF content'));
    uploadStub = sinon.stub(FileService.prototype, 'uploadPdf').callsFake(async (pdf: Pdf) => pdf);
    findStub = sinon.stub().resolves([]);
    updateStub = sinon.stub().resolves({ affected: 1 });
    existsByStub = sinon.stub().resolves(true);
    const queryBuilder = {
      setLock: sinon.stub().returnsThis(),
      where: sinon.stub().returnsThis(),
      getOne: sinon.stub().resolves(null),
    };
    manager = {
      queryRunner: { isTransactionActive: true },
      find: findStub,
      update: updateStub,
      existsBy: existsByStub,
      createQueryBuilder: sinon.stub().returns(queryBuilder),
    } as unknown as EntityManager;
  });

  afterEach(() => {
    sinon.restore();
  });

  it('getOrCreate should return the stored version without rendering when the document version matches', async () => {
    const entity = Object.assign(new TestEntity(), { version: 2 });
    const pdf = Object.assign(new Pdf(), { id: 5, documentVersion: 2, hash: 'hash' });
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([pdf]);

    expect(await service.getOrCreate(entity)).to.equal(pdf);
    expect(compileStub).to.not.have.been.called;
    expect(uploadStub).to.not.have.been.called;
  });

  it('getOrCreate should render and upload a new version when the document is newer', async () => {
    const entity = Object.assign(new TestEntity(), { version: 2 });
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([]);

    await service.getOrCreate(entity);

    expect(compileStub).to.have.been.calledOnceWith('<html>1</html>');
    expect(uploadStub).to.have.been.calledOnce;
    const [pdf, data, uploadManager] = uploadStub.firstCall.args;
    expect(pdf).to.be.instanceOf(Pdf);
    expect(pdf.document).to.deep.equal({ id: 1 });
    expect(pdf.createdBy).to.equal(owner);
    expect(pdf.hash).to.equal(hashJSON({ id: 1 }));
    expect(pdf.documentVersion).to.equal(2);
    expect(data).to.deep.equal(Buffer.from('PDF content'));
    expect(uploadManager).to.equal(manager);
  });

  it('getOrCreate should keep the current pdf and only move its documentVersion when the hash is equal', async () => {
    const entity = Object.assign(new TestEntity(), { version: 2 });
    const pdf = Object.assign(new Pdf(), { id: 5, documentVersion: 1, hash: hashJSON({ id: 1 }) });
    findStub.resolves([pdf]);
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([pdf]);

    expect(await service.getOrCreate(entity)).to.equal(pdf);
    expect(compileStub).to.not.have.been.called;
    expect(uploadStub).to.not.have.been.called;
    expect(updateStub).to.have.been.calledOnceWith(Pdf, 5, { documentVersion: 2 });
    expect(pdf.documentVersion).to.equal(2);
  });

  it('getOrCreate should deduplicate a concurrent request that stored the same hash under the lock', async () => {
    const entity = Object.assign(new TestEntity(), { version: 3 });
    const stored = Object.assign(new Pdf(), { id: 6, documentVersion: 2, hash: hashJSON({ id: 1 }) });
    findStub.resolves([stored]);
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([]);

    expect(await service.getOrCreate(entity)).to.equal(stored);
    expect(compileStub).to.have.been.calledOnce;
    expect(uploadStub).to.not.have.been.called;
    expect(updateStub).to.have.been.calledOnceWith(Pdf, 6, { documentVersion: 3 });
    expect(stored.documentVersion).to.equal(3);
  });

  it('getOrCreate should throw NotFoundError when the document was deleted before storing', async () => {
    const entity = Object.assign(new TestEntity(), { version: 1 });
    existsByStub.resolves(false);
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([]);

    await expect(service.getOrCreate(entity)).to.be.rejectedWith(NotFoundError);
    expect(uploadStub).to.not.have.been.called;
  });

  it('getOrCreate should append a newly stored pdf to entity.pdfs when loaded', async () => {
    const entity = Object.assign(new TestEntity(), { version: 2, pdfs: [] });
    uploadStub.callsFake(async (pdf: Pdf) => Object.assign(pdf, { id: 9, downloadName: 'v2.pdf' }));
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([]);

    const stored = await service.getOrCreate(entity);
    expect(entity.pdfs).to.deep.equal([stored]);
  });

  it('getOrCreate should return the version a concurrent request stored without uploading', async () => {
    const entity = Object.assign(new TestEntity(), { version: 2 });
    const stored = Object.assign(new Pdf(), { id: 6, documentVersion: 2, hash: 'other' });
    findStub.resolves([stored]);
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([]);

    expect(await service.getOrCreate(entity)).to.equal(stored);
    expect(compileStub).to.have.been.calledOnce;
    expect(uploadStub).to.not.have.been.called;
  });

  it('download should render a draft live and never upload', async () => {
    const entity = Object.assign(new TestEntity(), { issued: false });
    const service = new TestStoredPdfService(manager);
    const getVersions = sinon.stub(service, 'getVersions');

    expect(await service.download(entity)).to.deep.equal(Buffer.from('PDF content'));
    expect(compileStub).to.have.been.calledOnceWith('<html>1</html>');
    expect(getVersions).to.not.have.been.called;
    expect(uploadStub).to.not.have.been.called;
  });

  it('storeIssued should do nothing for a draft', async () => {
    const entity = Object.assign(new TestEntity(), { issued: false });
    const service = new TestStoredPdfService(manager);
    const getOrCreate = sinon.stub(service, 'getOrCreate');

    await service.storeIssued(entity);

    expect(getOrCreate).to.not.have.been.called;
    expect(compileStub).to.not.have.been.called;
  });

  it('storeIssued should swallow a render failure and log it', async () => {
    const entity = Object.assign(new TestEntity(), { version: 2 });
    const error = new Error('render failed');
    compileStub.rejects(error);
    const errorStub = sinon.stub(Object.getPrototypeOf(log4js.getLogger('StoredPdfService')), 'error');
    const service = new TestStoredPdfService(manager);
    sinon.stub(service, 'getVersions').resolves([]);

    await service.storeIssued(entity);

    expect(errorStub).to.have.been.calledOnceWith('pdf.store_issued.failed', {
      documentId: 1,
      type: Pdf.name,
    }, error);
  });
});

describe('currentPdf', () => {
  it('should return the pdf with the highest documentVersion', () => {
    const older = Object.assign(new Pdf(), { id: 2, documentVersion: 1 });
    const newer = Object.assign(new Pdf(), { id: 1, documentVersion: 2 });

    expect(currentPdf([older, newer])).to.equal(newer);
  });

  it('should tie-break on the highest id', () => {
    const first = Object.assign(new Pdf(), { id: 1, documentVersion: 2 });
    const second = Object.assign(new Pdf(), { id: 2, documentVersion: 2 });

    expect(currentPdf([first, second])).to.equal(second);
  });

  it('should return undefined for undefined or empty', () => {
    expect(currentPdf(undefined)).to.be.undefined;
    expect(currentPdf([])).to.be.undefined;
  });
});

describe('PdfCompiler', () => {
  afterEach(() => {
    sinon.restore();
  });

  it('should return the compiled PDF', async () => {
    sinon.stub(globalThis, 'fetch').resolves(new Response('PDF content', { status: 200 }));

    expect(await PdfCompiler.compile('<html></html>')).to.deep.equal(Buffer.from('PDF content'));
  });

  it('should send the HTML to the configured pdf-compiler URL on every compile', async () => {
    const fetchStub = sinon.stub(globalThis, 'fetch').callsFake(async () => new Response('PDF content', { status: 200 }));
    const originalUrl = process.env.HTML_PDF_GEN_URL;

    try {
      process.env.HTML_PDF_GEN_URL = 'http://first:8080/api/v1';
      await PdfCompiler.compile('<html></html>');
      process.env.HTML_PDF_GEN_URL = 'http://second:8080/api/v1';
      await PdfCompiler.compile('<html></html>');
    } finally {
      if (originalUrl === undefined) delete process.env.HTML_PDF_GEN_URL;
      else process.env.HTML_PDF_GEN_URL = originalUrl;
    }

    const urls = fetchStub.getCalls().map((call) => (call.args[0] as Request).url);
    expect(urls[0]).to.match(/^http:\/\/first:8080\/api\/v1\//);
    expect(urls[1]).to.match(/^http:\/\/second:8080\/api\/v1\//);
  });

  it('should throw a PdfError if pdf-compiler returns an error status', async () => {
    sinon.stub(globalThis, 'fetch').resolves(new Response('Internal Server Error', { status: 500 }));

    await expect(PdfCompiler.compile('<html></html>')).to.be.rejectedWith(PdfError, 'HTML PDF generation failed: 500');
  });

  it('should throw a PdfError if pdf-compiler is unreachable', async () => {
    sinon.stub(globalThis, 'fetch').rejects(new Error('Network error'));

    await expect(PdfCompiler.compile('<html></html>')).to.be.rejectedWith(PdfError, 'HTML PDF generation failed: Network error');
  });
});
