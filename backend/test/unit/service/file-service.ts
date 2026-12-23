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

import { DataSource, EntityManager } from 'typeorm';
import { expect, assert } from 'chai';
import express, { Application } from 'express';
import { SwaggerSpecification } from 'swagger-model-validator';
import { UploadedFile } from 'express-fileupload';
import sinon from 'sinon';
import fs from 'fs';
import os from 'os';
import path from 'path';
import Database from '../../../src/database/database';
import { AppDataSource } from '../../../src/database/app-data-source';
import Swagger from '../../../src/start/swagger';
import BaseFile from '../../../src/entity/file/base-file';
import User from '../../../src/entity/user/user';
import SimpleFileRequest from '../../../src/controller/request/simple-file-request';
import FileService, { StorageMethod } from '../../../src/service/file-service';
import { DiskStorage } from '../../../src/files/storage';
import Product from '../../../src/entity/product/product';
import ProductImage from '../../../src/entity/file/product-image';
import Banner from '../../../src/entity/banner';
import BannerImage from '../../../src/entity/file/banner-image';
import { truncateAllTables } from '../../helpers/database-helpers';
import { finishTestDB } from '../../helpers/test-helpers';
import { ProductSeeder, UserSeeder } from '../../seed';
import BannerSeeder from '../../seed/banner-seeder';

