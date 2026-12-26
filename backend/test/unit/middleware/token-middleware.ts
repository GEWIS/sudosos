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
/* eslint-disable @typescript-eslint/dot-notation -- Tests override private middleware options and methods via bracket notation. */

import * as util from 'util';
import jwt from 'jsonwebtoken';
import express, { Application, Response } from 'express';
import { expect } from 'chai';
import { request } from '../../helpers/request';

import TokenHandler from '../../../src/authentication/token-handler';
import User from '../../../src/entity/user/user';
import { generateKeys } from '../../helpers/crypto-helpers';
import TokenMiddleware, { RequestWithToken } from '../../../src/middleware/token-middleware';
import ErrorMiddleware from '../../../src/middleware/error-middleware';
import JsonWebToken from '../../../src/authentication/json-web-token';
import RequestContextMiddleware from '../../../src/middleware/request-context-middleware';
import { getRequestContext, RequestContext } from '../../../src/helpers/request-context';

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
    const { publicKey, privateKey } = await generateKeys();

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
    it('should give an HTTP 401 when token is invalid', async () => {
      const tokenString = await await util.promisify(jwt.sign).bind(null, { user: ctx.user },
        ctx.handler.getOptions().privateKey, {
          algorithm: ctx.handler.getOptions().algorithm,
          expiresIn: -1000,
        })();
      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${tokenString}`);

      expect(res.status).to.equal(401);
      expect(res.body).to.deep.equal({
        code: 'INVALID_TOKEN',
        message: 'Invalid token supplied.',
      });
    });
    it('should give an HTTP 401 and not refresh when the token user is deleted', async () => {
      ctx.middleware['options']['refreshFactor'] = 0;
      ctx.deletedUserIds.add(ctx.user.id);
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);

        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
        expect(res.header['set-authorization']).to.not.exist;
        expect(ctx.req).to.be.undefined;
      } finally {
        ctx.deletedUserIds.clear();
        ctx.middleware['options']['refreshFactor'] = 0.5;
      }
    });
    it('should give an HTTP 401 and not refresh when the token is revoked', async () => {
      ctx.middleware['options']['refreshFactor'] = 0;
      const original = ctx.middleware['options']['isTokenRevoked'];
      ctx.middleware['options']['isTokenRevoked'] = async (token: JsonWebToken) => (
        token.posId === 5 && token.posTokenVersion === 0
      );
      try {
        const tokenString = await ctx.handler.signToken({ ...ctx.token, posId: 5, posTokenVersion: 0 }, '1');
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${tokenString}`);

        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
        expect(res.header['set-authorization']).to.not.exist;
        expect(ctx.req).to.be.undefined;
      } finally {
        ctx.middleware['options']['isTokenRevoked'] = original;
        ctx.middleware['options']['refreshFactor'] = 0.5;
      }
    });
    it('should give an HTTP 500 when the revocation check fails', async () => {
      const original = ctx.middleware['options']['isTokenRevoked'];
      ctx.middleware['options']['isTokenRevoked'] = async () => { throw new Error('Database down'); };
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
        ctx.middleware['options']['isTokenRevoked'] = original;
      }
    });
    it('should give an HTTP 500 when the deleted check fails', async () => {
      const original = ctx.middleware['options']['isUserDeleted'];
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
      ctx.middleware['options']['refreshFactor'] = 0;

      const res = await request(ctx.app)
        .get('/')
        .set('Authorization', `Bearer ${ctx.tokenString}`);

      expect(res.status).to.equal(200);
      expect(res.header['set-authorization']).to.exist;

      const promise = ctx.handler.verifyToken.bind(ctx.handler, res.header['set-authorization'])();
      await expect(promise).to.eventually.be.fulfilled;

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
      ctx.middleware['options']['refreshFactor'] = 0;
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
        ctx.middleware['options']['refreshFactor'] = 0.5;
        ctx.middleware['options']['resolveRefreshPayload'] = undefined;
      }
    });

    it('should return 401 and omit Set-Authorization when resolveRefreshPayload returns null', async () => {
      ctx.middleware['options']['refreshFactor'] = 0;
      ctx.middleware['options']['resolveRefreshPayload'] = async () => null;
      try {
        const res = await request(ctx.app)
          .get('/')
          .set('Authorization', `Bearer ${ctx.tokenString}`);
        expect(res.status).to.equal(401);
        expect(res.body).to.deep.equal({
          code: 'INVALID_TOKEN',
          message: 'Invalid token supplied.',
        });
        expect(res.header['set-authorization']).to.not.exist;
      } finally {
        ctx.middleware['options']['refreshFactor'] = 0.5;
        ctx.middleware['options']['resolveRefreshPayload'] = undefined;
      }
    });

    it('should return 500 and omit Set-Authorization when resolveRefreshPayload throws', async () => {
      ctx.middleware['options']['refreshFactor'] = 0;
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
        ctx.middleware['options']['refreshFactor'] = 0.5;
        ctx.middleware['options']['resolveRefreshPayload'] = undefined;
      }
    });
  });
  describe('refresh failures', () => {
    it('should return 500 and omit Set-Authorization when signing the refreshed token fails', async () => {
      ctx.middleware['options']['refreshFactor'] = 0;
      const original = ctx.handler.refreshToken;
      ctx.handler.refreshToken = async () => { throw new Error('Signing failed'); };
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
        ctx.handler.refreshToken = original;
        ctx.middleware['options']['refreshFactor'] = 0.5;
      }
    });
    it('should pass unexpected errors to the express error handler', async () => {
      const app = express();
      const middleware = new TokenMiddleware({
        tokenHandler: ctx.handler,
        refreshFactor: 0.5,
        isUserDeleted: async () => false,
      });
      // Make the authentication itself reject, as an unexpected bug would.
      middleware['authenticate'] = async () => { throw new Error('Unexpected'); };
      app.use(middleware.getMiddleware());
      app.use(new ErrorMiddleware().getMiddleware());

      const res = await request(app)
        .get('/')
        .set('Authorization', `Bearer ${ctx.tokenString}`);
      expect(res.status).to.equal(500);
      expect(res.body).to.deep.equal({
        code: 'INTERNAL_SERVER_ERROR',
        message: 'Internal server error.',
      });
    });
  });
  describe('role ids', () => {
    let app: Application;
    let seen: RequestWithToken;
    const currentRoles = new Map<number, string>([[7, 'Renamed role']]);

    beforeAll(() => {
      app = express();
      app.use(new TokenMiddleware({
        tokenHandler: ctx.handler,
        refreshFactor: 0.5,
        isUserDeleted: async () => false,
        resolveRoleNames: async (ids) => ids.filter((id) => currentRoles.has(id)).map((id) => currentRoles.get(id)),
      }).getMiddleware());
      app.use((req: RequestWithToken, res: Response) => {
        seen = req;
        res.end('Success');
      });
    });

    it('should replace the role names with the current names of the role ids', async () => {
      // Role 7 was renamed; role 8 was deleted and a new role took its name.
      const tokenString = await ctx.handler.signToken({
        user: ctx.user, roles: ['Old name', 'Reused name'], roleIds: [7, 8],
      }, '1');
      const res = await request(app).get('/').set('Authorization', `Bearer ${tokenString}`);
      expect(res.status).to.equal(200);
      expect(seen.token.roles).to.deep.equal(['Renamed role']);
    });
    it('should keep the role names of a token without role ids', async () => {
      const tokenString = await ctx.handler.signToken({ user: ctx.user, roles: ['Legacy role'] }, '1');
      const res = await request(app).get('/').set('Authorization', `Bearer ${tokenString}`);
      expect(res.status).to.equal(200);
      expect(seen.token.roles).to.deep.equal(['Legacy role']);
    });
  });
});
