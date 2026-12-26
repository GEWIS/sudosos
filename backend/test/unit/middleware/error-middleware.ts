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

import express, { Application, NextFunction, Request, Response } from 'express';
import { json } from 'body-parser';
import chai from 'chai';
import ErrorMiddleware from '../../../src/middleware/error-middleware';

const { expect, request } = chai;

describe('ErrorMiddleware', (): void => {
  let app: Application;

  beforeAll(() => {
    app = express();
    app.use(json({ limit: '10b' }));
    app.post('/echo', (req: Request, res: Response) => {
      res.json(req.body);
    });
    app.get('/throw', (req: Request, res: Response, next: NextFunction) => {
      next(new Error('Something broke'));
    });
    app.get('/client-error', (req: Request, res: Response, next: NextFunction) => {
      next(Object.assign(new Error('Unsupported charset'), { status: 415, expose: true }));
    });
    app.use(new ErrorMiddleware().getMiddleware());
  });

  it('should return a 400 validation error for a malformed JSON body', async () => {
    const res = await request(app)
      .post('/echo')
      .set('Content-Type', 'application/json')
      .send('{"a":');

    expect(res.status).to.equal(400);
    expect(res.body).to.deep.equal({
      code: 'VALIDATION_ERROR',
      message: 'Malformed JSON request body.',
      valid: false,
      errors: ['Malformed JSON request body.'],
    });
  });

  it('should return a 413 for a too large body', async () => {
    const res = await request(app)
      .post('/echo')
      .send({ value: 'this body is larger than ten bytes' });

    expect(res.status).to.equal(413);
    expect(res.body).to.deep.equal({
      code: 'PAYLOAD_TOO_LARGE',
      message: 'Request body is too large.',
    });
  });

  it('should keep the status of exposed client errors', async () => {
    const res = await request(app).get('/client-error');

    expect(res.status).to.equal(415);
    expect(res.body).to.deep.equal({
      code: 'INVALID_REQUEST_BODY',
      message: 'Unsupported charset',
    });
  });

  it('should return a 500 without leaking the message for other errors', async () => {
    const res = await request(app).get('/throw');

    expect(res.status).to.equal(500);
    expect(res.body).to.deep.equal({
      code: 'INTERNAL_SERVER_ERROR',
      message: 'Internal server error.',
    });
  });

});