describe('FileService', async (): Promise<void> => {
  let ctx: {
    connection: DataSource,
    app: Application,
    specification: SwaggerSpecification,
    users: User[],
    files: BaseFile[],
    products: Product[],
    productImages: ProductImage[],
    banners: Banner[],
    fileService: FileService,
  };

  const uploadedFile: UploadedFile = {
    name: 'file.txt',
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- UploadedFile requires mv; fixture ignores the path.
    mv: (filePath: string) => (Promise.resolve()),
    encoding: '',
    mimetype: 'text/plain',
    data: Buffer.from('information'),
    tempFilePath: '',
    truncated: false,
    size: 69,
    md5: '',
  };

  const imageBuffer = fs.readFileSync(path.join(__dirname, '../../static/product.png'));
  const uploadedImageFile: UploadedFile = {
    name: 'product.png',
    // eslint-disable-next-line @typescript-eslint/no-unused-vars -- UploadedFile requires mv; fixture ignores the path.
    mv: (filePath: string) => (Promise.resolve()),
    encoding: '',
    mimetype: 'image/png',
    data: imageBuffer,
    tempFilePath: '',
    truncated: false,
    size: imageBuffer.length,
    md5: '',
  };

  const stubs: sinon.SinonStub[] = [];

  beforeAll(async () => {
    const connection = await Database.initialize();
    await truncateAllTables(connection);

    const users = await new UserSeeder().seed();
    const { products, productImages } = await new ProductSeeder().seed(users);
    const { banners } = await new BannerSeeder().seed(users);

    const files = [
      Object.assign(new BaseFile(), {
        location: 'location0',
        downloadName: 'testfile0.txt',
        createdBy: users[0],
      }),
      Object.assign(new BaseFile(), {
        location: 'location1',
        downloadName: 'testfile1.txt',
        createdBy: users[0],
      }),
      Object.assign(new BaseFile(), {
        location: 'location2',
        downloadName: 'testfile2.txt',
        createdBy: users[0],
      }),
      Object.assign(new BaseFile(), {
        location: 'location3',
        downloadName: 'testfile3.txt',
        createdBy: users[0],
      }),
    ] as BaseFile[];

    await BaseFile.save(files);
    const fileService: FileService = new FileService('./data/simple', 'disk');
    const app = express();
    const specification = await Swagger.initialize(app);
    app.use(express.json());

    ctx = {
      connection,
      app,
      specification,
      users,
      files,
      products,
      productImages,
      banners,
      fileService,
    };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  afterEach(() => {
    stubs.forEach((stub) => stub.restore());
    stubs.splice(0, stubs.length);
  });

  describe('uploadSimpleFile', () => {
    it('should return baseFile object with custom name when uploading a file', async () => {
      const simpleFileParams: SimpleFileRequest = {
        name: 'veryCoolName',
      };

      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('fileLocation');
      stubs.push(saveFileStub);

      const res: BaseFile = await ctx.fileService
        .uploadSimpleFile(ctx.users[0], uploadedFile, simpleFileParams);

      expect(res).to.exist;
      expect(saveFileStub).to.have.been.calledWith(
        `${simpleFileParams.name}.txt`,
        uploadedFile.data,
      );
      expect(res.downloadName).to.equal(`${simpleFileParams.name}${path.extname(uploadedFile.name)}`);
      expect(res.location).to.equal('fileLocation');
    });

    it('should not save a baseFile object when saving to storage fails', async () => {
      const filesBefore = await BaseFile.count();

      const simpleFileParams: SimpleFileRequest = {
        name: 'veryCoolName',
      };

      const error = new Error('Cannot save file to disk');
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').throwsException(error);
      stubs.push(saveFileStub);

      try {
        await ctx.fileService.uploadSimpleFile(ctx.users[0], uploadedFile, simpleFileParams);
        assert(false, 'Expected FileService.uploadSimpleFile to have thrown an error');
      } catch (e) {
        expect(e).to.equal(error);
      }

      expect(await BaseFile.count()).to.equal(filesBefore);
    });

    it('should not store the file on disk when saving fails', async () => {
      const filesBefore = await BaseFile.count();

      const simpleFileParams: SimpleFileRequest = {
        name: 'veryCoolName',
      };

      const error = new Error('Could not save baseFile object');
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('fileLocation');
      stubs.push(saveFileStub);
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);
      stubs.push(deleteFileStub);
      const saveFileObjStub = sinon.stub(AppDataSource.manager, 'save')
        .onFirstCall().resolvesArg(1)
        .onSecondCall().throwsException(error);
      stubs.push(saveFileObjStub);
      // The second save is stubbed to fail, so createFile deletes the base file row.
      const deleteBaseFileStub = sinon.stub(AppDataSource.manager, 'delete').resolves();
      stubs.push(deleteBaseFileStub);

      try {
        await ctx.fileService.uploadSimpleFile(ctx.users[0], uploadedFile, simpleFileParams);
        assert(false, 'Expected FileService.uploadSimpleFile to have thrown an error');
      } catch (e) {
        expect(e).to.equal(error);
      }

      expect(await BaseFile.count()).to.equal(filesBefore);
      expect(deleteFileStub).to.have.been.called;
      expect(deleteBaseFileStub).to.have.been.called;
    });

    it('should throw an error when an FileService is provided with an invalid storage method', async () => {
      const storageMethod = process.env.FILE_STORAGE_METHOD;
      process.env.FILE_STORAGE_METHOD = 'Nonexisting';

      try {
        const tempFileService: FileService = new FileService('/temp', process.env.FILE_STORAGE_METHOD as StorageMethod);
        await tempFileService.uploadSimpleFile(ctx.users[0], uploadedFile, {
          name: 'not boeiend',
        });
        assert(false, 'Expected FileService.uploadSimpleFile to have thrown an error');
      } catch (e) {
        expect(e.message).to.equal(`Unknown file storage method: ${process.env.FILE_STORAGE_METHOD}`);
      }

      process.env.FILE_STORAGE_METHOD = storageMethod;
    });
  });

  describe('getSimpleFile', async () => {
    it('should return the appropriate file', async () => {
      const buffer = Buffer.from('little string');
      const getFileStub = sinon.stub(DiskStorage.prototype, 'getFile').resolves(buffer);
      stubs.push(getFileStub);

      const { file, data } = await ctx.fileService.getSimpleFile(ctx.files[0].id);
      expect(data).to.equal(buffer);
      expect(file.downloadName).to.equal(ctx.files[0].downloadName);
      expect(file.location).to.equal(ctx.files[0].location);
    });
    it('should return undefined when file does not exist', async () => {
      const result = await ctx.fileService.getSimpleFile(ctx.files[ctx.files.length - 1].id + 39);
      expect(result).to.be.undefined;
    });
    it('should throw error when getting file from storage fails', async () => {
      const error = new Error('Could not get file from storage');
      const getFileStub = sinon.stub(DiskStorage.prototype, 'getFile').rejects(error);
      stubs.push(getFileStub);

      try {
        await ctx.fileService.getSimpleFile(ctx.files[0].id);
        assert(false, 'Expected FileService.getSimpleFile to have thrown an error');
      } catch (e) {
        expect(e.message).to.equal(error.message);
      }
    });
  });

  describe('deleteSimpleFile', async () => {
    it('should delete appropriate file from database', async () => {
      const lengthBefore = await BaseFile.count();
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);
      stubs.push(deleteFileStub);

      await ctx.fileService.deleteSimpleFile(ctx.files[0].id);
      expect(await BaseFile.count()).to.equal(lengthBefore - 1);

      const result = await ctx.fileService.getSimpleFile(ctx.files[0].id);
      expect(result).to.be.undefined;
    });
    it('should delete file from database when file no longer in storage', async () => {
      const lengthBefore = await BaseFile.count();
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(false);
      stubs.push(deleteFileStub);

      await ctx.fileService.deleteSimpleFile(ctx.files[1].id);
      expect(await BaseFile.count()).to.equal(lengthBefore - 1);

      const result = await ctx.fileService.getSimpleFile(ctx.files[1].id);
      expect(result).to.be.undefined;
    });
    it('should throw error when deleting file from storage fails', async () => {
      const buffer = Buffer.from('little string');
      const error = new Error('Deletion failed');

      const lengthBefore = await BaseFile.count();
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').rejects(error);
      stubs.push(deleteFileStub);
      const getFileStub = sinon.stub(DiskStorage.prototype, 'getFile').resolves(buffer);
      stubs.push(getFileStub);

      try {
        await ctx.fileService.deleteSimpleFile(ctx.files[2].id);
        assert(false, 'Expected FileService.deleteSimpleFile to have thrown an error');
      } catch (e) {
        expect(e.message).to.equal(error.message);
      }
      expect(await BaseFile.count()).to.equal(lengthBefore);

      const result = await ctx.fileService.getSimpleFile(ctx.files[2].id);
      expect(result).to.not.be.undefined;
    });
    it('should return when file does not exist', async () => {
      const lengthBefore = await BaseFile.count();

      await ctx.fileService.deleteSimpleFile(ctx.files[ctx.files.length - 1].id + 39);
      expect(await BaseFile.count()).to.equal(lengthBefore);
    });
    it('should throw error when deleting from database fails', async () => {
      const error = new Error('Deleting file from database failed');
      const buffer = Buffer.from('little string');

      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(false);
      stubs.push(deleteFileStub);
      const deleteFileObjStub = sinon.stub(AppDataSource.manager, 'delete').rejects(error);
      stubs.push(deleteFileObjStub);
      const getFileStub = sinon.stub(DiskStorage.prototype, 'getFile').resolves(buffer);
      stubs.push(getFileStub);

      try {
        await ctx.fileService.deleteSimpleFile(ctx.files[2].id);
        assert(false, 'Expected FileService.deleteSimpleFile to have thrown an error');
      } catch (e) {
        expect(e.message).to.equal(error.message);
      }

      const result = await ctx.fileService.getSimpleFile(ctx.files[2].id);
      expect(result).to.not.be.undefined;
    });
  });

  describe('uploadEntityImage', () => {
    it('should write to product_image and zero rows to base_file on first product image upload', async () => {
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('/data/products/new-product.png');
      stubs.push(saveFileStub);

      const baseFilesBefore = await BaseFile.count();
      const productImagesBefore = await ProductImage.count();
      const bannerImagesBefore = await BannerImage.count();

      const product = ctx.products.find((p) => p.image == null);
      expect(product).to.exist;

      const res: ProductImage = await ctx.fileService.uploadEntityImage(
        product, uploadedImageFile, ctx.users[0],
      );

      expect(res).to.be.instanceOf(ProductImage);
      expect(saveFileStub).to.have.been.calledOnceWith(
        'product.png',
        uploadedImageFile.data,
      );
      expect(res.location).to.equal('/data/products/new-product.png');
      expect(res.downloadName).to.equal('new-product.png');
      expect(product.image).to.not.be.undefined;
      expect(product.image.id).to.equal(res.id);

      expect(await BaseFile.count()).to.equal(baseFilesBefore);
      expect(await ProductImage.count()).to.equal(productImagesBefore + 1);
      expect(await BannerImage.count()).to.equal(bannerImagesBefore);

      const persisted = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
      expect(persisted.image.id).to.equal(res.id);
      expect(persisted.image.downloadName).to.equal('new-product.png');
    });

    it('should write to banner_image and zero rows to product_image or base_file on first banner image upload', async () => {
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves('/data/banners/new-banner.png');
      stubs.push(saveFileStub);

      const baseFilesBefore = await BaseFile.count();
      const productImagesBefore = await ProductImage.count();
      const bannerImagesBefore = await BannerImage.count();

      const banner = ctx.banners.find((b) => b.image == null);
      expect(banner).to.exist;

      const res: BannerImage = await ctx.fileService.uploadEntityImage(
        banner, uploadedImageFile, ctx.users[0],
      );

      expect(res).to.be.instanceOf(BannerImage);
      expect(saveFileStub).to.have.been.calledOnceWith(
        'product.png',
        uploadedImageFile.data,
      );
      expect(res.location).to.equal('/data/banners/new-banner.png');
      expect(res.downloadName).to.equal('new-banner.png');
      expect(banner.image).to.not.be.undefined;
      expect(banner.image.id).to.equal(res.id);

      expect(await BaseFile.count()).to.equal(baseFilesBefore);
      expect(await ProductImage.count()).to.equal(productImagesBefore);
      expect(await BannerImage.count()).to.equal(bannerImagesBefore + 1);

      const persisted = await Banner.findOne({ where: { id: banner.id }, relations: { image: true } });
      expect(persisted.image.id).to.equal(res.id);
      expect(persisted.image.downloadName).to.equal('new-banner.png');
    });

    it('should remove the old disk file only after persisting a replacement product image', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-file-service-'));
      try {
        const diskFileService = new FileService(tempDir, 'disk');
        const product = await Product.save(Object.assign(new Product(), { owner: ctx.users[0] }));

        const firstImage = await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
        expect(fs.existsSync(firstImage.location)).to.be.true;

        const baseFilesBefore = await BaseFile.count();
        const productImagesBefore = await ProductImage.count();

        const replacementImage = await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);

        expect(replacementImage.id).to.equal(firstImage.id);
        expect(replacementImage.location).to.not.equal(firstImage.location);
        expect(fs.existsSync(firstImage.location)).to.be.false;
        expect(fs.existsSync(replacementImage.location)).to.be.true;
        expect(product.image.id).to.equal(firstImage.id);
        expect(product.image.location).to.equal(replacementImage.location);
        expect(await BaseFile.count()).to.equal(baseFilesBefore);
        expect(await ProductImage.count()).to.equal(productImagesBefore);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('should keep the old image when saving the replacement file fails', async () => {
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').rejects(new Error('Disk full'));
      stubs.push(saveFileStub);
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);
      stubs.push(deleteFileStub);

      const product = await Product.findOne({ where: { id: ctx.products[0].id }, relations: { image: true } });
      const oldLocation = product.image.location;

      try {
        await ctx.fileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
        assert(false, 'Expected uploadEntityImage to throw');
      } catch (e) {
        expect(e.message).to.equal('Disk full');
      }

      expect(deleteFileStub).to.not.have.been.called;
      const reloaded = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
      expect(reloaded.image.location).to.equal(oldLocation);
      expect(product.image.location).to.equal(oldLocation);
    });

    it('should clean up the new file and keep the old image when the database save fails', async () => {
      const newLocation = '/tmp/new-image.png';
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile').resolves(newLocation);
      stubs.push(saveFileStub);
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').resolves(true);
      stubs.push(deleteFileStub);
      const saveStub = sinon.stub(EntityManager.prototype, 'save').rejects(new Error('DB write failed'));
      stubs.push(saveStub);

      const product = await Product.findOne({ where: { id: ctx.products[0].id }, relations: { image: true } });
      const oldImage = product.image;

      try {
        await ctx.fileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
        assert(false, 'Expected uploadEntityImage to throw');
      } catch (e) {
        expect(e.message).to.equal('DB write failed');
      }

      expect(deleteFileStub).to.have.been.calledOnce;
      expect(deleteFileStub.firstCall.args[0].location).to.equal(newLocation);
      expect(product.image).to.equal(oldImage);
      const reloaded = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
      expect(reloaded.image.location).to.equal(oldImage.location);
    });

    it('should keep the old file intact on disk and in DB when replacing fails to persist', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-file-service-fail-'));
      try {
        const diskFileService = new FileService(tempDir, 'disk');
        const product = await Product.save(Object.assign(new Product(), { owner: ctx.users[0] }));

        const firstImage = await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
        expect(fs.existsSync(firstImage.location)).to.be.true;
        const filesBeforeFailure = fs.readdirSync(tempDir);

        const dbError = new Error('DB persistence failed');
        const txStub = sinon.stub(AppDataSource.manager, 'transaction').rejects(dbError);
        stubs.push(txStub);

        try {
          await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
          assert(false, 'Expected uploadEntityImage to throw when DB persistence fails');
        } catch (e) {
          expect(e).to.equal(dbError);
        }

        // Only the old file should remain on disk; the newly written file must be cleaned up.
        expect(fs.existsSync(firstImage.location)).to.be.true;
        expect(fs.readdirSync(tempDir)).to.deep.equal(filesBeforeFailure);

        // In-memory and DB state must still point to the original image.
        expect(product.image.location).to.equal(firstImage.location);
        const persisted = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        expect(persisted.image.id).to.equal(firstImage.id);
        expect(persisted.image.location).to.equal(firstImage.location);
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('should keep the old file when an outer transaction rolls back the replacement', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-file-service-outer-'));
      try {
        const diskFileService = new FileService(tempDir, 'disk');
        const product = await Product.save(Object.assign(new Product(), { owner: ctx.users[0] }));
        const firstImage = await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
        const firstLocation = firstImage.location;

        await expect(AppDataSource.manager.transaction(async (manager) => {
          await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0], manager);
          throw new Error('Outer rollback');
        })).to.be.rejectedWith('Outer rollback');
        await new Promise((resolve) => setImmediate(resolve));

        const persisted = await Product.findOne({ where: { id: product.id }, relations: { image: true } });
        expect(persisted.image.location).to.equal(firstLocation);
        expect(fs.existsSync(firstLocation)).to.be.true;
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('should reject unsupported entities without writing to disk', async () => {
      const saveFileStub = sinon.stub(DiskStorage.prototype, 'saveFile');
      stubs.push(saveFileStub);

      try {
        await ctx.fileService.uploadEntityImage(
          ctx.users[0] as unknown as Product, uploadedImageFile, ctx.users[0],
        );
        assert(false, 'Expected uploadEntityImage to throw for unsupported entity');
      } catch (e) {
        expect(e.message).to.equal('Given entity is not a Product or a Banner');
      }
      expect(saveFileStub).to.not.have.been.called;
    });
  });

  describe('deleteEntityFile', () => {
    it('should remove the DB row before deleting from storage', async () => {
      const image = await ProductImage.save(Object.assign(new ProductImage(), {
        location: 'fake/storage/delete-order.png',
        downloadName: 'delete-order.png',
        createdBy: ctx.users[0],
      }));
      const imageId = image.id;
      let rowExistedDuringDelete: boolean;
      const deleteFileStub = sinon.stub(DiskStorage.prototype, 'deleteFile').callsFake(async () => {
        rowExistedDuringDelete = (await ProductImage.findOne({ where: { id: imageId } })) !== null;
        return true;
      });
      stubs.push(deleteFileStub);

      await ctx.fileService.deleteEntityFile(image);

      expect(rowExistedDuringDelete).to.be.false;
      expect(deleteFileStub).to.have.been.calledOnce;
      expect(deleteFileStub.firstCall.args[0].location).to.equal('fake/storage/delete-order.png');
    });

    it('should remove both the ProductImage DB row and disk file after clearing the FK', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-file-service-del-'));
      try {
        const diskFileService = new FileService(tempDir, 'disk');
        const product = await Product.save(Object.assign(new Product(), { owner: ctx.users[0] }));
        const uploaded = await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
        const uploadedId = uploaded.id;
        expect(fs.existsSync(uploaded.location)).to.be.true;

        product.image = null;
        await product.save();
        await diskFileService.deleteEntityFile(uploaded);

        expect(fs.existsSync(uploaded.location)).to.be.false;
        expect(await ProductImage.findOne({ where: { id: uploadedId } })).to.be.null;
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });

    it('should keep the row and disk file when an outer transaction rolls back the deletion', async () => {
      const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sudosos-file-service-del-outer-'));
      try {
        const diskFileService = new FileService(tempDir, 'disk');
        const product = await Product.save(Object.assign(new Product(), { owner: ctx.users[0] }));
        const uploaded = await diskFileService.uploadEntityImage(product, uploadedImageFile, ctx.users[0]);
        const uploadedId = uploaded.id;

        await expect(AppDataSource.manager.transaction(async (manager) => {
          product.image = null;
          await manager.save(product);
          await diskFileService.deleteEntityFile(uploaded, manager);
          throw new Error('Outer rollback');
        })).to.be.rejectedWith('Outer rollback');
        await new Promise((resolve) => setImmediate(resolve));

        expect(fs.existsSync(uploaded.location)).to.be.true;
        expect(await ProductImage.findOne({ where: { id: uploadedId } })).to.not.be.null;
      } finally {
        fs.rmSync(tempDir, { recursive: true, force: true });
      }
    });
  });
});
