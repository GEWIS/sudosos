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

/**
 * This is the module page of the file-service.
 *
 * @module internal/files
 */

import { UploadedFile } from 'express-fileupload';
import path from 'path';
import { DiskStorage, FileStorage, SIMPLE_FILE_LOCATION } from '../files/storage';
import BaseFile from '../entity/file/base-file';
import SimpleFileRequest from '../controller/request/simple-file-request';
import User from '../entity/user/user';
import Product from '../entity/product/product';
import ProductImage from '../entity/file/product-image';
import Banner from '../entity/banner';
import BannerImage from '../entity/file/banner-image';
import Pdf from '../entity/file/pdf-file';
import { AppDataSource } from '../database/app-data-source';
import { runInTransaction } from '../database/with-manager';
import { EntityManager } from 'typeorm';
import { afterCommit } from '../subscriber/after-commit-subscriber';
import { getConfiguredLogger } from '../helpers/logging';
import Config from '../config';
import { ConfigurationError, InvalidInputError } from '../errors';

/**
 *  Possible storage methods that can be used
 */
export type StorageMethod = 'disk';

export interface DownloadFileResponse {
  file: BaseFile,
  data: Buffer,
}

export default class FileService {
  private fileStorage: FileStorage;

  constructor(workdir?: string, storageMethod?: StorageMethod) {
    const configuredStorageMethod = storageMethod ?? Config.get().files.storageMethod;

    switch (configuredStorageMethod) {
      case 'disk':
        this.fileStorage = new DiskStorage(workdir ?? SIMPLE_FILE_LOCATION);
        break;
      default:
        throw new ConfigurationError(`Unknown file storage method: ${configuredStorageMethod}`);
    }
  }

  /**
   * Create a new file in storage, given the provided parameters
   */
  public async createFile(file: BaseFile, fileData: Buffer): Promise<BaseFile> {
    let location: string;
    try {
      location = await this.fileStorage.saveFile(file.downloadName, fileData);
    } catch (error) {
      await AppDataSource.manager.delete(BaseFile, file.id);
      throw error;
    }

    // eslint-disable-next-line no-param-reassign
    file.location = location;

    try {
      await AppDataSource.manager.save(BaseFile, file);
    } catch (error) {
      await this.fileStorage.deleteFile(file);
      await AppDataSource.manager.delete(BaseFile, file.id);
      throw error;
    }

    return file;
  }

  /**
   * Read and return the given file from storage
   */
  private async readFile(file: BaseFile): Promise<Buffer> {
    return this.fileStorage.getFile(file);
  }

  /**
   * Remove the given file from storage
   */
  public async removeFile(file: BaseFile): Promise<void> {
    await this.fileStorage.deleteFile(file);
  }

  /**
   * Upload a simple file to the database and put in storage
   */
  public async uploadSimpleFile(
    createdBy: User, uploadedFile: UploadedFile, fileEntity: SimpleFileRequest,
  ) {
    const fileExtension = path.extname(uploadedFile.name);

    const file = Object.assign(new BaseFile(), {
      downloadName: `${fileEntity.name}${fileExtension}`,
      createdBy,
      location: '',
    });
    await AppDataSource.manager.save(BaseFile, file);

    return this.createFile(file, uploadedFile.data);
  }

  /**
   * Get the given simple file object and data from storage
   */
  public async getSimpleFile(id: number): Promise<DownloadFileResponse | undefined> {
    const file = await AppDataSource.manager.findOne(BaseFile, { where: { id } });

    if (!file) {
      return undefined;
    }

    const data = await this.readFile(file);
    return { file, data };
  }

  /**
   * Delete the simple file with given ID from storage and database
   */
  public async deleteSimpleFile(id: number): Promise<void> {
    const file = await AppDataSource.manager.findOne(BaseFile, { where: { id } });

    if (!file) return;

    await this.removeFile(file);
    await AppDataSource.manager.delete(BaseFile, file.id);
  }


