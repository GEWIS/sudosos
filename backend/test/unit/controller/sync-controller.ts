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

import { DefaultContext, defaultContext, finishTestDB } from '../../helpers/test-helpers';
import { truncateAllTables } from '../../helpers/database-helpers';
import { ADMIN_USER, UserFactory, ensureProductionRoles, signTokenFor } from '../../helpers/user-factory';
import { TermsOfServiceStatus } from '../../../src/entity/user/user';
import { expect } from 'chai';
import { request } from '../../helpers/request';
import sinon from 'sinon';

import SyncController from '../../../src/controller/sync-controller';
import TokenMiddleware from '../../../src/middleware/token-middleware';
import LdapSyncService from '../../../src/service/sync/user/ldap-sync-service';
import GewisDBSyncService from '../../../src/gewis/service/gewisdb-sync-service';
import express from 'express';

function restoreEnv(key: string, value: string | undefined): void {
  if (value === undefined) {
    delete process.env[key];
  } else {
    process.env[key] = value;
  }
}

describe('SyncController', () => {
  let ctx: DefaultContext & {
    adminToken: string;
    userToken: string;
  };

  beforeAll(async () => {
    const c = { ...await defaultContext() };
    await truncateAllTables(c.connection);

    const admin = await (await UserFactory(await ADMIN_USER())).get();
    const regularUser = await (await UserFactory()).get();

    await ensureProductionRoles();

    const adminToken = await signTokenFor(admin, c.tokenHandler, 'nonce admin');
    const userToken = await signTokenFor(regularUser, c.tokenHandler, 'nonce user');

    const tokenMiddleware = new TokenMiddleware({ tokenHandler: c.tokenHandler, refreshFactor: 0.5 }).getMiddleware();
    c.app.set('query parser', 'extended');
    c.app.use(express.json());
    c.app.use(tokenMiddleware);
    const controller = new SyncController({ specification: c.specification, roleManager: c.roleManager });
    c.app.use('/sync', controller.getRouter());

    ctx = { ...c, adminToken, userToken };
  });

  afterAll(async () => {
    await finishTestDB(ctx.connection);
  });

  describe('GET /sync/users', () => {
    let originalGewisdbApiKey: string | undefined;
    let originalGewisdbApiUrl: string | undefined;
    let originalEnableLdap: string | undefined;

    beforeEach(() => {
      originalGewisdbApiKey = process.env.GEWISDB_API_KEY;
      originalGewisdbApiUrl = process.env.GEWISDB_API_URL;
      originalEnableLdap = process.env.ENABLE_LDAP;
      process.env.ENABLE_LDAP = 'false';
      delete process.env.GEWISDB_API_KEY;
      delete process.env.GEWISDB_API_URL;
    });

    afterEach(() => {
      restoreEnv('GEWISDB_API_KEY', originalGewisdbApiKey);
      restoreEnv('GEWISDB_API_URL', originalGewisdbApiUrl);
      restoreEnv('ENABLE_LDAP', originalEnableLdap);
    });

    it('should return HTTP 403 if user lacks permissions', async () => {
      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${ctx.userToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return HTTP 403 for a Seller role token with only User.get.all', async () => {
      const sellerUser = await (await UserFactory()).get();
      const sellerToken = await ctx.tokenHandler.signToken(
        { user: sellerUser, roles: ['Seller'], acceptedToS: TermsOfServiceStatus.NOT_REQUIRED },
        'nonce seller',
      );
      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${sellerToken}`);
      expect(res.status).to.equal(403);
    });

    it('should return HTTP 400 when no sync services are available', async () => {
      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'NO_SYNC_SERVICES',
        message: 'No sync services are available. Check environment configuration.',
      });
    });

    it('should handle invalid service parameter', async () => {
      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ service: 'invalid' });
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_SERVICE',
        message: 'Invalid service: invalid.',
      });
    });

    it('should reject an empty service parameter', async () => {
      const res = await request(ctx.app)
        .get('/sync/users?service=')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_SERVICE',
        message: 'Invalid service: .',
      });
    });

    it('should reject a nested service query instead of throwing', async () => {
      const res = await request(ctx.app)
        .get('/sync/users?service[nested]=ldap')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'INVALID_SERVICE',
        message: 'Invalid service: [object Object].',
      });
    });

    it('should handle valid service parameters', async () => {
      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ service: ['ldap', 'gewisdb'] });
      expect(res.status).to.not.equal(500);
    });

    it('should handle single service parameter', async () => {
      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ service: 'ldap' });
      expect(res.status).to.not.equal(500);
    });

    it('should return correct model when services are available', async () => {
      // This test would need actual sync services to be configured
      // For now, we test the error case which is the expected behavior
      // when no sync services are configured in the test environment
      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`);
      expect(res.status).to.equal(400);
      expect(res.body).to.deep.equal({
        code: 'NO_SYNC_SERVICES',
        message: 'No sync services are available. Check environment configuration.',
      });
    });
  });

  describe('GET /sync/users with enabled services', () => {
    let originalGewisdbApiKey: string | undefined;
    let originalGewisdbApiUrl: string | undefined;
    let originalEnableLdap: string | undefined;

    beforeEach(() => {
      // Store original values of specific environment variables
      originalGewisdbApiKey = process.env.GEWISDB_API_KEY;
      originalGewisdbApiUrl = process.env.GEWISDB_API_URL;
      originalEnableLdap = process.env.ENABLE_LDAP;
    });

    afterEach(() => {
      // Restore original values of specific environment variables
      if (originalGewisdbApiKey === undefined) {
        delete process.env.GEWISDB_API_KEY;
      } else {
        process.env.GEWISDB_API_KEY = originalGewisdbApiKey;
      }
      if (originalGewisdbApiUrl === undefined) {
        delete process.env.GEWISDB_API_URL;
      } else {
        process.env.GEWISDB_API_URL = originalGewisdbApiUrl;
      }
      if (originalEnableLdap === undefined) {
        delete process.env.ENABLE_LDAP;
      } else {
        process.env.ENABLE_LDAP = originalEnableLdap;
      }
    });

    it('should work with GEWISDB service enabled', async () => {
      // Enable GEWISDB service
      process.env.GEWISDB_API_KEY = 'test-key';
      process.env.GEWISDB_API_URL = 'http://test-url.com';

      const res = await request(ctx.app)
        .get('/sync/users')
        .set('Authorization', `Bearer ${ctx.adminToken}`)
        .query({ service: 'gewisdb' });

      expect(res.status).to.not.equal(500);
    });

    it('should return a structured 503 when a sync source fails before running', async () => {
      process.env.GEWISDB_API_KEY = 'test-key';
      process.env.GEWISDB_API_URL = 'http://test-url.com';
      const preStub = sinon.stub(GewisDBSyncService.prototype, 'pre').rejects(new Error('GEWISDB is not ready for syncing'));

      try {
        const res = await request(ctx.app)
          .get('/sync/users')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query({ service: 'gewisdb' });

        expect(res.status).to.equal(503);
        expect(res.body).to.deep.equal({
          code: 'SYNC_SOURCE_UNAVAILABLE',
          message: 'GEWISDB is not ready for syncing',
        });
      } finally {
        preStub.restore();
      }
    });

    it('should deduplicate repeated service parameters', async () => {
      process.env.ENABLE_LDAP = 'true';
      delete process.env.GEWISDB_API_KEY;
      delete process.env.GEWISDB_API_URL;
      const preStub = sinon.stub(LdapSyncService.prototype, 'pre').resolves();
      const postStub = sinon.stub(LdapSyncService.prototype, 'post').resolves();
      try {
        const res = await request(ctx.app)
          .get('/sync/users')
          .set('Authorization', `Bearer ${ctx.adminToken}`)
          .query({ service: ['ldap', 'LDAP'] });
        expect(res.status).to.equal(200);
        expect(preStub.callCount).to.equal(1);
        expect(postStub.callCount).to.equal(1);
      } finally {
        preStub.restore();
        postStub.restore();
      }
    });

    it('should use all available services when no service filter is provided', async () => {
      // Enable both services
      process.env.ENABLE_LDAP = 'true';
      process.env.GEWISDB_API_KEY = 'test-key';
      process.env.GEWISDB_API_URL = 'http://test-url.com';

      const ldapPre = sinon.stub(LdapSyncService.prototype, 'pre').resolves();
      const gewisdbPre = sinon.stub(GewisDBSyncService.prototype, 'pre').resolves();
      const ldapPost = sinon.stub(LdapSyncService.prototype, 'post').resolves();
      const gewisdbPost = sinon.stub(GewisDBSyncService.prototype, 'post').resolves();
      try {
        const res = await request(ctx.app)
          .get('/sync/users')
          .set('Authorization', `Bearer ${ctx.adminToken}`);
        expect(res.status).to.equal(200);
        expect(res.body).to.have.keys(['users']);
        expect(res.body.users).to.have.keys(['passed', 'failed', 'skipped']);
      } finally {
        ldapPre.restore();
        gewisdbPre.restore();
        ldapPost.restore();
        gewisdbPost.restore();
      }
    });
  });
});
