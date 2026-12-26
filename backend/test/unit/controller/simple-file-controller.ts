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
import express, { Application } from 'express';
import fileUpload from 'express-fileupload';
import sinon from 'sinon';
import { SwaggerSpecification } from 'swagger-model-validator';
import SimpleFileController from '../../../src/controller/simple-file-controller';
import { TermsOfServiceStatus } from '../../../src/entity/user/user';
import FileService from '../../../src/service/file-service';
import { RequestWithToken } from '../../../src/middleware/token-middleware';
import RoleManager from '../../../src/rbac/role-manager';
import ServerSettingsStore from '../../../src/server-settings/server-settings-store';

describe('SimpleFileController', () => {
  let app: Application;

  beforeAll(() => {
    app = express();
    const specification = {
      components: {
        schemas: {
          SimpleFileRequest: {},
        },
      },
      validateModel: () => ({ valid: true }),
    } as unknown as SwaggerSpecification;
    const roleManager = { can: async () => true } as unknown as RoleManager;

    app.use(fileUpload());
    app.use((req, _res, next) => {
      (req as RequestWithToken).token = {
        user: { id: 1, tosStatus: TermsOfServiceStatus.ACCEPTED },
        roles: [],
        lesser: false,
      } as unknown as RequestWithToken['token'];
      next();
    });
    app.use('/files', new SimpleFileController({
      roleManager,
      specification,
    }).getRouter());
  });

  beforeEach(() => {
    sinon.stub(ServerSettingsStore, 'getSettingFromDatabase').resolves(false);
  });

  afterEach(() => {
    sinon.restore();
  });

  describe('POST /files', () => {
    it('should return 201 with the uploaded file response when valid', async () => {
      const uploaded = { id: 42, name: 'receipt' };
      sinon.stub(FileService.prototype, 'uploadSimpleFile').resolves(uploaded as never);

      const res = await request(app)
        .post('/files')
        .field('name', 'receipt')
        .attach('file', Buffer.from('hello'), 'hello.txt');

      expect(res.status).to.equal(201);
      expect(res.body).to.deep.equal(uploaded);
    });

    it('should return 400 INVALID_UPLOAD when no file is uploaded', async () => {
      const res = await request(app)
        .post('/files')
        .field('name', 'empty-upload');

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_UPLOAD',
        message: 'No file or too many files were uploaded.',
      });
    });

    it('should return 400 INVALID_UPLOAD when the uploaded file is not in the file field', async () => {
      const res = await request(app)
        .post('/files')
        .field('name', 'wrong-field')
        .attach('other', Buffer.from('hello'), 'hello.txt');

      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_UPLOAD',
        message: "No file is uploaded in the 'file' field.",
      });
    });
  });

  describe('GET /files/:id', () => {
    it('should return 404 FILE_NOT_FOUND without falling through when file is missing', async () => {
      sinon.stub(FileService.prototype, 'getSimpleFile').resolves(undefined);

      const res = await request(app).get('/files/999');

      expect(res.status).to.equal(404);
      expect(res.body).to.deep.equal({
        code: 'FILE_NOT_FOUND',
        message: 'File not found.',
      });
    });
  });
});