  /**
   * Upload a pdf file, replacing the entity's current pdf if it has one.
   * The new file is written before the old one is removed, so a failed upload keeps the issued pdf.
   * @param entity - The entity that has the pdf property
   * @param PdfType - The pdf type, must be manually specified since the entities pdf can be undefined
   * @param fileData - The file data
   * @param createdBy - The user that created the file
   * @param hash - The hash of the parameters the pdf was rendered from
   * @param manager - The entity manager to save with, so the pdf follows the caller's transaction
   */
  public async uploadPdf<T extends { pdf?: S }, S extends Pdf>(
    entity: T, PdfType: new () => S, fileData: Buffer, createdBy: User, hash: string,
    manager: EntityManager = AppDataSource.manager,
  ): Promise<S> {
    const old = entity.pdf;
    const location = await this.fileStorage.saveFile('', fileData);
    const pdf = Object.assign(new PdfType(), { createdBy }, old, {
      location,
      downloadName: path.parse(location).base,
      hash,
    });

    try {
      await runInTransaction(manager, async (m) => {
        await m.save(PdfType, pdf);
        if (!old) await m.save(entity.constructor as new () => T, Object.assign(entity, { pdf }));
      });
    } catch (error) {
      if (!old) Object.assign(entity, { pdf: undefined });
      await this.fileStorage.deleteFile(pdf);
      throw error;
    }

    // Removed only once the caller's transaction commits: a rollback keeps pointing at the old file.
    if (old) await afterCommit(manager, () => this.removeFile(old));
    // eslint-disable-next-line no-param-reassign
    entity.pdf = pdf;
    return pdf;
  }

  /**
   * Upload an entity image to the given entity and replace the old one, if it exists.
   * The new file is written before the database is updated, and the old file is only removed after commit,
   * so a storage or database failure keeps the existing image intact.
   * @param manager - The entity manager to save with, so the image follows the caller's transaction
   */
  public async uploadEntityImage(
    entity: Product, uploadedFile: UploadedFile, createdBy: User, manager?: EntityManager,
  ): Promise<ProductImage>;
  public async uploadEntityImage(
    entity: Banner, uploadedFile: UploadedFile, createdBy: User, manager?: EntityManager,
  ): Promise<BannerImage>;
  public async uploadEntityImage(
    entity: Product | Banner, uploadedFile: UploadedFile, createdBy: User, manager?: EntityManager,
  ): Promise<ProductImage | BannerImage>;
  public async uploadEntityImage(
    entity: Product | Banner, uploadedFile: UploadedFile, createdBy: User,
    manager: EntityManager = AppDataSource.manager,
  ): Promise<ProductImage | BannerImage> {
    let ImageType: typeof ProductImage | typeof BannerImage;
    if (entity instanceof Product) {
      ImageType = ProductImage;
    } else if (entity instanceof Banner) {
      ImageType = BannerImage;
    } else {
      throw new InvalidInputError('Given entity is not a Product or a Banner');
    }

    const old = entity.image;
    // Storage derives the extension from the uploaded file name.
    const location = await this.fileStorage.saveFile(uploadedFile.name, uploadedFile.data);
    const nextImage = Object.assign(new ImageType(), { createdBy }, old, {
      location,
      downloadName: path.parse(location).base,
    });

    try {
      await runInTransaction(manager, async (m) => {
        await m.save(ImageType, nextImage);
        if (!old) {
          // eslint-disable-next-line no-param-reassign
          entity.image = nextImage;
          await m.save(entity.constructor as new () => Product | Banner, entity);
        }
      });
    } catch (error) {
      // eslint-disable-next-line no-param-reassign
      entity.image = old;
      try {
        await this.fileStorage.deleteFile(nextImage);
      } catch (cleanupError) {
        getConfiguredLogger('FileService').warn('file.upload_entity_image.cleanup_failed', {
          location: nextImage.location,
        }, cleanupError);
      }
      throw error;
    }

    // eslint-disable-next-line no-param-reassign
    entity.image = nextImage;

    if (old && old.location && old.location !== nextImage.location) {
      await afterCommit(manager, async () => {
        try {
          await this.removeFile(old);
        } catch (cleanupError) {
          getConfiguredLogger('FileService').warn('file.upload_entity_image.remove_old_failed', {
            location: old.location,
          }, cleanupError);
        }
      });
    }

    return nextImage;
  }

  /**
   * Delete entity file from database and storage.
   * Removes the database row first, and the stored file only once that removal commits,
   * so neither a database failure nor a rollback can leave a dangling reference.
   * @param entityFile - The file to delete
   * @param manager - The entity manager to delete with, so the deletion follows the caller's transaction
   */
  public async deleteEntityFile(
    entityFile: ProductImage | BannerImage, manager: EntityManager = AppDataSource.manager,
  ) {
    await manager.remove(entityFile);
    await afterCommit(manager, async () => {
      try {
        await this.removeFile(entityFile);
      } catch (cleanupError) {
        getConfiguredLogger('FileService').warn('file.delete_entity_file.remove_failed', {
          location: entityFile.location,
        }, cleanupError);
      }
    });
  }
}
