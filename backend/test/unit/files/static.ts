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

import chai from 'chai';
import express, { Application } from 'express';
import fs from 'fs';
import path from 'path';
import { randomUUID } from 'crypto';
import registerUploadedFileRoutes from '../../../src/files/static';
import { BANNER_IMAGE_LOCATION } from '../../../src/files/storage';

const { expect, request } = chai;

describe('uploaded file routes', (): void => {
  let app: Application;
  const fileName = `banner-${randomUUID()}.png`;
  const image = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const imagePath = path.resolve(BANNER_IMAGE_LOCATION, fileName);

  beforeAll(() => {
    app = express();
    registerUploadedFileRoutes(app);
    fs.mkdirSync(path.resolve(BANNER_IMAGE_LOCATION), { recursive: true });
    fs.writeFileSync(imagePath, image);
  });

  afterAll(() => {
    fs.rmSync(imagePath, { force: true });
  });

  it('serves banner images in non-development environments', async () => {
    const response = await request(app).get(`/static/banners/${fileName}`);
    expect(response.status).to.equal(200);
    expect(response.headers['content-type']).to.match(/^image\/png/);
    expect(response.headers['content-length']).to.equal(String(image.length));
  });

  it('returns 404 for a missing banner image', async () => {
    const response = await request(app).get('/static/banners/does-not-exist.png');
    expect(response.status).to.equal(404);
  });
});
