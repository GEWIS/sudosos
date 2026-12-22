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

import express, { Application, Response } from 'express';
import chai from 'chai';

import RequestValidatorMiddleware from '../../../src/middleware/request-validator-middleware';
import { TestModel } from '../entity/transformer/test-model';

const { expect, request } = chai;

describe('RequestValidatorMiddleware', (): void => {
  let ctx: {
    app: Application,
    value: TestModel,
  };

  beforeAll(async () => {
    // Initialize context
    ctx = {
      app: express(),
      value: {
        name: 'Test Model',
        value: 123,
      },
    };

    ctx.app.use(express.json());
    ctx.app.post('/test', new RequestValidatorMiddleware(
      { schema: TestModel },
    ).getMiddleware());
    ctx.app.post('/test-extra', new RequestValidatorMiddleware(
      { schema: TestModel, allowExtraProperties: true },
    ).getMiddleware());
    ctx.app.post('/test-blank', new RequestValidatorMiddleware(
      { schema: TestModel, allowBlank: true },
    ).getMiddleware());
    ctx.app.use((req: any, res: Response) => {
      res.end('Success');
    });
  });

  describe('#handle', () => {
    it('should give an HTTP 400 when model is missing property', async () => {
      const value = { ...ctx.value };
      delete value.value;
      const res = await request(ctx.app)
        .post('/test')
        .send(value);

      expect(res.status).to.equal(400);
    });
    it('should give an HTTP 400 when model has extra property when not allowed', async () => {
      const value = { ...ctx.value, value2: 1234 };
      const res = await request(ctx.app)
        .post('/test')
        .send(value);

      expect(res.status).to.equal(400);
      expect(res.body.errors).to.deep.equal(['value2: Unknown property']);
    });
    it('should give an HTTP 400 when an optional property is null', async () => {
      const res = await request(ctx.app)
        .post('/test')
        .send({ ...ctx.value, note: null });

      expect(res.status).to.equal(400);
    });
    it('should give an HTTP 200 when model has extra property when allowed', async () => {
      const value = { ...ctx.value, value2: 1234 };
      const res = await request(ctx.app)
        .post('/test-extra')
        .send(value);

      expect(res.status).to.equal(200);
    });
    it('should give an HTTP 400 when blank model not allowed', async () => {
      const res = await request(ctx.app)
        .post('/test')
        .send({});

      expect(res.status).to.equal(400);
    });
    it('should give an HTTP 200 when blank model allowed', async () => {
      const res = await request(ctx.app)
        .post('/test-blank')
        .send({});

      expect(res.status).to.equal(200);
    });
    it('should give an HTTP 200 when model is correct', async () => {
      const res = await request(ctx.app)
        .post('/test')
        .send(ctx.value);

      expect(res.status).to.equal(200);
    });
  });
});
