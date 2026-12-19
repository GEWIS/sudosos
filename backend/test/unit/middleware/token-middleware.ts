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

import * as util from 'util';
import jwt from 'jsonwebtoken';
import express, { Application, Response } from 'express';
import chai from 'chai';

import TokenHandler from '../../../src/authentication/token-handler';
import User from '../../../src/entity/user/user';
import { generateKeys } from '../../helpers/crypto-helpers';
import TokenMiddleware, { RequestWithToken } from '../../../src/middleware/token-middleware';
import JsonWebToken from '../../../src/authentication/json-web-token';
import RequestContextMiddleware from '../../../src/middleware/request-context-middleware';
import { getRequestContext, RequestContext } from '../../../src/helpers/request-context';

const { expect, request } = chai;

describe('TokenMiddleware', (): void => {
  let ctx: {
    handler: TokenHandler,
    user: User,
    app: Application,
    token: JsonWebToken,
    tokenString: string,
    middleware: TokenMiddleware,
    req: RequestWithToken,
    deletedUserIds: Set<number>,
  };

  beforeAll(async () => {
    // Generate RSA keypair
    const { publicKey, privateKey } = await generateKeys();

    // Initialize context
    ctx = {
      handler: new TokenHandler({
        algorithm: 'RS512',
        publicKey,
        privateKey,
        expiry: 10,
      }),
      user: {
        id: 1,
        createdAt: new Date(),
        updatedAt: new Date(),
        version: 1,
      } as User,
      app: express(),
      token: undefined,
      tokenString: undefined,
      middleware: undefined,
      req: undefined,
      deletedUserIds: new Set(),
    };
    ctx.token = {
      user: ctx.user,
      roles: [],
    };
    ctx.middleware = new TokenMiddleware({
      tokenHandler: ctx.handler,
      refreshFactor: 0.5,
      isUserDeleted: async (userId) => ctx.deletedUserIds.has(userId),
    });
    ctx.tokenString = await ctx.handler.signToken(ctx.token, '1');

    ctx.app.use(ctx.middleware.getMiddleware());
    ctx.app.use((req: RequestWithToken, res: Response) => {
      ctx.req = req;
      res.end('Success');
    });
  });

  afterEach(() => {
    ctx.req = undefined;
  });

  describe('#handle', () => {
    it('should place the parsed token in the request object', async () => {
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${ctx.tokenString}`);

      expect(res.status).to.equal(200);
      expect(ctx.req).to.exist;
      expect(ctx.req.token).to.exist;

      const parsedUser = JSON.parse(JSON.stringify(ctx.token.user));
      expect(ctx.req.token.user).to.deep.equal(parsedUser);
    });
    it('should give an HTTP 401 when no token is present', async () => {
      const res = await request(ctx.app)
        .get('/');

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'MISSING_TOKEN',
        message: 'No token in Authorization header.',
      });
    });
    it('should give an HTTP 401 when Authorization header is not a Bearer token', async () => {
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', 'Basic dXNlcjpwYXNz');

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'MISSING_TOKEN',
        message: 'No token in Authorization header.',
      });
    });
    it('should give an HTTP 403 when token is invalid', async () => {
      const tokenString = await await util.promisify(jwt.sign).bind(null, { user: ctx.user },
        ctx.handler.getOptions().privateKey, {
          algorithm: ctx.handler.getOptions().algorithm,
          expiresIn: -1000,
        })();
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${tokenString}`);

      expect(res.status).to.equal(403);
      expect(res.body).to.deep.equal({
        code: 'INVALID_TOKEN',
        message: 'Invalid token supplied.',
      });
    });
    it('should give an HTTP 403 and not refresh when the token user is deleted', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0;
      ctx.deletedUserIds.add(ctx.user.id);
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);

        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
        expect(res.header['set-authorization']).to.not.exist;
        expect(ctx.req).to.be.undefined;
      } finally {
        ctx.deletedUserIds.clear();
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['refreshFactor'] = 0.5;
      }
    });
    it('should give an HTTP 500 when the deleted check fails', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      const original = ctx.middleware['options']['isUserDeleted'];
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['isUserDeleted'] = async () => { throw new Error('Database down'); };
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);

        expect(res.status).to.equal(500);
        expect(res.body).to.deep.equal({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error.',
        });
        expect(ctx.req).to.be.undefined;
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['isUserDeleted'] = original;
      }
    });
    it('should not refresh token before refreshFactor expiry', async () => {
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${ctx.tokenString}`);

      expect(res.status).to.equal(200);
      expect(res.header.Authorization).to.not.exist;
    });
    it('should place new token in Set-Authorization response header', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0;

      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${ctx.tokenString}`);

      expect(res.status).to.equal(200);
      expect(res.header['set-authorization']).to.exist;

      // Verify the token in response header
      const promise = ctx.handler.verifyToken.bind(ctx.handler, res.header['set-authorization'])();
      await expect(promise).to.eventually.be.fulfilled;

      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0.5;
    });
  });

  describe('request context', () => {
    let app: Application;
    let seen: RequestContext | undefined;

    beforeAll(() => {
      app = express();
      app.use(new RequestContextMiddleware().getMiddleware());
      app.use(ctx.middleware.getMiddleware());
      app.use((req, res: Response) => {
        seen = getRequestContext();
        res.end('Success');
      });
    });

    afterEach(() => {
      seen = undefined;
    });

    it('should record the token user as the actor of the request', async () => {
      const res = await request(app)
        .get('/')
        .set('Authorization', `Bearer ${ctx.tokenString}`);

      expect(res.status).to.equal(200);
      expect(seen?.actorId).to.equal(ctx.user.id);
    });

    it('should not record an actor when the token is rejected', async () => {
      const res = await request(app).get('/');

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'MISSING_TOKEN',
        message: 'No token in Authorization header.',
      });
      expect(seen).to.be.undefined;
    });
  });

  describe('sliding refresh claim resolution', () => {
    it('should re-derive claims via resolveRefreshPayload on refresh', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0;
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['resolveRefreshPayload'] = async (token) => ({
        ...token,
        roles: ['UpdatedRole'],
        overrideMaintenance: true,
      });
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(200);
        expect(ctx.req.token.roles).to.deep.equal(['UpdatedRole']);
        expect(ctx.req.token.overrideMaintenance).to.equal(true);
        const refreshed = await ctx.handler.verifyToken(res.header['set-authorization']);
        expect(refreshed.roles).to.deep.equal(['UpdatedRole']);
        expect(refreshed.overrideMaintenance).to.equal(true);
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['refreshFactor'] = 0.5;
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['resolveRefreshPayload'] = undefined;
      }
    });

    it('should return 403 and omit Set-Authorization when resolveRefreshPayload returns null', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0;
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['resolveRefreshPayload'] = async () => null;
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
        expect(res.header['set-authorization']).to.not.exist;
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['refreshFactor'] = 0.5;
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['resolveRefreshPayload'] = undefined;
      }
    });

    it('should return 500 and omit Set-Authorization when resolveRefreshPayload throws', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0;
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['resolveRefreshPayload'] = async () => { throw new Error('Database down'); };
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(500);
        expect(res.body).to.deep.equal({
          code: 'INTERNAL_SERVER_ERROR',
          message: 'Internal server error.',
        });
        expect(res.header['set-authorization']).to.not.exist;
        expect(ctx.req).to.be.undefined;
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['refreshFactor'] = 0.5;
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['resolveRefreshPayload'] = undefined;
      }
    });
  });

  describe('tokenVersion revocation', () => {
    it('should accept a legacy token without tokenVersion when DB version is 0', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['getTokenVersion'] = async () => 0;
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(200);
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['getTokenVersion'] = undefined;
      }
    });

    it('should reject a token whose tokenVersion does not match the DB version', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0;
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['getTokenVersion'] = async () => 1;
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
        expect(res.header['set-authorization']).to.not.exist;
        expect(ctx.req).to.be.undefined;
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['refreshFactor'] = 0.5;
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['getTokenVersion'] = undefined;
      }
    });

    it('should accept a token whose tokenVersion matches the DB version', async () => {
      const versionedToken = await ctx.handler.signToken({ ...ctx.token, tokenVersion: 3 }, '2');
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['getTokenVersion'] = async () => 3;
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${versionedToken}`);
        expect(res.status).to.equal(200);
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['getTokenVersion'] = undefined;
      }
    });

    it('should reject a token when getTokenVersion returns null', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['getTokenVersion'] = async () => null;
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['getTokenVersion'] = undefined;
      }
    });

    it('should reject a sliding refresh if resolveRefreshPayload observes a bumped tokenVersion', async () => {
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['refreshFactor'] = 0;
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['getTokenVersion'] = async () => 0;
      // eslint-disable-next-line @typescript-eslint/dot-notation
      ctx.middleware['options']['resolveRefreshPayload'] = async (token) => ({
        ...token,
        tokenVersion: 1,
      });
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(403);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
        expect(res.header['set-authorization']).to.not.exist;
        expect(ctx.req).to.be.undefined;
      } finally {
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['refreshFactor'] = 0.5;
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['getTokenVersion'] = undefined;
        // eslint-disable-next-line @typescript-eslint/dot-notation
        ctx.middleware['options']['resolveRefreshPayload'] = undefined;
      }
    });
  });
});
