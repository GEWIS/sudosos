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
 * This is the module page of the simple-file-controller.
 *
 * @module internal/files
 */

import log4js, { Logger } from 'log4js';
import { Response } from 'express';
import { UploadedFile } from 'express-fileupload';
import { z } from 'zod';
import BaseController, { BaseControllerOptions } from './base-controller';
import Policy from './policy';
import { RequestWithToken } from '../middleware/token-middleware';
import FileService from '../service/file-service';
import SimpleFileRequest from './request/simple-file-request';
import { InternalServerErrorResponse, SimpleFileErrorResponse, sendError } from './response/error-response';
import putFileInResponse from '../files/response';
import { SimpleFileResponse } from './response/simple-file-response';
import type BaseFile from '../entity/file/base-file';
import { Operation } from '../openapi/operation';

const FileUploadSchema = z.object({
  name: z.string().meta({ description: 'The name of the file' }),
  file: z.string().meta({ description: 'The file to upload', format: 'binary' }),
}).meta({ id: 'FileUpload' });

/**
 * Converts a stored file entity to its API response, serializing dates like JSON does.
 */
function asSimpleFileResponse(file: BaseFile): SimpleFileResponse {
  return {
    ...file,
    createdAt: file.createdAt?.toISOString(),
    updatedAt: file.updatedAt?.toISOString(),
    createdBy: file.createdBy && {
      ...file.createdBy,
      createdAt: file.createdBy.createdAt?.toISOString(),
      updatedAt: file.createdBy.updatedAt?.toISOString(),
      expiryDate: file.createdBy.expiryDate ? file.createdBy.expiryDate.toISOString() : null,
    },
  };
}

/**
 * This is a mock-controller since there is no actual use for this controller in sudoSOS.
 * This controller allows you to upload files to the server and retrieve them, however
 * in actual production environment we only want to upload files with associations.
 *
 * For example, the product controller would use the file-service to upload files.
 */
export default class SimpleFileController extends BaseController {
  private logger: Logger = log4js.getLogger('SimpleFileController');

  private fileService: FileService;

  /**
   * Creates a new product controller instance.
   * @param options - The options passed to the base controller.
   */
  public constructor(options: BaseControllerOptions) {
    super(options);
    this.configureLogger(this.logger);
    this.fileService = new FileService();
  }

  /**
   * @inheritDoc
   */
  public getPolicy(): Policy {
    return {
      '/': {
        POST: {
          body: { schema: SimpleFileRequest },
          policy: async (req) => this.roleManager.can(req.token.roles, 'create', 'all', 'SimpleFile', ['*']),
          handler: this.uploadFile.bind(this),
        },
      },
      '/:id(\\d+)': {
        GET: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'get', 'all', 'SimpleFile', ['*']),
          handler: this.downloadFile.bind(this),
        },
        DELETE: {
          policy: async (req) => this.roleManager.can(req.token.roles, 'delete', 'all', 'SimpleFile', ['*']),
          handler: this.deleteFile.bind(this),
        },
      },
    };
  }

  @Operation({
    method: 'post',
    path: '/files',
    operationId: 'createFile',
    summary: 'Upload a file with the given name.',
    tag: 'files',
    body: { schema: FileUploadSchema, description: 'simple file', contentType: 'multipart/form-data' },
    responses: {
      201: [SimpleFileResponse, 'The uploaded file entity'],
      400: [SimpleFileErrorResponse, 'Validation error'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async uploadFile(req: RequestWithToken, res: Response<SimpleFileResponse>): Promise<void> {
    this.logger.trace('simple_file.upload');
    const { body, files } = req;

    if (!req.files || Object.keys(files).length !== 1) {
      sendError<SimpleFileErrorResponse>(res, 400, 'INVALID_UPLOAD', 'No file or too many files were uploaded.');
      return;
    }
    if (files.file === undefined) {
      sendError<SimpleFileErrorResponse>(res, 400, 'INVALID_UPLOAD', "No file is uploaded in the 'file' field.");
      return;
    }

    // handle request
    try {
      const file = await this.fileService.uploadSimpleFile(
        req.token.user, files.file as UploadedFile, body as SimpleFileRequest,
      );
      res.status(201).json(asSimpleFileResponse(file));
    } catch (error) {
      this.logger.error('simple_file.upload.failed', error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'get',
    path: '/files/{id}',
    operationId: 'getFile',
    summary: 'Download a file with the given id.',
    tag: 'files',
    params: {
      id: z.int().meta({ description: 'The id of the file which should be downloaded' }),
    },
    responses: {
      200: [z.string(), 'The requested file'],
      404: [SimpleFileErrorResponse, 'File not found'],
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async downloadFile(req: RequestWithToken, res: Response<string>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('simple_file.download', { id });

    try {
      const fileInfo = await this.fileService.getSimpleFile(Number.parseInt(id, 10));
      if (fileInfo === undefined) {
        sendError<SimpleFileErrorResponse>(res, 404, 'FILE_NOT_FOUND', 'File not found.');
        return;
      }

      const { file, data } = fileInfo;
      putFileInResponse(res, file, data);
    } catch (error) {
      this.logger.error('simple_file.download.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }

  @Operation({
    method: 'delete',
    path: '/files/{id}',
    operationId: 'deleteFile',
    summary: 'Delete the file with the given id.',
    tag: 'files',
    params: {
      id: z.int().meta({ description: 'The id of the file which should be deleted' }),
    },
    responses: {
      204: 'Success',
      500: [InternalServerErrorResponse, 'Internal server error'],
    },
  })
  public async deleteFile(req: RequestWithToken, res: Response<never>): Promise<void> {
    const { id } = req.params;
    this.logger.trace('simple_file.delete', { id });

    try {
      await this.fileService.deleteSimpleFile(Number.parseInt(id, 10));
      res.status(204).send();
    } catch (error) {
      this.logger.error('simple_file.delete.failed', { id }, error);
      sendError<InternalServerErrorResponse>(res, 500, 'INTERNAL_SERVER_ERROR', 'Internal server error.');
    }
  }
}
